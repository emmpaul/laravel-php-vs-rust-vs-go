mod support;

use laravel::testing::prelude::*;
use support::{assert_json_content_type, error_keys, ids, keys};

async fn twenty_five_posts() {
    support::user(101, "Ada Lovelace", "ada").await;
    support::user(102, "Alan Turing", "alan").await;

    for id in 201..=225 {
        let author = if id % 2 == 1 { 101 } else { 102 };
        let created_at = format!("2026-01-01T00:{:02}:00Z", id - 200);

        support::post(id, author, &format!("Post {id}"), &created_at).await;
    }
}

#[laravel::test]
async fn the_first_page_lists_the_twenty_newest_posts(app: Application) {
    twenty_five_posts().await;

    let response = app.get("/api/posts").header("accept", "application/json").await;

    response.assert_ok();
    assert_json_content_type(&response);
    let json = response.json();
    assert_eq!(keys(&json), ["data", "page", "per_page"]);
    assert_eq!(json["page"], json!(1));
    assert_eq!(json["per_page"], json!(20));
    assert_eq!(
        ids(&response),
        [
            225, 224, 223, 222, 221, 220, 219, 218, 217, 216, 215, 214, 213, 212, 211, 210, 209, 208, 207, 206
        ]
    );
}

#[laravel::test]
async fn the_second_page_lists_the_remaining_posts(app: Application) {
    twenty_five_posts().await;

    let response = app.get("/api/posts?page=2").header("accept", "application/json").await;

    response.assert_ok();
    assert_eq!(response.json()["page"], json!(2));
    assert_eq!(response.json()["per_page"], json!(20));
    assert_eq!(ids(&response), [205, 204, 203, 202, 201]);
}

#[laravel::test]
async fn a_page_beyond_the_posts_is_empty(app: Application) {
    twenty_five_posts().await;

    app.get("/api/posts?page=3")
        .header("accept", "application/json")
        .await
        .assert_ok()
        .assert_exact_json(json!({ "data": [], "page": 3, "per_page": 20 }));
}

#[laravel::test]
async fn the_last_allowed_page_is_accepted(app: Application) {
    twenty_five_posts().await;

    app.get("/api/posts?page=10000")
        .header("accept", "application/json")
        .await
        .assert_ok()
        .assert_exact_json(json!({ "data": [], "page": 10000, "per_page": 20 }));
}

#[laravel::test]
async fn each_listed_post_carries_its_author(app: Application) {
    twenty_five_posts().await;

    let response = app.get("/api/posts").header("accept", "application/json").await;

    assert_eq!(
        response.json()["data"][0],
        json!({
            "id": 225,
            "body": "Post 225",
            "created_at": "2026-01-01T00:25:00Z",
            "user": { "id": 101, "name": "Ada Lovelace", "username": "ada" },
        })
    );
    assert_eq!(
        response.json()["data"][1],
        json!({
            "id": 224,
            "body": "Post 224",
            "created_at": "2026-01-01T00:24:00Z",
            "user": { "id": 102, "name": "Alan Turing", "username": "alan" },
        })
    );
}

#[laravel::test]
async fn an_invalid_page_is_rejected(app: Application) {
    twenty_five_posts().await;

    for (case, page) in [
        ("zero", "0"),
        ("negative", "-1"),
        ("not a number", "abc"),
        ("above the limit", "10001"),
    ] {
        let response = app
            .get(format!("/api/posts?page={page}"))
            .header("accept", "application/json")
            .await;

        assert_eq!(response.status(), 422, "case: {case}");
        assert_json_content_type(&response);
        assert_eq!(keys(&response.json()), ["errors", "message"], "case: {case}");
        assert_eq!(error_keys(&response), ["page"], "case: {case}");
    }
}

#[laravel::test]
async fn a_post_is_shown_with_its_author(app: Application) {
    twenty_five_posts().await;

    let response = app.get("/api/posts/201").header("accept", "application/json").await;

    response.assert_ok().assert_exact_json(json!({
        "id": 201,
        "body": "Post 201",
        "created_at": "2026-01-01T00:01:00Z",
        "user": { "id": 101, "name": "Ada Lovelace", "username": "ada" },
    }));
    assert_json_content_type(&response);
}

#[laravel::test]
async fn an_unknown_post_is_not_found(app: Application) {
    twenty_five_posts().await;

    for (case, id) in [("missing id", "999999"), ("zero", "0"), ("not a number", "abc")] {
        let response = app
            .get(format!("/api/posts/{id}"))
            .header("accept", "application/json")
            .await;

        assert_eq!(response.status(), 404, "case: {case}");
        assert_json_content_type(&response);
        assert_eq!(keys(&response.json()), ["message"], "case: {case}");
    }
}
