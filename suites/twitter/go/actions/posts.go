package actions

import (
	"context"
	"fmt"
	"time"

	"go.laravel.com/date"
	"go.laravel.com/model"

	"app/models"
)

// CreatePost stores a post by the user and returns it with its author. The
// timestamps drop their sub-seconds first, so the post returned is the post stored...
func CreatePost(ctx context.Context, userID int64, body string) (models.Post, error) {
	author, err := model.Find[models.User](ctx, userID)
	if err != nil {
		return models.Post{}, fmt.Errorf("finding the author of a new post: %w", err)
	}

	now := date.Now(ctx).UTC().Truncate(time.Second)
	post := models.Post{UserID: userID, Body: body, CreatedAt: now, UpdatedAt: now}
	if err := model.Create(ctx, &post); err != nil {
		return models.Post{}, fmt.Errorf("creating a post: %w", err)
	}
	post.User = &author

	return post, nil
}
