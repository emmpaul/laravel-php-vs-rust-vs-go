package models

import (
	"context"
	"time"

	"go.laravel.com/auth"
)

type User struct {
	ID        int64     `json:"id"`
	Name      string    `json:"name"`
	Username  string    `json:"username"`
	CreatedAt time.Time `json:"-"`
	UpdatedAt time.Time `json:"-"`
}

func CurrentUser(ctx context.Context) *User {
	return auth.User[User](ctx)
}
