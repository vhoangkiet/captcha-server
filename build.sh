#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v go >/dev/null 2>&1; then
  echo "Chưa có Go. Cài: sudo apt install golang-go (hoặc tải từ https://go.dev/dl/)"
  exit 1
fi

echo "==> gofmt"
(cd go-server && gofmt -w .)

echo "==> go vet"
(cd go-server && go vet ./...)

echo "==> go test"
(cd go-server && go test ./...)

echo "==> build"
mkdir -p dist
(cd go-server && CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o ../dist/captcha-server .)
(cd go-server && CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o ../dist/captcha-server.exe .)
(cd go-server && CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build -trimpath -ldflags "-s -w" -o ../dist/captcha-server-macos-arm64 .)
(cd go-server && CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o ../dist/forward-proxy.exe ./forward-proxy)

cp -f config.example.json dist/config.example.json
cp -f README.md dist/README.md
cp -f go-server/ctc_model.bin dist/ctc_model.bin

echo
echo "Xong. File trong dist/:"
ls -lh dist/
