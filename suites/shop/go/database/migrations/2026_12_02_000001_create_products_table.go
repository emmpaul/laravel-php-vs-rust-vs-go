package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createProductsTable(ctx context.Context) error {
	return schema.Create(ctx, "products", func(table *schema.Blueprint) {
		table.ID()
		table.String("name")
		table.Integer("price_cents")
		table.Integer("stock")
		table.Timestamp("created_at").Precision(0).Nullable()
		table.Timestamp("updated_at").Precision(0).Nullable()

		table.Check("products_stock_check", "stock >= 0")
	})
}
