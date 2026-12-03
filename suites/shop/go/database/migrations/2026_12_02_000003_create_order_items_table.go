package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createOrderItemsTable(ctx context.Context) error {
	return schema.Create(ctx, "order_items", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("order_id").Constrained()
		table.ForeignID("product_id").Constrained()
		table.Integer("quantity")
		table.Integer("unit_price_cents")

		table.Index("order_id")
		table.Index("product_id")
	})
}
