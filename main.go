package main

import (
	"context"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	"captcha-server/go-server/api"
	"captcha-server/go-server/cnn"
	"captcha-server/go-server/ctc"
	"captcha-server/go-server/hosts"
	"captcha-server/go-server/infrastructure/persistence/json"
	"captcha-server/go-server/infrastructure/license"
	"captcha-server/go-server/mlp"
	"captcha-server/go-server/ocr"
)

const version = "0.1.0"

func main() {
	base := baseDir()
	cfgPath := flag.String("config", filepath.Join(base, "config.json"), "đường dẫn tới config.json")
	addrOverride := flag.String("addr", "", "ghi đè địa chỉ lắng nghe, ví dụ 127.0.0.1:8686")
	openBrowser := flag.Bool("open", false, "mở trang trạng thái bằng trình duyệt khi khởi động")
	collectOnly := flag.Bool("collect", false, "chế độ chỉ thu mẫu captcha (không gửi đáp án)")
	hostsBind := flag.Bool("hosts-bind", false, "thêm domain -> 127.0.0.1 vào hosts rồi thoát (cần root/admin)")
	hostsUnbind := flag.Bool("hosts-unbind", false, "xoá domain khỏi hosts rồi thoát (cần root/admin)")
	hostsStatus := flag.Bool("hosts-status", false, "in trạng thái bind hosts rồi thoát")
	autoBind := flag.Bool("bind", false, "tự bind hosts khi chạy và unbind khi thoát")
	domain := flag.String("domain", "upxu.net", "domain cần bind vào hosts")
	flag.Parse()

	if *hostsStatus {
		ok, err := hosts.IsBound(*domain)
		if err != nil {
			fatal(err)
		}
		if ok {
			fmt.Printf("%s đang được bind -> 127.0.0.1 (%s)\n", *domain, hosts.Path())
		} else {
			fmt.Printf("%s CHƯA bind (%s)\n", *domain, hosts.Path())
		}
		return
	}
	if *hostsBind {
		if err := hosts.Bind(*domain); err != nil {
			fatal(err)
		}
		fmt.Printf("Đã bind %s -> 127.0.0.1 (%s)\n", *domain, hosts.Path())
		return
	}
	if *hostsUnbind {
		if err := hosts.Unbind(*domain); err != nil {
			fatal(err)
		}
		fmt.Printf("Đã unbind %s (%s)\n", *domain, hosts.Path())
		return
	}
	if *autoBind {
		if err := hosts.Bind(*domain); err != nil {
			fatal(fmt.Errorf("bind hosts: %w", err))
		}
		defer func() { _ = hosts.Unbind(*domain) }()
	}

	cfgPathAbs, err := filepath.Abs(*cfgPath)
	if err != nil {
		fatal(err)
	}
	cfg, err := loadConfig(cfgPathAbs)
	if err != nil {
		fatal(err)
	}
	if *collectOnly {
		cfg.ReplyMode = "collect"
	}

	base = filepath.Dir(cfgPathAbs)
	logger, closeLog := newLogger(resolve(base, cfg.LogDir))
	defer closeLog()

	modelPath := resolve(base, cfg.ModelPath)
	model, modelSrc, err := loadModel(modelPath)
	if err != nil {
		fatal(fmt.Errorf("nạp model: %w", err))
	}

	var mlpModel *mlp.Model
	mlpSrc := "off"
	if cfg.Solver == "mlp" {
		mlpModel, mlpSrc, err = loadMLP(resolve(base, cfg.MLPModelPath))
		if err != nil {
			fatal(fmt.Errorf("nạp model MLP: %w", err))
		}
		mlpModel.MinConfidence = float32(cfg.MinConfidence)
	}

	var cnnModel *cnn.Model
	cnnSrc := "off"
	if cfg.Solver == "cnn" {
		cnnModel, err = cnn.Load(resolve(base, cfg.CNNModelPath))
		if err != nil {
			fatal(fmt.Errorf("nạp model CNN: %w", err))
		}
		cnnModel.MinConfidence = float32(cfg.MinConfidence)
		cnnSrc = resolve(base, cfg.CNNModelPath)
	}

	var ctcModel *ctc.Model
	ctcSrc := "off"
	if cfg.Solver == "ctc" {
		ctcModel, ctcSrc, err = loadCTC(resolve(base, cfg.CTCModelPath))
		if err != nil {
			fatal(fmt.Errorf("nạp model CTC: %w", err))
		}
		ctcModel.MinConfidence = float32(cfg.MinConfidence)
	}

	licenses, err := license.Open(resolve(base, cfg.LicensesPath))
	if err != nil {
		fatal(fmt.Errorf("nạp licenses: %w", err))
	}

	usersRepo, err := jsonstore.NewUserRepository(resolve(base, "users.json"))
	if err != nil {
		fatal(fmt.Errorf("nạp users: %w", err))
	}
	subscriptionsRepo, err := jsonstore.NewSubscriptionRepository(resolve(base, "subscriptions.json"))
	if err != nil {
		fatal(fmt.Errorf("nạp subscriptions: %w", err))
	}

	bitmapCfg := ocr.Config{
		Height:   cfg.Bitmap.Height,
		InkChar:  cfg.Bitmap.InkChar[0],
		Robust:   cfg.Bitmap.Robust,
		MinScore: cfg.Bitmap.MinScore,
	}

	srvAPI := api.New(api.Config{
		AESKey:          []byte(cfg.AESKey),
		SaveSamples:     cfg.SaveSamples,
		SamplesDir:      resolve(base, cfg.SamplesDir),
		RateLimitPerMin: cfg.RateLimitPerMinute,
		Bitmap:          bitmapCfg,
		Licenses:        licenses,
		Users:           usersRepo,
		Subscriptions:   subscriptionsRepo,
		Game:            cfg.Game,
		ReplyMode:       cfg.ReplyMode,
		MLP:             mlpModel,
		CNN:             cnnModel,
		CTC:             ctcModel,
	}, model, logger)

	addr := *addrOverride
	if addr == "" {
		addr = fmt.Sprintf("%s:%d", cfg.Host, cfg.Port)
	}

	ln, err := net.Listen("tcp", addr)
	if err != nil {
		fatal(fmt.Errorf("không mở được %s: %w", addr, err))
	}
	url := "http://" + displayAddr(ln.Addr().String())

	printBanner(url, cfgPathAbs, modelSrc, mlpSrc, cnnSrc, ctcSrc, model, cfg)

	srv := &http.Server{
		Handler:           srvAPI.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       90 * time.Second,
	}

	go func() {
		sig := make(chan os.Signal, 1)
		signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
		<-sig
		fmt.Println("\nĐang dừng server...")
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	}()

	if *openBrowser {
		openURL(url)
	}

	if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
		fatal(err)
	}
}

