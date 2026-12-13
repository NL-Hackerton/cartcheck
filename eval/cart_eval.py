"""Image-level evaluation on openly licensed photos of real recycling containers (eval/cartset).

Input: the JSONL written by bench.html (two-stage app model in the browser) or by verify_crops.py
(PyTorch reference). Each candidate box carries the verifier's prompt logits; the decision mirrors
decide() in app/src/detector/client.ts and judge() in app/src/rules/engine.ts:

  * a candidate is shown when the verifier's probability for its proposed item >= verification.minProbability,
  * a not-accepted item counts automatically when the probability >= verification.autoProbability;
    below that it waits for the auditor's confirmation (review queue).

Reported per city: photos with a not-accepted item ("contaminated"), share caught automatically,
precision of automatic flags, share caught including the review queue, clean photos passed with no
automatic flag, share of photos that need a confirmation; per item: presence precision/recall.

usage: python cart_eval.py <bench.jsonl> <tag> [photo set dir under eval/, default cartset]
"""
from __future__ import annotations

import json
import pathlib
import sys

from common import HERE, load_items, load_packs
from verify_eval import item_probs, load

OUT = HERE / "results"
MODELS = {
    "browser": "OWLv2 (onnx-community, 4-bit) + SigLIP 2 base image tower (4-bit weights, fp32 activations) on WebGPU, via bench.html",
    "pytorch": "OWLv2 proposals from the browser + SigLIP 2 base fp32 (PyTorch) verification, via verify_crops.py",
}


def decide(record: dict, vcfg: dict) -> list[dict]:
    out = []
    for d in record["detections"]:
        p = item_probs(d["logits"])[d["item"]]
        if p >= vcfg["minProbability"]:
            out.append({"item": d["item"], "probability": p, "box": d["box"]})
    return out


def main() -> None:
    data = load(sys.argv[1])
    tag = sys.argv[2] if len(sys.argv) > 2 else "browser"
    photo_set = sys.argv[3] if len(sys.argv) > 3 else "cartset"
    labels = json.loads((HERE / photo_set / "labels.json").read_text())["images"]
    items = load_items()
    vcfg = json.loads((HERE.parent / "app" / "src" / "rules" / "items.json").read_text())["verification"]

    preds = {}
    for name in labels:
        dets = decide(data[f"{name}.jpg"], vcfg)
        preds[name] = {
            "any": sorted({d["item"] for d in dets}),
            "auto": sorted({d["item"] for d in dets if d["probability"] >= vcfg["autoProbability"]}),
            "detections": [{"item": d["item"], "probability": round(d["probability"], 3), "box": [round(v, 1) for v in d["box"]]} for d in dets],
        }

    presence = {}
    for it in items:
        iid = it["id"]
        tp = sum(1 for n, t in labels.items() if iid in t and iid in preds[n]["any"])
        fp = sum(1 for n, t in labels.items() if iid not in t and iid in preds[n]["any"])
        fn = sum(1 for n, t in labels.items() if iid in t and iid not in preds[n]["any"])
        if tp + fp + fn:
            presence[iid] = {"positives": tp + fn, "precision": tp / (tp + fp) if tp + fp else None,
                             "recall": tp / (tp + fn) if tp + fn else None, "tp": tp, "fp": fp, "fn": fn}

    cities = {}
    for pid, pack in load_packs().items():
        rejects = {iid for iid, r in pack["rules"].items() if r["verdict"] == "reject"}
        auto = {"tp": 0, "fp": 0, "fn": 0, "tn": 0}
        any_tp = review = 0
        misses, false_alarms = [], []
        for n, truth in labels.items():
            actual = bool(rejects & set(truth))
            pred_auto = bool(rejects & set(preds[n]["auto"]))
            pred_any = bool(rejects & set(preds[n]["any"]))
            key = ("tp" if pred_auto else "fn") if actual else ("fp" if pred_auto else "tn")
            auto[key] += 1
            any_tp += int(actual and pred_any)
            review += int(bool(rejects & (set(preds[n]["any"]) - set(preds[n]["auto"]))))
            if actual and not pred_any:
                misses.append({"image": n, "labelled": sorted(rejects & set(truth)), "detected": preds[n]["any"]})
            if key == "fp":
                false_alarms.append({"image": n, "flagged": sorted(rejects & set(preds[n]["auto"])), "labelled": truth})
        contaminated = auto["tp"] + auto["fn"]
        cities[pid] = {
            "photos": len(labels),
            "contaminated": contaminated,
            "auto_confusion": auto,
            "auto_recall": auto["tp"] / contaminated if contaminated else None,
            "auto_precision": auto["tp"] / (auto["tp"] + auto["fp"]) if auto["tp"] + auto["fp"] else None,
            "any_recall": any_tp / contaminated if contaminated else None,
            "clean_passed": auto["tn"],
            "clean_total": auto["tn"] + auto["fp"],
            "review_share": review / len(labels),
            "misses": misses,
            "false_alarms": false_alarms,
        }

    secs = sorted(r.get("seconds", 0) for r in data.values())
    report = {
        "dataset": f"{len(labels)} openly licensed photos (eval/{photo_set}/attribution.json), image-level labels",
        "model": MODELS.get(tag, tag),
        "verification": vcfg,
        "presence": presence,
        "cities": cities,
        "predictions": preds,
        "seconds_per_image_median": secs[len(secs) // 2],
    }
    OUT.mkdir(parents=True, exist_ok=True)
    suffix = "" if photo_set == "cartset" else f"_{photo_set}"
    (OUT / f"cart_eval_{tag}{suffix}.json").write_text(json.dumps(report, indent=1))
    for pid, c in cities.items():
        print(
            f"{pid:8s} contaminated={c['contaminated']} auto R={c['auto_recall']:.2f} P={c['auto_precision']} "
            f"any R={c['any_recall']:.2f} clean passed {c['clean_passed']}/{c['clean_total']} review {c['review_share']:.2f}"
        )
    for iid, r in presence.items():
        print(f"  {iid:18s} pos={r['positives']:2d} P={r['precision']} R={r['recall']}")


if __name__ == "__main__":
    main()
