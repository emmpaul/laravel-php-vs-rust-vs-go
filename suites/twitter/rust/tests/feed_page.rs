use laravel::testing::prelude::*;

#[laravel::test]
async fn the_home_page_renders_the_feed_for_the_rust_stack(app: Application) {
    let response = app.get("/").await;

    response.assert_ok();
    assert!(
        response
            .header("content-type")
            .unwrap_or_default()
            .starts_with("text/html")
    );
    response.assert_inertia().component("Feed").equals("stack", "Rust");
}
