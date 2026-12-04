"""Xuất model CTC (.onnx) sang ctc_model.bin để server Go đọc.

Model gốc: CNN + CTC cho captcha "3 chữ số + 1 từ số tiếng Việt".
Format (little-endian):

    "CTC1"
    4 x conv: int32 outC, inC, kH, kW
              float32 W[outC,inC,kH,kW]
              float32 B[outC]
    head:     int32 in, out
              float32 W[in,out]
              float32 B[out]
    dict:     uint32 len
              byte[len]  (UTF-8, mỗi dòng một ký tự)

Dùng:
    python3 tools/export_ctc.py \
        --model tools/crnn_custom.onnx \
        --dict tools/crnn_dict.txt \
        --out ctc_model.bin
"""

import argparse
import os
import struct

import numpy as np
import onnx
from onnx import numpy_helper

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Thứ tự conv trong graph ONNX của model hiện tại.
CONVS = [
    ("onnx::Conv_53", "onnx::Conv_54"),
    ("onnx::Conv_56", "onnx::Conv_57"),
    ("onnx::Conv_59", "onnx::Conv_60"),
    ("onnx::Conv_62", "onnx::Conv_63"),
]
HEAD_W = "onnx::MatMul_64"
HEAD_B = "head.bias"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default=os.path.join(ROOT, "tools", "crnn_custom.onnx"))
    ap.add_argument("--dict", default=os.path.join(ROOT, "tools", "crnn_dict.txt"))
    ap.add_argument("--out", default=os.path.join(ROOT, "ctc_model.bin"))
    args = ap.parse_args()

    graph = onnx.load(args.model).graph
    init = {i.name: numpy_helper.to_array(i) for i in graph.initializer}

    def f32(name):
        return np.ascontiguousarray(init[name], dtype="<f4")

    dict_raw = open(args.dict, encoding="utf-8").read().encode("utf-8")
    dict_chars = [l for l in dict_raw.decode("utf-8").splitlines() if l]
    if not dict_chars:
        raise SystemExit("dict rỗng")

    with open(args.out, "wb") as f:
        f.write(b"CTC1")
        for w_name, b_name in CONVS:
            w = f32(w_name)
            b = f32(b_name)
            out_c, in_c, kh, kw = w.shape
            f.write(struct.pack("<iiii", out_c, in_c, kh, kw))
            f.write(w.tobytes())
            f.write(b.tobytes())
        w = f32(HEAD_W)
        b = f32(HEAD_B)
        in_c, out_c = w.shape
        f.write(struct.pack("<ii", in_c, out_c))
        f.write(w.tobytes())
        f.write(b.tobytes())
        f.write(struct.pack("<I", len(dict_raw)))
        f.write(dict_raw)

    print("đã ghi %s (%d bytes, %d ký tự)" % (args.out, os.path.getsize(args.out), len(dict_chars)))


if __name__ == "__main__":
    main()
