package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"captcha-server/go-server/api"
	"captcha-server/go-server/protocol"
)

type bitmapConfig struct {
	// Height = 0: tự dò theo độ dài chuỗi bitmap.
	Height   int    `json:"height"`
	InkChar  string `json:"ink_char"`
	Robust   bool   `json:"robust"`
	MinScore *int32 `json:"min_score,omitempty"`
}

type config struct {
	Host               string         `json:"host"`
	Port               int            `json:"port"`
	AESKey             string         `json:"aes_key"`
	LogDir             string         `json:"log_dir"`
	SamplesDir         string         `json:"samples_dir"`
	ModelPath          string         `json:"model_path"`
	LicensesPath       string         `json:"licenses_path"`
	SaveSamples        bool           `json:"save_samples"`
	ReplyMode          string         `json:"reply_mode"`
	Solver             string         `json:"solver"`
	MLPModelPath       string         `json:"mlp_model_path"`
	CNNModelPath       string         `json:"cnn_model_path"`
	CTCModelPath       string         `json:"ctc_model_path"`
	MinConfidence      float64        `json:"min_confidence"`
	RateLimitPerMinute int            `json:"rate_limit_per_minute"`
	Bitmap             bitmapConfig   `json:"bitmap"`
	Game               api.GameConfig `json:"game"`
}

func defaultConfig() config {
	return config{
		Host:               "127.0.0.1",
		Port:               8686,
		AESKey:             protocol.DefaultKey,
		LogDir:             "logs",
		SamplesDir:         "samples",
		ModelPath:          "captcha.bin",
		LicensesPath:       "licenses.json",
		SaveSamples:        true,
		ReplyMode:          "guess",
		Solver:             "ctc",
		MLPModelPath:       "mlp_model.bin",
		CNNModelPath:       "cnn_model.bin",
		CTCModelPath:       "ctc_model.bin",
		MinConfidence:      0.6,
		RateLimitPerMinute: 600,
		Bitmap: bitmapConfig{
			Height:  0,
			InkChar: "0",
		},
		Game: api.DefaultGameConfig(),
	}
}

func loadConfig(path string) (config, error) {
	cfg := defaultConfig()

	b, err := os.ReadFile(path)
	switch {
	case err == nil:
		if err := json.Unmarshal(b, &cfg); err != nil {
			return cfg, fmt.Errorf("config %s: %w", path, err)
		}
	case errors.Is(err, os.ErrNotExist):
		if err := saveConfig(path, cfg); err != nil {
			return cfg, err
		}
	default:
		return cfg, err
	}

	// Điền các giá trị còn thiếu (config cũ hoặc người dùng xoá field).
	if strings.TrimSpace(cfg.Host) == "" {
		cfg.Host = "127.0.0.1"
	}
	if cfg.Port <= 0 {
		cfg.Port = 8686
	}
	if strings.TrimSpace(cfg.AESKey) == "" {
		cfg.AESKey = protocol.DefaultKey
	}
	if strings.TrimSpace(cfg.LogDir) == "" {
		cfg.LogDir = "logs"
	}
	if strings.TrimSpace(cfg.SamplesDir) == "" {
		cfg.SamplesDir = "samples"
	}
	if strings.TrimSpace(cfg.ModelPath) == "" {
		cfg.ModelPath = "captcha.bin"
	}
	if strings.TrimSpace(cfg.LicensesPath) == "" {
		cfg.LicensesPath = "licenses.json"
	}
	switch cfg.ReplyMode {
	case "guess", "skip", "disable", "collect":
	default:
		cfg.ReplyMode = "guess"
	}
	if strings.TrimSpace(cfg.Solver) == "" {
		cfg.Solver = "ctc"
	}
	switch cfg.Solver {
	case "mlp", "cnn", "ctc", "nst":
	default:
		cfg.Solver = "ctc"
	}
	if strings.TrimSpace(cfg.MLPModelPath) == "" {
		cfg.MLPModelPath = "mlp_model.bin"
	}
	if strings.TrimSpace(cfg.CNNModelPath) == "" {
		cfg.CNNModelPath = "cnn_model.bin"
	}
	if strings.TrimSpace(cfg.CTCModelPath) == "" {
		cfg.CTCModelPath = "ctc_model.bin"
	}
	if cfg.MinConfidence <= 0 || cfg.MinConfidence >= 1 {
		cfg.MinConfidence = 0.6
	}
	if strings.TrimSpace(cfg.Bitmap.InkChar) == "" {
		cfg.Bitmap.InkChar = "0"
	}

	if n := len([]byte(cfg.AESKey)); n != 16 && n != 24 && n != 32 {
		return cfg, fmt.Errorf("aes_key phải dài 16/24/32 byte, hiện tại %d", n)
	}
	cfg.Game = cfg.Game.Normalized()
	return cfg, nil
}

func saveConfig(path string, cfg config) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	b, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	b = append(b, '\n')
	return os.WriteFile(path, b, 0o600)
}
