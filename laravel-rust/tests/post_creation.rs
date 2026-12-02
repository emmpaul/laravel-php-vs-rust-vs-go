mod support;

use laravel::testing::prelude::*;
use serde_json::Value;
use support::{assert_json_content_type, error_keys};

async fn an_author_and_a_post() {
    support::user(101, "Ada Lovelace", "ada").await;
    support::post(201, 101, "Existing post", "2026-01-01T00:00:01Z").await;
    support::next_post_id(501).await;
}

#[laravel::test]
async fn a_valid_post_is_created_with_its_author(app: Application) {
    an_author_and_a_post().await;
    app.travel_to(support::at("2026-03-04T05:06:07.890123Z"));

    let created = app
        .post("/api/posts")
        .json(json!({ "user_id": 101, "body": "Hello, world" }))
        .await;

    created.assert_created();
    assert_json_content_type(&created);
    let expected = json!({
        "id": 501,
        "body": "Hello, world",
        "created_at": "2026-03-04T05:06:07Z",
        "user": { "id": 101, "name": "Ada Lovelace", "username": "ada" },
    });
    assert_eq!(created.json(), expected);

    let shown = app.get("/api/posts/501").header("accept", "application/json").await;
    shown.assert_ok();
    assert_eq!(shown.json(), expected);

    let latest = app.get("/api/posts").header("accept", "application/json").await;
    assert_eq!(latest.json()["data"][0], expected);
}

#[laravel::test]
async fn an_invalid_user_id_is_rejected(app: Application) {
    an_author_and_a_post().await;

    let cases: [(&str, Value); 4] = [
        ("absent", json!({ "body": "Hello" })),
        ("null", json!({ "user_id": null, "body": "Hello" })),
        ("a string", json!({ "user_id": "abc", "body": "Hello" })),
        ("naming no user", json!({ "user_id": 999999, "body": "Hello" })),
    ];

    for (case, body) in cases {
        let response = app.post("/api/posts").json(body).await;

        assert_eq!(response.status(), 422, "case: {case}");
        assert_json_content_type(&response);
        assert_eq!(error_keys(&response), ["user_id"], "case: {case}");
    }

    app.assert_database_count("posts", 1).await;
}

#[laravel::test]
async fn an_invalid_body_is_rejected(app: Application) {
    an_author_and_a_post().await;

    let cases: [(&str, Value); 6] = [
        ("absent", json!({ "user_id": 101 })),
        ("null", json!({ "user_id": 101, "body": null })),
        ("empty", json!({ "user_id": 101, "body": "" })),
        ("only spaces", json!({ "user_id": 101, "body": "   " })),
        ("only ASCII whitespace", json!({ "user_id": 101, "body": " \t\n\r " })),
        ("281 characters", json!({ "user_id": 101, "body": "a".repeat(281) })),
    ];

    for (case, body) in cases {
        let response = app.post("/api/posts").json(body).await;

        assert_eq!(response.status(), 422, "case: {case}");
        assert_eq!(error_keys(&response), ["body"], "case: {case}");
    }

    app.assert_database_count("posts", 1).await;
}

#[laravel::test]
async fn an_empty_object_reports_every_missing_field(app: Application) {
    an_author_and_a_post().await;

    let response = app.post("/api/posts").json(json!({})).await;

    response.assert_unprocessable();
    assert_eq!(error_keys(&response), ["body", "user_id"]);
    app.assert_database_count("posts", 1).await;
}

#[laravel::test]
async fn a_body_of_280_multibyte_characters_is_accepted_unchanged(app: Application) {
    an_author_and_a_post().await;
    let body = "é".repeat(280);

    let response = app
        .post("/api/posts")
        .json(json!({ "user_id": 101, "body": body }))
        .await;

    response.assert_created();
    assert_eq!(response.json()["body"], json!(body));
    app.assert_database_has("posts", json!({ "id": 501, "body": body }))
        .await;
}

#[laravel::test]
async fn surrounding_spaces_are_kept(app: Application) {
    an_author_and_a_post().await;

    let response = app
        .post("/api/posts")
        .json(json!({ "user_id": 101, "body": "  hi  " }))
        .await;

    response.assert_created();
    assert_eq!(response.json()["body"], json!("  hi  "));
    app.assert_database_has("posts", json!({ "id": 501, "body": "  hi  " }))
        .await;
}

#[laravel::test]
async fn unknown_keys_are_ignored(app: Application) {
    an_author_and_a_post().await;

    let response = app
        .post("/api/posts")
        .json(json!({ "id": 99, "user_id": 101, "body": "Hello", "flavour": "vanilla" }))
        .await;

    response.assert_created();
    assert_eq!(response.json()["id"], json!(501));
    app.assert_database_missing("posts", json!({ "id": 99 })).await;
}
