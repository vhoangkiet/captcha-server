package jsonstore

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"time"

	"captcha-server/go-server/domain/user"
)

type userFile struct {
	Users map[string]*user.User `json:"users"`
}

// UserRepository lưu user vào file JSON.
type UserRepository struct {
	mu   sync.RWMutex
	path string
	data userFile
}

func NewUserRepository(path string) (*UserRepository, error) {
	r := &UserRepository{path: path, data: userFile{Users: map[string]*user.User{}}}
	if err := r.load(); err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	return r, nil
}

func (r *UserRepository) load() error {
	b, err := os.ReadFile(r.path)
	if err != nil {
		return err
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(b) == 0 {
		r.data = userFile{Users: map[string]*user.User{}}
		return nil
	}
	var f userFile
	if err := json.Unmarshal(b, &f); err != nil {
		return err
	}
	if f.Users == nil {
		f.Users = map[string]*user.User{}
	}
	r.data = f
	return nil
}

func (r *UserRepository) saveLocked() error {
	if err := os.MkdirAll(filepath.Dir(r.path), 0o755); err != nil {
		return err
	}
	b, err := json.MarshalIndent(r.data, "", "  ")
	if err != nil {
		return err
	}
	b = append(b, '\n')
	return os.WriteFile(r.path, b, 0o644)
}

func (r *UserRepository) GetByUsername(username string) (*user.User, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	if u, ok := r.data.Users[username]; ok && u != nil {
		cp := *u
		return &cp, nil
	}
	return nil, nil
}

func (r *UserRepository) Save(u *user.User) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if u.ID == "" {
		u.ID = u.Username
	}
	now := time.Now()
	if u.CreatedAt.IsZero() {
		u.CreatedAt = now
	}
	u.UpdatedAt = now
	cp := *u
	r.data.Users[u.Username] = &cp
	return r.saveLocked()
}

func (r *UserRepository) List() ([]*user.User, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]*user.User, 0, len(r.data.Users))
	for _, u := range r.data.Users {
		cp := *u
		out = append(out, &cp)
	}
	return out, nil
}
