package api

import (
	"bytes"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"captcha-server/internal/license"
	"captcha-server/internal/ocr"
	"captcha-server/internal/protocol"
)

func newTestServer(t *testing.T) *httptest.Server {
	t.Helper()

	modelBytes, err := os.ReadFile("../../captcha.bin")
	if err != nil {
		t.Fatalf("đọc captcha.bin: %v", err)
	}
	model, err := ocr.LoadBytes(modelBytes)
	if err != nil {
		t.Fatalf("LoadBytes: %v", err)
	}

	lic, err := license.Open(filepath.Join(t.TempDir(), "licenses.json"))
	if err != nil {
		t.Fatalf("license.Open: %v", err)
	}

	s := New(Config{
		AESKey:          []byte(protocol.DefaultKey),
		SaveSamples:     false,
		Bitmap:          ocr.Config{Height: 12, InkChar: '0'},
		RateLimitPerMin: 0,
		Licenses:        lic,
	}, model, log.New(io.Discard, "", 0))

	ts := httptest.NewServer(s.Handler())
	t.Cleanup(ts.Close)
	return ts
}

func loadFixture(t *testing.T, pattern string) (string, string) {
	t.Helper()

	files, err := filepath.Glob(pattern)
	if err != nil || len(files) == 0 {
		t.Fatalf("không thấy fixture %q", pattern)
	}
	raw, err := os.ReadFile(files[0])
	if err != nil {
		t.Fatalf("đọc fixture: %v", err)
	}
	base := filepath.Base(files[0])
	expect := strings.SplitN(base, "_", 2)[0]
	return strings.TrimSpace(string(raw)), expect
}

func callCaptcha(t *testing.T, ts *httptest.Server, bitmap string) protocol.CaptchaResponse {
	t.Helper()

	reqBody := protocol.CaptchaRequest{
		CaptchaText:           bitmap,
		UserName:              "test-user",
		Memory:                12345,
		ProviderAndClientType: "provider:client:type",
		Platform:              "nokia",
	}
	plain, err := json.Marshal(reqBody)
	if err != nil {
		t.Fatal(err)
	}
	body, err := protocol.Encrypt(plain, []byte(protocol.DefaultKey))
	if err != nil {
		t.Fatal(err)
	}

	resp, err := http.Post(ts.URL+"/", "application/json", bytes.NewReader(body))
	if err != nil {
		t.Fatalf("POST: %v", err)
	}
	defer resp.Body.Close()

	enc, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	dec, err := protocol.Decrypt(enc, []byte(protocol.DefaultKey))
	if err != nil {
		t.Fatalf("giải mã response: %v", err)
	}

	var out protocol.CaptchaResponse
	if err := json.Unmarshal(dec, &out); err != nil {
		t.Fatalf("JSON response: %v (%s)", err, dec)
	}
	return out
}

func TestCaptchaEndToEnd(t *testing.T) {
	ts := newTestServer(t)
	bitmap, expect := loadFixture(t, "../ocr/testdata/1234_*.txt")

	out := callCaptcha(t, ts, bitmap)
	if out.Status != 1 {
		t.Fatalf("status=%d message=%q", out.Status, out.Message)
	}
	if out.Captcha != expect {
		t.Fatalf("captcha=%q want=%q", out.Captcha, expect)
	}
}

func TestBadCiphertext(t *testing.T) {
	ts := newTestServer(t)

	resp, err := http.Post(ts.URL+"/", "application/json", strings.NewReader("khong-phai-base64"))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()

	enc, _ := io.ReadAll(resp.Body)
	dec, err := protocol.Decrypt(enc, []byte(protocol.DefaultKey))
	if err != nil {
		t.Fatalf("response phải là JSON mã hoá: %v", err)
	}
	var out protocol.CaptchaResponse
	if err := json.Unmarshal(dec, &out); err != nil {
		t.Fatal(err)
	}
	if out.Status != 0 {
		t.Fatalf("status=%d, mong đợi 0", out.Status)
	}
}

func TestUserInfo(t *testing.T) {
	ts := newTestServer(t)

	resp, err := http.Get(ts.URL + "/v1/user/info?username=abc")
	if err != nil {
		t.Fatalf("GET: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status=%d", resp.StatusCode)
	}

	var info license.Info
	if err := json.NewDecoder(resp.Body).Decode(&info); err != nil {
		t.Fatalf("JSON: %v", err)
	}
	if info.Source != "default" {
		t.Errorf("source=%q", info.Source)
	}
	if !info.Diamond.Enabled || !info.Diamond.Valid || info.Diamond.DaysLeft != 30 {
		t.Errorf("diamond=%+v", info.Diamond)
	}
}

func TestUserInfoMissingUsername(t *testing.T) {
	ts := newTestServer(t)

	resp, err := http.Get(ts.URL + "/v1/user/info")
	if err != nil {
		t.Fatalf("GET: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("status=%d, mong đợi 400", resp.StatusCode)
	}
}
