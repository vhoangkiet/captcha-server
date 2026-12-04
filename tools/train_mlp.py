"""Train MLP captcha từ tools/labels.json + dist/samples.

Ví dụ:
  python3 tools/train_mlp.py --epochs 110 --out tools/model.npz

Cần numpy: sudo apt install python3-numpy
"""
import argparse
import glob
import json
import os
import random

import numpy as np

from captcha_lib import (H, W, WIDE_WIDTHS, align_to, make_ref, prep,
                         slot_features, slot_features_wide)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_labeled(labels):
    out = []
    for f in glob.glob(os.path.join(ROOT, "dist", "samples", "*", "*.json")):
        name = os.path.basename(f)
        if name not in labels:
            continue
        text = labels[name]
        if len(text) != 4:  # bỏ mẫu 2 số (hiếm)
            continue
        g = prep(json.load(open(f))["bitmap"])
        if g is not None:
            out.append((text, g))
    return out


def augment(x, widths=(16, 16, 16, 38)):
    offs = [0]
    for w in widths:
        offs.append(offs[-1] + H * w)
    parts = [x[offs[i]:offs[i + 1]].reshape(H, w) for i, w in enumerate(widths)]
    out = []
    for im in parts:
        dx = random.randint(-2, 2)
        dy = random.randint(-1, 1)
        o = np.zeros_like(im)
        h, w = im.shape
        o[max(0, dy):min(h, h + dy), max(0, dx):min(w, w + dx)] = \
            im[max(0, -dy):min(h, h - dy), max(0, -dx):min(w, w - dx)]
        for _ in range(random.randint(0, 3)):
            o[random.randrange(h), random.randrange(w)] = 1 - o[random.randrange(h), random.randrange(w)]
        out.append(o.reshape(-1))
    return np.concatenate(out)


