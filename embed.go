package main

import (
	_ "embed"
	"fmt"
	"os"

	"captcha-server/go-server/ctc"
	"captcha-server/go-server/mlp"
	"captcha-server/go-server/ocr"
)

// Model được nhúng vào binary để double-click là chạy, không cần file kèm.
//
//go:embed captcha.bin
var embeddedModel []byte

//go:embed mlp_model.bin
var embeddedMLP []byte

//go:embed ctc_model.bin
var embeddedCTC []byte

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

// loadMLP ưu tiên file cạnh exe, fallback model nhúng.
func loadMLP(path string) (*mlp.Model, string, error) {
	if b, err := os.ReadFile(path); err == nil {
		m, err := mlp.LoadBytes(b)
		if err != nil {
			return nil, "", fmt.Errorf("%s: %w", path, err)
		}
		return m, path, nil
	}

	m, err := mlp.LoadBytes(embeddedMLP)
	if err != nil {
		return nil, "", fmt.Errorf("model MLP nhúng: %w", err)
	}
	return m, "embedded", nil
}

// loadCTC ưu tiên file cạnh exe, fallback model nhúng.
func loadCTC(path string) (*ctc.Model, string, error) {
	if b, err := os.ReadFile(path); err == nil {
		m, err := ctc.LoadBytes(b)
		if err != nil {
			return nil, "", fmt.Errorf("%s: %w", path, err)
		}
		return m, path, nil
	}

	m, err := ctc.LoadBytes(embeddedCTC)
	if err != nil {
		return nil, "", fmt.Errorf("model CTC nhúng: %w", err)
	}
	return m, "embedded", nil
}
