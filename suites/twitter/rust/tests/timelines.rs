mod support;

use laravel::testing::prelude::*;
use support::{assert_json_content_type, error_keys, ids, keys};

/// Ada follows Brian and Clara, who wrote posts 401 to 430 in turn. Ada and Dan, whom she doesn't follow, wrote newer posts...
async fn ada_follows_brian_and_clara() {
    support::user(301, "Ada", "ada").await;
    support::user(302, "Brian", "brian").await;
    support::user(303, "Clara", "clara").await;
    support::user(304, "Dan", "dan").await;
    support::follow(301, 302).await;
    support::follow(301, 303).await;

    for id in 401..=430 {
        let author = if id % 2 == 1 { 302 } else { 303 };
        support::post(id, author, &format!("Post {id}"), "2026-02-01T10:00:00Z").await;
    }
    support::post(431, 301, "Ada's own post", "2026-02-01T11:00:00Z").await;
    support::post(432, 304, "Dan's post", "2026-02-01T11:00:00Z").await;
}

#[laravel::test]
async fn the_timeline_pages_through_posts_by_followed_users(app: Application) {
    ada_follows_brian_and_clara().await;

    let first = app
        .get("/api/users/301/timeline")
        .header("accept", "application/json")
        .await;
    first.assert_ok();
    assert_json_content_type(&first);
    assert_eq!(keys(&first.json()), ["data", "page", "per_page"]);
    assert_eq!(first.json()["page"], json!(1));
    assert_eq!(first.json()["per_page"], json!(20));
    assert_eq!(
        ids(&first),
        [
            430, 429, 428, 427, 426, 425, 424, 423, 422, 421, 420, 419, 418, 417, 416, 415, 414, 413, 412, 411
        ]
    );

    let second = app
        .get("/api/users/301/timeline?page=2")
        .header("accept", "application/json")
        .await;
    second.assert_ok();
    assert_eq!(second.json()["page"], json!(2));
    assert_eq!(ids(&second), [410, 409, 408, 407, 406, 405, 404, 403, 402, 401]);

    app.get("/api/users/301/timeline?page=3")
        .header("accept", "application/json")
        .await
        .assert_ok()
        .assert_exact_json(json!({ "data": [], "page": 3, "per_page": 20 }));
}

#[laravel::test]
async fn timeline_posts_carry_their_author(app: Application) {
    ada_follows_brian_and_clara().await;

    let response = app
        .get("/api/users/301/timeline")
        .header("accept", "application/json")
        .await;

    assert_eq!(
        response.json()["data"][0],
        json!({
            "id": 430,
            "body": "Post 430",
            "created_at": "2026-02-01T10:00:00Z",
            "user": { "id": 303, "name": "Clara", "username": "clara" },
        })
    );
}

#[laravel::test]
async fn the_timeline_leaves_out_the_users_own_posts_and_unfollowed_users(app: Application) {
    ada_follows_brian_and_clara().await;

    for page in 1..=3 {
        let response = app
            .get(format!("/api/users/301/timeline?page={page}"))
            .header("accept", "application/json")
            .await;

        for post in response.json()["data"].as_array().expect("a data list") {
            let author = post["user"]["id"].as_i64().expect("an author id");
            assert!(
                author == 302 || author == 303,
                "page {page} shows a post by user {author}"
            );
        }
    }
}

#[laravel::test]
async fn a_user_who_follows_nobody_has_an_empty_timeline(app: Application) {
    ada_follows_brian_and_clara().await;

    app.get("/api/users/304/timeline")
        .header("accept", "application/json")
        .await
        .assert_ok()
        .assert_exact_json(json!({ "data": [], "page": 1, "per_page": 20 }));
}

#[laravel::test]
async fn an_unknown_user_has_no_timeline(app: Application) {
    ada_follows_brian_and_clara().await;

    for (case, url) in [
        ("missing id", "/api/users/999999/timeline"),
        ("zero", "/api/users/0/timeline"),
        ("not a number", "/api/users/abc/timeline"),
        ("missing id with an invalid page", "/api/users/999999/timeline?page=abc"),
    ] {
        let response = app.get(url).header("accept", "application/json").await;

        assert_eq!(response.status(), 404, "case: {case}");
        assert_json_content_type(&response);
        assert_eq!(keys(&response.json()), ["message"], "case: {case}");
    }
}

#[laravel::test]
async fn an_invalid_timeline_page_is_rejected(app: Application) {
    ada_follows_brian_and_clara().await;

    for (case, page) in [
        ("zero", "0"),
        ("negative", "-1"),
        ("not a number", "abc"),
        ("above the limit", "10001"),
    ] {
        let response = app
            .get(format!("/api/users/301/timeline?page={page}"))
            .header("accept", "application/json")
            .await;

        assert_eq!(response.status(), 422, "case: {case}");
        assert_eq!(error_keys(&response), ["page"], "case: {case}");
    }
}
