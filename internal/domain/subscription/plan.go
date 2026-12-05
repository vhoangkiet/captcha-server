// Package subscription chứa domain model cho gói dịch vụ và đăng ký.
package subscription

import "time"

// Plan là gói dịch vụ có thể mua (ví dụ: 30 ngày kim cương).
type Plan struct {
	ID       string        `json:"id"`
	Name     string        `json:"name"`
	Duration time.Duration `json:"duration"`
	Features []string      `json:"features,omitempty"`
}

// Subscription là một lượt đăng ký gói của người dùng.
type Subscription struct {
	ID        string    `json:"id"`
	UserID    string    `json:"user_id"`
	PlanID    string    `json:"plan_id"`
	StartsAt  time.Time `json:"starts_at"`
	ExpiresAt time.Time `json:"expires_at"`
	Status    string    `json:"status"` // active | expired | cancelled
}

// IsActive cho biết subscription còn hiệu lực tại thời điểm now.
func (s Subscription) IsActive(now time.Time) bool {
	return s.Status == "active" && !now.After(s.ExpiresAt)
}

// Repository là contract lưu trữ subscription.
type Repository interface {
	GetActiveByUser(userID string, now time.Time) (*Subscription, error)
	Save(s *Subscription) error
	ListByUser(userID string) ([]*Subscription, error)
}
