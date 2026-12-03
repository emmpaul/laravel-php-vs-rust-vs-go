use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("products", |table| {
            table.id();
            table.string("name");
            table.integer("price_cents");
            table.integer("stock");
            table.timestamp("created_at").nullable().precision(0);
            table.timestamp("updated_at").nullable().precision(0);

            table.check("products_stock_check", col("stock").ge(0));
        })
        .await
}
