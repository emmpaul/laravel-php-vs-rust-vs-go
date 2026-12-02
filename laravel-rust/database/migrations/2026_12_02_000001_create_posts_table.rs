use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("posts", |table| {
            table.id();
            table.foreign_id("user_id").index().constrained();
            table.string("body").length(280);
            table.timestamp("created_at").nullable().precision(0);
            table.timestamp("updated_at").nullable().precision(0);
        })
        .await
}