func printBanner(url, cfgPath, modelSrc, mlpSrc, cnnSrc, ctcSrc string, m *ocr.Model, cfg config) {
	fmt.Printf("Captcha Server v%s\n", version)
	fmt.Println(strings.Repeat("-", 56))
	fmt.Printf("  Địa chỉ : %s\n", url)
	fmt.Printf("  Model   : %s (%dx%d chữ số, %dx%d chữ)\n",
		modelSrc, m.GlyphW, m.GlyphH, m.LastW, m.GlyphH)
	switch cfg.Solver {
	case "mlp":
		fmt.Printf("  Solver  : MLP (%s, min_conf=%.2f)\n", mlpSrc, cfg.MinConfidence)
	case "cnn":
		fmt.Printf("  Solver  : CNN (%s, min_conf=%.2f)\n", cnnSrc, cfg.MinConfidence)
	case "ctc":
		fmt.Printf("  Solver  : CTC (%s, min_conf=%.2f)\n", ctcSrc, cfg.MinConfidence)
	default:
		fmt.Printf("  Solver  : NST template\n")
	}
	if cfg.ReplyMode == "collect" || cfg.ReplyMode == "skip" {
		fmt.Printf("  Chế độ  : THU MẪU (chỉ lưu captcha, không gửi đáp án)\n")
	}
	fmt.Printf("  Config  : %s\n", cfgPath)
	fmt.Printf("  Log     : %s\n", resolve(filepath.Dir(cfgPath), cfg.LogDir))
	fmt.Printf("  Samples : %s (save_samples=%v)\n",
		resolve(filepath.Dir(cfgPath), cfg.SamplesDir), cfg.SaveSamples)
	fmt.Printf("  License : %s\n", resolve(filepath.Dir(cfgPath), cfg.LicensesPath))
	fmt.Printf("  Xác thực: đang MỞ (nhận mọi request)\n")
	fmt.Println(strings.Repeat("-", 56))
	fmt.Println("  POST / hoặc POST /deCaptcha   - giải captcha")
	fmt.Println("  GET  /healthz                - kiểm tra sống")
	fmt.Println("  GET  /v1/user/info?username= - trạng thái kim cương")
	fmt.Println("  Ctrl+C để dừng.")
	fmt.Println()
}

func displayAddr(a string) string {
	host, port, err := net.SplitHostPort(a)
	if err != nil {
		return a
	}
	if host == "" || host == "0.0.0.0" || host == "::" || host == "[::]" {
		host = "127.0.0.1"
	}
	return net.JoinHostPort(host, port)
}

func openURL(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	_ = cmd.Start()
}

func baseDir() string {
	if exe, err := os.Executable(); err == nil {
		dir := filepath.Dir(exe)
		// `go run` đặt binary trong thư mục tạm, dùng cwd cho tiện.
		if !strings.Contains(dir, "go-build") {
			return dir
		}
	}
	if wd, err := os.Getwd(); err == nil {
		return wd
	}
	return "."
}

func resolve(base, p string) string {
	if p == "" {
		return base
	}
	if filepath.IsAbs(p) {
		return p
	}
	return filepath.Join(base, p)
}

func fatal(err error) {
	fmt.Fprintln(os.Stderr, "LỖI:", err)
	if isTerminal() {
		fmt.Fprintln(os.Stderr, "Nhấn Enter để thoát...")
		_, _ = fmt.Scanln()
	}
	os.Exit(1)
}

func isTerminal() bool {
	fi, err := os.Stdin.Stat()
	return err == nil && fi.Mode()&os.ModeCharDevice != 0
}
