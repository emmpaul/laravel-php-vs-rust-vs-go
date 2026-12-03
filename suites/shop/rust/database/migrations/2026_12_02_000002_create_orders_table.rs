use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("orders", |table| {
            table.id();
            table.foreign_id("user_id").index().constrained();
            table.integer("total_cents");
            table.timestamp("created_at").nullable().precision(0);
            table.timestamp("updated_at").nullable().precision(0);
        })
        .await
}
