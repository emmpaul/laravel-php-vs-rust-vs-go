use laravel::model::{BelongsTo, model};

use crate::models::Product;

#[model]
pub struct OrderItem {
    pub id: i64,
    pub order_id: i64,
    pub product_id: i64,
    pub quantity: i32,
    pub unit_price_cents: i32,

    #[belongs_to]
    pub product: BelongsTo<Product>,
}
