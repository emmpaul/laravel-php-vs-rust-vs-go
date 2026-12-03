use laravel::http::Created;
use laravel::prelude::*;
use laravel::validation::{Field, InputValue, RuleError, ValidationRule};

use crate::actions::orders::{self, OrderLine};
use crate::http::resources::OrderResource;
use crate::models::{Order, User};

#[laravel::input]
#[validate(anyone)]
pub struct NewOrder {
    #[validate(bail, required, exists(User::id))]
    user_id: i64,
    #[validate(required, max_items(10))]
    items: Vec<NewOrderItem>,
}

#[laravel::input]
pub struct NewOrderItem {
    #[validate(bail, required, DistinctProduct)]
    product_id: i64,
    #[validate(bail, required, min_value(1), max_value(10))]
    quantity: i32,
}

pub async fn show(mut order: Order) -> laravel::Result<Json<OrderResource>> {
    order.load_details().await?;

    Ok(Json(OrderResource::new(&order, &order.user)))
}

pub async fn store(Valid(input): Valid<NewOrder>) -> laravel::Result<Created<OrderResource>> {
    let lines: Vec<OrderLine> = input
        .items
        .iter()
        .map(|item| OrderLine {
            product_id: item.product_id,
            quantity: item.quantity,
        })
        .collect();

    let id = orders::place(input.user_id, &lines).await?;

    let mut order = Order::find_or_fail(id).await?;
    order.load_details().await?;

    Ok(Created(OrderResource::new(&order, &order.user)))
}

/// Rejects a product id that another item of the same order also names. Only ids sent as JSON
/// integers take part, so an item whose id is missing or malformed is reported once, for its type...
struct DistinctProduct;

impl ValidationRule for DistinctProduct {
    async fn validate(&self, field: &Field<'_>) -> Result<(), RuleError> {
        let Some(id) = field.value.and_then(integer) else {
            return Ok(());
        };

        let items = field
            .input
            .get("items")
            .and_then(InputValue::as_array)
            .unwrap_or_default();
        let naming = items
            .iter()
            .filter(|item| item.get("product_id").and_then(integer) == Some(id))
            .count();

        if naming > 1 {
            return Err(field.reject("The :attribute field has a duplicate value."));
        }

        Ok(())
    }
}

fn integer(value: &InputValue) -> Option<i64> {
    match value {
        InputValue::Number(number) => number.as_i64(),
        _ => None,
    }
}
