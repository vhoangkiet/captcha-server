"""Gộp các file sheet_N_labels.json vào tools/labels.json.

Ví dụ:
  python3 tools/merge_labels.py
"""
import glob
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, "tools", "labels.json")


def main():
    labels = json.load(open(PATH))
    added = 0
    for f in sorted(glob.glob(os.path.join(ROOT, "tools", "sheets", "*_labels.json"))):
        try:
            data = json.load(open(f))
        except Exception:
            continue
        for k, v in data.items():
            if v and k not in labels:
                labels[k] = v
                added += 1
    json.dump(labels, open(PATH, "w"), indent=2, ensure_ascii=False)
    open(PATH, "a").write("\n")
    print("đã thêm %d nhãn, tổng %d" % (added, len(labels)))


if __name__ == "__main__":
    main()
