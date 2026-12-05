// Package user chứa domain model và repository contract cho người dùng.
package user

import "time"

// User là thực thể người dùng trong hệ thống.
type User struct {
	ID        string    `json:"id"`
	Username  string    `json:"username"`
	Email     string    `json:"email,omitempty"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// Repository là contract lưu trữ user, cho phép thay implementation
// (JSON file, SQLite, Postgres...) mà không ảnh hưởng domain.
type Repository interface {
	GetByUsername(username string) (*User, error)
	Save(u *User) error
	List() ([]*User, error)
}
