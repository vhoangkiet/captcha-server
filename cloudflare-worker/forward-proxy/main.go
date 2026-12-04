// Forward proxy nhỏ: nhận http://upxu.net:80 trên máy local, đổi Host thành
// captcha.kietvh.io.vn rồi forward sang Cloudflare Worker.
//
// Build Windows (không cần cài gì):
//
//	GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" \
//	  -o dist/forward-proxy.exe ./cloudflare-worker/forward-proxy
//
// Chạy trên Windows: chuột phải forward-proxy.bat -> Run as administrator.
package main

import (
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"
)

var hopHeaders = []string{
	"Connection",
	"Proxy-Connection",
	"Keep-Alive",
	"Proxy-Authenticate",
	"Proxy-Authorization",
	"Te",
	"Trailer",
	"Transfer-Encoding",
	"Upgrade",
}

func main() {
	listen := flag.String("listen", "127.0.0.1:80", "địa chỉ lắng nghe, ví dụ 127.0.0.1:80")
	target := flag.String("target", "http://captcha.kietvh.io.vn", "URL Worker đích")
	timeout := flag.Duration("timeout", 60*time.Second, "timeout mỗi request")
	userAgent := flag.String("user-agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36", "User-Agent gửi lên Worker (J2ME không gửi UA nên Cloudflare dễ 403)")
	flag.Parse()

	targetURL, err := url.Parse(*target)
	if err != nil || targetURL.Scheme == "" || targetURL.Host == "" {
		log.Fatalf("target không hợp lệ: %q", *target)
	}

	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	transport.MaxIdleConns = 100
	transport.IdleConnTimeout = 90 * time.Second
	transport.TLSHandshakeTimeout = 10 * time.Second

	client := &http.Client{
		Timeout:   *timeout,
		Transport: transport,
		// Không tự theo redirect; trả nguyên 3xx cho client.
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		u := *targetURL
		u.Path = singleJoiningSlash(targetURL.Path, r.URL.Path)
		u.RawQuery = r.URL.RawQuery

		req, err := http.NewRequestWithContext(r.Context(), r.Method, u.String(), r.Body)
		if err != nil {
			http.Error(w, "proxy: "+err.Error(), http.StatusBadGateway)
			return
		}
		req.Host = targetURL.Host // đổi Host header
		req.ContentLength = r.ContentLength
		copyHeader(req.Header, r.Header)
		removeHopHeaders(req.Header)
		// Client J2ME không gửi User-Agent; Cloudflare Bot Fight/Browser Integrity
		// có thể trả 403. Gửi UA giống trình duyệt để tránh bị chặn oan.
		if *userAgent != "" {
			req.Header.Set("User-Agent", *userAgent)
		}
		if req.Header.Get("Accept") == "" {
			req.Header.Set("Accept", "*/*")
		}

		resp, err := client.Do(req)
		if err != nil {
			log.Printf("%s %s -> lỗi: %v", r.Method, r.URL.Path, err)
			http.Error(w, "proxy: "+err.Error(), http.StatusBadGateway)
			return
		}
		defer resp.Body.Close()

		copyHeader(w.Header(), resp.Header)
		removeHopHeaders(w.Header())
		if resp.StatusCode >= 400 {
			// Log body lỗi (Cloudflare WAF/403...) để dễ chẩn đoán.
			body, _ := io.ReadAll(resp.Body)
			log.Printf("upstream %d (client UA=%q): %s", resp.StatusCode, r.Header.Get("User-Agent"), oneLine(body))
			w.WriteHeader(resp.StatusCode)
			_, _ = w.Write(body)
			return
		}
		w.WriteHeader(resp.StatusCode)
		if _, err := io.Copy(w, resp.Body); err != nil {
			log.Printf("%s %s -> copy lỗi: %v", r.Method, r.URL.Path, err)
		}
		log.Printf("%s %s -> %d (%s)", r.Method, r.URL.Path, resp.StatusCode, time.Since(start).Round(time.Millisecond))
	})

	fmt.Printf("forward http://%s -> %s (Host: %s)\n", *listen, targetURL.String(), targetURL.Host)
	fmt.Println("Nhấn Ctrl+C để dừng.")
	if err := http.ListenAndServe(*listen, handler); err != nil {
		msg := err.Error()
		if strings.Contains(msg, "permission denied") || strings.Contains(msg, "Access is denied") {
			log.Fatalf("không bind được %s: cần chạy bằng Administrator / Run as administrator", *listen)
		}
		log.Fatal(err)
	}
}

func singleJoiningSlash(a, b string) string {
	aslash := strings.HasSuffix(a, "/")
	bslash := strings.HasPrefix(b, "/")
	switch {
	case aslash && bslash:
		return a + b[1:]
	case !aslash && !bslash:
		return a + "/" + b
	}
	return a + b
}

func copyHeader(dst, src http.Header) {
	for k, vv := range src {
		for _, v := range vv {
			dst.Add(k, v)
		}
	}
}

func oneLine(b []byte) string {
	s := strings.Join(strings.Fields(string(b)), " ")
	if len(s) > 800 {
		s = s[:800] + "..."
	}
	return s
}

func removeHopHeaders(h http.Header) {
	for _, f := range h.Values("Connection") {
		for _, sf := range strings.Split(f, ",") {
			if sf = strings.TrimSpace(sf); sf != "" {
				h.Del(sf)
			}
		}
	}
	for _, k := range hopHeaders {
		h.Del(k)
	}
}
