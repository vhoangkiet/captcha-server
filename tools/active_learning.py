"""Active learning: chọn các captcha model "không chắc" để gán nhãn.

Ví dụ:
  python3 tools/active_learning.py --model mlp_model.bin --select 200 --start 31

- Quét ảnh chưa nhãn, tính confidence.
- Chọn N ảnh confidence thấp nhất (khó nhất).
- Tạo contact sheet + mapping trong tools/sheets/.
"""
import argparse
import glob
import json
import math
import os
import random
import struct

import numpy as np
from PIL import Image, ImageDraw

from captcha_lib import H, W, align_to, prep, slot_features

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_model(path):
    if path.endswith(".npz"):
        z = np.load(path)
        return dict(W1=z["W1"], b1=z["b1"], W2=z["W2"], b2=z["b2"],
                    Wh=z["Wh"], bh=z["bh"], ref=z["ref"])
    data = open(path, "rb").read()
    if data[:4] != b"MLP1":
        raise SystemExit("model không hợp lệ: " + path)
    D, H1, H2 = struct.unpack("<iii", data[4:16])
    off = 16

    def rd(n):
        nonlocal off
        arr = np.frombuffer(data, dtype="<f4", count=n, offset=off).copy()
        off += n * 4
        return arr

    W1 = rd(D * H1).reshape(D, H1)
    b1 = rd(H1)
    W2 = rd(H1 * H2).reshape(H1, H2)
    b2 = rd(H2)
    Wh = rd(4 * H2 * 10).reshape(4, H2, 10)
    bh = rd(40).reshape(4, 10)
    ref = np.frombuffer(data, dtype=np.uint8, count=H * W, offset=off).reshape(H, W)
    return dict(W1=W1, b1=b1, W2=W2, b2=b2, Wh=Wh, bh=bh, ref=ref)


def softmax(a):
    a = a - a.max(1, keepdims=True)
    e = np.exp(a)
    return e / e.sum(1, keepdims=True)


def predict(m, X):
    r1 = np.maximum(X @ m["W1"] + m["b1"], 0)
    r2 = np.maximum(r1 @ m["W2"] + m["b2"], 0)
    probs = [softmax(r2 @ m["Wh"][k] + m["bh"][k]) for k in range(4)]
    pred = np.stack([p.argmax(1) for p in probs], 1)
    conf = np.stack([p.max(1) for p in probs], 1).min(1)
    return pred, conf


def render(files, out_dir, start):
    S, pad, lab = 7, 8, 14
    for idx in range(0, len(files), 20):
        sheet = start + idx // 20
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
            cx, cy = (i % cols) * cw, (i // cols) * ch
            dr.text((cx + pad, cy + 2), str(i + 1), fill=(180, 0, 0))
            out.paste(im, (cx + pad, cy + lab))
        out.save(os.path.join(out_dir, "sheet_%d.png" % sheet))
        mapping = {str(i + 1): os.path.basename(f) for i, f in enumerate(batch)}
        json.dump(mapping, open(os.path.join(out_dir, "sheet_%d.json" % sheet), "w"),
                  indent=2, ensure_ascii=False)
        print("sheet_%d: %d ảnh" % (sheet, len(batch)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default=os.path.join(ROOT, "mlp_model.bin"))
    ap.add_argument("--labels", default=os.path.join(ROOT, "tools", "labels.json"))
    ap.add_argument("--select", type=int, default=200)
    ap.add_argument("--limit", type=int, default=1200, help="số ảnh quét tối đa")
    ap.add_argument("--start", type=int, default=31)
    ap.add_argument("--out", default=os.path.join(ROOT, "tools", "sheets"))
    ap.add_argument("--seed", type=int, default=9)
    args = ap.parse_args()

    m = load_model(args.model)
    labels = json.load(open(args.labels))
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
    files = files[: args.limit]
    print("quét %d ảnh..." % len(files))

    X, names = [], []
    for f in files:
        g = prep(json.load(open(f))["bitmap"])
        if g is None:
            continue
        X.append(slot_features(align_to(g, m["ref"])))
        names.append(f)
    if not X:
        raise SystemExit("không có ảnh hợp lệ")
    pred, conf = predict(m, np.stack(X))
    order = np.argsort(conf)
    chosen = order[: args.select]
    os.makedirs(args.out, exist_ok=True)
    render([names[i] for i in chosen], args.out, args.start)

    meta = {os.path.basename(names[i]): float(conf[i]) for i in chosen}
    json.dump(meta, open(os.path.join(ROOT, "tools", "active_selection.json"), "w"),
              indent=2, ensure_ascii=False)
    print("đã chọn %d ảnh khó nhất (conf thấp)." % len(chosen))
    print("conf thấp nhất: %.3f | cao nhất trong nhóm chọn: %.3f" %
          (conf[chosen[0]], conf[chosen[-1]]))


if __name__ == "__main__":
    main()
