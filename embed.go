package main

import (
	_ "embed"
	"fmt"
	"os"

	"captcha-server/internal/ocr"
)

// Model được nhúng vào binary để double-click là chạy, không cần file kèm.
//
//go:embed captcha.bin
var embeddedModel []byte

// loadModel ưu tiên file cạnh exe (để thay model không cần build lại),
// fallback về model nhúng.
func loadModel(path string) (*ocr.Model, string, error) {
	if b, err := os.ReadFile(path); err == nil {
		m, err := ocr.LoadBytes(b)
		if err != nil {
			return nil, "", fmt.Errorf("%s: %w", path, err)
		}
		return m, path, nil
	}

	m, err := ocr.LoadBytes(embeddedModel)
	if err != nil {
		return nil, "", fmt.Errorf("model nhúng: %w", err)
	}
	return m, "embedded", nil
}
