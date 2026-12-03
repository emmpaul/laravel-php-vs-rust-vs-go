mod support;

use laravel::testing::prelude::*;
use support::{assert_json_content_type, error_keys, ids, keys};

/// Products 301 to 325, created from the highest id down so only the ordering puts them in id order.
async fn twenty_five_products() {
    for id in (301..=325).rev() {
        support::product(id, &format!("Product {id}"), 100 + id as i32, 50).await;
    }
}

#[laravel::test]
async fn the_first_page_lists_the_twenty_lowest_ids(app: Application) {
    twenty_five_products().await;

    let response = app.get("/api/products").header("accept", "application/json").await;

    response.assert_ok();
    assert_json_content_type(&response);
    let json = response.json();
    assert_eq!(keys(&json), ["data", "page", "per_page"]);
    assert_eq!(json["page"], json!(1));
    assert_eq!(json["per_page"], json!(20));
    assert_eq!(
        ids(&response),
        [
            301, 302, 303, 304, 305, 306, 307, 308, 309, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320
        ]
    );
    assert_eq!(
        json["data"][0],
        json!({ "id": 301, "name": "Product 301", "price_cents": 401, "stock": 50 })
    );
    assert_eq!(
        json["data"][19],
        json!({ "id": 320, "name": "Product 320", "price_cents": 420, "stock": 50 })
    );
}

#[laravel::test]
async fn the_second_page_lists_the_five_highest_ids(app: Application) {
    twenty_five_products().await;

    let response = app
        .get("/api/products?page=2")
        .header("accept", "application/json")
        .await;

    response.assert_ok();
    assert_eq!(response.json()["page"], json!(2));
    assert_eq!(response.json()["per_page"], json!(20));
    assert_eq!(ids(&response), [321, 322, 323, 324, 325]);
}

#[laravel::test]
async fn a_page_beyond_the_products_is_empty(app: Application) {
    twenty_five_products().await;

    app.get("/api/products?page=3")
        .header("accept", "application/json")
        .await
        .assert_ok()
        .assert_exact_json(json!({ "data": [], "page": 3, "per_page": 20 }));
}

#[laravel::test]
async fn an_invalid_page_is_rejected(app: Application) {
    twenty_five_products().await;

    for (case, page) in [
        ("zero", "0"),
        ("negative", "-1"),
        ("not a number", "abc"),
        ("above the limit", "10001"),
    ] {
        let response = app
            .get(format!("/api/products?page={page}"))
            .header("accept", "application/json")
            .await;

        assert_eq!(response.status(), 422, "case: {case}");
        assert_json_content_type(&response);
        assert_eq!(keys(&response.json()), ["errors", "message"], "case: {case}");
        assert_eq!(error_keys(&response), ["page"], "case: {case}");
    }
}

#[laravel::test]
async fn a_product_is_shown_with_its_stock(app: Application) {
    support::product(10001, "Limited product", 500, 5).await;

    let response = app
        .get("/api/products/10001")
        .header("accept", "application/json")
        .await;

    response.assert_ok().assert_exact_json(json!({
        "id": 10001,
        "name": "Limited product",
        "price_cents": 500,
        "stock": 5,
    }));
    assert_json_content_type(&response);
}

#[laravel::test]
async fn an_unknown_product_is_not_found(app: Application) {
    twenty_five_products().await;

    for (case, id) in [("missing id", "999999"), ("zero", "0"), ("not a number", "abc")] {
        let response = app
            .get(format!("/api/products/{id}"))
            .header("accept", "application/json")
            .await;

        assert_eq!(response.status(), 404, "case: {case}");
        assert_json_content_type(&response);
        assert_eq!(keys(&response.json()), ["message"], "case: {case}");
    }
}
