"""Tạo contact sheet để gán nhãn captcha.

Ví dụ:
  python3 tools/make_sheets.py --count 400 --start 11
"""
import argparse
import glob
import json
import math
import os
import random

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 100, 20


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=400)
    ap.add_argument("--start", type=int, default=1, help="số thứ tự sheet bắt đầu")
    ap.add_argument("--seed", type=int, default=123)
    ap.add_argument("--out", default=os.path.join(ROOT, "tools", "sheets"))
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    labels = json.load(open(os.path.join(ROOT, "tools", "labels.json")))
    reserved = set()
    for f in glob.glob(os.path.join(args.out, "sheet_*.json")):
        if f.endswith("_labels.json"):
            continue
        try:
            reserved.update(json.load(open(f)).values())
        except Exception:
            pass

    files = [f for f in glob.glob(os.path.join(ROOT, "dist", "samples", "*", "*.json"))
             if os.path.basename(f) not in labels
             and os.path.basename(f) not in reserved]
    random.seed(args.seed)
    random.shuffle(files)
    files = files[: args.count]
    files.sort(key=os.path.getmtime)

    S, pad, lab = 7, 8, 14
    for idx in range(0, len(files), 20):
        sheet = args.start + idx // 20
        batch = files[idx: idx + 20]
        cells = []
        for f in batch:
            b = json.load(open(f))["bitmap"]
            im = Image.new("RGB", (W * S, H * S), (255, 255, 255))
            px = im.load()
            for y in range(H):
                for x in range(W):
                    if b[y * W + x] == "0":
                        for a in range(S):
                            for c in range(S):
                                px[x * S + c, y * S + a] = (0, 0, 0)
            cells.append(im)
        cols = 2
        cw = max(im.width for im in cells) + 2 * pad
        ch = max(im.height for im in cells) + lab + pad
        rows = math.ceil(len(cells) / cols)
        out = Image.new("RGB", (cw * cols, ch * rows), (240, 240, 240))
        dr = ImageDraw.Draw(out)
        for i, im in enumerate(cells):
            cx = (i % cols) * cw
            cy = (i // cols) * ch
            dr.text((cx + pad, cy + 2), str(i + 1), fill=(180, 0, 0))
            out.paste(im, (cx + pad, cy + lab))
        out.save(os.path.join(args.out, "sheet_%d.png" % sheet))
        mapping = {str(i + 1): os.path.basename(f) for i, f in enumerate(batch)}
        json.dump(mapping, open(os.path.join(args.out, "sheet_%d.json" % sheet), "w"),
                  indent=2, ensure_ascii=False)
        print("sheet_%d: %d ảnh" % (sheet, len(batch)))


if __name__ == "__main__":
    main()
