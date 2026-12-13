"""Compare decision rules for the two-stage detector (OWLv2 proposals + SigLIP 2 verification).

Inputs are the outputs of verify_crops.py. Box rules (each gives a candidate box an item and a score):

  owl       OWLv2 item and score only (the one-stage baseline)
  verify    OWLv2 item; score = SigLIP probability of that item among all items + background
  relabel   item = SigLIP's best item among all items + background (dropped if background);
            score = that probability
  product   OWLv2 item; score = sqrt(OWLv2 score x verify probability)

Cart rules add "global" (whole-photo SigLIP probability of a not-accepted item) and
"relabel+global" (the larger of relabel and global).

Cart level (eval/cartset): a photo's contamination score is the highest score among not-accepted
items. We report ROC AUC (threshold-free) and held-out precision/recall at an operating point chosen
by 2-fold cross-validation repeated over random splits (lowest threshold with train precision >= 0.8).
TACO (test split): box AP50 per item for the box rules.

usage: python verify_eval.py <cart.jsonl> [<taco.jsonl>] [--set <photo set dir under eval/, default cartset>]
  writes results/verify_eval_cart.json (verify_eval_cart_<set>.json for another photo set),
  or results/verify_eval_taco.json when a TACO file is given
"""
from __future__ import annotations

import json
import math
import pathlib
import random
import sys

import numpy as np

from common import HERE, load_items, load_packs
from taco_eval import SEED, ap_from, load_gt, match

ITEMS = load_items()
TEXT = json.loads((HERE.parent / "app" / "src" / "rules" / "siglip-text.json").read_text())
OWNERS = TEXT["owners"]
CLASSES = [it["id"] for it in ITEMS] + ["background"]
BOX_RULES = ["owl", "verify", "relabel", "product"]
CART_RULES = BOX_RULES + ["global", "relabel+global"]


def item_probs(logits: list[float]) -> dict[str, float]:
    """Softmax over classes, each class taking its best prompt logit."""
    best = {c: -1e9 for c in CLASSES}
    for o, lg in zip(OWNERS, logits):
        best[o] = max(best[o], lg)
    m = max(best.values())
    ex = {c: math.exp(v - m) for c, v in best.items()}
    z = sum(ex.values())
    return {c: v / z for c, v in ex.items()}


def apply(rule: str, det: dict) -> tuple[str | None, float]:
    if rule == "owl":
        return det["item"], det["score"]
    p = item_probs(det["logits"])
    if rule == "verify":
        return det["item"], p[det["item"]]
    if rule == "relabel":
        best = max(p, key=p.get)
        return (None, 0.0) if best == "background" else (best, p[best])
    if rule == "product":
        return det["item"], math.sqrt(det["score"] * p[det["item"]])
    raise ValueError(rule)


def load(path: str) -> dict[str, dict]:
    return {r["image"]: r for r in (json.loads(l) for l in pathlib.Path(path).read_text().splitlines() if l.strip())}


def auc(pos: list[float], neg: list[float]) -> float:
    wins = sum((p > n) + 0.5 * (p == n) for p in pos for n in neg)
    return wins / (len(pos) * len(neg))


def cart_scores(data, labels, rejects, rule):
    out = {}
    for name in labels:
        rec = data[f"{name}.jpg"]
        best = 0.0
        if rule != "global":
            box_rule = "relabel" if rule == "relabel+global" else rule
            for d in rec["detections"]:
                item, s = apply(box_rule, d)
                if item in rejects:
                    best = max(best, s)
        if rule in ("global", "relabel+global"):
            p = item_probs(rec["image_logits"])
            best = max(best, max(p[i] for i in rejects))
        out[name] = best
    return out


def cv_operating_point(scores, truth, reps=50, min_precision=0.8):
    names = sorted(scores)
    rng = random.Random(SEED)
    tp = fp = fn = tn = 0
    thresholds = []
    for _ in range(reps):
        rng.shuffle(names)
        halves = [names[: len(names) // 2], names[len(names) // 2 :]]
        for train, test in (halves, halves[::-1]):
            chosen = 1.01
            for t in sorted({scores[n] for n in train}):
                ptp = sum(1 for n in train if truth[n] and scores[n] >= t)
                pfp = sum(1 for n in train if not truth[n] and scores[n] >= t)
                if ptp + pfp and ptp / (ptp + pfp) >= min_precision:
                    chosen = t
                    break
            thresholds.append(chosen)
            for n in test:
                pred = scores[n] >= chosen
                tp += truth[n] and pred
                fp += (not truth[n]) and pred
                fn += truth[n] and not pred
                tn += (not truth[n]) and not pred
    return {
        "precision": tp / (tp + fp) if tp + fp else None,
        "recall": tp / (tp + fn) if tp + fn else None,
        "clean_passed": tn / (tn + fp) if tn + fp else None,
        "median_threshold": float(np.median(thresholds)),
    }


def main() -> None:
    args = sys.argv[1:]
    photo_set = "cartset"
    if "--set" in args:
        i = args.index("--set")
        photo_set = args[i + 1]
        del args[i : i + 2]
    cart = load(args[0])
    labels = json.loads((HERE / photo_set / "labels.json").read_text())["images"]
    report = {"cart": {}, "taco": {}}
    for pid, pack in load_packs().items():
        rejects = {i for i, r in pack["rules"].items() if r["verdict"] == "reject"}
        truth = {n: bool(rejects & set(t)) for n, t in labels.items()}
        report["cart"][pid] = {}
        has_global = all("image_logits" in r for r in cart.values())
        for rule in CART_RULES if has_global else BOX_RULES:
            sc = cart_scores(cart, labels, rejects, rule)
            pos = [sc[n] for n in labels if truth[n]]
            neg = [sc[n] for n in labels if not truth[n]]
            report["cart"][pid][rule] = {"auc": auc(pos, neg), "cv": cv_operating_point(sc, truth), "scores": sc}
    if len(args) > 1:
        taco = load(args[1])
        gt = load_gt({n: (r["width"], r["height"]) for n, r in taco.items()})
        test = sorted(taco)
        for rule in BOX_RULES:
            rows, boxes = {}, {}
            for it in ITEMS:
                iid = it["id"]
                s_all, t_all, n_all = [], [], 0
                for n in test:
                    dets = []
                    for d in taco[n]["detections"]:
                        item, s = apply(rule, d)
                        if item is not None:
                            dets.append({"item": item, "score": s, "box": d["box"]})
                    s, t, g = match(dets, gt[n], iid)
                    s_all += s
                    t_all += t
                    n_all += g
                if n_all >= 5:
                    rows[iid] = round(ap_from(s_all, t_all, n_all), 3)
                    boxes[iid] = n_all
            report["taco"][rule] = {"images": len(test), "ap50": rows, "boxes": boxes, "mean": round(float(np.mean(list(rows.values()))), 3)}
    suffix = "" if photo_set == "cartset" else f"_{photo_set}"
    name = "verify_eval_taco.json" if len(args) > 1 else f"verify_eval_cart{suffix}.json"
    (HERE / "results" / name).write_text(json.dumps(report, indent=1))
    for pid, rules in report["cart"].items():
        for r, v in rules.items():
            cv = {k: (round(x, 2) if x is not None else None) for k, x in v["cv"].items()}
            print(f"{pid:8s} {r:15s} AUC {v['auc']:.3f}  {cv}")
    for rule, v in report["taco"].items():
        print("taco", rule, v["mean"], v["ap50"])


if __name__ == "__main__":
    main()
