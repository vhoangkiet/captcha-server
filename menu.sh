#!/usr/bin/env bash
# Menu console cho Captcha Server.
# Chạy: ./menu.sh  (hoặc double-click → Run in Terminal)
set -uo pipefail
cd "$(dirname "$0")"

CFG="dist/config.json"
BIN="dist/captcha-server"
PORT="${PORT:-127.0.0.1:80}"

pause() {
   echo
   read -rp "Nhấn Enter để quay lại menu..." _ || true
}

cfg_get() {
   if [ ! -f "$CFG" ]; then echo ""; return; fi
   python3 - "$CFG" "$1" <<'EOF'
import json, sys
p, k = sys.argv[1], sys.argv[2]
d = json.load(open(p))
v = d.get(k, "")
print("" if v is None else v)
EOF
}

cfg_set() {
   python3 - "$CFG" "$1" "$2" <<'EOF'
import json, sys
p, k, v = sys.argv[1], sys.argv[2], sys.argv[3]
d = json.load(open(p))
if k == "min_confidence":
    d[k] = float(v)
else:
    d[k] = v
json.dump(d, open(p, "w"), indent=2, ensure_ascii=False)
open(p, "a").write("\n")
EOF
}

server_pid() {
   pgrep -f "dist/captcha-server" | head -1
}

stop_server() {
   local pid
   pid=$(server_pid)
   if [ -z "$pid" ]; then
      echo "Không có server nào đang chạy."
      return
   fi
   kill "$pid" 2>/dev/null || sudo kill "$pid" 2>/dev/null
   sleep 1
   if [ -n "$(server_pid)" ]; then
      echo "Không dừng được (có thể chạy bằng sudo). Thử: sudo kill $pid"
   else
      echo "Đã dừng server (PID $pid)."
   fi
}

show_stats() {
   local total labeled
   total=$(find dist/samples -name '*.json' 2>/dev/null | wc -l)
   labeled=$(python3 -c "import json;print(len(json.load(open('tools/labels.json'))))" 2>/dev/null || echo 0)
   echo "Tổng captcha đã thu : $total"
   echo "Đã gán nhãn         : $labeled"
   echo "Còn chưa nhãn       : $((total - labeled))"
   echo
   echo "10 file mới nhất:"
   find dist/samples -name '*.json' -printf '%TY-%Tm-%Td %TH:%TM %f\n' 2>/dev/null | sort | tail -10
}

show_log() {
   local f
   f=$(ls -t dist/logs/server-*.log 2>/dev/null | head -1)
   if [ -z "$f" ]; then
      echo "Chưa có log."
      return
   fi
   echo "Log: $f"
   tail -n 25 "$f"
}

while true; do
   clear 2>/dev/null || true
   echo "==============================================="
   echo "            CAPTCHA SERVER - MENU"
   echo "==============================================="
   echo " Solver     : $(cfg_get solver)"
   echo " Tin cậy   : $(cfg_get min_confidence)"
   echo " Trả lời    : $(cfg_get reply_mode)"
   echo " Cổng       : $PORT"
   echo " Đang chạy  : $(if [ -n "$(server_pid)" ]; then echo "CÓ (PID $(server_pid))"; else echo "KHÔNG"; fi)"
   echo " Hosts      : $("$BIN" -hosts-status 2>/dev/null | head -1)"
   echo "-----------------------------------------------"
   echo " 1) Chạy server (giải captcha)"
   echo " 2) Chạy chế độ THU MẪU (không gửi đáp án)"
   echo " 3) Đổi độ tin cậy (min_confidence)"
   echo " 4) Đổi chế độ trả lời (guess/collect/disable)"
   echo " 5) Đổi cổng"
   echo " 6) Xem log 25 dòng mới nhất"
   echo " 7) Thống kê captcha đã thu"
   echo " 8) Dừng server đang chạy"
   echo " 9) Bind upxu.net -> 127.0.0.1"
   echo "10) Unbind (khôi phục hosts)"
   echo "11) Kiểm tra bind hosts"
   echo " 0) Thoát"
   echo "-----------------------------------------------"
   read -rp "Chọn: " choice

   case "$choice" in
      1)
         if [ -n "$(server_pid)" ]; then
            read -rp "Server đang chạy. Dừng và chạy lại? [y/N] " a
            [[ "$a" =~ ^[yY]$ ]] || continue
            stop_server
         fi
         cfg_set reply_mode guess
         read -rp "Tự bind upxu.net -> 127.0.0.1? [Y/n] " b
         RUNBIND=()
         [[ "${b:-y}" =~ ^[nN]$ ]] || RUNBIND=(--bind)
         echo "Đang chạy (Ctrl+C để dừng)..."
         ./run.sh "${RUNBIND[@]}" "$PORT"
         pause
         ;;
      2)
         if [ -n "$(server_pid)" ]; then
            read -rp "Server đang chạy. Dừng và chạy lại? [y/N] " a
            [[ "$a" =~ ^[yY]$ ]] || continue
            stop_server
         fi
         read -rp "Tự bind upxu.net -> 127.0.0.1? [Y/n] " b
         RUNBIND=()
         [[ "${b:-y}" =~ ^[nN]$ ]] || RUNBIND=(--bind)
         echo "Đang chạy chế độ THU MẪU (Ctrl+C để dừng)..."
         ./run.sh --collect "${RUNBIND[@]}" "$PORT"
         pause
         ;;
      3)
         echo "Ngưỡng hiện tại: $(cfg_get min_confidence)"
         echo "Gợi ý: 0.90 (nhiều) / 0.95 / 0.98 (khuyên dùng) / 0.99 (chắc)"
         read -rp "Nhập ngưỡng mới: " v
         if [[ "$v" =~ ^0\.[0-9]+$ ]]; then
            cfg_set min_confidence "$v"
            echo "Đã đổi thành $v (cần chạy lại server để áp dụng)."
         else
            echo "Giá trị không hợp lệ."
         fi
         pause
         ;;
      4)
         echo "Hiện tại: $(cfg_get reply_mode)"
         echo "  guess   = gửi đáp án"
         echo "  collect = chỉ thu mẫu, không gửi"
         echo "  disable = lỗi thì tắt auto, chuyển nhập tay"
         read -rp "Chọn: " v
         case "$v" in
            guess|collect|disable) cfg_set reply_mode "$v"; echo "Đã đổi thành $v." ;;
            *) echo "Không hợp lệ." ;;
         esac
         pause
         ;;
      5)
         echo "Hiện tại: $PORT"
         echo "Ví dụ: 127.0.0.1:80 hoặc 127.0.0.1:8686"
         read -rp "Nhập địa chỉ mới: " v
         if [[ "$v" == *:* ]]; then
            PORT="$v"
            echo "Đã đổi cổng thành $PORT (chỉ trong phiên menu này)."
         else
            echo "Không hợp lệ."
         fi
         pause
         ;;
      6)
         show_log
         pause
         ;;
      7)
         show_stats
         pause
         ;;
      8)
         stop_server
         pause
         ;;
      9)
         sudo "$BIN" -hosts-bind
         pause
         ;;
      10)
         sudo "$BIN" -hosts-unbind
         pause
         ;;
      11)
         "$BIN" -hosts-status
         pause
         ;;
      0)
         echo "Bye 👋"
         exit 0
         ;;
      *)
         echo "Chọn 0-11."
         pause
         ;;
   esac
done
