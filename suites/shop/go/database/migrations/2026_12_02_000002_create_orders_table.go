package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createOrdersTable(ctx context.Context) error {
	return schema.Create(ctx, "orders", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("user_id").Constrained()
		table.Integer("total_cents")
		table.Timestamp("created_at").Precision(0).Nullable()
		table.Timestamp("updated_at").Precision(0).Nullable()

		table.Index("user_id")
	})
}
