mod support;

use laravel::testing::prelude::*;
use support::{assert_json_content_type, keys};

/// Order 401 holds three items whose rows are created out of id order (503, 501, 502), and order 402
/// holds one more item that must not leak into order 401. Product 201 has cost 4999 since order 401
/// bought it at 4500.
async fn an_order_with_three_items() {
    support::user(101, "Ada Lovelace", "ada").await;
    support::user(102, "Alan Turing", "alan").await;
    support::product(201, "Keyboard", 4999, 7).await;
    support::product(202, "Mouse", 1999, 3).await;
    support::product(203, "Cable", 500, 100).await;

    support::order(401, 101, 11497, "2026-02-03T04:05:06Z").await;
    support::item(503, 401, 203, 2, 500).await;
    support::item(501, 401, 201, 1, 4500).await;
    support::item(502, 401, 202, 3, 1999).await;

    support::order(402, 102, 500, "2026-02-03T04:05:07Z").await;
    support::item(504, 402, 203, 1, 500).await;
}

#[laravel::test]
async fn an_order_is_shown_with_its_user_and_its_items_in_id_order(app: Application) {
    an_order_with_three_items().await;

    let response = app.get("/api/orders/401").header("accept", "application/json").await;

    response.assert_ok().assert_exact_json(json!({
        "id": 401,
        "total_cents": 11497,
        "created_at": "2026-02-03T04:05:06Z",
        "user": { "id": 101, "name": "Ada Lovelace", "username": "ada" },
        "items": [
            {
                "id": 501,
                "quantity": 1,
                "unit_price_cents": 4500,
                "product": { "id": 201, "name": "Keyboard", "price_cents": 4999 },
            },
            {
                "id": 502,
                "quantity": 3,
                "unit_price_cents": 1999,
                "product": { "id": 202, "name": "Mouse", "price_cents": 1999 },
            },
            {
                "id": 503,
                "quantity": 2,
                "unit_price_cents": 500,
                "product": { "id": 203, "name": "Cable", "price_cents": 500 },
            },
        ],
    }));
    assert_json_content_type(&response);
}

#[laravel::test]
async fn showing_an_order_runs_four_queries(app: Application) {
    an_order_with_three_items().await;
    let statements = support::record_statements();

    app.get("/api/orders/401")
        .header("accept", "application/json")
        .await
        .assert_ok();

    assert_eq!(
        support::recorded(&statements),
        [
            r#"select "orders".* from "orders" where "orders"."id" = $1 limit 1"#,
            r#"select "users".*, "users"."id" as "laravel_through_key" from "users" where "users"."id" in ($1)"#,
            r#"select "order_items".*, "order_items"."order_id" as "laravel_through_key" from "order_items" where "order_items"."order_id" in ($1) order by "order_items"."id" asc"#,
            r#"select "products".*, "products"."id" as "laravel_through_key" from "products" where "products"."id" in ($1, $2, $3)"#,
        ]
    );
}

#[laravel::test]
async fn an_unknown_order_is_not_found(app: Application) {
    an_order_with_three_items().await;

    for (case, id) in [("missing id", "999999"), ("zero", "0"), ("not a number", "abc")] {
        let response = app
            .get(format!("/api/orders/{id}"))
            .header("accept", "application/json")
            .await;

        assert_eq!(response.status(), 404, "case: {case}");
        assert_json_content_type(&response);
        assert_eq!(keys(&response.json()), ["message"], "case: {case}");
    }
}
