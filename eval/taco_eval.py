"""Box-level evaluation of the CartCheck vocabulary on TACO (Trash Annotations in Context).

TACO categories are mapped to CartCheck items (MAPPING below). Images are split
50/50 into dev and test by a fixed seed. Per-item score thresholds are chosen on
dev (best F1 at IoU 0.5) and all reported numbers come from test.

usage:
  python taco_eval.py results/browser_taco_webgpu_q4f16.jsonl --tune   # tune on dev, report on test, write items.json
  python taco_eval.py taco_raw.jsonl --tag fp32                        # PyTorch reference, current thresholds
"""
from __future__ import annotations

import argparse
import json
import pathlib
import random

import numpy as np

from common import ITEMS_PATH, ROOT, iou, load_items, load_raw, to_detections

ANN = ROOT / "data" / "taco" / "annotations.json"
OUT = ROOT / "eval" / "results"

MAPPING = {
    "Single-use carrier bag": "plastic_bag", "Garbage bag": "plastic_bag",
    "Plastic film": "plastic_film", "Other plastic wrapper": "plastic_film", "Crisp packet": "plastic_film",
    "Polypropylene bag": "plastic_film",
    "Styrofoam piece": "foam", "Foam cup": "foam", "Foam food container": "foam",
    "Food waste": "food_waste", "Pizza box": "pizza_box", "Tissues": "tissue", "Shoe": "textile",
    "Rope & strings": "tangler", "Battery": "battery", "Glass cup": "glassware",
    "Clear plastic bottle": "plastic_bottle", "Other plastic bottle": "plastic_bottle",
    "Disposable plastic cup": "plastic_container", "Plastic lid": "plastic_container", "Spread tub": "plastic_container",
    "Tupperware": "plastic_container", "Disposable food container": "plastic_container",
    "Other plastic container": "plastic_container", "Other plastic cup": "plastic_container",
    "Drink can": "metal_can", "Food Can": "metal_can", "Aerosol": "metal_can",
    "Aluminium foil": "foil", "Glass bottle": "glass_bottle", "Glass jar": "glass_bottle",
    "Drink carton": "carton", "Paper cup": "paper_cup",
    "Corrugated carton": "cardboard", "Egg carton": "cardboard", "Meal carton": "cardboard", "Other carton": "cardboard",
    "Toilet tube": "cardboard",
    "Normal paper": "paper", "Magazine paper": "paper", "Wrapping paper": "paper", "Paper bag": "paper",
}
SEED = 13


def load_gt(scale_to: dict[str, tuple[int, int]]):
    """Ground truth per image file: mapped boxes and ignore boxes (unmapped TACO classes)."""
    ann = json.loads(ANN.read_text())
    cats = {c["id"]: c["name"] for c in ann["categories"]}
    imgs = {im["id"]: im for im in ann["images"]}
    gt: dict[str, dict] = {}
    for im in ann["images"]:
        gt[f"{im['id']:05d}.jpg"] = {"boxes": [], "ignore": []}
    for a in ann["annotations"]:
        im = imgs[a["image_id"]]
        name = f"{im['id']:05d}.jpg"
        if name not in scale_to:
            continue
        w, h = scale_to[name]
        sx, sy = w / im["width"], h / im["height"]
        x, y, bw, bh = a["bbox"]
        box = [x * sx, y * sy, (x + bw) * sx, (y + bh) * sy]
        item = MAPPING.get(cats[a["category_id"]])
        (gt[name]["boxes"] if item else gt[name]["ignore"]).append({"item": item, "box": box})
    return gt


def match(dets: list[dict], gt: dict, item: str):
    """Greedy IoU>=0.5 matching for one item. Returns (scores, is_tp) for counted detections and #gt."""
    g = [b["box"] for b in gt["boxes"] if b["item"] == item]
    used = [False] * len(g)
    scores, tps = [], []
    for d in sorted((d for d in dets if d["item"] == item), key=lambda d: -d["score"]):
        best, bi = 0.0, -1
        for i, gb in enumerate(g):
            if not used[i]:
                v = iou(d["box"], gb)
                if v > best:
                    best, bi = v, i
        if best >= 0.5:
            used[bi] = True
            scores.append(d["score"])
            tps.append(True)
            continue
        # Detections on unmapped litter (cigarettes, caps, unlabeled) or on another item are not
        # counted against this item when they overlap an ignore region.
        if any(iou(d["box"], ib["box"]) >= 0.5 for ib in gt["ignore"]):
            continue
        scores.append(d["score"])
        tps.append(False)
    return scores, tps, len(g)


def ap_from(scores, tps, n_gt) -> float:
    if n_gt == 0:
        return float("nan")
    order = np.argsort(-np.asarray(scores)) if scores else np.array([], dtype=int)
    tp = np.cumsum(np.asarray(tps, dtype=float)[order]) if scores else np.array([])
    fp = np.cumsum(1 - np.asarray(tps, dtype=float)[order]) if scores else np.array([])
    if len(tp) == 0:
        return 0.0
    rec = tp / n_gt
    prec = tp / np.maximum(tp + fp, 1e-9)
    # 101-point interpolated AP (COCO style)
    ap = 0.0
    for r in np.linspace(0, 1, 101):
        p = prec[rec >= r]
        ap += (p.max() if p.size else 0.0) / 101
    return float(ap)


