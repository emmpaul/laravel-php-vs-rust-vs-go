use laravel::prelude::*;

use crate::http::handlers::feed;

pub fn routes(route: &mut Router) {
    route.get("/", feed::show);

    route.fallback(async || laravel::abort(404));
}
