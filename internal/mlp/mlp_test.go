package mlp

import (
	"encoding/json"
	"os"
	"testing"
)

type fixture struct {
	Bitmap string `json:"bitmap"`
	Expect string `json:"expect"`
	File   string `json:"file"`
}

func TestHoldout(t *testing.T) {
	model, err := Load("../../mlp_model.bin")
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	b, err := os.ReadFile("testdata/holdout.json")
	if err != nil {
		t.Fatalf("read fixtures: %v", err)
	}
	var items []fixture
	if err := json.Unmarshal(b, &items); err != nil {
		t.Fatalf("json: %v", err)
	}
	if len(items) == 0 {
		t.Fatal("không có fixture")
	}

	// Accuracy thô (không gating)
	raw := *model
	raw.MinConfidence = 0
	rawOK := 0
	for _, it := range items {
		got, _, err := raw.Solve(it.Bitmap)
		if err != nil {
			t.Fatalf("%s: %v", it.File, err)
		}
		if got == it.Expect {
			rawOK++
		}
	}
	rawAcc := float64(rawOK) / float64(len(items))
	t.Logf("raw acc %.3f (%d/%d)", rawAcc, rawOK, len(items))

	// Gating
	answered, correct := 0, 0
	for _, it := range items {
		got, conf, err := model.Solve(it.Bitmap)
		if err == ErrLowConfidence {
			continue
		}
		if err != nil {
			t.Fatalf("%s: %v", it.File, err)
		}
		answered++
		if got == it.Expect {
			correct++
		}
		_ = conf
	}
	coverage := float64(answered) / float64(len(items))
	precision := 0.0
	if answered > 0 {
		precision = float64(correct) / float64(answered)
	}
	t.Logf("gated coverage %.3f (%d/%d), precision %.3f (%d/%d)", coverage, answered, len(items), precision, correct, answered)

	if rawAcc < 0.70 {
		t.Fatalf("raw accuracy %.3f < 0.70", rawAcc)
	}
	if coverage < 0.40 {
		t.Fatalf("coverage %.3f < 0.40", coverage)
	}
	if precision < 0.90 {
		t.Fatalf("precision %.3f < 0.90", precision)
	}
}

// TestNew40 đánh giá trên 40 ảnh hoàn toàn chưa từng dùng để train.
// Khác với TestHoldout (40 ảnh cũ nằm trong labels.json), đây là test sạch.
func TestNew40(t *testing.T) {
	model, err := Load("../../mlp_model.bin")
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	b, err := os.ReadFile("testdata/new40.json")
	if err != nil {
		t.Fatalf("read fixtures: %v", err)
	}
	var items []fixture
	if err := json.Unmarshal(b, &items); err != nil {
		t.Fatalf("json: %v", err)
	}
	if len(items) == 0 {
		t.Fatal("không có fixture")
	}

	raw := *model
	raw.MinConfidence = 0
	rawOK := 0
	for _, it := range items {
		got, _, err := raw.Solve(it.Bitmap)
		if err != nil {
			t.Fatalf("%s: %v", it.File, err)
		}
		if got == it.Expect {
			rawOK++
		}
	}
	rawAcc := float64(rawOK) / float64(len(items))
	t.Logf("raw acc %.3f (%d/%d)", rawAcc, rawOK, len(items))

	answered, correct := 0, 0
	for _, it := range items {
		got, _, err := model.Solve(it.Bitmap)
		if err == ErrLowConfidence {
			continue
		}
		if err != nil {
			t.Fatalf("%s: %v", it.File, err)
		}
		answered++
		if got == it.Expect {
			correct++
		}
	}
	coverage := float64(answered) / float64(len(items))
	precision := 0.0
	if answered > 0 {
		precision = float64(correct) / float64(answered)
	}
	t.Logf("gated coverage %.3f (%d/%d), precision %.3f (%d/%d)", coverage, answered, len(items), precision, correct, answered)

	if rawAcc < 0.75 {
		t.Fatalf("raw accuracy %.3f < 0.75", rawAcc)
	}
	if coverage < 0.50 {
		t.Fatalf("coverage %.3f < 0.50", coverage)
	}
	if precision < 0.90 {
		t.Fatalf("precision %.3f < 0.90", precision)
	}
}

func TestUnsupportedLength(t *testing.T) {
	model, err := Load("../../mlp_model.bin")
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := model.Solve("0101"); err != ErrUnsupported {
		t.Fatalf("got %v, want ErrUnsupported", err)
	}
}
