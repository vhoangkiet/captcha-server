"""Tiện ích dùng chung cho pipeline captcha.

Bitmap đầu vào: chuỗi '0'/'1', '0' = mực (đậm), '1' = nền.
Ảnh chuẩn 100x20; 3 chữ số + 1 từ.
"""
import numpy as np

W, H = 100, 20
ADV, GW, GAP, WW = 14, 16, 2, 38


def prep(bitmap):
    """Bỏ noise (component < 20 px) và trả grid uint8 HxW."""
    ink = [[bitmap[y * W + x] == "0" for x in range(W)] for y in range(H)]
    seen = [[False] * W for _ in range(H)]
    comps = []
    for y in range(H):
        for x in range(W):
            if not ink[y][x] or seen[y][x]:
                continue
            st = [(y, x)]
            seen[y][x] = True
            pts = []
            while st:
                cy, cx = st.pop()
                pts.append((cy, cx))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < H and 0 <= nx < W and ink[ny][nx] and not seen[ny][nx]:
                            seen[ny][nx] = True
                            st.append((ny, nx))
            comps.append(pts)
    comps = [c for c in comps if len(c) >= 20]
    if not comps:
        return None
    g = np.zeros((H, W), np.uint8)
    for c in comps:
        for (y, x) in c:
            g[y, x] = 1
    return g


def shift(g, dx, dy):
    out = np.zeros_like(g)
    out[max(0, dy):min(H, H + dy), max(0, dx):min(W, W + dx)] = \
        g[max(0, -dy):min(H, H - dy), max(0, -dx):min(W, W - dx)]
    return out


def init_shift(g):
    ys, xs = np.where(g > 0)
    return shift(g, 8 - xs.min(), -ys.min())


def align_to(g, ref):
    """Canh ảnh theo reference (dx -5..5, dy -2..2)."""
    g = init_shift(g)
    best = None
    for dx in range(-5, 6):
        for dy in range(-2, 3):
            gg = shift(g, dx, dy)
            sc = int((gg[:, 5:62] == ref[:, 5:62]).sum())
            if best is None or sc > best[0]:
                best = (sc, gg)
    return best[1]


def make_ref(grids):
    S = [init_shift(g) for g in grids]
    ref = (np.mean(S, 0) > 0.5).astype(np.uint8)
    for _ in range(4):
        out = [align_to(g, ref) for g in S]
        S = out
        ref = (np.mean(S, 0) > 0.5).astype(np.uint8)
    return ref, S


def slot_features(g):
    parts = []
    for i in range(3):
        parts.append(g[0:H, 8 + i * ADV:8 + i * ADV + GW].reshape(-1))
    parts.append(g[0:H, 8 + 3 * ADV + GAP:8 + 3 * ADV + GAP + WW].reshape(-1))
    return np.concatenate(parts).astype(np.float32)


# Cửa sổ rộng hơn để tránh cắt mép ký tự / dính chữ bên cạnh.
WIDE_DIGIT_W = 18
WIDE_WORD_W = 40
WIDE_WIDTHS = (WIDE_DIGIT_W, WIDE_DIGIT_W, WIDE_DIGIT_W, WIDE_WORD_W)


def slot_features_wide(g):
    parts = []
    for i in range(3):
        x0 = 7 + i * ADV
        parts.append(g[0:H, x0:x0 + WIDE_DIGIT_W].reshape(-1))
    x0 = 51
    parts.append(g[0:H, x0:x0 + WIDE_WORD_W].reshape(-1))
    return np.concatenate(parts).astype(np.float32)
