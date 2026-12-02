mod support;

use laravel::task;
use laravel::testing::prelude::*;
use serde_json::Value;
use support::{assert_json_content_type, error_keys, ids, keys};

async fn ada_and_brian() {
    support::user(601, "Ada", "ada").await;
    support::user(602, "Brian", "brian").await;
    support::post(701, 602, "Brian's first post", "2026-02-01T10:00:00Z").await;
    support::post(702, 602, "Brian's second post", "2026-02-01T10:05:00Z").await;
}

#[laravel::test]
async fn following_a_user_brings_their_posts_into_the_timeline(app: Application) {
    ada_and_brian().await;

    let response = app
        .post("/api/users/602/follow")
        .json(json!({ "follower_id": 601 }))
        .await;

    response.assert_no_content();
    assert_eq!(response.text(), "");
    app.assert_database_has("follows", json!({ "follower_id": 601, "followed_id": 602 }))
        .await;
    let timeline = app
        .get("/api/users/601/timeline")
        .header("accept", "application/json")
        .await;
    assert_eq!(ids(&timeline), [702, 701]);
}

#[laravel::test]
async fn following_twice_keeps_a_single_follow(app: Application) {
    ada_and_brian().await;

    for attempt in 1..=2 {
        let response = app
            .post("/api/users/602/follow")
            .json(json!({ "follower_id": 601 }))
            .await;

        assert_eq!(response.status(), 204, "attempt {attempt}");
        assert_eq!(response.text(), "", "attempt {attempt}");
    }

    app.assert_database_count("follows", 1).await;
}

#[laravel::test]
async fn concurrent_identical_follows_all_succeed(app: Application) {
    ada_and_brian().await;

    let statuses = task::map(0..10, 10, async |_| {
        let response = app
            .post("/api/users/602/follow")
            .json(json!({ "follower_id": 601 }))
            .await;

        Ok::<_, laravel::Error>(response.status().as_u16())
    })
    .await
    .expect("every request completes");

    assert_eq!(statuses, [204; 10]);
    app.assert_database_count("follows", 1).await;
}

#[laravel::test]
async fn following_an_unknown_user_is_not_found(app: Application) {
    ada_and_brian().await;

    let cases: [(&str, &str, Value); 4] = [
        ("missing id", "/api/users/999999/follow", json!({ "follower_id": 601 })),
        ("not a number", "/api/users/abc/follow", json!({ "follower_id": 601 })),
        (
            "missing id and invalid follower",
            "/api/users/999999/follow",
            json!({ "follower_id": "abc" }),
        ),
        ("missing id and no follower", "/api/users/999999/follow", json!({})),
    ];

    for (case, url, body) in cases {
        let response = app.post(url).json(body).await;

        assert_eq!(response.status(), 404, "case: {case}");
        assert_json_content_type(&response);
        assert_eq!(keys(&response.json()), ["message"], "case: {case}");
    }

    app.assert_database_empty("follows").await;
}

#[laravel::test]
async fn an_invalid_follower_is_rejected(app: Application) {
    ada_and_brian().await;

    let cases: [(&str, Value); 5] = [
        ("absent", json!({})),
        ("null", json!({ "follower_id": null })),
        ("a string", json!({ "follower_id": "abc" })),
        ("naming no user", json!({ "follower_id": 999999 })),
        ("the followed user", json!({ "follower_id": 602 })),
    ];

    for (case, body) in cases {
        let response = app.post("/api/users/602/follow").json(body).await;

        assert_eq!(response.status(), 422, "case: {case}");
        assert_json_content_type(&response);
        assert_eq!(error_keys(&response), ["follower_id"], "case: {case}");
    }

    app.assert_database_empty("follows").await;
}
