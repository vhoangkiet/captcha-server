"""Self-training: dùng model hiện tại gán pseudo-label cho ảnh chưa nhãn,
chọn top confident rồi train lại.

Ví dụ:
  python3 tools/self_train.py --model tools/model.npz --out tools/model2.npz \
      --unlabeled 3000 --select 1500

Cần numpy.
"""
import argparse
import glob
import json
import os
import random

import numpy as np

from captcha_lib import H, W, align_to, prep, slot_features

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GW = 16


def load_real(labels):
    out = []
    for f in glob.glob(os.path.join(ROOT, "dist", "samples", "*", "*.json")):
        name = os.path.basename(f)
        if name in labels and len(labels[name]) == 4:
            g = prep(json.load(open(f))["bitmap"])
            if g is not None:
                out.append((labels[name], g))
    return out


def softmax(a):
    a = a - a.max(1, keepdims=True)
    e = np.exp(a)
    return e / e.sum(1, keepdims=True)


def predict(z, X):
    W1, b1, W2, b2, Wh, bh = z["W1"], z["b1"], z["W2"], z["b2"], z["Wh"], z["bh"]
    r1 = np.maximum(X @ W1 + b1, 0)
    r2 = np.maximum(r1 @ W2 + b2, 0)
    probs = [softmax(r2 @ Wh[k] + bh[k]) for k in range(4)]
    pred = np.stack([p.argmax(1) for p in probs], 1)
    conf = np.stack([p.max(1) for p in probs], 1).min(1)
    return pred, conf


def augment(x):
    parts = [x[0:H * GW].reshape(H, GW), x[H * GW:2 * H * GW].reshape(H, GW),
             x[2 * H * GW:3 * H * GW].reshape(H, GW), x[3 * H * GW:].reshape(H, 38)]
    out = []
    for im in parts:
        dx, dy = random.randint(-2, 2), random.randint(-1, 1)
        o = np.zeros_like(im)
        h, w = im.shape
        o[max(0, dy):min(h, h + dy), max(0, dx):min(w, w + dx)] = \
            im[max(0, -dy):min(h, h - dy), max(0, -dx):min(w, w - dx)]
        for _ in range(random.randint(0, 3)):
            o[random.randrange(h), random.randrange(w)] = 1 - o[random.randrange(h), random.randrange(w)]
        out.append(o.reshape(-1))
    return np.concatenate(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True, help="model .npz teacher")
    ap.add_argument("--out", required=True)
    ap.add_argument("--labels", default=os.path.join(ROOT, "tools", "labels.json"))
    ap.add_argument("--unlabeled", type=int, default=3000)
    ap.add_argument("--select", type=int, default=1500)
    ap.add_argument("--min-conf", type=float, default=0.0,
                    help="chỉ lấy pseudo-label có confidence >= ngưỡng này")
    ap.add_argument("--epochs", type=int, default=70)
    ap.add_argument("--aug", type=int, default=4)
    args = ap.parse_args()

    z = np.load(args.model)
    ref = z["ref"]
    labels = json.load(open(args.labels))
    real = load_real(labels)
    # Canh ảnh thật theo đúng ref của teacher để khớp phân bố với pseudo-label.
    Xr = np.stack([slot_features(align_to(g, ref)) for _, g in real])
    yr = np.array([[int(t[0]), int(t[1]), int(t[2]), int(t[3])] for t, _ in real])

    allf = [f for f in glob.glob(os.path.join(ROOT, "dist", "samples", "*", "*.json"))
            if os.path.basename(f) not in labels]
    random.seed(7)
    random.shuffle(allf)
    allf = allf[: args.unlabeled]
    print("ảnh chưa nhãn xử lý:", len(allf))
    Xp = []
    for f in allf:
        g = prep(json.load(open(f))["bitmap"])
        if g is not None:
            Xp.append(slot_features(align_to(g, ref)))
    Xp = np.stack(Xp)
    pred, conf = predict(z, Xp)
    order = np.argsort(-conf)
    order = order[conf[order] >= args.min_conf][: args.select]
    Xp, yp = Xp[order], pred[order]
    print("pseudo chọn:", len(Xp), "conf min %.3f" % (conf[order].min() if len(order) else 0.0))

    idx = np.arange(len(Xr))
    random.seed(5)
    np.random.seed(5)
    np.random.shuffle(idx)
    split = int(len(Xr) * 0.85)
    tr, va = idx[:split], idx[split:]
    Xtr = np.concatenate([Xr[tr], Xp])
    ytr = np.concatenate([yr[tr], yp])
    Xva, yva = Xr[va], yr[va]

    D, H1, H2 = Xtr.shape[1], 512, 256
    np.random.seed(11)
    W1 = (np.random.randn(D, H1) * np.sqrt(2 / D)).astype(np.float32)
    b1 = np.zeros(H1, np.float32)
    W2 = (np.random.randn(H1, H2) * np.sqrt(2 / H1)).astype(np.float32)
    b2 = np.zeros(H2, np.float32)
    Wh = [(np.random.randn(H2, 10) * np.sqrt(2 / H2)).astype(np.float32) for _ in range(4)]
    bh = [np.zeros(10, np.float32) for _ in range(4)]
    params = [W1, b1, W2, b2] + Wh + bh
    m = [np.zeros_like(p) for p in params]
    v = [np.zeros_like(p) for p in params]
    lr, beta1, beta2, eps, t = 5e-4, 0.9, 0.999, 1e-8, 0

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

    def acc(xb, yb):
        _, _, outs, _, _ = fwd(xb, False)
        pred = np.stack([o.argmax(1) for o in outs], 1)
        return (pred == yb).all(1).mean(), (pred == yb).mean()

    order_tr = np.arange(len(Xtr))
    best_acc, best_ep, best_params = -1.0, 0, None
    for ep in range(args.epochs):
        random.shuffle(order_tr)
        for i in range(0, len(order_tr), 64):
            xs, ysb = [], []
            for j in order_tr[i:i + 64]:
                for _ in range(args.aug):
                    xs.append(augment(Xtr[j]))
                    ysb.append(ytr[j])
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
        a, c = acc(Xva, yva)
        if a > best_acc:
            best_acc, best_ep = a, ep + 1
            best_params = [p.copy() for p in params]
        if ep % 10 == 9 or ep == args.epochs - 1:
            print("ep %d val whole %.3f char %.3f (best %.3f @ %d)" %
                  (ep + 1, a, c, best_acc, best_ep), flush=True)

    if best_params is not None:
        for p, bp in zip(params, best_params):
            p[...] = bp
        print("dùng model tốt nhất: ep %d val whole %.3f" % (best_ep, best_acc))

    np.savez(args.out, W1=W1, b1=b1, W2=W2, b2=b2,
             Wh=np.stack(Wh), bh=np.stack(bh), ref=ref)
    print("đã lưu", args.out)


if __name__ == "__main__":
    main()
