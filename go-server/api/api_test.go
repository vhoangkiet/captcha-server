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

	"captcha-server/go-server/infrastructure/license"
	"captcha-server/go-server/ocr"
	"captcha-server/go-server/protocol"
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

// callAction gửi request theo đúng protocol msgType + key của từng action.
// payload = nil nghĩa là body plain "get" (getDefaultData).
func callAction(t *testing.T, ts *httptest.Server, action string, key []byte, payload any) map[string]any {
	t.Helper()

	var body []byte
	if payload == nil {
		body = []byte("get")
	} else {
		plain, err := json.Marshal(payload)
		if err != nil {
			t.Fatal(err)
		}
		body, err = protocol.Encrypt(plain, key)
		if err != nil {
			t.Fatal(err)
		}
	}

	req, err := http.NewRequest(http.MethodPost, ts.URL+"/", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("msgType", action)
	req.Header.Set("Content-Type", "application/json; charset=utf-8")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("%s: %v", action, err)
	}
	defer resp.Body.Close()

	enc, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	dec, err := protocol.Decrypt(enc, key)
	if err != nil {
		t.Fatalf("%s: giải mã response: %v", action, err)
	}
	var out map[string]any
	if err := json.Unmarshal(dec, &out); err != nil {
		t.Fatalf("%s: JSON response: %v (%s)", action, err, dec)
	}
	return out
}

func TestGetDefaultData(t *testing.T) {
	ts := newTestServer(t)

	out := callAction(t, ts, "getDefaultData", []byte(protocol.DefaultKey), nil)
	if out["version"] != "Avatar26118" {
		t.Errorf("version=%v", out["version"])
	}
	if out["isEventSupport"] != true {
		t.Errorf("isEventSupport=%v", out["isEventSupport"])
	}
	if out["listMap"] != "0" || out["listMenu"] != "Auto-0" {
		t.Errorf("listMap=%v listMenu=%v", out["listMap"], out["listMenu"])
	}
	if _, ok := out["farmCodeData"].(map[string]any); !ok {
		t.Errorf("farmCodeData phải là object, got %T", out["farmCodeData"])
	}
	if _, ok := out["eventMatchingNoti"].([]any); !ok {
		t.Errorf("eventMatchingNoti phải là array, got %T", out["eventMatchingNoti"])
	}
}

func TestGetPeriodCaptcha(t *testing.T) {
	ts := newTestServer(t)
	key := derivedKey("_getPeriodCaptcha")

	out := callAction(t, ts, "getPeriodCaptcha", key, map[string]any{
		"time": 1712345678901, "userName": "test",
	})
	if int64(out["time"].(float64)) != 1712345678901 {
		t.Errorf("time=%v, phải echo đúng", out["time"])
	}
	if out["message"] == "" {
		t.Error("message rỗng")
	}
}

func TestGetFishing(t *testing.T) {
	ts := newTestServer(t)
	key := derivedKey("_getFishing")

	out := callAction(t, ts, "getFishing", key, map[string]any{
		"time": 1712345678902, "userName": "test",
	})
	if int64(out["time"].(float64)) != 1712345678902 {
		t.Errorf("time=%v", out["time"])
	}
	if out["status"].(float64) != 1 {
		t.Errorf("status=%v", out["status"])
	}
	if c, ok := out["color2"].([]any); !ok || len(c) != 3 {
		t.Errorf("color2=%v", out["color2"])
	}
}

func TestGetAvData(t *testing.T) {
	ts := newTestServer(t)
	key := derivedKey("_getAvData")

	out := callAction(t, ts, "getAvData", key, map[string]any{
		"time": 1712345678903,
	})
	if int64(out["time"].(float64)) != 1712345678903 {
		t.Errorf("time=%v", out["time"])
	}
	if _, ok := out["english"].([]any); !ok {
		t.Errorf("english phải là array, got %T", out["english"])
	}
	if _, ok := out["vietnam"].([]any); !ok {
		t.Errorf("vietnam phải là array, got %T", out["vietnam"])
	}
}

func TestSaveAvData(t *testing.T) {
	ts := newTestServer(t)
	key := derivedKey("_saveAvData")

	out := callAction(t, ts, "saveAvData", key, map[string]any{
		"time": 1712345678904, "question": "hello", "answer": "xin chào", "type": "vietnam",
	})
	if out["status"].(float64) != 1 {
		t.Errorf("status=%v", out["status"])
	}
}

func TestUnknownAction(t *testing.T) {
	ts := newTestServer(t)

	out := callAction(t, ts, "khongTonTai", []byte(protocol.DefaultKey), map[string]any{})
	if out["status"].(float64) != 0 {
		t.Errorf("status=%v, mong đợi 0", out["status"])
	}
}

func TestSkipModeCollectsWithoutAnswer(t *testing.T) {
	modelBytes, err := os.ReadFile("../../captcha.bin")
	if err != nil {
		t.Fatal(err)
	}
	model, err := ocr.LoadBytes(modelBytes)
	if err != nil {
		t.Fatal(err)
	}
	lic, err := license.Open(filepath.Join(t.TempDir(), "licenses.json"))
	if err != nil {
		t.Fatal(err)
	}

	dir := t.TempDir()
	s := New(Config{
		AESKey:      []byte(protocol.DefaultKey),
		SaveSamples: true,
		SamplesDir:  dir,
		ReplyMode:   "skip",
		Bitmap:      ocr.Config{Height: 12, InkChar: '0'},
		Licenses:    lic,
	}, model, log.New(io.Discard, "", 0))

	ts := httptest.NewServer(s.Handler())
	defer ts.Close()

	bitmap, _ := loadFixture(t, "../ocr/testdata/1234_*.txt")
	plain, err := json.Marshal(protocol.CaptchaRequest{CaptchaText: bitmap, UserName: "test"})
	if err != nil {
		t.Fatal(err)
	}
	body, err := protocol.Encrypt(plain, []byte(protocol.DefaultKey))
	if err != nil {
		t.Fatal(err)
	}
	req, err := http.NewRequest(http.MethodPost, ts.URL+"/", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("msgType", "deCaptcha")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("status=%d, mong đợi 503", resp.StatusCode)
	}

	files, err := filepath.Glob(filepath.Join(dir, "*", "*.json"))
	if err != nil {
		t.Fatal(err)
	}
	if len(files) == 0 {
		t.Fatal("skip mode phải lưu sample")
	}
}
