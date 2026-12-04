#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

export CGO_ENABLED=0
if ! command -v go >/dev/null 2>&1; then
  echo "Chưa có Go. Cài: sudo apt install golang-go (hoặc tải từ https://go.dev/dl/)"
  exit 1
fi

echo "==> gofmt"
gofmt -w .

echo "==> go vet"
go vet ./...

echo "==> go test"
go test ./...

echo "==> build"
mkdir -p dist
go build -trimpath -ldflags "-s -w" -o dist/captcha-server .
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o dist/captcha-server.exe .
GOOS=darwin GOARCH=arm64 go build -trimpath -ldflags "-s -w" -o dist/captcha-server-macos-arm64 .
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o dist/forward-proxy.exe ./cloudflare-worker/forward-proxy

cp -f config.example.json dist/config.example.json
cp -f README.md dist/README.md
cp -f ctc_model.bin dist/ctc_model.bin

echo
echo "Xong. File trong dist/:"
ls -lh dist/
