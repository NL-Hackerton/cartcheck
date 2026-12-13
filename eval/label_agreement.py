"""Agreement between two independent image-level labellings of a photo set.

Reports, per city rule pack, Cohen's kappa and raw agreement on the cart-level question
"does this photo contain an item the city does not accept?", plus per-item agreement.

usage: python label_agreement.py <photo set dir under eval/> <labels A json> <labels B json>
"""
from __future__ import annotations

import json
import sys

from common import HERE, load_items, load_packs


def kappa(a: list[bool], b: list[bool]) -> float | None:
    n = len(a)
    po = sum(x == y for x, y in zip(a, b)) / n
    pa, pb = sum(a) / n, sum(b) / n
    pe = pa * pb + (1 - pa) * (1 - pb)
    return None if pe == 1 else (po - pe) / (1 - pe)


def main() -> None:
    photo_set, fa, fb = sys.argv[1], sys.argv[2], sys.argv[3]
    la = json.loads((HERE / fa).read_text())["images"]
    lb = json.loads((HERE / fb).read_text())["images"]
    names = sorted(set(la) & set(lb))
    report = {"photos": len(names), "labels_a": fa, "labels_b": fb, "cities": {}, "items": {}}
    for pid, pack in load_packs().items():
        rejects = {iid for iid, r in pack["rules"].items() if r["verdict"] == "reject"}
        a = [bool(rejects & set(la[n])) for n in names]
        b = [bool(rejects & set(lb[n])) for n in names]
        report["cities"][pid] = {
            "agreement": round(sum(x == y for x, y in zip(a, b)) / len(names), 3),
            "kappa": None if kappa(a, b) is None else round(kappa(a, b), 3),
            "contaminated_a": sum(a),
            "contaminated_b": sum(b),
            "disagreements": [n for n, x, y in zip(names, a, b) if x != y],
        }
    for it in load_items():
        iid = it["id"]
        a = [iid in la[n] for n in names]
        b = [iid in lb[n] for n in names]
        if any(a) or any(b):
            report["items"][iid] = {"a": sum(a), "b": sum(b), "both": sum(x and y for x, y in zip(a, b)),
                                    "kappa": None if kappa(a, b) is None else round(kappa(a, b), 3)}
    out = HERE / "results" / f"label_agreement_{photo_set}.json"
    out.write_text(json.dumps(report, indent=1))
    for pid, c in report["cities"].items():
        print(f"{pid:8s} agreement {c['agreement']:.2f} kappa {c['kappa']} contaminated A={c['contaminated_a']} B={c['contaminated_b']}")


if __name__ == "__main__":
    main()
