package models

import (
	"encoding/json"
	"time"
)

type Post struct {
	ID        int64     `json:"id"`
	UserID    int64     `json:"-"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"-"`

	User *User `json:"user,omitzero" model:"belongs_to"`
}

// The contract's timestamps are whole seconds in UTC with a literal Z...
const timestampLayout = "2006-01-02T15:04:05Z"

func (p Post) MarshalJSON() ([]byte, error) {
	return json.Marshal(struct {
		ID        int64  `json:"id"`
		Body      string `json:"body"`
		CreatedAt string `json:"created_at"`
		User      *User  `json:"user,omitzero"`
	}{
		ID:        p.ID,
		Body:      p.Body,
		CreatedAt: p.CreatedAt.UTC().Format(timestampLayout),
		User:      p.User,
	})
}
