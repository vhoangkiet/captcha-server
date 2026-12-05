package main

import (
	"io"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// dailyWriter ghi log theo ngày: logs/server-YYYY-MM-DD.log
type dailyWriter struct {
	mu  sync.Mutex
	dir string
	day string
	f   *os.File
}

func (w *dailyWriter) Write(p []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()

	day := time.Now().Format("2006-01-02")
	if w.f == nil || w.day != day {
		if w.f != nil {
			_ = w.f.Close()
		}
		if err := os.MkdirAll(w.dir, 0o755); err != nil {
			return 0, err
		}
		f, err := os.OpenFile(
			filepath.Join(w.dir, "server-"+day+".log"),
			os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644,
		)
		if err != nil {
			return 0, err
		}
		w.f, w.day = f, day
	}
	return w.f.Write(p)
}

func (w *dailyWriter) Close() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.f == nil {
		return nil
	}
	err := w.f.Close()
	w.f = nil
	return err
}

func newLogger(dir string) (*log.Logger, func()) {
	dw := &dailyWriter{dir: dir}
	logger := log.New(io.MultiWriter(os.Stdout, dw), "", log.LstdFlags)
	return logger, func() { _ = dw.Close() }
}
