"""Đánh giá CNN trên fixture (bitmap + expect)."""
import argparse
import json
import os

import numpy as np
import torch
import torch.nn.functional as F

from captcha_lib import align_to, prep
from train_cnn import CaptchaCNN, slots_from_grid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default=os.path.join(ROOT, "tools", "cnn_model.pt"))
    ap.add_argument("--fixtures", default=os.path.join(ROOT, "internal", "mlp", "testdata", "new40.json"))
    args = ap.parse_args()

    ck = torch.load(args.model, map_location="cpu", weights_only=False)
    model = CaptchaCNN(ck.get("ch", 32))
    model.load_state_dict(ck["state_dict"])
    model.eval()
    ref = np.asarray(ck["ref"], dtype=np.uint8)

    items = json.load(open(args.fixtures))
    XD, XW, Y = [], [], []
    for it in items:
        g = prep(it["bitmap"])
        if g is None:
            continue
        d, w = slots_from_grid(align_to(g, ref))
        XD.append(d)
        XW.append(w)
        Y.append([int(c) for c in it["expect"]])
    xd = torch.from_numpy(np.stack(XD))
    xw = torch.from_numpy(np.stack(XW))
    y = torch.from_numpy(np.array(Y, np.int64))

    with torch.no_grad():
        outs = model(xd, xw)
    probs = [F.softmax(o, 1) for o in outs]
    pred = torch.stack([p.argmax(1) for p in probs], 1)
    conf = torch.stack([p.max(1).values for p in probs], 1).min(1).values
    ok = (pred == y).all(1)
    print("raw: %.3f (%d/%d)" % (ok.float().mean(), ok.sum(), len(ok)))
    for th in (0.90, 0.92, 0.95, 0.98, 0.99):
        m = conf >= th
        if m.sum():
            print("th %.2f: cover %.3f (%d) | precision %.3f (%d/%d)" %
                  (th, m.float().mean(), m.sum(), ok[m].float().mean(), ok[m].sum(), m.sum()))


if __name__ == "__main__":
    main()
