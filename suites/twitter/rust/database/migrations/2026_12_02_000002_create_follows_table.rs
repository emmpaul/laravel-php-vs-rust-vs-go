use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("follows", |table| {
            table.foreign_id("follower_id").references("users");
            table.foreign_id("followed_id").index().references("users");

            table.primary(["follower_id", "followed_id"]);
        })
        .await
}
