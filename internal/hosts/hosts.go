// Package hosts tự bind/unbind domain vào file hosts của hệ điều hành.
package hosts

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

const Marker = "# captcha-server"

// Path trả về đường dẫn file hosts theo OS.
func Path() string {
	if runtime.GOOS == "windows" {
		root := os.Getenv("SystemRoot")
		if root == "" {
			root = `C:\Windows`
		}
		return filepath.Join(root, "System32", "drivers", "etc", "hosts")
	}
	return "/etc/hosts"
}

func markerLine(domain string) string {
	return "127.0.0.1 " + domain + " " + Marker
}

// IsBound kiểm tra domain đã được bind bởi tool chưa.
func IsBound(domain string) (bool, error) {
	b, err := os.ReadFile(Path())
	if err != nil {
		return false, fmt.Errorf("đọc %s: %w", Path(), err)
	}
	for _, line := range strings.Split(string(b), "\n") {
		t := strings.TrimSpace(line)
		if strings.HasPrefix(t, "#") {
			continue
		}
		if strings.Contains(t, Marker) && strings.Contains(t, domain) {
			return true, nil
		}
	}
	return false, nil
}

// Bind thêm dòng 127.0.0.1 domain vào đầu hosts (cần root/admin).
func Bind(domain string) error {
	p := Path()
	b, err := os.ReadFile(p)
	if errors.Is(err, os.ErrNotExist) {
		b = nil
	} else if err != nil {
		return fmt.Errorf("đọc %s: %w (cần quyền root/admin?)", p, err)
	}
	if bound, _ := isBoundBytes(b, domain); bound {
		return nil
	}

	// backup lần đầu
	_ = os.WriteFile(p+".captcha-backup", b, 0o644)

	nl := "\n"
	s := string(b)
	if strings.Contains(s, "\r\n") {
		nl = "\r\n"
	}
	s = markerLine(domain) + nl + s
	if err := os.WriteFile(p, []byte(s), 0o644); err != nil {
		return fmt.Errorf("ghi %s: %w (cần quyền root/admin?)", p, err)
	}
	return nil
}

// Unbind xoá các dòng do tool thêm vào.
func Unbind(domain string) error {
	p := Path()
	b, err := os.ReadFile(p)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("đọc %s: %w (cần quyền root/admin?)", p, err)
	}
	lines := strings.Split(string(b), "\n")
	out := make([]string, 0, len(lines))
	removed := false
	for _, line := range lines {
		t := strings.TrimSpace(line)
		if !strings.HasPrefix(t, "#") && strings.Contains(t, Marker) && strings.Contains(t, domain) {
			removed = true
			continue
		}
		out = append(out, line)
	}
	if !removed {
		return nil
	}
	// bỏ dòng trống thừa ở đầu do chèn trước
	for len(out) > 0 && strings.TrimSpace(out[0]) == "" {
		out = out[1:]
	}
	if err := os.WriteFile(p, []byte(strings.Join(out, "\n")), 0o644); err != nil {
		return fmt.Errorf("ghi %s: %w (cần quyền root/admin?)", p, err)
	}
	return nil
}

func isBoundBytes(b []byte, domain string) (bool, error) {
	for _, line := range strings.Split(string(b), "\n") {
		t := strings.TrimSpace(line)
		if strings.HasPrefix(t, "#") {
			continue
		}
		if strings.Contains(t, Marker) && strings.Contains(t, domain) {
			return true, nil
		}
	}
	return false, nil
}
