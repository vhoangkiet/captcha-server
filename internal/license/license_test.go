package license

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestDefaultLicense(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "licenses.json")

	m, err := Open(path)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("file chưa được tạo: %v", err)
	}

	info := m.Info("bat_ky_ai")
	if info.Source != "default" {
		t.Fatalf("source=%q, mong đợi default", info.Source)
	}
	if !info.Diamond.Enabled || !info.Diamond.Valid {
		t.Fatalf("kim cương phải bật: %+v", info.Diamond)
	}
	if info.Diamond.DaysLeft != 30 {
		t.Fatalf("days_left=%d, mong đợi 30", info.Diamond.DaysLeft)
	}
}

func TestUserOverrideAndExpiry(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "licenses.json")

	content := `{
  "default": {"diamond": true, "days": 30},
  "users": {
    "con_han":  {"diamond": true, "expires_at": "` + time.Now().AddDate(0, 0, 5).Format("2006-01-02") + `"},
    "het_han":  {"diamond": true, "expires_at": "2020-01-01"},
    "bi_khoa":  {"diamond": false, "days": 30},
    "sai_ngay": {"diamond": true, "expires_at": "khong-phai-ngay"}
  }
}`
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}

	m, err := Open(path)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}

	cases := []struct {
		name    string
		enabled bool
		valid   bool
		days    int
	}{
		{"con_han", true, true, 5},
		{"het_han", true, false, 0},
		{"bi_khoa", false, false, 0},
		{"sai_ngay", true, false, 0},
	}
	for _, c := range cases {
		info := m.Info(c.name)
		if info.Source != "user" {
			t.Errorf("%s: source=%q", c.name, info.Source)
		}
		if info.Diamond.Enabled != c.enabled {
			t.Errorf("%s: enabled=%v want=%v", c.name, info.Diamond.Enabled, c.enabled)
		}
		if info.Diamond.Valid != c.valid {
			t.Errorf("%s: valid=%v want=%v", c.name, info.Diamond.Valid, c.valid)
		}
		if info.Diamond.DaysLeft != c.days {
			t.Errorf("%s: days=%d want=%d", c.name, info.Diamond.DaysLeft, c.days)
		}
	}
}

func TestReloadOnFileChange(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "licenses.json")

	m, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if info := m.Info("abc"); info.Diamond.DaysLeft != 30 {
		t.Fatalf("days=%d", info.Diamond.DaysLeft)
	}

	content := `{"default":{"diamond":true,"days":7},"users":{}}`
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	// Đảm bảo mtime khác (một số filesystem độ phân giải thấp).
	now := time.Now().Add(2 * time.Second)
	_ = os.Chtimes(path, now, now)

	if info := m.Info("abc"); info.Diamond.DaysLeft != 7 {
		t.Fatalf("sau reload days=%d, mong đợi 7", info.Diamond.DaysLeft)
	}
}
