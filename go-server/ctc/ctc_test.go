package ctc

import (
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
)

type fixture struct {
	File   string `json:"file"`
	Bitmap string `json:"bitmap"`
	Expect string `json:"expect"`
}

func loadFixture(t *testing.T) []fixture {
	t.Helper()
	raw, err := os.ReadFile("testdata/samples.json")
	if err != nil {
		t.Fatalf("đọc fixture: %v", err)
	}
	var items []fixture
	if err := json.Unmarshal(raw, &items); err != nil {
		t.Fatalf("JSON fixture: %v", err)
	}
	if len(items) == 0 {
		t.Fatal("fixture rỗng")
	}
	return items
}

func loadTestModel(t *testing.T) *Model {
	t.Helper()
	m, err := Load("../../ctc_model.bin")
	if err != nil {
		t.Fatalf("nạp model CTC: %v", err)
	}
	return m
}

func TestSolveFixtures(t *testing.T) {
	m := loadTestModel(t)
	m.MinConfidence = 0
	items := loadFixture(t)

	ok := 0
	for _, it := range items {
		got, _, err := m.Solve(it.Bitmap)
		if err != nil {
			t.Errorf("%s: %v", it.File, err)
			continue
		}
		if got != it.Expect {
			t.Errorf("%s: got %q want %q", it.File, got, it.Expect)
			continue
		}
		ok++
	}
	if acc := float64(ok) / float64(len(items)); acc < 0.98 {
		t.Fatalf("accuracy %.3f < 0.98 (%d/%d)", acc, ok, len(items))
	}
}

func TestTextToAnswer(t *testing.T) {
	cases := map[string]string{
		"730bốn": "7304",
		"7304":   "7304",
		"239ốột": "2391", // "một" bị đọc lệch
		"417bmn": "4174", // "bốn" bị đọc lệch
		"501bảa": "5013", // "ba", không được map thành "bảy"
		"938bảa": "9383",
	}
	for in, want := range cases {
		got, ok := textToAnswer(in)
		if !ok || got != want {
			t.Errorf("textToAnswer(%q) = %q,%v; want %q", in, got, ok, want)
		}
	}
	if _, ok := textToAnswer("730xyz"); ok {
		t.Error("textToAnswer phải fail với từ lạ")
	}
}

func TestUnsupported(t *testing.T) {
	m := loadTestModel(t)
	if _, _, err := m.Solve(strings.Repeat("1", Width*Height)); !errors.Is(err, ErrUnsupported) {
		t.Fatalf("ảnh trắng: err=%v, muốn ErrUnsupported", err)
	}
	if _, _, err := m.Solve("0101"); !errors.Is(err, ErrUnsupported) {
		t.Fatalf("bitmap sai cỡ: err=%v, muốn ErrUnsupported", err)
	}
}

func TestLowConfidence(t *testing.T) {
	m := loadTestModel(t)
	m.MinConfidence = 1.1
	items := loadFixture(t)
	if _, _, err := m.Solve(items[0].Bitmap); !errors.Is(err, ErrLowConfidence) {
		t.Fatalf("err=%v, muốn ErrLowConfidence", err)
	}
}

func BenchmarkSolve(b *testing.B) {
	m, err := Load("../../ctc_model.bin")
	if err != nil {
		b.Fatalf("nạp model CTC: %v", err)
	}
	m.MinConfidence = 0
	raw, err := os.ReadFile("testdata/samples.json")
	if err != nil {
		b.Fatal(err)
	}
	var items []fixture
	if err := json.Unmarshal(raw, &items); err != nil {
		b.Fatal(err)
	}
	bitmap := items[0].Bitmap
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, _, err := m.Solve(bitmap); err != nil {
			b.Fatal(err)
		}
	}
}
