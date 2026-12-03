use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("order_items", |table| {
            table.id();
            table.foreign_id("order_id").index().constrained();
            table.foreign_id("product_id").index().constrained();
            table.integer("quantity");
            table.integer("unit_price_cents");
        })
        .await
}
