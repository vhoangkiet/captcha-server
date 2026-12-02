// Package license đọc licenses.json và tính trạng thái chức năng cho từng user.
//
// File mẫu (tự tạo cạnh exe lần đầu chạy):
//
//	{
//	  "default": {"diamond": true, "days": 30},
//	  "users": {
//	    "ten_tk": {"diamond": true, "expires_at": "2027-01-01"}
//	  }
//	}
package license

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Rule là cấu hình của 1 user (hoặc default).
// - ExpiresAt: "2027-01-01", "2027-01-01 23:59:59" hoặc RFC3339.
// - Days: nếu không có ExpiresAt, coi như còn đúng N ngày (rolling, tiện test).
type Rule struct {
	Diamond   bool   `json:"diamond"`
	Days      int    `json:"days,omitempty"`
	ExpiresAt string `json:"expires_at,omitempty"`
}

type fileData struct {
	Default Rule            `json:"default"`
	Users   map[string]Rule `json:"users"`
}

// Info là response trả cho API.
type Info struct {
	Username   string      `json:"username"`
	Source     string      `json:"source"` // "user" hoặc "default"
	Diamond    DiamondInfo `json:"diamond"`
	ServerTime string      `json:"server_time"`
}

type DiamondInfo struct {
	Enabled   bool    `json:"enabled"`
	Valid     bool    `json:"valid"`
	ExpiresAt *string `json:"expires_at,omitempty"`
	DaysLeft  int     `json:"days_left"`
}

// Manager đọc file license và tự reload khi file thay đổi.
type Manager struct {
	mu        sync.RWMutex
	path      string
	data      fileData
	loadedMod time.Time
}

// Open mở licenses.json, tự tạo file mặc định nếu chưa có.
func Open(path string) (*Manager, error) {
	m := &Manager{path: path}

	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		m.data = fileData{
			Default: Rule{Diamond: true, Days: 30},
			Users:   map[string]Rule{},
		}
		if err := m.save(); err != nil {
			return nil, err
		}
		return m, nil
	}
	if err != nil {
		return nil, err
	}
	if err := m.apply(b); err != nil {
		return nil, err
	}
	return m, nil
}

func (m *Manager) apply(b []byte) error {
	var f fileData
	if err := json.Unmarshal(b, &f); err != nil {
		return fmt.Errorf("%s: %w", m.path, err)
	}
	if f.Users == nil {
		f.Users = map[string]Rule{}
	}

	m.mu.Lock()
	m.data = f
	if st, err := os.Stat(m.path); err == nil {
		m.loadedMod = st.ModTime()
	}
	m.mu.Unlock()
	return nil
}

func (m *Manager) save() error {
	if err := os.MkdirAll(filepath.Dir(m.path), 0o755); err != nil {
		return err
	}
	b, err := json.MarshalIndent(m.data, "", "  ")
	if err != nil {
		return err
	}
	b = append(b, '\n')
	if err := os.WriteFile(m.path, b, 0o644); err != nil {
		return err
	}
	if st, err := os.Stat(m.path); err == nil {
		m.mu.Lock()
		m.loadedMod = st.ModTime()
		m.mu.Unlock()
	}
	return nil
}

// maybeReload đọc lại file nếu mtime thay đổi (sửa file không cần restart).
func (m *Manager) maybeReload() {
	st, err := os.Stat(m.path)
	if err != nil {
		return
	}
	m.mu.RLock()
	stale := st.ModTime().After(m.loadedMod)
	m.mu.RUnlock()
	if !stale {
		return
	}
	b, err := os.ReadFile(m.path)
	if err != nil {
		return
	}
	_ = m.apply(b)
}

// Info trả trạng thái kim cương của username.
func (m *Manager) Info(username string) Info {
	m.maybeReload()

	m.mu.RLock()
	rule, ok := m.data.Users[username]
	if !ok {
		rule, ok = m.data.Users[strings.ToLower(username)]
	}
	source := "user"
	if !ok {
		rule = m.data.Default
		source = "default"
	}
	m.mu.RUnlock()

	now := time.Now()

	var exp *time.Time
	badDate := false
	if s := strings.TrimSpace(rule.ExpiresAt); s != "" {
		if t, err := parseTime(s); err == nil {
			exp = &t
		} else {
			badDate = true
		}
	} else if rule.Days > 0 {
		// Rolling: luôn còn đúng N ngày kể từ bây giờ (tiện cho test).
		t := now.AddDate(0, 0, rule.Days)
		exp = &t
	}

	valid := rule.Diamond && !badDate && (exp == nil || now.Before(*exp))
	days := 0
	if exp != nil {
		// Đếm theo ngày lịch: hết hạn ngày nào thì đó là mốc.
		today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
		expDay := time.Date(exp.Year(), exp.Month(), exp.Day(), 0, 0, 0, 0, exp.Location())
		days = int(expDay.Sub(today).Hours() / 24)
		if days < 0 {
			days = 0
		}
	}
	if !valid {
		days = 0
	}

	var expStr *string
	if exp != nil {
		s := exp.Format(time.RFC3339)
		expStr = &s
	}

	return Info{
		Username: username,
		Source:   source,
		Diamond: DiamondInfo{
			Enabled:   rule.Diamond,
			Valid:     valid,
			ExpiresAt: expStr,
			DaysLeft:  days,
		},
		ServerTime: now.Format(time.RFC3339),
	}
}

func parseTime(s string) (time.Time, error) {
	layouts := []string{
		time.RFC3339,
		"2006-01-02T15:04:05",
		"2006-01-02 15:04:05",
		"2006-01-02",
	}
	for _, layout := range layouts {
		t, err := time.ParseInLocation(layout, s, time.Local)
		if err != nil {
			continue
		}
		if layout == "2006-01-02" {
			t = t.Add(24*time.Hour - time.Second) // hết hạn cuối ngày
		}
		return t, nil
	}
	return time.Time{}, fmt.Errorf("định dạng thời gian không hợp lệ: %q", s)
}
