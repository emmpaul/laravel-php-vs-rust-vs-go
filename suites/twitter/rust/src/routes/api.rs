use laravel::prelude::*;
use serde_json::json;

use crate::http::handlers::{follows, posts, timelines};

pub fn routes(route: &mut Router) {
    route.get("/health", async || Json(json!({ "status": "ok" })));

    route.get("/posts", posts::index);
    route.post("/posts", posts::store);
    route.get("/posts/{post}", posts::show);

    route.get("/users/{user}/timeline", timelines::show);
    route.post("/users/{user}/follow", follows::store);
}