def evaluate(names, raw, gt, items, thresholds):
    """Per-item AP (threshold-free, uses all detections above floor) and P/R/F1 at the given thresholds."""
    floor = {it["id"]: 0.0 for it in items}
    rows = {}
    for it in items:
        iid = it["id"]
        all_s, all_t, n_gt = [], [], 0
        tp_t = fp_t = 0
        for n in names:
            dets_all = to_detections(raw[n]["detections"], items, floor)
            s, t, g = match(dets_all, gt[n], iid)
            all_s += s
            all_t += t
            n_gt += g
            dets_thr = to_detections(raw[n]["detections"], items, thresholds)
            s2, t2, _ = match(dets_thr, gt[n], iid)
            tp_t += sum(t2)
            fp_t += len(t2) - sum(t2)
        p = tp_t / (tp_t + fp_t) if tp_t + fp_t else float("nan")
        r = tp_t / n_gt if n_gt else float("nan")
        f1 = 2 * p * r / (p + r) if n_gt and tp_t else 0.0
        rows[iid] = {"gt": n_gt, "ap50": ap_from(all_s, all_t, n_gt), "threshold": thresholds[iid],
                     "precision": p, "recall": r, "f1": f1, "tp": tp_t, "fp": fp_t}
    return rows


def tune(names, raw, gt, items, current, beta=1.0):
    """Pick each item's threshold on dev to maximise F-beta (ties -> higher threshold).

    beta < 1 weights precision more: a wrong tag costs a resident's trust, a missed item can still
    be added by the auditor. Items with <5 dev boxes keep their current threshold.
    """
    grid = [round(x, 2) for x in np.arange(0.08, 0.61, 0.02)]
    best = dict(current)
    b2 = beta * beta
    for it in items:
        iid = it["id"]
        n_gt = sum(sum(1 for b in gt[n]["boxes"] if b["item"] == iid) for n in names)
        if n_gt < 5:
            continue
        best_f = -1.0
        for th in grid:
            thr = dict(current)
            thr[iid] = th
            tp = fp = 0
            for n in names:
                s, t, _ = match(to_detections(raw[n]["detections"], items, thr), gt[n], iid)
                tp += sum(t)
                fp += len(t) - sum(t)
            p = tp / (tp + fp) if tp + fp else 0.0
            r = tp / n_gt
            f = (1 + b2) * p * r / (b2 * p + r) if p + r else 0.0
            if f >= best_f:
                best_f, best[iid] = f, th
    return best


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("raw")
    ap.add_argument("--tune", action="store_true")
    ap.add_argument("--beta", type=float, default=0.5, help="F-beta used for threshold tuning (default 0.5: precision-weighted)")
    ap.add_argument("--tag", default="browser", help='"browser" (bench.html JSONL) or "fp32" (run_owlv2.py)')
    args = ap.parse_args()
    items = load_items()
    raw = load_raw(pathlib.Path(args.raw))
    gt = load_gt({n: (r["width"], r["height"]) for n, r in raw.items()})
    names = sorted(raw)
    rng = random.Random(SEED)
    shuffled = names[:]
    rng.shuffle(shuffled)
    dev, test = sorted(shuffled[: len(names) // 2]), sorted(shuffled[len(names) // 2 :])

    before = {it["id"]: it["threshold"] for it in items}
    thresholds = tune(dev, raw, gt, items, before, args.beta) if args.tune else before
    report = {
        "dataset": "TACO (Trash Annotations in Context), CC BY 4.0 annotations",
        "model": {
            "browser": "onnx-community/owlv2-base-patch16-ensemble-ONNX, q4f16 on WebGPU (bench.html)",
            "fp32": "google/owlv2-base-patch16-ensemble, PyTorch fp32 on CPU (run_owlv2.py)",
        }.get(args.tag, args.tag),
        "images": {"dev": len(dev), "test": len(test)},
        "seed": SEED,
        "mapping": MAPPING,
        "test_default_thresholds": evaluate(test, raw, gt, items, before),
        "test_tuned_thresholds": evaluate(test, raw, gt, items, thresholds),
        "thresholds": thresholds,
        "seconds_per_image_cpu": float(np.median([r["seconds"] for r in raw.values()])),
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"taco_eval_{args.tag}.json").write_text(json.dumps(report, indent=1))
    if args.tune:
        doc = json.loads(ITEMS_PATH.read_text())
        for it in doc["items"]:
            it["threshold"] = thresholds[it["id"]]
        ITEMS_PATH.write_text(json.dumps(doc, indent=2) + "\n")
    print(f"{'item':18s} {'gt':>4s} {'AP50':>6s} | {'thr':>5s} {'P':>5s} {'R':>5s} {'F1':>5s}")
    for iid, r in report["test_tuned_thresholds"].items():
        print(f"{iid:18s} {r['gt']:4d} {r['ap50']:6.3f} | {r['threshold']:5.2f} {r['precision']:5.2f} {r['recall']:5.2f} {r['f1']:5.2f}")


if __name__ == "__main__":
    main()
