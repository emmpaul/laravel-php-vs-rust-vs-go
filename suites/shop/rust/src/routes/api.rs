use laravel::prelude::*;
use serde_json::json;

use crate::http::handlers::{orders, products, user_orders};

pub fn routes(route: &mut Router) {
    route.get("/health", async || Json(json!({ "status": "ok" })));

    route.get("/products", products::index);
    route.get("/products/{product}", products::show);

    route.post("/orders", orders::store);
    route.get("/orders/{order}", orders::show);

    route.get("/users/{user}/orders", user_orders::index);
}
