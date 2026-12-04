# Hướng dẫn nhanh: train → xuất `mlp_model.bin`

Tài liệu này để đưa cho người train (chị/bạn) làm theo. Làm đúng thứ tự là ra file `.bin` cho server Go.

## 0. Cần có

- Linux hoặc WSL (Windows cũng được nếu có Python).
- `python3`, `numpy`, `Pillow`.
- Go (chỉ cần nếu muốn build lại server).

```bash
sudo apt update
sudo apt install -y python3 python3-numpy python3-pil
```

## 1. Lấy code + dữ liệu

```bash
git clone git@github.com:vhoangkiet/captcha-server.git
cd captcha-server
./tools/unpack_samples.sh
```

Sau bước này có:

```
dist/samples/YYYYMMDD/*.json   # ảnh captcha (bitmap 100x20)
tools/labels.json              # nhãn: {"tên_file.json": "9471"}
tools/sheets/                  # sheet + file map để gán nhãn
```

## 2. Chuẩn bị nhãn

`tools/labels.json` là object, mỗi dòng:

```json
{
  "1796314810760813492_kidspura_raw.json": "9471"
}
```

Quy tắc nhãn: **3 chữ số + 1 từ chỉ số = 4 chữ số**.

| Từ | Số | Từ | Số |
|---|---|---|---|
| không | 0 | năm | 5 |
| một | 1 | sáu | 6 |
| hai | 2 | bảy | 7 |
| ba | 3 | tám | 8 |
| bốn | 4 | chín | 9 |

Ví dụ: `725 năm` → `7255`; `190 bảy` → `1907`.

Nếu nhãn nằm rải trong `tools/sheets/sheet_*_labels.json`, gộp lại:

```bash
python3 tools/merge_labels.py
```

> Chỉ mẫu 4 chữ số mới được train; mẫu 2 chữ số bị bỏ qua (rất hiếm).

## 3. Train

```bash
python3 tools/train_mlp.py --epochs 110 --out tools/model.npz
```

Kết quả: `tools/model.npz` (model numpy, **chưa phải file cho server**).

Muốn thử nhanh:

```bash
python3 tools/train_mlp.py --epochs 30 --out tools/model_test.npz
```

## 4. Đánh giá (nên làm)

```bash
python3 tools/eval_model.py \
  --model tools/model.npz \
  --fixtures internal/mlp/testdata/holdout.json
```

Xem `raw`, `cover`, `precision`. Model tốt hơn thì giữ.

## 5. Xuất `.bin` cho server Go

```bash
python3 tools/export_model.py --model tools/model.npz --out mlp_model.bin
```

Kiểm tra file:

```bash
ls -lh mlp_model.bin
xxd -l 16 mlp_model.bin
# phải bắt đầu bằng: 4d4c 5031  ("MLP1")
```

## 6. Đưa model vào server

**Cách A — nhúng vào binary (khuyến nghị):**

```bash
cp mlp_model.bin ./mlp_model.bin   # đặt ở gốc repo
./build.sh
```

**Cách B — thay nóng, không build lại:**

Chép `mlp_model.bin` vào **cùng thư mục với `config.json` / file exe** (thường là `dist/`), rồi chạy lại server. Server ưu tiên file bên ngoài, fallback model nhúng.

## 7. Định dạng `.bin` (nếu tự train bằng công cụ khác)

`.bin` **không phải định dạng chuẩn** — đây là format riêng của server:

```
"MLP1"           4 byte
int32 D,H1,H2    3 số nguyên little-endian
float32 W1       D×H1
float32 b1       H1
float32 W2       H1×H2
float32 b2       H2
float32 Wh       4×H2×10
float32 bh       4×10
uint8   ref      20×100 = 2000 byte
```

- Input `D = 1720`: 3 ô số (20×16) + 1 ô từ (20×38) = 960 + 760.
- 4 đầu ra: 3 chữ số + 1 từ, mỗi đầu 10 lớp (0–9).
- Nếu train bằng PyTorch/Colab, vẫn phải lưu ra `.npz` với đúng các key
  `W1, b1, W2, b2, Wh, bh, ref` rồi chạy `tools/export_model.py`.
- Train CNN thì format này không đọc được; cần viết export + inference mới.

## 8. Lỗi thường gặp

| Lỗi | Cách xử lý |
|---|---|
| `No module named numpy` | `sudo apt install python3-numpy` |
| `No module named PIL` | `sudo apt install python3-pil` |
| `quá ít mẫu` | Kiểm tra `tools/labels.json` và đã giải nén `dist/samples` |
| Train xong nhưng server vẫn đoán cũ | Chưa build lại hoặc chưa chép `.bin` đúng thư mục |
| `model không hợp lệ` | File không bắt đầu bằng `MLP1`; chạy lại `export_model.py` |

## Tóm tắt 1 dòng

```bash
python3 tools/train_mlp.py --epochs 110 --out tools/model.npz && \
python3 tools/export_model.py --model tools/model.npz --out mlp_model.bin && \
./build.sh
```
