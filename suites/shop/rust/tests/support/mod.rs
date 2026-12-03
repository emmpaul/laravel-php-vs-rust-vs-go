#![allow(dead_code)]

use std::sync::{Arc, Mutex};

use app::models::{Order, OrderItem, Product, User};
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

pub async fn product(id: i64, name: &str, price_cents: i32, stock: i32) -> Product {
    let listed = at("2026-01-01T00:00:00Z");

    create!(Product {
        id,
        name,
        price_cents,
        stock,
        created_at: listed,
        updated_at: listed,
    })
    .await
    .expect("the product is created")
}

pub async fn order(id: i64, user_id: i64, total_cents: i32, created_at: &str) -> Order {
    let created_at = at(created_at);

    create!(Order {
        id,
        user_id,
        total_cents,
        created_at,
        updated_at: created_at,
    })
    .await
    .expect("the order is created")
}

pub async fn item(id: i64, order_id: i64, product_id: i64, quantity: i32, unit_price_cents: i32) -> OrderItem {
    create!(OrderItem {
        id,
        order_id,
        product_id,
        quantity,
        unit_price_cents,
    })
    .await
    .expect("the order item is created")
}

/// Makes the next row the database creates in `orders` take the given id.
pub async fn next_order_id(id: i64) {
    let last = id - 1;

    db::query!("SELECT setval(pg_get_serial_sequence('orders', 'id'), {last})")
        .select_one()
        .await
        .expect("the sequence is set");
}

/// Makes the next row the database creates in `order_items` take the given id.
pub async fn next_item_id(id: i64) {
    let last = id - 1;

    db::query!("SELECT setval(pg_get_serial_sequence('order_items', 'id'), {last})")
        .select_one()
        .await
        .expect("the sequence is set");
}

pub async fn stock_of(id: i64) -> i32 {
    Product::find(id)
        .await
        .expect("the product is read")
        .expect("the product exists")
        .stock
}

/// Starts recording the SQL of every statement the application runs from now on, in order.
pub fn record_statements() -> Arc<Mutex<Vec<String>>> {
    let statements = Arc::new(Mutex::new(Vec::new()));
    let recorded = Arc::clone(&statements);

    db::listen(move |query| {
        recorded
            .lock()
            .expect("the log is not poisoned")
            .push(query.sql.clone())
    });

    statements
}

pub fn recorded(statements: &Arc<Mutex<Vec<String>>>) -> Vec<String> {
    statements.lock().expect("the log is not poisoned").clone()
}

pub fn ids(response: &TestResponse) -> Vec<i64> {
    response.json()["data"]
        .as_array()
        .expect("a data list")
        .iter()
        .map(|resource| resource["id"].as_i64().expect("an integer id"))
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
