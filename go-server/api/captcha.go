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

	"captcha-server/go-server/cnn"
	"captcha-server/go-server/ctc"
	"captcha-server/go-server/mlp"
	"captcha-server/go-server/ocr"
	"captcha-server/go-server/protocol"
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

	// Chế độ thu mẫu: chỉ lưu ảnh, KHÔNG gửi đáp án nào lên game.
	// Trả 503 để client rơi vào vh.J() (báo lỗi, auto vẫn bật, không tính pin sai).
	if s.cfg.ReplyMode == "skip" || s.cfg.ReplyMode == "collect" {
		atomic.AddInt64(&s.failed, 1)
		s.saveSample(&req, nil)
		s.logger.Printf("captcha ip=%s user=%q len=%d -> SKIP (collect-only)",
			ip, req.UserName, len(req.CaptchaText))
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}

	// Model CTC (có gating): ưu tiên nếu được cấu hình.
	if s.ctc != nil {
		text, ans, conf, err := s.ctc.Recognize(req.CaptchaText)
		if err == nil {
			atomic.AddInt64(&s.solved, 1)
			s.saveSample(&req, &ocr.Result{Text: ans, Width: 100, Height: 20, Score: int32(conf * 1000)})
			s.logger.Printf("captcha ip=%s user=%q -> %s (doc %q conf=%.3f, CTC, %s)",
				ip, req.UserName, ans, text, conf, time.Since(start).Round(time.Millisecond))
			s.reply(w, protocol.CaptchaResponse{Status: 1, Captcha: ans})
			return
		}
		if errors.Is(err, ctc.ErrLowConfidence) || errors.Is(err, ctc.ErrUnmapped) {
			atomic.AddInt64(&s.failed, 1)
			s.saveSample(&req, nil)
			s.logger.Printf("captcha ip=%s user=%q -> SKIP %v (doc %q conf=%.3f, CTC)",
				ip, req.UserName, err, text, conf)
			if s.cfg.ReplyMode == "disable" {
				s.reply(w, protocol.CaptchaResponse{Status: 0, Message: "captcha không đủ rõ"})
			} else {
				w.WriteHeader(http.StatusServiceUnavailable)
			}
			return
		}
		if !errors.Is(err, ctc.ErrUnsupported) {
			atomic.AddInt64(&s.failed, 1)
			s.logger.Printf("captcha ip=%s user=%q -> CTC error: %v", ip, req.UserName, err)
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		// ErrUnsupported -> thử CNN / MLP / model cũ.
	}

	// Model CNN (có gating): ưu tiên nếu được cấu hình.
	if s.cnn != nil {
		text, conf, err := s.cnn.Solve(req.CaptchaText)
		if err == nil {
			atomic.AddInt64(&s.solved, 1)
			s.saveSample(&req, &ocr.Result{Text: text, Width: 100, Height: 20, Score: int32(conf * 1000)})
			s.logger.Printf("captcha ip=%s user=%q -> %s conf=%.3f (CNN, %s)",
				ip, req.UserName, text, conf, time.Since(start).Round(time.Millisecond))
			s.reply(w, protocol.CaptchaResponse{Status: 1, Captcha: text})
			return
		}
		if errors.Is(err, cnn.ErrLowConfidence) {
			atomic.AddInt64(&s.failed, 1)
			s.saveSample(&req, nil)
			s.logger.Printf("captcha ip=%s user=%q -> SKIP low confidence %.3f (CNN)",
				ip, req.UserName, conf)
			if s.cfg.ReplyMode == "disable" {
				s.reply(w, protocol.CaptchaResponse{Status: 0, Message: "captcha không đủ rõ"})
			} else {
				w.WriteHeader(http.StatusServiceUnavailable)
			}
			return
		}
		if !errors.Is(err, cnn.ErrUnsupported) {
			atomic.AddInt64(&s.failed, 1)
			s.logger.Printf("captcha ip=%s user=%q -> CNN error: %v", ip, req.UserName, err)
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		// ErrUnsupported -> thử MLP / model cũ.
	}

	// Model MLP mới (có gating): ưu tiên nếu được cấu hình.
	if s.mlp != nil {
		text, conf, err := s.mlp.Solve(req.CaptchaText)
		if err == nil {
			atomic.AddInt64(&s.solved, 1)
			s.saveSample(&req, &ocr.Result{Text: text, Width: 100, Height: 20, Score: int32(conf * 1000)})
			s.logger.Printf("captcha ip=%s user=%q -> %s conf=%.3f (MLP, %s)",
				ip, req.UserName, text, conf, time.Since(start).Round(time.Millisecond))
			s.reply(w, protocol.CaptchaResponse{Status: 1, Captcha: text})
			return
		}
		if errors.Is(err, mlp.ErrLowConfidence) {
			atomic.AddInt64(&s.failed, 1)
			s.saveSample(&req, nil)
			s.logger.Printf("captcha ip=%s user=%q -> SKIP low confidence %.3f (MLP)",
				ip, req.UserName, conf)
			if s.cfg.ReplyMode == "disable" {
				s.reply(w, protocol.CaptchaResponse{Status: 0, Message: "captcha không đủ rõ"})
			} else {
				w.WriteHeader(http.StatusServiceUnavailable)
			}
			return
		}
		if !errors.Is(err, mlp.ErrUnsupported) {
			atomic.AddInt64(&s.failed, 1)
			s.logger.Printf("captcha ip=%s user=%q -> MLP error: %v", ip, req.UserName, err)
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		// ErrUnsupported (bitmap khác 100x20) -> rơi xuống model cũ.
	}

	res, err := s.model.Solve(req.CaptchaText, s.cfg.Bitmap)
	if err != nil {
		atomic.AddInt64(&s.failed, 1)
		s.saveSample(&req, nil)
		msg := "không giải được captcha"
		if errors.Is(err, ocr.ErrLowConfidence) {
			msg = "captcha không đủ rõ"
		}
		s.logger.Printf("captcha ip=%s user=%q len=%d -> FAIL (%v)",
			ip, req.UserName, len(req.CaptchaText), err)

		if s.cfg.ReplyMode == "disable" {
			s.reply(w, protocol.CaptchaResponse{Status: 0, Message: msg})
		} else {
			w.WriteHeader(http.StatusServiceUnavailable)
		}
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
// res == nil nghĩa là chưa giải (collect-only), chỉ lưu ảnh.
func (s *Server) saveSample(req *protocol.CaptchaRequest, res *ocr.Result) {
	if !s.cfg.SaveSamples || s.cfg.SamplesDir == "" {
		return
	}
	dir := filepath.Join(s.cfg.SamplesDir, time.Now().Format("20060102"))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		s.logger.Printf("không tạo được thư mục samples: %v", err)
		return
	}

	width, height, text, score := 0, 0, "", int32(0)
	if res != nil {
		width, height, text, score = res.Width, res.Height, res.Text, res.Score
	}

	payload := struct {
		Time     string `json:"time"`
		UserName string `json:"userName"`
		Platform string `json:"platform"`
		Provider string `json:"providerAndClientType"`
		Length   int    `json:"len"`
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
		Length:   len(req.CaptchaText),
		Width:    width,
		Height:   height,
		Text:     text,
		Score:    score,
		Bitmap:   req.CaptchaText,
	}

	b, err := json.Marshal(payload)
	if err != nil {
		return
	}
	suffix := text
	if suffix == "" {
		suffix = "raw"
	}
	name := fmt.Sprintf("%d_%s_%s.json", time.Now().UnixNano(), safeName(req.UserName), suffix)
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
