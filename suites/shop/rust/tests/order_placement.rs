mod support;

use laravel::testing::prelude::*;
use serde_json::Value;
use support::{assert_json_content_type, error_keys, keys};

/// Ada (101) already has order 800. Products 211 to 213 have plenty of stock; products 221 to 231
/// are eleven more products for lists of items. The next order is 901 and its items start at 951.
async fn a_customer_and_products() {
    support::user(101, "Ada Lovelace", "ada").await;
    support::product(211, "Pen", 137, 1000).await;
    support::product(212, "Notebook", 840, 1000).await;
    support::product(213, "Eraser", 250, 1000).await;
    for id in 221..=231 {
        support::product(id, &format!("Sticker {id}"), 100, 10).await;
    }

    support::order(800, 101, 250, "2026-01-02T00:00:00Z").await;
    support::item(850, 800, 213, 1, 250).await;

    support::next_order_id(901).await;
    support::next_item_id(951).await;
}

/// Asserts that no order or item was written and that every product kept its stock.
async fn assert_nothing_written(app: &Application) {
    app.assert_database_count("orders", 1).await;
    app.assert_database_count("order_items", 1).await;

    for id in [211, 212, 213] {
        app.assert_database_has(
            "products",
            json!({ "id": id, "stock": 1000, "updated_at": "2026-01-01 00:00:00" }),
        )
        .await;
    }
    for id in 221..=231 {
        app.assert_database_has("products", json!({ "id": id, "stock": 10 }))
            .await;
    }
}

fn eleven_stickers() -> Value {
    json!(
        (221..=231)
            .map(|id| json!({ "product_id": id, "quantity": 1 }))
            .collect::<Vec<_>>()
    )
}

fn ten_stickers() -> Value {
    json!(
        (221..=230)
            .map(|id| json!({ "product_id": id, "quantity": 1 }))
            .collect::<Vec<_>>()
    )
}

#[laravel::test]
async fn a_valid_order_is_placed_with_its_items_in_the_order_sent(app: Application) {
    a_customer_and_products().await;
    app.travel_to(support::at("2026-03-04T05:06:07.890123Z"));

    let created = app
        .post("/api/orders")
        .json(json!({
            "user_id": 101,
            "items": [
                { "product_id": 212, "quantity": 3 },
                { "product_id": 211, "quantity": 2 },
            ],
        }))
        .await;

    created.assert_created();
    assert_json_content_type(&created);
    let expected = json!({
        "id": 901,
        "total_cents": 2794,
        "created_at": "2026-03-04T05:06:07Z",
        "user": { "id": 101, "name": "Ada Lovelace", "username": "ada" },
        "items": [
            {
                "id": 951,
                "quantity": 3,
                "unit_price_cents": 840,
                "product": { "id": 212, "name": "Notebook", "price_cents": 840 },
            },
            {
                "id": 952,
                "quantity": 2,
                "unit_price_cents": 137,
                "product": { "id": 211, "name": "Pen", "price_cents": 137 },
            },
        ],
    });
    assert_eq!(created.json(), expected);

    let shown = app.get("/api/orders/901").header("accept", "application/json").await;
    shown.assert_ok();
    assert_eq!(shown.json(), expected);

    let listed = app
        .get("/api/users/101/orders")
        .header("accept", "application/json")
        .await;
    assert_eq!(listed.json()["data"][0], expected);
    assert_eq!(listed.json()["data"][1]["id"], json!(800));
}

#[laravel::test]
async fn placing_an_order_lowers_the_stock_of_the_ordered_products_only(app: Application) {
    a_customer_and_products().await;
    app.travel_to(support::at("2026-03-04T05:06:07.890123Z"));

    app.post("/api/orders")
        .json(json!({
            "user_id": 101,
            "items": [
                { "product_id": 212, "quantity": 3 },
                { "product_id": 211, "quantity": 2 },
            ],
        }))
        .await
        .assert_created();

    assert_eq!(support::stock_of(211).await, 998);
    assert_eq!(support::stock_of(212).await, 997);
    assert_eq!(support::stock_of(213).await, 1000);
    app.assert_database_has("products", json!({ "id": 211, "updated_at": "2026-03-04 05:06:07" }))
        .await;
    app.assert_database_has("products", json!({ "id": 212, "updated_at": "2026-03-04 05:06:07" }))
        .await;
    app.assert_database_has("products", json!({ "id": 213, "updated_at": "2026-01-01 00:00:00" }))
        .await;
    app.assert_database_has(
        "order_items",
        json!({ "id": 951, "order_id": 901, "product_id": 212, "quantity": 3, "unit_price_cents": 840 }),
    )
    .await;
    app.assert_database_has(
        "order_items",
        json!({ "id": 952, "order_id": 901, "product_id": 211, "quantity": 2, "unit_price_cents": 137 }),
    )
    .await;
}

