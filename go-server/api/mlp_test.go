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
	"testing"

	"captcha-server/go-server/infrastructure/license"
	"captcha-server/go-server/mlp"
	"captcha-server/go-server/protocol"
)

type mlpFixture struct {
	Bitmap string `json:"bitmap"`
	Expect string `json:"expect"`
	File   string `json:"file"`
}

func TestCaptchaMLPEndToEnd(t *testing.T) {
	model, err := mlp.Load("../../mlp_model.bin")
	if err != nil {
		t.Fatalf("load mlp: %v", err)
	}
	model.MinConfidence = 0.95

	raw, err := os.ReadFile("../mlp/testdata/holdout.json")
	if err != nil {
		t.Fatal(err)
	}
	var items []mlpFixture
	if err := json.Unmarshal(raw, &items); err != nil {
		t.Fatal(err)
	}

	// tìm 1 mẫu model tự tin
	var pick *mlpFixture
	var want string
	for i := range items {
		got, _, err := model.Solve(items[i].Bitmap)
		if err == nil {
			pick = &items[i]
			want = got
			break
		}
	}
	if pick == nil {
		t.Skip("không có mẫu confident")
	}

	lic, err := license.Open(filepath.Join(t.TempDir(), "licenses.json"))
	if err != nil {
		t.Fatal(err)
	}
	s := New(Config{
		AESKey:      []byte(protocol.DefaultKey),
		ReplyMode:   "guess",
		MLP:         model,
		Licenses:    lic,
		SaveSamples: false,
	}, nil, log.New(io.Discard, "", 0))
	ts := httptest.NewServer(s.Handler())
	defer ts.Close()

	reqBody := protocol.CaptchaRequest{CaptchaText: pick.Bitmap, UserName: "test"}
	plain, _ := json.Marshal(reqBody)
	body, _ := protocol.Encrypt(plain, []byte(protocol.DefaultKey))
	resp, err := http.Post(ts.URL+"/", "application/json", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	enc, _ := io.ReadAll(resp.Body)
	dec, err := protocol.Decrypt(enc, []byte(protocol.DefaultKey))
	if err != nil {
		t.Fatalf("decrypt: %v", err)
	}
	var out protocol.CaptchaResponse
	if err := json.Unmarshal(dec, &out); err != nil {
		t.Fatal(err)
	}
	if out.Status != 1 {
		t.Fatalf("status=%d msg=%q", out.Status, out.Message)
	}
	if out.Captcha != want {
		t.Fatalf("captcha=%q want=%q (file %s)", out.Captcha, want, pick.File)
	}
}
