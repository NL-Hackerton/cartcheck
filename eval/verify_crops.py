"""Second-stage verification: score each OWLv2 candidate box with SigLIP 2 on the cropped region.

For every image in a raw detection file (bench.html JSONL or run_owlv2.py output), the candidate
boxes the app would consider (per-item floor, cross-item NMS, top K by score) are cropped with
padding and embedded with the SigLIP 2 image tower. Each crop is compared with text prompts for
every vocabulary item plus a few "background" prompts. The resulting per-item probabilities are
stored with the box so different decision rules can be evaluated offline (verify_eval.py).

Also writes app/src/rules/siglip-text.json: the normalised text embeddings, logit scale and bias,
so the browser only needs the image tower.

usage: python verify_crops.py <raw.jsonl> <image dir> <out.jsonl> [--write-text]
"""
from __future__ import annotations

import argparse
import json
import pathlib

import torch
from PIL import Image
from transformers import AutoModel, AutoProcessor

from common import ROOT, load_items, load_raw, to_detections

MODEL = "google/siglip2-base-patch16-224"
TEMPLATE = "a photo of {}."
BACKGROUND = ["a photo of the inside of a trash bin.", "a photo of a pile of mixed garbage.", "a photo of the ground.", "a photo of a wall."]
FLOOR = 0.10
TOP_K = 40
PAD = 0.15
TEXT_OUT = ROOT / "app" / "src" / "rules" / "siglip-text.json"


def as_tensor(out) -> torch.Tensor:
    """transformers 5 returns a model output from get_*_features; older versions a tensor."""
    return out.pooler_output if hasattr(out, "pooler_output") else out


def crop(im: Image.Image, box, pad=PAD) -> Image.Image:
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    side = max(w, h) * (1 + 2 * pad)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    left, top = max(0, cx - side / 2), max(0, cy - side / 2)
    right, bottom = min(im.width, cx + side / 2), min(im.height, cy + side / 2)
    return im.crop((int(left), int(top), int(right), int(bottom)))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("raw")
    ap.add_argument("images")
    ap.add_argument("out")
    ap.add_argument("--write-text", action="store_true")
    ap.add_argument("--top-k", type=int, default=TOP_K)
    ap.add_argument("--taco-test-only", action="store_true", help="only the TACO test split used by taco_eval.py")
    args = ap.parse_args()

    torch.set_grad_enabled(False)
    model = AutoModel.from_pretrained(MODEL).eval()
    proc = AutoProcessor.from_pretrained(MODEL)
    items = load_items()

    prompts, owners = [], []
    for it in items:
        for q in it["queries"]:
            prompts.append(TEMPLATE.format(q))
            owners.append(it["id"])
    for b in BACKGROUND:
        prompts.append(b)
        owners.append("background")
    tin = proc(text=prompts, padding="max_length", max_length=64, return_tensors="pt")
    temb = as_tensor(model.get_text_features(**tin))
    temb = temb / temb.norm(dim=-1, keepdim=True)
    scale, bias = model.logit_scale.exp().item(), model.logit_bias.item()
    if args.write_text:
        TEXT_OUT.write_text(json.dumps({
            "model": MODEL, "template": TEMPLATE, "logit_scale": scale, "logit_bias": bias,
            "prompts": prompts, "owners": owners,
            "embeddings": [[round(v, 5) for v in row] for row in temb.tolist()],
        }) + "\n")

    floor = {it["id"]: FLOOR for it in items}
    raw = load_raw(pathlib.Path(args.raw))
    if args.taco_test_only:
        import random

        from taco_eval import SEED

        names = sorted(raw)
        random.Random(SEED).shuffle(names)
        keep = set(names[len(names) // 2 :])
        raw = {k: v for k, v in raw.items() if k in keep}
    out = pathlib.Path(args.out)
    done = set()
    if out.exists():
        done = {json.loads(l)["image"] for l in out.read_text().splitlines() if l.strip()}
    with out.open("a") as f:
        for n, (name, rec) in enumerate(sorted(raw.items())):
            if name in done:
                continue
            dets = to_detections(rec["detections"], items, floor)[: args.top_k]
            im = Image.open(pathlib.Path(args.images) / name).convert("RGB")
            if im.size != (rec["width"], rec["height"]):
                im = im.resize((rec["width"], rec["height"]))
            # The whole photo is scored too (field "image_logits"), as a cart-level signal.
            crops = [im] + [crop(im, d["box"]) for d in dets]
            pin = proc(images=crops, return_tensors="pt")
            iemb = as_tensor(model.get_image_features(**pin))
            iemb = iemb / iemb.norm(dim=-1, keepdim=True)
            logits = (iemb @ temb.T * scale + bias).tolist()
            image_logits = [round(v, 3) for v in logits[0]]
            rows = [
                {"item": d["item"], "score": d["score"], "box": d["box"], "logits": [round(v, 3) for v in lg]}
                for d, lg in zip(dets, logits[1:])
            ]
            f.write(json.dumps({"image": name, "width": rec["width"], "height": rec["height"], "image_logits": image_logits, "detections": rows}) + "\n")
            f.flush()
            if n % 100 == 0:
                print(n, name, len(rows), flush=True)


if __name__ == "__main__":
    main()
