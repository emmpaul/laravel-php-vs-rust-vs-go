package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createPostsTable(ctx context.Context) error {
	return schema.Create(ctx, "posts", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("user_id").Constrained()
		table.String("body").Length(280)
		table.Timestamp("created_at").Precision(0).Nullable()
		table.Timestamp("updated_at").Precision(0).Nullable()

		table.Index("user_id")
	})
}
