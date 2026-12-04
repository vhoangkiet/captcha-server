#!/usr/bin/env bash
# Giải nén data/samples.tar.gz vào dist/samples (dùng trước khi train).
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -f data/samples.tar.gz ]; then
   echo "Không thấy data/samples.tar.gz"
   exit 1
fi
mkdir -p dist
tar -xzf data/samples.tar.gz -C dist
echo "Đã giải nén vào dist/samples ($(find dist/samples -name '*.json' | wc -l) file)"
