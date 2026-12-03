#!/usr/bin/env bash
# Chạy Captcha Server tại http://127.0.0.1:80 (mặc định).
# Dùng: ./run.sh                      -> chạy bình thường
#       ./run.sh --collect            -> chỉ thu mẫu captcha (không gửi đáp án)
#       ./run.sh --bind               -> tự bind upxu.net -> 127.0.0.1, thoát thì unbind
#       ./run.sh --bind --collect
#       ./run.sh 127.0.0.1:8686       -> đổi cổng
set -uo pipefail
cd "$(dirname "$0")"

BIN="./dist/captcha-server"
COLLECT=0
BIND=0
ADDR=""
while [ $# -gt 0 ]; do
   case "$1" in
      --collect) COLLECT=1; shift ;;
      --bind)    BIND=1; shift ;;
      *)         ADDR="$1"; shift ;;
   esac
done
ADDR="${ADDR:-127.0.0.1:80}"
PORT="${ADDR##*:}"
EXTRA=()
if [ "$COLLECT" -eq 1 ]; then
   EXTRA=(-collect)
fi

pause() {
   if [ -t 0 ]; then
      echo
      read -rp "Nhấn Enter để thoát..." _ || true
   fi
}

cleanup() {
   if [ "$BIND" -eq 1 ]; then
      if [ "$(id -u)" -eq 0 ]; then
         "$BIN" -hosts-unbind >/dev/null 2>&1 || true
      else
         sudo "$BIN" -hosts-unbind >/dev/null 2>&1 || true
      fi
   fi
   # Nếu chạy bằng sudo, trả quyền file cho user thật
   if [ "$(id -u)" -eq 0 ] && [ -n "${SUDO_USER:-}" ]; then
      chown -R "$SUDO_USER:$SUDO_USER" dist 2>/dev/null || true
   fi
   pause
}
trap cleanup EXIT

if [ ! -x "$BIN" ]; then
   echo "Không thấy $BIN"
   echo "Chạy ./build.sh trước để build binary."
   exit 1
fi

if [ "$BIND" -eq 1 ]; then
   echo "Bind upxu.net -> 127.0.0.1 (cần sudo)..."
   if [ "$(id -u)" -eq 0 ]; then
      "$BIN" -hosts-bind || echo "CẢNH BÁO: bind hosts thất bại."
   else
      sudo "$BIN" -hosts-bind || echo "CẢNH BÁO: bind hosts thất bại."
   fi
fi

# Cảnh báo nếu port đang bận
if command -v ss >/dev/null 2>&1; then
   if ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]${PORT}$"; then
      echo "CẢNH BÁO: port $PORT đang được dùng (có thể server cũ đang chạy)."
      echo "Tắt server cũ rồi chạy lại."
      exit 1
   fi
fi

# Port < 1024 cần quyền đặc biệt
if [ "$PORT" -lt 1024 ] 2>/dev/null && [ "$(id -u)" -ne 0 ]; then
   if ! command -v getcap >/dev/null 2>&1 || ! getcap "$BIN" 2>/dev/null | grep -q cap_net_bind_service; then
      echo "Cấp quyền bind port $PORT cho binary (cần mật khẩu sudo)..."
      if ! sudo setcap 'cap_net_bind_service=+ep' "$BIN"; then
         echo
         echo "setcap không chạy được, chuyển sang chạy bằng sudo..."
         sudo "$BIN" -addr "$ADDR" "${EXTRA[@]}"
         rc=$?
         sudo chown -R "$USER:$USER" dist 2>/dev/null || true
         exit $rc
      fi
   fi
fi

echo "=============================================="
echo " Captcha Server"
echo " Địa chỉ: http://$ADDR"
if [ "$COLLECT" -eq 1 ]; then
   echo " Chế độ : THU MẪU (không gửi đáp án)"
fi
if [ "$BIND" -eq 1 ]; then
   echo " Hosts  : upxu.net -> 127.0.0.1 (tự unbind khi thoát)"
fi
echo " Log    : dist/logs/"
echo " Mẫu    : dist/samples/"
echo " (Ctrl+C để dừng)"
echo "=============================================="
echo

"$BIN" -addr "$ADDR" "${EXTRA[@]}"
