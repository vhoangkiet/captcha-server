// Package api chứa HTTP server nhận request đã mã hoá từ client J2ME.
package api

import (
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"sync/atomic"
	"time"

	"captcha-server/go-server/cnn"
	"captcha-server/go-server/ctc"
	"captcha-server/go-server/domain/subscription"
	"captcha-server/go-server/domain/user"
	"captcha-server/go-server/infrastructure/license"
	"captcha-server/go-server/mlp"
	"captcha-server/go-server/ocr"
)

// Config cấu hình server captcha.
type Config struct {
	AESKey          []byte
	SaveSamples     bool
	SamplesDir      string
	RateLimitPerMin int
	Bitmap          ocr.Config
	Licenses        *license.Manager
	Users           user.Repository
	Subscriptions   subscription.Repository
	Game            GameConfig
	// MLP là model nhận dạng mới (ưu tiên nếu khác nil).
	MLP *mlp.Model
	// CNN là model nhận dạng mới hơn (ưu tiên hơn MLP nếu khác nil).
	CNN *cnn.Model
	// CTC là model CNN-CTC mới nhất (ưu tiên hơn CNN nếu khác nil).
	CTC *ctc.Model
	// ReplyMode: "guess" (gửi đáp án), "skip" (không gửi, chỉ lưu mẫu),
	// "disable" (lỗi thì trả status 0 để client chuyển nhập tay).
	ReplyMode string
}

// Server là captcha service chạy local.
type Server struct {
	cfg      Config
	model    *ocr.Model
	mlp      *mlp.Model
	cnn      *cnn.Model
	ctc      *ctc.Model
	logger   *log.Logger
	limiter  *ipLimiter
	licenses       *license.Manager
	users          user.Repository
	subscriptions  subscription.Repository
	started        time.Time

	total  int64
	solved int64
	failed int64
}

// New khởi tạo server.
func New(cfg Config, model *ocr.Model, logger *log.Logger) *Server {
	if logger == nil {
		logger = log.New(io.Discard, "", 0)
	}
	cfg.Game = cfg.Game.Normalized()
	switch cfg.ReplyMode {
	case "guess", "skip", "disable", "collect":
	default:
		cfg.ReplyMode = "guess"
	}
	return &Server{
		cfg:      cfg,
		model:    model,
		mlp:      cfg.MLP,
		cnn:      cfg.CNN,
		ctc:      cfg.CTC,
		logger:   logger,
		limiter:  newIPLimiter(cfg.RateLimitPerMin),
		licenses:      cfg.Licenses,
		users:         cfg.Users,
		subscriptions: cfg.Subscriptions,
		started:       time.Now(),
	}
}

// Handler trả về http.Handler đã gắn middleware.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", s.handleHealth)
	mux.HandleFunc("GET /{$}", s.handleIndex)
	mux.HandleFunc("POST /{$}", s.handleRootPost)
	mux.HandleFunc("POST /deCaptcha", s.handleCaptcha)
	mux.HandleFunc("GET /v1/user/info", s.handleUserInfo)
	return s.recoverer(s.logRequests(mux))
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":         "ok",
		"model_loaded":   s.model != nil,
		"uptime_seconds": int64(time.Since(s.started).Seconds()),
		"requests":       atomic.LoadInt64(&s.total),
		"solved":         atomic.LoadInt64(&s.solved),
		"failed":         atomic.LoadInt64(&s.failed),
	})
}

func (s *Server) handleIndex(w http.ResponseWriter, r *http.Request) {
	if strings.Contains(r.Header.Get("Accept"), "text/html") {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		fmt.Fprintf(w, `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><title>Captcha Server</title>
<style>body{font-family:system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 16px}
code{background:#eee;padding:2px 6px;border-radius:4px}td{padding:4px 12px 4px 0}</style></head>
<body><h1>Captcha Server đang chạy</h1>
<table>
<tr><td>Model</td><td>%v</td></tr>
<tr><td>Thời gian chạy</td><td>%s</td></tr>
<tr><td>Tổng request</td><td>%d</td></tr>
<tr><td>Giải được</td><td>%d</td></tr>
<tr><td>Thất bại</td><td>%d</td></tr>
</table>
<p>Endpoint: <code>POST /</code> hoặc <code>POST /deCaptcha</code> (body mã hoá AES).<br>
Health check: <code>GET /healthz</code></p>
</body></html>`,
			s.model != nil,
			time.Since(s.started).Round(time.Second),
			atomic.LoadInt64(&s.total),
			atomic.LoadInt64(&s.solved),
			atomic.LoadInt64(&s.failed),
		)
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"service": "captcha-server",
		"status":  "ok",
		"endpoints": []string{
			"POST /",
			"POST /deCaptcha",
			"GET /healthz",
			"GET /v1/user/info?username=ten_tk",
			"POST / (msgType: getDefaultData|getPeriodCaptcha|getFishing|getAvData|saveAvData)",
		},
	})
}
