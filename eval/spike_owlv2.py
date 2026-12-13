"""Quick check: OWLv2 zero-shot detection on a few TACO images."""
from __future__ import annotations

import json
import pathlib
import sys
import time

import torch
from PIL import Image
from transformers import Owlv2ForObjectDetection, Owlv2Processor

ROOT = pathlib.Path(__file__).resolve().parent.parent
ANN = json.loads((ROOT / "data/taco/annotations.json").read_text())
IMG_DIR = ROOT / "data/taco/images"
PROMPTS = [
    "a plastic bag", "plastic film wrapper", "a styrofoam piece", "food waste",
    "a plastic bottle", "a drink can", "a glass bottle", "a paper cup",
    "a cardboard box", "a cigarette butt",
]

dev = "mps" if torch.backends.mps.is_available() else "cpu"
name = "google/owlv2-base-patch16-ensemble"
proc = Owlv2Processor.from_pretrained(name)
model = Owlv2ForObjectDetection.from_pretrained(name).to(dev).eval()
cats = {c["id"]: c["name"] for c in ANN["categories"]}
by_img: dict[int, list[str]] = {}
for a in ANN["annotations"]:
    by_img.setdefault(a["image_id"], []).append(cats[a["category_id"]])

n = int(sys.argv[1]) if len(sys.argv) > 1 else 8
for img in ANN["images"][:: max(1, len(ANN["images"]) // n)][:n]:
    p = IMG_DIR / f"{img['id']:05d}.jpg"
    if not p.exists():
        continue
    im = Image.open(p).convert("RGB")
    t = time.time()
    inputs = proc(text=[PROMPTS], images=im, return_tensors="pt").to(dev)
    with torch.no_grad():
        out = model(**inputs)
    size = max(im.size)
    res = proc.post_process_grounded_object_detection(
        out, threshold=0.2, target_sizes=torch.tensor([[size, size]]).to(dev)
    )[0]
    dets = [
        f"{PROMPTS[int(l)]}:{float(s):.2f}"
        for s, l in zip(res["scores"].cpu(), res["labels"].cpu())
    ]
    print(f"{img['id']} {time.time()-t:.2f}s gt={by_img.get(img['id'])} pred={dets}")
