package api

import (
	"encoding/json"
	"io"
	"log"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"captcha-server/go-server/ctc"
	"captcha-server/go-server/infrastructure/license"
	"captcha-server/go-server/protocol"
)

type ctcFixture struct {
	File   string `json:"file"`
	Bitmap string `json:"bitmap"`
	Expect string `json:"expect"`
}

func TestCaptchaCTCEndToEnd(t *testing.T) {
	model, err := ctc.Load("../../ctc_model.bin")
	if err != nil {
		t.Fatalf("load ctc: %v", err)
	}
	model.MinConfidence = 0.6

	raw, err := os.ReadFile("../ctc/testdata/samples.json")
	if err != nil {
		t.Fatal(err)
	}
	var items []ctcFixture
	if err := json.Unmarshal(raw, &items); err != nil {
		t.Fatal(err)
	}

	// Chọn mẫu đầu tiên model tự tin, để test đúng đường trả đáp án.
	var pick *ctcFixture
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
		CTC:         model,
		Licenses:    lic,
		SaveSamples: false,
	}, nil, log.New(io.Discard, "", 0))
	ts := httptest.NewServer(s.Handler())
	t.Cleanup(ts.Close)

	out := callCaptcha(t, ts, pick.Bitmap)
	if out.Status != 1 {
		t.Fatalf("status=%d msg=%q", out.Status, out.Message)
	}
	if out.Captcha != want {
		t.Fatalf("captcha=%q want=%q (file %s)", out.Captcha, want, pick.File)
	}
}
