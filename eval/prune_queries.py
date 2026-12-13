"""Choose each item's text queries on the TACO dev split (greedy backward elimination on AP50).

OWLv2 assigns every candidate box to its best-scoring query, so dropping a query removes
the boxes it won; the remaining queries' boxes are unchanged. This approximates re-running
the model without that query (boxes the dropped query won could have gone to another
query of the same item) and is cheap enough to search on cached detections.

Only items with at least MIN_GT dev boxes are pruned; others keep their queries.
Writes the selected queries to app/src/rules/items.json and a report to results/.

usage: python prune_queries.py results/browser_taco_webgpu_q4f16.jsonl
"""
from __future__ import annotations

import json
import pathlib
import random
import sys

from common import ITEMS_PATH, load_items, load_raw, to_detections
from taco_eval import OUT, SEED, ap_from, load_gt, match

MIN_GT = 15


def dev_ap(names, raw, gt, items, iid, queries):
    sub = [dict(it, queries=queries) if it["id"] == iid else it for it in items]
    own = {q for it in items if it["id"] == iid for q in it["queries"]}
    dropped = own - set(queries)
    floor = {it["id"]: 0.0 for it in items}
    s_all, t_all, n_all = [], [], 0
    for n in names:
        dets = [d for d in raw[n]["detections"] if d["label"] not in dropped]
        s, t, g = match(to_detections(dets, sub, floor), gt[n], iid)
        s_all += s
        t_all += t
        n_all += g
    return ap_from(s_all, t_all, n_all), n_all


def main() -> None:
    raw = load_raw(pathlib.Path(sys.argv[1]))
    items = load_items()
    gt = load_gt({n: (r["width"], r["height"]) for n, r in raw.items()})
    names = sorted(raw)
    rng = random.Random(SEED)
    shuffled = names[:]
    rng.shuffle(shuffled)
    dev = sorted(shuffled[: len(names) // 2])

    report = {}
    for it in items:
        iid = it["id"]
        queries = list(it["queries"])
        base, n_gt = dev_ap(dev, raw, gt, items, iid, queries)
        history = [{"queries": queries[:], "ap50": base}]
        if n_gt >= MIN_GT and len(queries) > 1:
            improved = True
            while improved and len(queries) > 1:
                improved = False
                best_q, best_ap = None, base
                for q in queries:
                    ap, _ = dev_ap(dev, raw, gt, items, iid, [x for x in queries if x != q])
                    if ap > best_ap + 0.005:
                        best_q, best_ap = q, ap
                if best_q:
                    queries.remove(best_q)
                    base = best_ap
                    history.append({"dropped": best_q, "queries": queries[:], "ap50": base})
                    improved = True
        it["queries"] = queries
        report[iid] = {"dev_gt": n_gt, "history": history}
        print(f"{iid:18s} dev_gt={n_gt:4d} AP {history[0]['ap50']:.3f} -> {base:.3f}  queries={queries}")

    doc = json.loads(ITEMS_PATH.read_text())
    by_id = {it["id"]: it for it in items}
    for it in doc["items"]:
        it["queries"] = by_id[it["id"]]["queries"]
    ITEMS_PATH.write_text(json.dumps(doc, indent=2) + "\n")
    (OUT / "prune_queries.json").write_text(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
