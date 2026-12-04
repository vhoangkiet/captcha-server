"""Train CNN 4 đầu ra (3 số + 1 từ) trên slot đã canh.

Dữ liệu:
- Ảnh thật: tools/labels_noholdout.json + dist/samples (mặc định)
- Ảnh giả: tools/synth20k.npz (tạo bằng tools/make_synth.py)

Ví dụ:
  python3 tools/train_cnn.py --synth tools/synth20k.npz --epochs 30 \
      --out tools/cnn_model.pt

Đánh giá:
  python3 tools/eval_cnn.py --model tools/cnn_model.pt \
      --fixtures internal/mlp/testdata/new40.json
"""
import argparse
import glob
import json
import os
import random

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

from captcha_lib import H, W, align_to, make_ref, prep

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIGIT_X = [8 + i * 14 for i in range(3)]
DIGIT_W = 16
WORD_X = 52
WORD_W = 38


def slots_from_grid(g):
    d = np.stack([g[0:H, x:x + DIGIT_W] for x in DIGIT_X]).astype(np.float32)
    w = g[0:H, WORD_X:WORD_X + WORD_W].astype(np.float32)
    return d, w


def load_real(labels_path):
    labels = json.load(open(labels_path))
    idx = {os.path.basename(p): p for p in
           glob.glob(os.path.join(ROOT, "dist", "samples", "*", "*.json"))}
    grids, texts = [], []
    for name, text in labels.items():
        if len(text) != 4 or name not in idx:
            continue
        g = prep(json.load(open(idx[name]))["bitmap"])
        if g is not None:
            grids.append(g)
            texts.append(text)
    ref, aligned = make_ref(grids)
    XD, XW, Y = [], [], []
    for g, text in zip(aligned, texts):
        d, w = slots_from_grid(g)
        XD.append(d)
        XW.append(w)
        Y.append([int(c) for c in text])
    return ref, np.stack(XD), np.stack(XW), np.array(Y, np.int64)


def load_synth(path):
    z = np.load(path)
    X, y = z["X"], z["y"]
    XD, XW = [], []
    for g in X:
        d, w = slots_from_grid(g)
        XD.append(d)
        XW.append(w)
    return np.stack(XD), np.stack(XW), y.astype(np.int64)


class Trunk(nn.Module):
    def __init__(self, ch=32):
        super().__init__()
        self.net = nn.Sequential(
            nn.Conv2d(1, ch, 3, padding=1), nn.BatchNorm2d(ch), nn.ReLU(),
            nn.Conv2d(ch, ch, 3, padding=1), nn.BatchNorm2d(ch), nn.ReLU(),
            nn.MaxPool2d(2),
            nn.Conv2d(ch, ch * 2, 3, padding=1), nn.BatchNorm2d(ch * 2), nn.ReLU(),
            nn.Conv2d(ch * 2, ch * 2, 3, padding=1), nn.BatchNorm2d(ch * 2), nn.ReLU(),
            nn.MaxPool2d(2),
            nn.Conv2d(ch * 2, ch * 4, 3, padding=1), nn.BatchNorm2d(ch * 4), nn.ReLU(),
            nn.AdaptiveAvgPool2d(1), nn.Flatten(),
        )

    def forward(self, x):
        return self.net(x)


class CaptchaCNN(nn.Module):
    def __init__(self, ch=32):
        super().__init__()
        self.digit = Trunk(ch)
        self.word = Trunk(ch)
        self.head_d = nn.Linear(ch * 4, 10)
        self.head_w = nn.Linear(ch * 4, 10)

    def forward(self, xd, xw):
        # xd: B,3,20,16 ; xw: B,20,38
        outs = []
        for i in range(3):
            outs.append(self.head_d(self.digit(xd[:, i:i + 1])))
        outs.append(self.head_w(self.word(xw[:, None])))
        return outs


def batch_accuracy(logits, y):
    pred = torch.stack([o.argmax(1) for o in logits], 1)
    return (pred == y).all(1).float().mean().item(), (pred == y).float().mean().item()