#[laravel::test]
async fn placing_an_order_runs_the_checkout_statements_in_order(app: Application) {
    a_customer_and_products().await;
    let statements = support::record_statements();

    app.post("/api/orders")
        .json(json!({
            "user_id": 101,
            "items": [
                { "product_id": 212, "quantity": 3 },
                { "product_id": 211, "quantity": 2 },
            ],
        }))
        .await
        .assert_created();

    assert_eq!(
        support::recorded(&statements),
        [
            r#"select exists(select * from "users" where "id" = $1) as "exists""#,
            "BEGIN",
            r#"select "products".* from "products" where "products"."id" in ($1, $2) order by "products"."id" asc for update"#,
            r#"update "products" set "stock" = "stock" - $1, "updated_at" = $2 where "products"."id" = $3"#,
            r#"update "products" set "stock" = "stock" - $1, "updated_at" = $2 where "products"."id" = $3"#,
            r#"insert into "orders" ("user_id", "total_cents", "created_at", "updated_at") values ($1, $2, $3, $4) returning *"#,
            r#"insert into "order_items" ("order_id", "product_id", "quantity", "unit_price_cents") values ($1, $2, $3, $4), ($5, $6, $7, $8)"#,
            "COMMIT",
            r#"select "orders".* from "orders" where "orders"."id" = $1 limit 1"#,
            r#"select "users".*, "users"."id" as "laravel_through_key" from "users" where "users"."id" in ($1)"#,
            r#"select "order_items".*, "order_items"."order_id" as "laravel_through_key" from "order_items" where "order_items"."order_id" in ($1) order by "order_items"."id" asc"#,
            r#"select "products".*, "products"."id" as "laravel_through_key" from "products" where "products"."id" in ($1, $2)"#,
        ]
    );
}

#[laravel::test]
async fn an_invalid_user_id_is_rejected(app: Application) {
    a_customer_and_products().await;
    let items = json!([{ "product_id": 211, "quantity": 1 }]);

    let cases: [(&str, Value); 4] = [
        ("absent", json!({ "items": items })),
        ("null", json!({ "user_id": null, "items": items })),
        ("a string", json!({ "user_id": "abc", "items": items })),
        ("naming no user", json!({ "user_id": 999999, "items": items })),
    ];

    for (case, body) in cases {
        let response = app.post("/api/orders").json(body).await;

        assert_eq!(response.status(), 422, "case: {case}");
        assert_json_content_type(&response);
        assert_eq!(keys(&response.json()), ["errors", "message"], "case: {case}");
        assert_eq!(error_keys(&response), ["user_id"], "case: {case}");
    }

    assert_nothing_written(&app).await;
}

#[laravel::test]
async fn an_invalid_items_list_is_rejected(app: Application) {
    a_customer_and_products().await;

    let cases: [(&str, Value); 5] = [
        ("absent", json!({ "user_id": 101 })),
        ("null", json!({ "user_id": 101, "items": null })),
        ("empty", json!({ "user_id": 101, "items": [] })),
        ("a string", json!({ "user_id": 101, "items": "abc" })),
        (
            "eleven valid items",
            json!({ "user_id": 101, "items": eleven_stickers() }),
        ),
    ];

    for (case, body) in cases {
        let response = app.post("/api/orders").json(body).await;

        assert_eq!(response.status(), 422, "case: {case}");
        assert_eq!(error_keys(&response), ["items"], "case: {case}");
    }

    assert_nothing_written(&app).await;
}

#[laravel::test]
async fn ten_items_are_accepted(app: Application) {
    a_customer_and_products().await;

    let response = app
        .post("/api/orders")
        .json(json!({ "user_id": 101, "items": ten_stickers() }))
        .await;

    response.assert_created();
    assert_eq!(response.json()["items"].as_array().map(Vec::len), Some(10));
    assert_eq!(response.json()["total_cents"], json!(1000));
    assert_eq!(support::stock_of(230).await, 9);
    assert_eq!(support::stock_of(231).await, 10);
}

#[laravel::test]
async fn an_invalid_quantity_is_rejected(app: Application) {
    a_customer_and_products().await;
    let valid = json!({ "product_id": 212, "quantity": 1 });

    let cases: [(&str, Value); 6] = [
        ("absent", json!({ "product_id": 211 })),
        ("null", json!({ "product_id": 211, "quantity": null })),
        ("a string", json!({ "product_id": 211, "quantity": "abc" })),
        ("zero", json!({ "product_id": 211, "quantity": 0 })),
        ("negative", json!({ "product_id": 211, "quantity": -1 })),
        ("above the limit", json!({ "product_id": 211, "quantity": 11 })),
    ];

    for (case, item) in cases {
        let response = app
            .post("/api/orders")
            .json(json!({ "user_id": 101, "items": [item, valid] }))
            .await;

        assert_eq!(response.status(), 422, "case: {case}");
        assert_eq!(error_keys(&response), ["items.0.quantity"], "case: {case}");
    }

    assert_nothing_written(&app).await;
}

