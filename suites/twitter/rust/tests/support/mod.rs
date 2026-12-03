#![allow(dead_code)]

use app::models::{Post, User};
use laravel::db;
use laravel::model::create;
use laravel::testing::TestResponse;
use laravel::time::Timestamp;
use serde_json::Value;

pub fn at(text: &str) -> Timestamp {
    text.parse().expect("a valid RFC 3339 timestamp")
}

pub async fn user(id: i64, name: &str, username: &str) -> User {
    let joined = at("2026-01-01T00:00:00Z");

    create!(User {
        id,
        name,
        username,
        created_at: joined,
        updated_at: joined,
    })
    .await
    .expect("the user is created")
}

pub async fn post(id: i64, user_id: i64, body: &str, created_at: &str) -> Post {
    let created_at = at(created_at);

    create!(Post {
        id,
        user_id,
        body,
        created_at,
        updated_at: created_at,
    })
    .await
    .expect("the post is created")
}

pub async fn follow(follower_id: i64, followed_id: i64) {
    db::query!("INSERT INTO follows (follower_id, followed_id) VALUES ({follower_id}, {followed_id})")
        .insert()
        .await
        .expect("the follow is created");
}

/// Makes the next post the database creates take the given id.
pub async fn next_post_id(id: i64) {
    let last = id - 1;

    db::query!("SELECT setval(pg_get_serial_sequence('posts', 'id'), {last})")
        .select_one()
        .await
        .expect("the sequence is set");
}

pub fn ids(response: &TestResponse) -> Vec<i64> {
    response.json()["data"]
        .as_array()
        .expect("a data list")
        .iter()
        .map(|post| post["id"].as_i64().expect("an integer id"))
        .collect()
}

pub fn error_keys(response: &TestResponse) -> Vec<String> {
    let json = response.json();
    let mut keys: Vec<String> = json["errors"]
        .as_object()
        .expect("an errors object")
        .keys()
        .cloned()
        .collect();
    keys.sort();

    keys
}

pub fn keys(value: &Value) -> Vec<String> {
    let mut keys: Vec<String> = value.as_object().expect("an object").keys().cloned().collect();
    keys.sort();

    keys
}

pub fn assert_json_content_type(response: &TestResponse) {
    let content_type = response.header("content-type").unwrap_or_default();

    assert!(
        content_type.starts_with("application/json"),
        "expected a JSON content type, got {content_type:?}"
    );
}
