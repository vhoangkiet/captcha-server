"""Sinh captcha giả từ glyph của các ảnh đã gán nhãn.

Ý tưởng:
- Canh ảnh thật về cùng hệ trục.
- Cắt 3 ô số (20x16) + 1 ô từ (20x38).
- Gom glyph theo lớp (0-9 cho số, 0-9 cho từ).
- Ghép ngẫu nhiên 3 số + 1 từ thành captcha mới, thêm nhiễu nhẹ.

Ví dụ:
  python3 tools/make_synth.py --count 20000 --out tools/synth20k.npz
"""
import argparse
import glob
import json
import os
import random

import numpy as np

from captcha_lib import H, W, align_to, make_ref, prep

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIGIT_X = [8 + i * 14 for i in range(3)]
DIGIT_W = 16
WORD_X = 52
WORD_W = 38


def load_pools(labels):
    """Trả về ref và pools[('d'|'w', class)] = list glyph."""
    grids, texts = [], []
    for f in glob.glob(os.path.join(ROOT, "dist", "samples", "*", "*.json")):
        name = os.path.basename(f)
        text = labels.get(name, "")
        if len(text) != 4:
            continue
        g = prep(json.load(open(f))["bitmap"])
        if g is None:
            continue
        grids.append(g)
        texts.append(text)
    if not grids:
        raise SystemExit("không có ảnh có nhãn")
    print("ảnh thật dùng làm glyph:", len(grids))
    ref, aligned = make_ref(grids)

    pools = {}
    for g, text in zip(aligned, texts):
        for i in range(3):
            c = int(text[i])
            pools.setdefault(("d", c), []).append(
                g[0:H, DIGIT_X[i]:DIGIT_X[i] + DIGIT_W].copy())
        c = int(text[3])
        pools.setdefault(("w", c), []).append(
            g[0:H, WORD_X:WORD_X + WORD_W].copy())
    for key in sorted(pools):
        print("  %s%d: %d glyph" % (key[0], key[1], len(pools[key])))
    return ref, pools


def augment_glyph(g, rng):
    """Dịch nhẹ + lật vài pixel để đa dạng."""
    h, w = g.shape
    dx, dy = rng.randint(-1, 1), rng.randint(-1, 1)
    out = np.zeros_like(g)
    out[max(0, dy):min(h, h + dy), max(0, dx):min(w, w + dx)] = \
        g[max(0, -dy):min(h, h - dy), max(0, -dx):min(w, w - dx)]
    # lật một vài pixel (nhiễu)
    n = rng.randint(0, max(1, int(g.sum() * 0.02)))
    for _ in range(n):
        y, x = rng.randrange(h), rng.randrange(w)
        out[y, x] = 1 - out[y, x]
    return out


def paste(grid, glyph, x, y):
    h, w = glyph.shape
    y0, y1 = max(0, y), min(H, y + h)
    x0, x1 = max(0, x), min(W, x + w)
    if y0 >= y1 or x0 >= x1:
        return
    grid[y0:y1, x0:x1] |= glyph[y0 - y:y1 - y, x0 - x:x1 - x]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=20000)
    ap.add_argument("--out", default=os.path.join(ROOT, "tools", "synth20k.npz"))
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--labels", default=os.path.join(ROOT, "tools", "labels.json"))
    args = ap.parse_args()

    labels = json.load(open(args.labels))
    ref, pools = load_pools(labels)
    rng = random.Random(args.seed)
    np.random.seed(args.seed)

    X = np.zeros((args.count, H, W), np.uint8)
    y = np.zeros((args.count, 4), np.uint8)
    for n in range(args.count):
        grid = np.zeros((H, W), np.uint8)
        text = []
        for i in range(3):
            c = rng.randrange(10)
            glyphs = pools.get(("d", c))
            if not glyphs:
                c = rng.choice([k[1] for k in pools if k[0] == "d"])
                glyphs = pools[("d", c)]
            glyph = augment_glyph(rng.choice(glyphs), rng)
            paste(grid, glyph, DIGIT_X[i] + rng.randint(-1, 1), rng.randint(-1, 1))
            text.append(c)
        c = rng.randrange(10)
        glyphs = pools.get(("w", c))
        if not glyphs:
            c = rng.choice([k[1] for k in pools if k[0] == "w"])
            glyphs = pools[("w", c)]
        glyph = augment_glyph(rng.choice(glyphs), rng)
        paste(grid, glyph, WORD_X + rng.randint(-1, 1), rng.randint(-1, 1))
        text.append(c)

        # nhiễu lấm tấm
        noise = np.random.rand(H, W) < 0.004
        grid[noise] = 1
        X[n] = grid
        y[n] = text
        if (n + 1) % 5000 == 0:
            print("  đã sinh %d/%d" % (n + 1, args.count), flush=True)

    np.savez_compressed(args.out, X=X, y=y, ref=ref)
    print("đã ghi %s (%d mẫu, %.1f MB)" %
          (args.out, args.count, os.path.getsize(args.out) / 1e6))


if __name__ == "__main__":
    main()
