package ocr

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func loadTestModel(t *testing.T) *Model {
	t.Helper()
	b, err := os.ReadFile("../../captcha.bin")
	if err != nil {
		t.Fatalf("đọc captcha.bin: %v", err)
	}
	m, err := LoadBytes(b)
	if err != nil {
		t.Fatalf("LoadBytes: %v", err)
	}
	return m
}

func TestSolveFixtures(t *testing.T) {
	model := loadTestModel(t)

	entries, err := os.ReadDir("testdata")
	if err != nil {
		t.Fatalf("đọc testdata: %v", err)
	}

	checked := 0
	for _, e := range entries {
		name := e.Name()
		if e.IsDir() || !strings.HasSuffix(name, ".txt") {
			continue
		}
		expect := strings.SplitN(name, "_", 2)[0]

		raw, err := os.ReadFile(filepath.Join("testdata", name))
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		bitmap := strings.TrimSpace(string(raw))

		for _, height := range []int{12, 0} {
			res, err := model.Solve(bitmap, Config{Height: height, InkChar: '0'})
			if err != nil {
				t.Fatalf("%s (height=%d): %v", name, height, err)
			}
			if res.Text != expect {
				t.Errorf("%s (height=%d): got=%s want=%s score=%d w=%d h=%d",
					name, height, res.Text, expect, res.Score, res.Width, res.Height)
			}
			checked++
		}
	}
	if checked == 0 {
		t.Fatal("không có fixture nào")
	}
	t.Logf("đã kiểm tra %d trường hợp", checked)
}

func TestRejectEmpty(t *testing.T) {
	model := loadTestModel(t)
	if _, err := model.Solve("", Config{InkChar: '0'}); err == nil {
		t.Fatal("mong đợi lỗi với bitmap rỗng")
	}
}

// Nếu config height không chia hết độ dài bitmap (client đổi độ phân giải),
// Solve phải fallback sang tự dò.
func TestFallbackHeight(t *testing.T) {
	model := loadTestModel(t)

	raw, err := os.ReadFile("testdata/1234_25.txt")
	if err != nil {
		t.Fatal(err)
	}
	res, err := model.Solve(strings.TrimSpace(string(raw)), Config{Height: 20, InkChar: '0'})
	if err != nil {
		t.Fatalf("Solve: %v", err)
	}
	if res.Text != "1234" {
		t.Fatalf("got=%s want=1234 (w=%d h=%d)", res.Text, res.Width, res.Height)
	}
}
