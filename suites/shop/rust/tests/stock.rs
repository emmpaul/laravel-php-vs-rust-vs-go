mod support;

use laravel::testing::prelude::*;
use support::{assert_json_content_type, error_keys, keys};

/// Product 231 has plenty of stock, 232 has 5 left, 233 is sold out and 234 has 3 left. Ada (101)
/// already has order 800. The next order is 901.
async fn products_with_little_stock() {
    support::user(101, "Ada Lovelace", "ada").await;
    support::product(231, "Plenty", 300, 1000).await;
    support::product(232, "Limited product", 500, 5).await;
    support::product(233, "Sold out product", 700, 0).await;
    support::product(234, "Three left", 900, 3).await;

    support::order(800, 101, 300, "2026-01-02T00:00:00Z").await;
    support::item(850, 800, 231, 1, 300).await;

    support::next_order_id(901).await;
    support::next_item_id(951).await;
}

async fn assert_no_order_written(app: &Application) {
    app.assert_database_count("orders", 1).await;
    app.assert_database_count("order_items", 1).await;
}

#[laravel::test]
async fn an_order_beyond_the_stock_is_a_conflict(app: Application) {
    products_with_little_stock().await;

    for (case, product_id, quantity) in [("sold out", 233, 1), ("six of five left", 232, 6)] {
        let response = app
            .post("/api/orders")
            .json(json!({ "user_id": 101, "items": [{ "product_id": product_id, "quantity": quantity }] }))
            .await;

        assert_eq!(response.status(), 409, "case: {case}");
        assert_json_content_type(&response);
        assert_eq!(keys(&response.json()), ["message"], "case: {case}");
    }

    assert_eq!(support::stock_of(232).await, 5);
    assert_eq!(support::stock_of(233).await, 0);
    assert_no_order_written(&app).await;
}

#[laravel::test]
async fn an_order_is_all_or_nothing(app: Application) {
    products_with_little_stock().await;

    let response = app
        .post("/api/orders")
        .json(json!({
            "user_id": 101,
            "items": [
                { "product_id": 231, "quantity": 1 },
                { "product_id": 233, "quantity": 1 },
            ],
        }))
        .await;

    assert_eq!(response.status(), 409);
    assert_eq!(keys(&response.json()), ["message"]);
    assert_eq!(support::stock_of(231).await, 1000);
    app.assert_database_has("products", json!({ "id": 231, "updated_at": "2026-01-01 00:00:00" }))
        .await;
    assert_no_order_written(&app).await;
}

#[laravel::test]
async fn the_last_units_can_be_ordered_and_then_none(app: Application) {
    products_with_little_stock().await;
    let order = json!({ "user_id": 101, "items": [{ "product_id": 234, "quantity": 3 }] });
    let one_more = json!({ "user_id": 101, "items": [{ "product_id": 234, "quantity": 1 }] });

    app.post("/api/orders").json(order).await.assert_created();
    assert_eq!(support::stock_of(234).await, 0);

    let response = app.post("/api/orders").json(one_more).await;

    assert_eq!(response.status(), 409);
    assert_eq!(support::stock_of(234).await, 0);
    app.assert_database_count("orders", 2).await;
}

#[laravel::test]
async fn an_unknown_product_outranks_a_stock_shortage(app: Application) {
    products_with_little_stock().await;

    let response = app
        .post("/api/orders")
        .json(json!({
            "user_id": 101,
            "items": [
                { "product_id": 232, "quantity": 6 },
                { "product_id": 999999, "quantity": 1 },
            ],
        }))
        .await;

    response.assert_unprocessable();
    assert_eq!(error_keys(&response), ["items.1.product_id"]);
    assert_eq!(support::stock_of(232).await, 5);
    assert_no_order_written(&app).await;
}
