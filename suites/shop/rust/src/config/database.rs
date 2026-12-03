use laravel::config::database::{ConnectionConfig, Database};
use laravel::config::{self, Env};

#[config::section]
fn database(env: &Env) -> Database {
    let mut database = Database::from_env(env);

    // Whole seconds, so `created_at` is truncated before the insert and matches the `timestamp(0)` columns...
    database
        .add_connection(
            "postgres",
            ConnectionConfig::new("postgres://bench:bench@127.0.0.1:54329/shop_rust")
                .max_connections(20)
                .time_precision(0),
        )
        .apply_env(env);

    database
}
