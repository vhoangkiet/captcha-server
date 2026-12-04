"""Xuất CNN .pt sang cnn_model.bin để server Go đọc.

Format (little-endian):
  "CNN1"
  int32 version, ch, nconv
  digit trunk: nconv * (int32 outC,inC,kH,kW + float32 W[outC,inC,kH,kW] + b[outC])
  digit head : int32 out,in + float32 W[out,in] + b[out]
  word trunk : nconv * (...)
  word head  : int32 out,in + float32 W[out,in] + b[out]
  uint8 ref[2000]

BatchNorm được gộp vào Conv trước khi ghi.
"""
import argparse
import os
import struct

import numpy as np
import torch

from train_cnn import CaptchaCNN

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONV_IDX = [0, 3, 7, 10, 14]
BN_IDX = [1, 4, 8, 11, 15]


def fold(sd, prefix):
    layers = []
    for ci, bi in zip(CONV_IDX, BN_IDX):
        w = sd[f"{prefix}.net.{ci}.weight"].numpy().astype(np.float32)
        b = sd[f"{prefix}.net.{ci}.bias"].numpy().astype(np.float32)
        gamma = sd[f"{prefix}.net.{bi}.weight"].numpy().astype(np.float32)
        beta = sd[f"{prefix}.net.{bi}.bias"].numpy().astype(np.float32)
        mean = sd[f"{prefix}.net.{bi}.running_mean"].numpy().astype(np.float32)
        var = sd[f"{prefix}.net.{bi}.running_var"].numpy().astype(np.float32)
        scale = gamma / np.sqrt(var + 1e-5)
        w = w * scale[:, None, None, None]
        b = (b - mean) * scale + beta
        layers.append((w, b))
    return layers


def write_conv(f, w, b):
    out_c, in_c, kh, kw = w.shape
    f.write(struct.pack("<iiii", out_c, in_c, kh, kw))
    f.write(np.ascontiguousarray(w, dtype="<f4").tobytes())
    f.write(np.ascontiguousarray(b, dtype="<f4").tobytes())


def write_head(f, w, b):
    out_c, in_c = w.shape
    f.write(struct.pack("<ii", out_c, in_c))
    f.write(np.ascontiguousarray(w, dtype="<f4").tobytes())
    f.write(np.ascontiguousarray(b, dtype="<f4").tobytes())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default=os.path.join(ROOT, "tools", "cnn_model.pt"))
    ap.add_argument("--out", default=os.path.join(ROOT, "cnn_model.bin"))
    args = ap.parse_args()

    ck = torch.load(args.model, map_location="cpu", weights_only=False)
    sd = ck["state_dict"]
    ref = np.asarray(ck["ref"], dtype=np.uint8)
    ch = int(ck.get("ch", 32))

    with open(args.out, "wb") as f:
        f.write(b"CNN1")
        f.write(struct.pack("<iii", 1, ch, len(CONV_IDX)))
        for prefix in ("digit", "word"):
            for w, b in fold(sd, prefix):
                write_conv(f, w, b)
            head = "head_d" if prefix == "digit" else "head_w"
            write_head(f, sd[f"{head}.weight"].numpy().astype(np.float32),
                       sd[f"{head}.bias"].numpy().astype(np.float32))
        f.write(np.ascontiguousarray(ref, dtype=np.uint8).tobytes())

    print("đã ghi %s (%d bytes)" % (args.out, os.path.getsize(args.out)))


if __name__ == "__main__":
    main()
