"""Run OWLv2 once over a set of images with every vocabulary query and store raw detections.

Thresholds are applied later (taco_eval.py, cart_eval.py), so this expensive pass runs once.

usage: python run_owlv2.py <image_dir> <out.jsonl> [--floor 0.05]
Images are padded to a square (bottom/right) exactly like the browser worker, so
boxes come back in original pixel coordinates.
"""
from __future__ import annotations

import argparse
import json
import pathlib
import time

import torch
from PIL import Image
from transformers import Owlv2ForObjectDetection, Owlv2Processor

HERE = pathlib.Path(__file__).resolve().parent
ITEMS = json.loads((HERE.parent / "app" / "src" / "rules" / "items.json").read_text())["items"]
QUERIES = [q for item in ITEMS for q in item["queries"]]
MODEL = "google/owlv2-base-patch16-ensemble"


def pad_square(im: Image.Image) -> Image.Image:
    side = max(im.size)
    canvas = Image.new("RGB", (side, side), (128, 128, 128))
    canvas.paste(im, (0, 0))
    return canvas


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("image_dir")
    ap.add_argument("out")
    ap.add_argument("--floor", type=float, default=0.05)
    args = ap.parse_args()

    torch.set_grad_enabled(False)
    proc = Owlv2Processor.from_pretrained(MODEL)
    model = Owlv2ForObjectDetection.from_pretrained(MODEL).eval()
    text = proc(text=[QUERIES], return_tensors="pt")

    out = pathlib.Path(args.out)
    done = set()
    if out.exists():
        done = {json.loads(line)["image"] for line in out.read_text().splitlines() if line.strip()}
    paths = sorted(p for p in pathlib.Path(args.image_dir).iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png"})
    with out.open("a") as f:
        for n, path in enumerate(paths):
            if path.name in done:
                continue
            im = Image.open(path).convert("RGB")
            w, h = im.size
            t0 = time.time()
            pixels = proc(images=pad_square(im), return_tensors="pt")
            outputs = model(input_ids=text["input_ids"], attention_mask=text["attention_mask"], pixel_values=pixels["pixel_values"])
            side = max(w, h)
            res = proc.post_process_grounded_object_detection(outputs, threshold=args.floor, target_sizes=[(side, side)])[0]
            dets = []
            for score, label, box in zip(res["scores"].tolist(), res["labels"].tolist(), res["boxes"].tolist()):
                x0, y0, x1, y1 = box
                dets.append({
                    "label": QUERIES[label],
                    "score": round(score, 4),
                    "box": [max(0.0, x0), max(0.0, y0), min(float(w), x1), min(float(h), y1)],
                })
            f.write(json.dumps({"image": path.name, "width": w, "height": h, "seconds": round(time.time() - t0, 2), "detections": dets}) + "\n")
            f.flush()
            if n % 25 == 0:
                print(f"{n}/{len(paths)} {path.name} {time.time() - t0:.1f}s dets={len(dets)}", flush=True)


if __name__ == "__main__":
    main()
