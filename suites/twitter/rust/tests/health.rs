mod support;

use laravel::testing::prelude::*;

#[laravel::test]
async fn health_reports_ok(app: Application) {
    let response = app.get("/api/health").header("accept", "application/json").await;

    response.assert_ok().assert_exact_json(json!({ "status": "ok" }));
    support::assert_json_content_type(&response);
}
