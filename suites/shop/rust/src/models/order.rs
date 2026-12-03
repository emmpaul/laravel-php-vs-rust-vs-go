use laravel::model::{BelongsTo, Eager, HasMany, model};
use laravel::prelude::*;
use laravel::time::Timestamp;

use crate::models::{OrderItem, User};

#[model]
pub struct Order {
    pub id: i64,
    pub user_id: i64,
    pub total_cents: i32,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub user: BelongsTo<User>,
    #[has_many]
    pub items: HasMany<OrderItem>,
}

impl Order {
    /// The order's items in the order they were placed, each with its product.
    pub fn items_with_products() -> Eager<Order, OrderItem> {
        Order::items
            .query(|items| items.order_by(OrderItem::id.asc()))
            .with(OrderItem::product)
    }

    /// Loads everything the order resource shows: the user, then the items with their products.
    pub async fn load_details(&mut self) -> laravel::Result<()> {
        self.load((Order::user, Order::items_with_products())).await
    }
}
