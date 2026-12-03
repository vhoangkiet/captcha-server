"""Xuất model .npz sang mlp_model.bin để server Go đọc.

Ví dụ:
  python3 tools/export_model.py --model tools/model.npz --out mlp_model.bin
"""
import argparse
import os
import struct

import numpy as np


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--out", default="mlp_model.bin")
    args = ap.parse_args()

    z = np.load(args.model)
    W1, b1, W2, b2 = z["W1"], z["b1"], z["W2"], z["b2"]
    Wh, bh, ref = z["Wh"], z["bh"], z["ref"]
    D, H1 = W1.shape
    H2 = W2.shape[1]
    with open(args.out, "wb") as f:
        f.write(b"MLP1")
        f.write(struct.pack("<iii", D, H1, H2))
        for a in (W1, b1, W2, b2, Wh, bh):
            f.write(np.ascontiguousarray(a, dtype="<f4").tobytes())
        f.write(np.ascontiguousarray(ref, dtype=np.uint8).tobytes())
    print("đã ghi %s (%d bytes)" % (args.out, os.path.getsize(args.out)))


if __name__ == "__main__":
    main()
