mod support;

use laravel::testing::prelude::*;
use support::{assert_json_content_type, error_keys, ids, keys};

/// Ada (101) has the 25 odd orders 601 to 649 and Alan (102) the 5 even orders 602 to 610, each
/// created in ascending id order. Each order holds one item whose id is the order's id plus 100.
/// Grace (103) has no orders.
async fn ada_and_alan_with_orders() {
    support::user(101, "Ada Lovelace", "ada").await;
    support::user(102, "Alan Turing", "alan").await;
    support::user(103, "Grace Hopper", "grace").await;
    support::product(201, "Keyboard", 4999, 7).await;
    support::product(202, "Mouse", 1999, 3).await;

    for id in (601..=649).step_by(2) {
        support::order(id, 101, 4500, "2026-01-05T10:00:00Z").await;
        support::item(id + 100, id, 201, 1, 4500).await;
    }

    for id in (602..=610).step_by(2) {
        support::order(id, 102, 1999, "2026-01-05T10:00:00Z").await;
        support::item(id + 100, id, 202, 1, 1999).await;
    }
}

#[laravel::test]
async fn the_first_page_lists_the_users_twenty_newest_orders(app: Application) {
    ada_and_alan_with_orders().await;

    let response = app
        .get("/api/users/101/orders")
        .header("accept", "application/json")
        .await;

    response.assert_ok();
    assert_json_content_type(&response);
    let json = response.json();
    assert_eq!(keys(&json), ["data", "page", "per_page"]);
    assert_eq!(json["page"], json!(1));
    assert_eq!(json["per_page"], json!(20));
    assert_eq!(
        ids(&response),
        [
            649, 647, 645, 643, 641, 639, 637, 635, 633, 631, 629, 627, 625, 623, 621, 619, 617, 615, 613, 611
        ]
    );
    assert_eq!(
        json["data"][0],
        json!({
            "id": 649,
            "total_cents": 4500,
            "created_at": "2026-01-05T10:00:00Z",
            "user": { "id": 101, "name": "Ada Lovelace", "username": "ada" },
            "items": [{
                "id": 749,
                "quantity": 1,
                "unit_price_cents": 4500,
                "product": { "id": 201, "name": "Keyboard", "price_cents": 4999 },
            }],
        })
    );
}

#[laravel::test]
async fn the_second_page_lists_the_remaining_orders(app: Application) {
    ada_and_alan_with_orders().await;

    let response = app
        .get("/api/users/101/orders?page=2")
        .header("accept", "application/json")
        .await;

    response.assert_ok();
    assert_eq!(response.json()["page"], json!(2));
    assert_eq!(ids(&response), [609, 607, 605, 603, 601]);
    assert_eq!(
        response.json()["data"][4],
        json!({
            "id": 601,
            "total_cents": 4500,
            "created_at": "2026-01-05T10:00:00Z",
            "user": { "id": 101, "name": "Ada Lovelace", "username": "ada" },
            "items": [{
                "id": 701,
                "quantity": 1,
                "unit_price_cents": 4500,
                "product": { "id": 201, "name": "Keyboard", "price_cents": 4999 },
            }],
        })
    );
}

#[laravel::test]
async fn a_page_beyond_the_users_orders_is_empty(app: Application) {
    ada_and_alan_with_orders().await;

    app.get("/api/users/101/orders?page=3")
        .header("accept", "application/json")
        .await
        .assert_ok()
        .assert_exact_json(json!({ "data": [], "page": 3, "per_page": 20 }));
}

#[laravel::test]
async fn only_the_users_own_orders_are_listed(app: Application) {
    ada_and_alan_with_orders().await;

    let response = app
        .get("/api/users/102/orders")
        .header("accept", "application/json")
        .await;

    response.assert_ok();
    assert_eq!(ids(&response), [610, 608, 606, 604, 602]);
    assert_eq!(
        response.json()["data"][0]["user"],
        json!({ "id": 102, "name": "Alan Turing", "username": "alan" })
    );
}

#[laravel::test]
async fn listing_a_users_orders_runs_four_queries(app: Application) {
    ada_and_alan_with_orders().await;
    let statements = support::record_statements();

    app.get("/api/users/102/orders")
        .header("accept", "application/json")
        .await
        .assert_ok();

    assert_eq!(
        support::recorded(&statements),
        [
            r#"select "users".* from "users" where "users"."id" = $1 limit 1"#,
            r#"select "orders".* from "orders" where "orders"."user_id" = $1 order by "orders"."id" desc limit 20 offset 0"#,
            r#"select "order_items".*, "order_items"."order_id" as "laravel_through_key" from "order_items" where "order_items"."order_id" in ($1, $2, $3, $4, $5) order by "order_items"."id" asc"#,
            r#"select "products".*, "products"."id" as "laravel_through_key" from "products" where "products"."id" in ($1)"#,
        ]
    );
}

#[laravel::test]
async fn a_user_without_orders_gets_an_empty_list(app: Application) {
    ada_and_alan_with_orders().await;

    app.get("/api/users/103/orders")
        .header("accept", "application/json")
        .await
        .assert_ok()
        .assert_exact_json(json!({ "data": [], "page": 1, "per_page": 20 }));
}

#[laravel::test]
async fn an_unknown_user_is_not_found(app: Application) {
    ada_and_alan_with_orders().await;

    for (case, url) in [
        ("missing id", "/api/users/999999/orders"),
        ("not a number", "/api/users/abc/orders"),
        ("missing id with an invalid page", "/api/users/999999/orders?page=abc"),
        ("not a number with an invalid page", "/api/users/abc/orders?page=abc"),
    ] {
        let response = app.get(url).header("accept", "application/json").await;

        assert_eq!(response.status(), 404, "case: {case}");
        assert_json_content_type(&response);
        assert_eq!(keys(&response.json()), ["message"], "case: {case}");
    }
}

#[laravel::test]
async fn an_invalid_page_is_rejected(app: Application) {
    ada_and_alan_with_orders().await;

    for (case, page) in [
        ("zero", "0"),
        ("negative", "-1"),
        ("not a number", "abc"),
        ("above the limit", "10001"),
    ] {
        let response = app
            .get(format!("/api/users/101/orders?page={page}"))
            .header("accept", "application/json")
            .await;

        assert_eq!(response.status(), 422, "case: {case}");
        assert_json_content_type(&response);
        assert_eq!(error_keys(&response), ["page"], "case: {case}");
    }
}
