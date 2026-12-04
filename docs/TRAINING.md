# Train lại model captcha

Tài liệu này mô tả pipeline đã dùng để train `mlp_model.bin`.

## 0. Yêu cầu

- Python 3 + Pillow + numpy.
  ```bash
  sudo apt install python3-numpy
  ```
- (không cần PyTorch)

Nếu clone repo mới, giải nén mẫu trước:

```bash
./tools/unpack_samples.sh
```

Cấu trúc dữ liệu:

```
dist/samples/YYYYMMDD/*.json   # mỗi file: bitmap 100x20 (chuỗi '0'/'1')
tools/labels.json              # {"<tên_file>": "<4 chữ số>"}
tools/sheets/                  # contact sheet + mapping để gán nhãn
internal/mlp/testdata/holdout.json  # fixture đánh giá
```

## 1. Thu mẫu (collect mode)

Chạy server ở chế độ **chỉ lưu captcha, không gửi đáp án**:

```bash
cd ~/Desktop/Work/captcha-server
./run.sh --collect
```

Hoặc sửa `dist/config.json`:

```json
"reply_mode": "collect"
```

Mỗi captcha client gửi lên sẽ được lưu vào:

```
dist/samples/20261204/<timestamp>_<user>_raw.json
```

Kiểm tra số lượng:

```bash
find dist/samples -name '*.json' | wc -l
```

> Nên dùng account test. Captcha không trả lời có thể bị tính timeout.

## 2. Tạo contact sheet để gán nhãn

```bash
python3 tools/make_sheets.py --count 400 --start 11
```

Kết quả:

```
tools/sheets/sheet_11.png   # 20 ảnh, đánh số 1..20
tools/sheets/sheet_11.json  # {"1": "tên_file.json", ...}
```

Có thể đưa ảnh cho người/subagent đọc, hoặc tự đọc. Mỗi ô là **2–3 chữ số + 1 từ chỉ số**:

| Từ | Số |
|---|---|
| không | 0 |
| một | 1 |
| hai | 2 |
| ba | 3 |
| bốn | 4 |
| năm | 5 |
| sáu | 6 |
| bảy | 7 |
| tám | 8 |
| chín | 9 |

Đáp án = các chữ số + số của từ. Ví dụ:

- `725 năm` → `7255`
- `190 bảy` → `1907`
- `82 chín` → `829`

Lưu kết quả thành `tools/sheets/sheet_11_labels.json`:

```json
{
  "1796314810760813492_kidspura_raw.json": "9471",
  "...": "9952"
}
```

## 2b. Active learning (chọn ảnh khó nhất)

Thay vì gán nhãn ngẫu nhiên, chọn các ảnh model **không chắc** để gán trước:

```bash
python3 tools/active_learning.py \
    --model mlp_model.bin \
    --select 200 \
    --start 31
```

- Quét tối đa 1200 ảnh chưa nhãn, tính confidence.
- Chọn 200 ảnh confidence thấp nhất.
- Tạo `tools/sheets/sheet_31.png` ... `sheet_40.png` + file map.
- Danh sách confidence: `tools/active_selection.json`.

Gán nhãn các sheet này như bước 2, rồi gộp ở bước 3.

## 3. Gộp nhãn

```bash
python3 tools/merge_labels.py
```

Script gộp mọi `tools/sheets/*_labels.json` vào `tools/labels.json` (bỏ giá trị null).

## 4. Train MLP

```bash
python3 tools/train_mlp.py --epochs 110 --out tools/model.npz
```

- Input: `tools/labels.json` + `dist/samples/`.
- Chỉ dùng mẫu **3 chữ số** (mẫu 2 số rất hiếm, bỏ qua).
- Tự canh vị trí, cắt 3 slot số + 1 slot từ, train MLP 512-256.
- In ra `val whole / char` mỗi 10 epoch.

## 5. Đánh giá

```bash
python3 tools/eval_model.py --model tools/model.npz \
    --fixtures internal/mlp/testdata/holdout.json
```

In ra:

```
raw: 0.825 (33/40)
th 0.98: cover 0.625 (25) | precision 0.960 (24/25)
```

- `raw`: nếu đoán tất cả thì đúng bao nhiêu.
- `cover`: tỷ lệ dám trả lời với ngưỡng `min_confidence`.
- `precision`: trong số đã trả lời, đúng bao nhiêu.