#[laravel::test]
async fn a_quantity_of_ten_is_accepted(app: Application) {
    a_customer_and_products().await;

    let response = app
        .post("/api/orders")
        .json(json!({ "user_id": 101, "items": [{ "product_id": 211, "quantity": 10 }] }))
        .await;

    response.assert_created();
    assert_eq!(response.json()["total_cents"], json!(1370));
    assert_eq!(support::stock_of(211).await, 990);
}

#[laravel::test]
async fn an_invalid_product_id_is_rejected(app: Application) {
    a_customer_and_products().await;
    let valid = json!({ "product_id": 212, "quantity": 1 });

    let cases: [(&str, Value); 3] = [
        ("absent", json!({ "quantity": 1 })),
        ("null", json!({ "product_id": null, "quantity": 1 })),
        ("a string", json!({ "product_id": "abc", "quantity": 1 })),
    ];

    for (case, item) in cases {
        let response = app
            .post("/api/orders")
            .json(json!({ "user_id": 101, "items": [valid, item] }))
            .await;

        assert_eq!(response.status(), 422, "case: {case}");
        assert_eq!(error_keys(&response), ["items.1.product_id"], "case: {case}");
    }

    assert_nothing_written(&app).await;
}

#[laravel::test]
async fn a_product_ordered_twice_is_rejected_on_both_items(app: Application) {
    a_customer_and_products().await;

    let response = app
        .post("/api/orders")
        .json(json!({
            "user_id": 101,
            "items": [
                { "product_id": 212, "quantity": 1 },
                { "product_id": 211, "quantity": 1 },
                { "product_id": 212, "quantity": 2 },
            ],
        }))
        .await;

    response.assert_unprocessable();
    assert_eq!(error_keys(&response), ["items.0.product_id", "items.2.product_id"]);
    assert_nothing_written(&app).await;
}

#[laravel::test]
async fn a_malformed_product_id_takes_no_part_in_the_duplicate_check(app: Application) {
    a_customer_and_products().await;

    let response = app
        .post("/api/orders")
        .json(json!({
            "user_id": 101,
            "items": [
                { "product_id": 212, "quantity": 1 },
                { "product_id": "abc", "quantity": 1 },
                { "product_id": "abc", "quantity": 1 },
                { "product_id": null, "quantity": 1 },
                { "quantity": 1 },
            ],
        }))
        .await;

    response.assert_unprocessable();
    assert_eq!(
        error_keys(&response),
        [
            "items.1.product_id",
            "items.2.product_id",
            "items.3.product_id",
            "items.4.product_id"
        ]
    );
    for index in 1..=4 {
        let messages = &response.json()["errors"][format!("items.{index}.product_id")];
        assert_eq!(messages.as_array().map(Vec::len), Some(1), "item {index}: {messages}");
    }
}

#[laravel::test]
async fn an_unknown_product_is_rejected(app: Application) {
    a_customer_and_products().await;

    let response = app
        .post("/api/orders")
        .json(json!({
            "user_id": 101,
            "items": [
                { "product_id": 212, "quantity": 1 },
                { "product_id": 999999, "quantity": 1 },
            ],
        }))
        .await;

    response.assert_unprocessable();
    assert_json_content_type(&response);
    assert_eq!(keys(&response.json()), ["errors", "message"]);
    assert_eq!(error_keys(&response), ["items.1.product_id"]);
    assert_nothing_written(&app).await;
}

#[laravel::test]
async fn a_validation_failure_hides_an_unknown_product(app: Application) {
    a_customer_and_products().await;

    let response = app
        .post("/api/orders")
        .json(json!({
            "user_id": 101,
            "items": [
                { "product_id": 212, "quantity": 0 },
                { "product_id": 999999, "quantity": 1 },
            ],
        }))
        .await;

    response.assert_unprocessable();
    assert_eq!(error_keys(&response), ["items.0.quantity"]);
    assert_nothing_written(&app).await;
}

#[laravel::test]
async fn an_empty_object_reports_both_fields(app: Application) {
    a_customer_and_products().await;

    let response = app.post("/api/orders").json(json!({})).await;

    response.assert_unprocessable();
    assert_eq!(error_keys(&response), ["items", "user_id"]);
    assert_nothing_written(&app).await;
}

#[laravel::test]
async fn unknown_keys_are_ignored(app: Application) {
    a_customer_and_products().await;

    let response = app
        .post("/api/orders")
        .json(json!({
            "id": 99,
            "user_id": 101,
            "total_cents": 1,
            "items": [{ "product_id": 212, "quantity": 2, "unit_price_cents": 1, "id": 5 }],
        }))
        .await;

    response.assert_created();
    assert_eq!(response.json()["id"], json!(901));
    assert_eq!(response.json()["total_cents"], json!(1680));
    assert_eq!(response.json()["items"][0]["id"], json!(951));
    assert_eq!(response.json()["items"][0]["unit_price_cents"], json!(840));
    app.assert_database_missing("orders", json!({ "id": 99 })).await;
    app.assert_database_has("orders", json!({ "id": 901, "total_cents": 1680 }))
        .await;
}
