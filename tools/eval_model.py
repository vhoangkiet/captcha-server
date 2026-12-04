"""Đánh giá model .npz trên tập fixture (bitmap + đáp án).

Ví dụ:
  python3 tools/eval_model.py --model tools/model.npz \
      --fixtures internal/mlp/testdata/holdout.json
"""
import argparse
import json
import os

import numpy as np

from captcha_lib import align_to, slot_features, slot_features_wide, prep

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def softmax(a):
    a = a - a.max(1, keepdims=True)
    e = np.exp(a)
    return e / e.sum(1, keepdims=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--fixtures", default=os.path.join(ROOT, "internal", "mlp", "testdata", "holdout.json"))
    ap.add_argument("--threshold", type=float, default=0.95)
    ap.add_argument("--wide", action="store_true")
    args = ap.parse_args()

    z = np.load(args.model)
    ref = z["ref"]
    W1, b1, W2, b2, Wh, bh = z["W1"], z["b1"], z["W2"], z["b2"], z["Wh"], z["bh"]
    items = json.load(open(args.fixtures))

    X, y = [], []
    for it in items:
        g = prep(it["bitmap"])
        if g is None:
            continue
        feat = slot_features_wide if args.wide else slot_features
        X.append(feat(align_to(g, ref)))
        y.append([int(c) for c in it["expect"]])
    X = np.stack(X)
    y = np.array(y)
    r1 = np.maximum(X @ W1 + b1, 0)
    r2 = np.maximum(r1 @ W2 + b2, 0)
    probs = [softmax(r2 @ Wh[k] + bh[k]) for k in range(4)]
    pred = np.stack([p.argmax(1) for p in probs], 1)
    conf = np.stack([p.max(1) for p in probs], 1).min(1)
    ok = (pred == y).all(1)
    print("raw: %.3f (%d/%d)" % (ok.mean(), ok.sum(), len(ok)))
    m = conf >= args.threshold
    if m.sum():
        print("th %.2f: cover %.3f (%d) | precision %.3f (%d/%d)" %
              (args.threshold, m.mean(), m.sum(), ok[m].mean(), ok[m].sum(), m.sum()))


if __name__ == "__main__":
    main()