> **Quan trọng:** 40 ảnh trong `holdout.json` cũng nằm trong `tools/labels.json`,
> nên nếu train bằng `labels.json` thì kết quả eval bị **học tủ** (lạc quan).
> Muốn số thật, train bằng file đã loại holdout:
>
> ```bash
> python3 - <<'EOF'
> import json
> lab = json.load(open('tools/labels.json'))
> hold = {x['file'] for x in json.load(open('internal/mlp/testdata/holdout.json'))}
> json.dump({k: v for k, v in lab.items() if k not in hold},
>           open('tools/labels_noholdout.json', 'w'), indent=2, ensure_ascii=False)
> EOF
>
> python3 tools/train_mlp.py --labels tools/labels_noholdout.json \
>     --epochs 120 --out tools/model_clean.npz
> python3 tools/eval_model.py --model tools/model_clean.npz \
>     --fixtures internal/mlp/testdata/holdout.json
> ```
>
> `train_mlp.py` tự giữ **model tốt nhất trên val** (không lấy epoch cuối).

## 5b. Train trên Google Colab

Mở `notebooks/train_colab.ipynb`, chạy lần lượt:

1. Clone repo + giải nén mẫu.
2. (Tuỳ chọn) upload `labels.json` mới.
3. Train.
4. Eval.
5. Export `mlp_model.bin`.
6. Tải về.

MLP chạy CPU là đủ; Colab hữu ích khi máy yếu hoặc muốn chạy nền.

## 6. Self-training (tuỳ chọn, tăng độ phủ)

Dùng model hiện tại gán pseudo-label cho ảnh chưa nhãn, chọn top confident, train lại:

```bash
python3 tools/self_train.py \
    --model tools/model.npz \
    --out tools/model2.npz \
    --unlabeled 3000 --select 1500
```

> Cẩn thận: chọn quá nhiều pseudo-label nhiễu có thể làm giảm accuracy.
> Nên đánh giá lại bằng `eval_model.py` và giữ model tốt hơn.

## 7. Xuất model cho server Go

```bash
python3 tools/export_model.py --model tools/model.npz --out mlp_model.bin
```

Format `mlp_model.bin`:

```
"MLP1" | int32 D,H1,H2 | float32 W1,b1,W2,b2,Wh,bh | uint8 ref[2000]
```

Server sẽ ưu tiên file `mlp_model.bin` cạnh exe; nếu không có thì dùng bản nhúng
trong binary.

## 8. Build lại & chạy

```bash
./build.sh
./run.sh
```

- `dist/config.json`:
  ```json
  "solver": "mlp",
  "min_confidence": 0.98,
  "reply_mode": "guess"
  ```
- `min_confidence` cao → ít trả lời, chắc hơn.
- `min_confidence` thấp → trả lời nhiều, dễ sai hơn.
- Ảnh dưới ngưỡng → HTTP 503 (client báo lỗi, auto vẫn bật, không gửi pin sai).

## 9. Mẹo

- Cần đủ **10 chữ số + 10 từ**. Kiểm tra nhanh:
  ```bash
  python3 - <<'EOF'
  import json
  labels=json.load(open('tools/labels.json'))
  from collections import Counter
  c=Counter(t[-1] for t in labels.values() if len(t)==4)
  print(sorted(c.items()))
  EOF
  ```
- Captcha có noise chấm; đừng lọc quá tay (component < 20 px).
- Ảnh lệch vị trí ngẫu nhiên; phải canh theo reference trước khi cắt slot.
- Nếu accuracy không tăng, ưu tiên:
  1. label thêm mẫu đa dạng,
  2. kiểm tra nhãn sai,
  3. tăng `--epochs` / `--aug`,
  4. thử CNN thay MLP.

## 10. Model CTC (CNN-CTC)

Model `ctc_model.bin` được xuất từ `tools/crnn_custom.onnx` (CNN + CTC, 293k tham số).
Muốn xuất lại:

```bash
pip install onnx
python3 tools/export_ctc.py \
    --model tools/crnn_custom.onnx \
    --dict tools/crnn_dict.txt \
    --out ctc_model.bin
```

Sau đó đặt `"solver": "ctc"` và `"min_confidence": 0.6` trong `config.json`.
Không cần train lại MLP nếu dùng CTC; MLP vẫn giữ làm fallback.
