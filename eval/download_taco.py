"""Download TACO 640px thumbnails referenced by data/taco/annotations.json.

TACO (Trash Annotations in Context), https://github.com/pedropro/TACO.
Images are fetched from the dataset's own thumbnail host and stored under
data/taco/images/ (git-ignored).
"""
from __future__ import annotations

import concurrent.futures as cf
import json
import pathlib
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
ANN = ROOT / "data" / "taco" / "annotations.json"
OUT = ROOT / "data" / "taco" / "images"
UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/130.0 Safari/537.36"
)


def fetch(img: dict) -> str | None:
    dst = OUT / f"{img['id']:05d}.jpg"
    if dst.exists() and dst.stat().st_size > 0:
        return None
    url = img.get("flickr_640_url") or img.get("flickr_url")
    if not url:
        return f"no url for {img['id']}"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            dst.write_bytes(r.read())
    except Exception as exc:  # noqa: BLE001 - report and continue
        return f"{img['id']}: {exc}"
    return None


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    images = json.loads(ANN.read_text())["images"]
    with cf.ThreadPoolExecutor(max_workers=16) as pool:
        errors = [e for e in pool.map(fetch, images) if e]
    print(f"images={len(images)} errors={len(errors)}")
    for e in errors[:20]:
        print(e)


if __name__ == "__main__":
    main()
