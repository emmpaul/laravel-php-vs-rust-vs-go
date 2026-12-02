package actions

import (
	"context"
	"fmt"

	"go.laravel.com/db"
)

// Follow makes the follower follow the followed user. Repeating it, even
// concurrently, leaves the one follow in place...
func Follow(ctx context.Context, followerID, followedID int64) error {
	_, err := db.Table("follows").InsertOrIgnore(ctx, db.Values{
		"follower_id": followerID,
		"followed_id": followedID,
	})
	if err != nil {
		return fmt.Errorf("following user %d as user %d: %w", followedID, followerID, err)
	}

	return nil
}
