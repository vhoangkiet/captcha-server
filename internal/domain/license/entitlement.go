// Package license chứa domain model cho quyền lợi (kim cương, tính năng).
package license

import "time"

// Entitlement mô tả một quyền lợi của người dùng và thời hạn của nó.
type Entitlement struct {
	UserID    string     `json:"user_id"`
	Feature   string     `json:"feature"`
	Enabled   bool       `json:"enabled"`
	ExpiresAt *time.Time `json:"expires_at,omitempty"`
}

// Repository là contract lưu trữ entitlement.
type Repository interface {
	Get(userID, feature string) (*Entitlement, error)
	Save(e *Entitlement) error
}
