"""Collect eval/results into the compact summary the app shows (app/src/data/eval-summary.json).

Sources:
  results/cart_eval_browser.json   tuning cart photos (eval/cartset), two-stage model in the browser (cart_eval.py)
  results/verify_eval_cart.json    ROC AUC and cross-validated operating point on the same run (verify_eval.py)
  results/cart_eval_browser_cartset_test.json, results/verify_eval_cart_cartset_test.json
                                   the same on the held-out photos (eval/cartset_test)
  results/label_agreement_*.json   agreement between two independent labellings (label_agreement.py)
  results/verify_eval_taco.json    TACO test split AP, detector only vs. with verification (verify_eval.py)
  results/latency.json             measured seconds per photo
"""
from __future__ import annotations

import json
import math

from common import HERE, ROOT, load_items

RES = HERE / "results"
OUT = ROOT / "app" / "src" / "data" / "eval-summary.json"
CITY_NAMES = {"nyc": "New York City", "sf": "San Francisco", "seattle": "Seattle"}


def clean(v):
    return None if v is None or (isinstance(v, float) and math.isnan(v)) else round(v, 3)


def read(name):
    p = RES / name
    return json.loads(p.read_text()) if p.exists() else None


def main() -> None:
    labels = {it["id"]: it["label"] for it in load_items()}
    summary = {
        "note": "Cart numbers use the models exactly as the app runs them in the browser (4-bit weights on WebGPU), driven through bench.html.",
        "taco": None,
        "cart": None,
        "latency": read("latency.json") or [],
    }
    def cart_set(cart, vcart, agreement):
        nyc = vcart["cart"]["nyc"]
        return {
            "photos": cart["cities"]["nyc"]["photos"],
            "reviewShare": round(cart["cities"]["nyc"]["review_share"], 3),
            "aucDetector": clean(nyc["owl"]["auc"]),
            "aucTwoStage": clean(nyc["verify"]["auc"]),
            "cv": {"precision": clean(nyc["verify"]["cv"]["precision"]), "recall": clean(nyc["verify"]["cv"]["recall"])},
            "labelKappa": agreement["cities"]["nyc"]["kappa"] if agreement else None,
            "cities": [
                {
                    "city": CITY_NAMES.get(pid, pid),
                    "photos": r["photos"],
                    "contaminated": r["contaminated"],
                    "autoFlagRecall": clean(r["auto_recall"]),
                    "autoFlagPrecision": clean(r["auto_precision"]),
                    "anyFlagRecall": clean(r["any_recall"]),
                    "cleanPassed": r["clean_passed"],
                    "cleanTotal": r["clean_total"],
                    "reviewShare": clean(r["review_share"]),
                }
                for pid, r in cart["cities"].items()
            ],
        }

    cart, vcart = read("cart_eval_browser.json"), read("verify_eval_cart.json")
    test, vtest = read("cart_eval_browser_cartset_test.json"), read("verify_eval_cart_cartset_test.json")
    if cart and vcart:
        summary["cart"] = {
            "tuning": cart_set(cart, vcart, read("label_agreement_cartset.json")),
            "heldOut": cart_set(test, vtest, read("label_agreement_cartset_test.json")) if test and vtest else None,
        }
    vtaco = read("verify_eval_taco.json")
    if vtaco:
        counts = vtaco["taco"]["owl"]["boxes"]
        det, two = vtaco["taco"]["owl"]["ap50"], vtaco["taco"]["verify"]["ap50"]
        rows = [
            {"item": iid, "label": labels[iid], "gt": counts.get(iid, 0), "apDetector": det[iid], "apTwoStage": two.get(iid)}
            for iid in det
        ]
        summary["taco"] = {
            "imagesTest": vtaco["taco"]["owl"]["images"],
            "rows": sorted(rows, key=lambda r: -r["gt"]),
            "note": "Litter photos, not carts. Candidates come from the browser detector (top 20 per photo); stage 2 here is the PyTorch SigLIP 2 reference.",
        }
    OUT.write_text(json.dumps(summary, indent=1) + "\n")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
