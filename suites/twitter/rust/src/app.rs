use laravel::foundation::ApplicationBuilder;
use laravel::http::middleware::{ConvertEmptyStringsToNull, TrimStrings};
use laravel::{Application, inertia};

use crate::http::middleware::{HandleInertiaRequests, example_middleware};
use crate::routes;

pub fn configure() -> ApplicationBuilder {
    Application::configure()
        .with_migrations(laravel::db::migrations!("database/migrations"))
        .with_schema(laravel::db::schema!("database/schema"))
        .with_routing(|routing, _| {
            routing
                .web(routes::web::routes)
                .api(routes::api::routes)
                .channels(routes::channels::routes)
                .health("/up");
        })
        .with_middleware(|middleware, _| {
            // The API stores post bodies exactly as sent, so string input is never trimmed or nulled...
            middleware.remove::<TrimStrings>();
            middleware.remove::<ConvertEmptyStringsToNull>();
            // Benchmark clients may name the local server either way...
            middleware.trust_hosts(["127.0.0.1", "localhost"]);
            middleware.web(|web| {
                web.append(inertia::middleware(HandleInertiaRequests))
                    .append(example_middleware);
            });
        })
}

pub fn create() -> Application {
    configure().create()
}