def evaluate(model, XD, XW, Y, device, threshold=None):
    model.eval()
    outs = []
    with torch.no_grad():
        for i in range(0, len(Y), 256):
            xd = torch.from_numpy(XD[i:i + 256]).to(device)
            xw = torch.from_numpy(XW[i:i + 256]).to(device)
            outs.append([o.cpu() for o in model(xd, xw)])
    logits = [torch.cat([o[k] for o in outs]) for k in range(4)]
    y = torch.from_numpy(Y)
    raw, char = batch_accuracy(logits, y)
    if threshold is None:
        return raw, char, None, None
    probs = [F.softmax(o, 1) for o in logits]
    pred = torch.stack([p.argmax(1) for p in probs], 1)
    conf = torch.stack([p.max(1).values for p in probs], 1).min(1).values
    ok = (pred == y).all(1)
    m = conf >= threshold
    cover = m.float().mean().item() if len(m) else 0.0
    prec = ok[m].float().mean().item() if m.sum() else 0.0
    return raw, char, cover, prec


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--labels", default=os.path.join(ROOT, "tools", "labels_noholdout.json"))
    ap.add_argument("--synth", default=os.path.join(ROOT, "tools", "synth20k.npz"))
    ap.add_argument("--val", default=os.path.join(ROOT, "internal", "mlp", "testdata", "holdout.json"))
    ap.add_argument("--test", default=os.path.join(ROOT, "internal", "mlp", "testdata", "new40.json"))
    ap.add_argument("--out", default=os.path.join(ROOT, "tools", "cnn_model.pt"))
    ap.add_argument("--epochs", type=int, default=30)
    ap.add_argument("--batch", type=int, default=128)
    ap.add_argument("--lr", type=float, default=1e-3)
    ap.add_argument("--ch", type=int, default=32)
    ap.add_argument("--steps", type=int, default=300, help="số batch mỗi epoch")
    ap.add_argument("--seed", type=int, default=5)
    args = ap.parse_args()

    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print("device:", device)

    ref, XDr, XWr, Yr = load_real(args.labels)
    print("real:", len(Yr))
    XDs, XWs, Ys = load_synth(args.synth)
    print("synth:", len(Ys))

    def load_fixture(path):
        items = json.load(open(path))
        XD, XW, Y = [], [], []
        for it in items:
            g = prep(it["bitmap"])
            if g is None:
                continue
            d, w = slots_from_grid(align_to(g, ref))
            XD.append(d)
            XW.append(w)
            Y.append([int(c) for c in it["expect"]])
        return np.stack(XD), np.stack(XW), np.array(Y, np.int64)

    XDv, XWv, Yv = load_fixture(args.val)
    XDt, XWt, Yt = load_fixture(args.test)
    print("val:", len(Yv), "test:", len(Yt))

    model = CaptchaCNN(args.ch).to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=args.epochs)
    lossfn = nn.CrossEntropyLoss(label_smoothing=0.05)

    best_val, best_ep, best_state = -1.0, 0, None
    half = args.batch // 2
    nr, ns = len(Yr), len(Ys)
    for ep in range(args.epochs):
        model.train()
        run_loss = 0.0
        for step in range(args.steps):
            # 50% real + 50% synth
            ir = np.random.randint(0, nr, half)
            isyn = np.random.randint(0, ns, args.batch - half)
            xd = torch.from_numpy(np.concatenate([XDr[ir], XDs[isyn]])).to(device)
            xw = torch.from_numpy(np.concatenate([XWr[ir], XWs[isyn]])).to(device)
            y = torch.from_numpy(np.concatenate([Yr[ir], Ys[isyn]])).to(device)

            # augment nhẹ: dịch ngẫu nhiên + tắt pixel
            dx = random.randint(-1, 1)
            dy = random.randint(-1, 1)
            if dx or dy:
                xd = torch.roll(xd, shifts=(dy, dx), dims=(2, 3))
                xw = torch.roll(xw, shifts=(dy, dx), dims=(1, 2))
            if random.random() < 0.5:
                xd = xd * (torch.rand_like(xd) > 0.01).float()
                xw = xw * (torch.rand_like(xw) > 0.01).float()

            opt.zero_grad()
            outs = model(xd, xw)
            loss = sum(lossfn(outs[k], y[:, k]) for k in range(4)) / 4
            loss.backward()
            opt.step()
            run_loss += loss.item()
        sched.step()

        raw, char, cover, prec = evaluate(model, XDv, XWv, Yv, device, threshold=0.95)
        if raw > best_val:
            best_val, best_ep = raw, ep + 1
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
        print("ep %d loss %.4f | val raw %.3f char %.3f cover %.2f prec %.3f | best %.3f @ %d" %
              (ep + 1, run_loss / args.steps, raw, char, cover, prec, best_val, best_ep),
              flush=True)

    if best_state is not None:
        model.load_state_dict(best_state)
        print("dùng model tốt nhất: ep %d val raw %.3f" % (best_ep, best_val))

    raw, char, cover, prec = evaluate(model, XDt, XWt, Yt, device, threshold=0.95)
    print("TEST new40: raw %.3f char %.3f cover@0.95 %.3f precision %.3f" %
          (raw, char, cover, prec))

    torch.save({"state_dict": model.state_dict(),
                "ref": torch.from_numpy(ref.astype(np.uint8)),
                "ch": args.ch}, args.out)
    print("đã lưu", args.out)


if __name__ == "__main__":
    main()
