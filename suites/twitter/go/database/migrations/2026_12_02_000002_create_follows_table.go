package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createFollowsTable(ctx context.Context) error {
	return schema.Create(ctx, "follows", func(table *schema.Blueprint) {
		table.ForeignID("follower_id").References("users")
		table.ForeignID("followed_id").References("users")

		table.Primary("follower_id", "followed_id")
		table.Index("followed_id")
	})
}
