use std::collections::BTreeMap;

use laravel::db;
use laravel::errors::Status;
use laravel::model::{create, row};
use laravel::validation::InvalidInput;

use crate::models::{Order, OrderItem, Product};

/// One item of an order: which product, and how many.
pub struct OrderLine {
    pub product_id: i64,
    pub quantity: i32,
}

#[derive(Debug, thiserror::Error, Status)]
#[error("A product does not have enough stock for this order.")]
#[status(409)]
pub struct OutOfStock;

/// Places an order and returns its id. The products are locked in ascending id order, so two
/// checkouts of the same products wait for each other instead of deadlocking...
pub async fn place(user_id: i64, lines: &[OrderLine]) -> laravel::Result<i64> {
    db::transaction(async |_| {
        let mut products = lock(lines).await?;
        ensure_exist(lines, &products)?;
        ensure_in_stock(lines, &products)?;

        for product in products.values_mut() {
            product
                .decrement(Product::stock, quantity_of(lines, product.id))
                .await?;
        }

        let total_cents = lines
            .iter()
            .map(|line| line.quantity * products[&line.product_id].price_cents)
            .sum::<i32>();
        let order = create!(Order { user_id, total_cents }).await?;

        OrderItem::insert(lines.iter().map(|line| {
            row!(OrderItem {
                order_id: order.id,
                product_id: line.product_id,
                quantity: line.quantity,
                unit_price_cents: products[&line.product_id].price_cents,
            })
        }))
        .await?;

        Ok(order.id)
    })
    .await
}

/// Locks the ordered products, keyed and iterated by ascending id.
async fn lock(lines: &[OrderLine]) -> laravel::Result<BTreeMap<i64, Product>> {
    let ids: Vec<i64> = lines.iter().map(|line| line.product_id).collect();

    let products = Product::query()
        .filter(Product::id.is_in(ids))
        .order_by(Product::id.asc())
        .lock_for_update()
        .get()
        .await?;

    Ok(products.into_iter().map(|product| (product.id, product)).collect())
}

fn ensure_exist(lines: &[OrderLine], products: &BTreeMap<i64, Product>) -> laravel::Result<()> {
    let mut errors = InvalidInput::new();

    for (index, line) in lines.iter().enumerate() {
        if !products.contains_key(&line.product_id) {
            errors.add(
                format!("items.{index}.product_id"),
                "The selected product does not exist.",
            );
        }
    }

    if errors.is_empty() { Ok(()) } else { Err(errors.into()) }
}

fn ensure_in_stock(lines: &[OrderLine], products: &BTreeMap<i64, Product>) -> laravel::Result<()> {
    if lines
        .iter()
        .any(|line| line.quantity > products[&line.product_id].stock)
    {
        return Err(OutOfStock.into());
    }

    Ok(())
}

fn quantity_of(lines: &[OrderLine], product_id: i64) -> i32 {
    lines
        .iter()
        .find(|line| line.product_id == product_id)
        .map_or(0, |line| line.quantity)
}
