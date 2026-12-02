use laravel::inertia::{self, Page, props};

pub async fn show() -> Page {
    inertia::render("Feed", props! { stack => "Rust" })
}
