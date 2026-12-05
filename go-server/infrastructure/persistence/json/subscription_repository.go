package jsonstore

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"time"

	"captcha-server/go-server/domain/subscription"
)

type subscriptionFile struct {
	Subscriptions []*subscription.Subscription `json:"subscriptions"`
}

// SubscriptionRepository lưu subscription vào file JSON.
type SubscriptionRepository struct {
	mu   sync.RWMutex
	path string
	data subscriptionFile
}

func NewSubscriptionRepository(path string) (*SubscriptionRepository, error) {
	r := &SubscriptionRepository{path: path, data: subscriptionFile{Subscriptions: []*subscription.Subscription{}}}
	if err := r.load(); err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	return r, nil
}

func (r *SubscriptionRepository) load() error {
	b, err := os.ReadFile(r.path)
	if err != nil {
		return err
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(b) == 0 {
		r.data = subscriptionFile{Subscriptions: []*subscription.Subscription{}}
		return nil
	}
	var f subscriptionFile
	if err := json.Unmarshal(b, &f); err != nil {
		return err
	}
	if f.Subscriptions == nil {
		f.Subscriptions = []*subscription.Subscription{}
	}
	r.data = f
	return nil
}

func (r *SubscriptionRepository) saveLocked() error {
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

func (r *SubscriptionRepository) GetActiveByUser(userID string, now time.Time) (*subscription.Subscription, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	for _, s := range r.data.Subscriptions {
		if s != nil && s.UserID == userID && s.IsActive(now) {
			cp := *s
			return &cp, nil
		}
	}
	return nil, nil
}

func (r *SubscriptionRepository) Save(s *subscription.Subscription) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if s.ID == "" {
		s.ID = userIDOrNow(s.UserID)
	}
	cp := *s
	// thay thế nếu đã tồn tại cùng ID
	replaced := false
	for i, existing := range r.data.Subscriptions {
		if existing != nil && existing.ID == s.ID {
			r.data.Subscriptions[i] = &cp
			replaced = true
			break
		}
	}
	if !replaced {
		r.data.Subscriptions = append(r.data.Subscriptions, &cp)
	}
	return r.saveLocked()
}

func (r *SubscriptionRepository) ListByUser(userID string) ([]*subscription.Subscription, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := []*subscription.Subscription{}
	for _, s := range r.data.Subscriptions {
		if s != nil && s.UserID == userID {
			cp := *s
			out = append(out, &cp)
		}
	}
	return out, nil
}

func userIDOrNow(userID string) string {
	if userID != "" {
		return userID + "-" + time.Now().Format("20060102150405.000000000")
	}
	return time.Now().Format("20060102150405.000000000")
}
