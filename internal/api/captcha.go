package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"time"

	"captcha-server/internal/ocr"
	"captcha-server/internal/protocol"
)

// handleCaptcha là endpoint chính mà u3.java gọi lên.
// Không kiểm tra tài khoản: nhận mọi request, chỉ quan tâm captchaText.
func (s *Server) handleCaptcha(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	atomic.AddInt64(&s.total, 1)
	ip := clientIP(r)

	if !s.limiter.allow(ip) {
		s.replyError(w, "quá nhiều yêu cầu, vui lòng thử lại sau")
		return
	}

	body, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if err != nil {
		s.replyError(w, "không đọc được dữ liệu")
		return
	}

	plain, err := protocol.Decrypt(body, s.cfg.AESKey)
	if err != nil {
		s.logger.Printf("captcha ip=%s: giải mã thất bại: %v", ip, err)
		s.replyError(w, "dữ liệu không hợp lệ")
		return
	}

	var req protocol.CaptchaRequest
	if err := json.Unmarshal(plain, &req); err != nil {
		s.logger.Printf("captcha ip=%s: JSON lỗi: %v", ip, err)
		s.replyError(w, "JSON không hợp lệ")
		return
	}
	if req.CaptchaText == "" {
		s.replyError(w, "thiếu captchaText")
		return
	}

	res, err := s.model.Solve(req.CaptchaText, s.cfg.Bitmap)
	if err != nil {
		atomic.AddInt64(&s.failed, 1)
		msg := "không giải được captcha"
		if errors.Is(err, ocr.ErrLowConfidence) {
			msg = "captcha không đủ rõ"
		}
		s.logger.Printf("captcha ip=%s user=%q len=%d -> FAIL (%v)",
			ip, req.UserName, len(req.CaptchaText), err)
		s.reply(w, protocol.CaptchaResponse{Status: 0, Message: msg})
		return
	}

	atomic.AddInt64(&s.solved, 1)
	s.saveSample(&req, res)
	s.logger.Printf("captcha ip=%s user=%q %dx%d len=%d -> %s score=%d (%s)",
		ip, req.UserName, res.Width, res.Height, len(req.CaptchaText), res.Text, res.Score,
		time.Since(start).Round(time.Millisecond))

	s.reply(w, protocol.CaptchaResponse{Status: 1, Captcha: res.Text})
}

func (s *Server) reply(w http.ResponseWriter, resp protocol.CaptchaResponse) {
	s.replyWithKey(w, s.cfg.AESKey, resp)
}

// replyWithKey mã hoá JSON bằng key bất kỳ (mỗi action có key riêng).
func (s *Server) replyWithKey(w http.ResponseWriter, key []byte, v any) {
	plain, err := json.Marshal(v)
	if err != nil {
		http.Error(w, "encode error", http.StatusInternalServerError)
		return
	}
	body, err := protocol.Encrypt(plain, key)
	if err != nil {
		http.Error(w, "encrypt error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(body)
}

func (s *Server) replyError(w http.ResponseWriter, msg string) {
	s.reply(w, protocol.CaptchaResponse{Status: 0, Message: msg})
}

// saveSample lưu cặp (bitmap, kết quả) để sau này đánh giá / train lại model.
func (s *Server) saveSample(req *protocol.CaptchaRequest, res *ocr.Result) {
	if !s.cfg.SaveSamples || s.cfg.SamplesDir == "" {
		return
	}
	dir := filepath.Join(s.cfg.SamplesDir, time.Now().Format("20060102"))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		s.logger.Printf("không tạo được thư mục samples: %v", err)
		return
	}

	payload := struct {
		Time     string `json:"time"`
		UserName string `json:"userName"`
		Platform string `json:"platform"`
		Provider string `json:"providerAndClientType"`
		Width    int    `json:"width"`
		Height   int    `json:"height"`
		Text     string `json:"text"`
		Score    int32  `json:"score"`
		Bitmap   string `json:"bitmap"`
	}{
		Time:     time.Now().Format(time.RFC3339),
		UserName: req.UserName,
		Platform: req.Platform,
		Provider: req.ProviderAndClientType,
		Width:    res.Width,
		Height:   res.Height,
		Text:     res.Text,
		Score:    res.Score,
		Bitmap:   req.CaptchaText,
	}

	b, err := json.Marshal(payload)
	if err != nil {
		return
	}
	name := fmt.Sprintf("%d_%s_%s.json", time.Now().UnixNano(), safeName(req.UserName), res.Text)
	if err := os.WriteFile(filepath.Join(dir, name), b, 0o644); err != nil {
		s.logger.Printf("không ghi được sample: %v", err)
	}
}

func safeName(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return "anon"
	}
	var b strings.Builder
	for _, r := range s {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9',
			r == '.', r == '_', r == '-':
			b.WriteRune(r)
		default:
			b.WriteByte('_')
		}
		if b.Len() >= 40 {
			break
		}
	}
	return b.String()
}