def softmax(a):
    a = a - a.max(1, keepdims=True)
    e = np.exp(a)
    return e / e.sum(1, keepdims=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--labels", default=os.path.join(ROOT, "tools", "labels.json"))
    ap.add_argument("--out", default=os.path.join(ROOT, "tools", "model.npz"))
    ap.add_argument("--epochs", type=int, default=110)
    ap.add_argument("--aug", type=int, default=6)
    ap.add_argument("--hidden1", type=int, default=512)
    ap.add_argument("--hidden2", type=int, default=256)
    ap.add_argument("--lr", type=float, default=5e-4)
    ap.add_argument("--wide", action="store_true",
                    help="dùng cửa sổ slot rộng 18/40 thay vì 16/38")
    ap.add_argument("--init", default="", help="khởi tạo từ model .npz có sẵn")
    ap.add_argument("--no-best", action="store_true",
                    help="lưu model cuối thay vì model tốt nhất trên val")
    args = ap.parse_args()

    labels = json.load(open(args.labels))
    samples = load_labeled(labels)
    if len(samples) < 20:
        raise SystemExit("quá ít mẫu: %d" % len(samples))
    print("mẫu:", len(samples))
    grids = [g for _, g in samples]
    init = np.load(args.init) if args.init else None
    if init is not None:
        ref = init["ref"]
        aligned = [align_to(g, ref) for g in grids]
    else:
        ref, aligned = make_ref(grids)
    feat = slot_features_wide if args.wide else slot_features
    widths = WIDE_WIDTHS if args.wide else (16, 16, 16, 38)
    X = np.stack([feat(g) for g in aligned])
    y = np.array([[int(t[0]), int(t[1]), int(t[2]), int(t[3])] for t, _ in samples])

    n = len(X)
    idx = np.arange(n)
    random.seed(5)
    np.random.seed(5)
    np.random.shuffle(idx)
    split = int(n * 0.85)
    tr, va = idx[:split], idx[split:]
    print("train %d val %d" % (len(tr), len(va)))

    D = X.shape[1]
    if init is not None:
        W1 = init["W1"].astype(np.float32)
        b1 = init["b1"].astype(np.float32)
        W2 = init["W2"].astype(np.float32)
        b2 = init["b2"].astype(np.float32)
        Wh = [init["Wh"][k].astype(np.float32) for k in range(4)]
        bh = [init["Bh"][k].astype(np.float32) for k in range(4)]
        H1, H2 = W1.shape[1], W2.shape[1]
        if W1.shape[0] != D:
            raise SystemExit("model init có D=%d, dữ liệu D=%d" % (W1.shape[0], D))
    else:
        H1, H2 = args.hidden1, args.hidden2
        W1 = (np.random.randn(D, H1) * np.sqrt(2 / D)).astype(np.float32)
        b1 = np.zeros(H1, np.float32)
        W2 = (np.random.randn(H1, H2) * np.sqrt(2 / H1)).astype(np.float32)
        b2 = np.zeros(H2, np.float32)
        Wh = [(np.random.randn(H2, 10) * np.sqrt(2 / H2)).astype(np.float32) for _ in range(4)]
        bh = [np.zeros(10, np.float32) for _ in range(4)]
    params = [W1, b1, W2, b2] + Wh + bh
    m = [np.zeros_like(p) for p in params]
    v = [np.zeros_like(p) for p in params]
    lr, beta1, beta2, eps, t = args.lr, 0.9, 0.999, 1e-8, 0

    def fwd(xb, train=False):
        r1 = np.maximum(xb @ W1 + b1, 0)
        mk1 = None
        if train:
            mk1 = (np.random.rand(*r1.shape) > 0.3).astype(np.float32)
            r1 = r1 * mk1 / 0.7
        r2 = np.maximum(r1 @ W2 + b2, 0)
        mk2 = None
        if train:
            mk2 = (np.random.rand(*r2.shape) > 0.3).astype(np.float32)
            r2 = r2 * mk2 / 0.7
        outs = [softmax(r2 @ Wh[k] + bh[k]) for k in range(4)]
        return r1, r2, outs, mk1, mk2

    def acc(indices):
        _, _, outs, _, _ = fwd(X[indices], False)
        yb = y[indices]
        pred = np.stack([o.argmax(1) for o in outs], 1)
        return (pred == yb).all(1).mean(), (pred == yb).mean()

    best_acc, best_ep, best_params = -1.0, 0, None
    for ep in range(args.epochs):
        random.shuffle(tr)
        for i in range(0, len(tr), 64):
            xs, ysb = [], []
            for j in tr[i:i + 64]:
                for _ in range(args.aug):
                    xs.append(augment(X[j], widths))
                    ysb.append(y[j])
            xb, yb = np.stack(xs), np.array(ysb)
            r1, r2, outs, mk1, mk2 = fwd(xb, True)
            dr = np.zeros_like(r2)
            gWh, gbh = [], []
            for k in range(4):
                d = outs[k].copy()
                d[np.arange(len(yb)), yb[:, k]] -= 1
                d /= len(yb)
                gWh.append(r2.T @ d)
                gbh.append(d.sum(0))
                dr += d @ Wh[k].T
            if mk2 is not None:
                dr = dr * mk2 / 0.7
            dh = dr * (r2 > 0)
            gW2, gb2 = r1.T @ dh, dh.sum(0)
            dr1 = dh @ W2.T
            if mk1 is not None:
                dr1 = dr1 * mk1 / 0.7
            dh1 = dr1 * (r1 > 0)
            gW1, gb1 = xb.T @ dh1, dh1.sum(0)
            grads = [gW1, gb1, gW2, gb2] + gWh + gbh
            t += 1
            for pi in range(len(params)):
                m[pi] = beta1 * m[pi] + (1 - beta1) * grads[pi]
                v[pi] = beta2 * v[pi] + (1 - beta2) * (grads[pi] ** 2)
                params[pi] -= lr * (m[pi] / (1 - beta1 ** t)) / (np.sqrt(v[pi] / (1 - beta2 ** t)) + eps)
        a, c = acc(va)
        if a > best_acc:
            best_acc, best_ep = a, ep + 1
            best_params = [p.copy() for p in params]
        if ep % 10 == 9 or ep == args.epochs - 1:
            print("ep %d val whole %.3f char %.3f (best %.3f @ %d)" %
                  (ep + 1, a, c, best_acc, best_ep), flush=True)

    if best_params is not None and not args.no_best:
        for p, bp in zip(params, best_params):
            p[...] = bp
        print("dùng model tốt nhất: ep %d val whole %.3f" % (best_ep, best_acc))

    np.savez(args.out, W1=W1, b1=b1, W2=W2, b2=b2,
             Wh=np.stack(Wh), bh=np.stack(bh), ref=ref)
    print("đã lưu", args.out)


if __name__ == "__main__":
    main()
