"""Shared helpers for the evaluation scripts. Mirrors app/src/detector/postprocess.ts."""
from __future__ import annotations

import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
ITEMS_PATH = ROOT / "app" / "src" / "rules" / "items.json"
PACK_DIR = ROOT / "app" / "src" / "rules" / "packs"


def load_items() -> list[dict]:
    return json.loads(ITEMS_PATH.read_text())["items"]


def load_packs() -> dict[str, dict]:
    return {p.stem: json.loads(p.read_text()) for p in sorted(PACK_DIR.glob("*.json"))}


def load_raw(path: pathlib.Path) -> dict[str, dict]:
    return {r["image"]: r for r in (json.loads(l) for l in path.read_text().splitlines() if l.strip())}


def iou(a, b) -> float:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return 0.0 if union <= 0 else inter / union


def to_detections(raw: list[dict], items: list[dict], thresholds: dict[str, float], nms_iou: float = 0.5) -> list[dict]:
    """Same steps as toDetections() in the app: query -> item, per-item threshold, cross-item NMS."""
    q2i = {q: it["id"] for it in items for q in it["queries"]}
    cands = sorted(
        (
            {"item": q2i[d["label"]], "score": d["score"], "box": d["box"]}
            for d in raw
            if d["label"] in q2i and d["score"] >= thresholds[q2i[d["label"]]]
        ),
        key=lambda d: -d["score"],
    )
    kept: list[dict] = []
    for c in cands:
        if any(iou(k["box"], c["box"]) >= nms_iou for k in kept):
            continue
        kept.append(c)
    return kept
