use serde::Serialize;

use crate::models::{Order, OrderItem, Product, User};

#[derive(Serialize)]
pub struct ProductResource {
    id: i64,
    name: String,
    price_cents: i32,
    stock: i32,
}

impl From<Product> for ProductResource {
    fn from(product: Product) -> Self {
        Self {
            id: product.id,
            name: product.name,
            price_cents: product.price_cents,
            stock: product.stock,
        }
    }
}

#[derive(Serialize)]
pub struct OrderResource {
    id: i64,
    total_cents: i32,
    created_at: String,
    user: Customer,
    items: Vec<ItemResource>,
}

#[derive(Serialize)]
struct Customer {
    id: i64,
    name: String,
    username: String,
}

#[derive(Serialize)]
struct ItemResource {
    id: i64,
    quantity: i32,
    unit_price_cents: i32,
    product: ItemProduct,
}

/// A product as an order item shows it: its current price, without its stock.
#[derive(Serialize)]
struct ItemProduct {
    id: i64,
    name: String,
    price_cents: i32,
}

impl OrderResource {
    /// Builds the resource of an order whose items and their products are loaded, placed by `user`.
    pub fn new(order: &Order, user: &User) -> Self {
        Self {
            id: order.id,
            total_cents: order.total_cents,
            created_at: order.created_at.strftime("%Y-%m-%dT%H:%M:%SZ").to_string(),
            user: Customer {
                id: user.id,
                name: user.name.clone(),
                username: user.username.clone(),
            },
            items: order.items.iter().map(ItemResource::from).collect(),
        }
    }
}

impl From<&OrderItem> for ItemResource {
    fn from(item: &OrderItem) -> Self {
        Self {
            id: item.id,
            quantity: item.quantity,
            unit_price_cents: item.unit_price_cents,
            product: ItemProduct {
                id: item.product.id,
                name: item.product.name.clone(),
                price_cents: item.product.price_cents,
            },
        }
    }
}
