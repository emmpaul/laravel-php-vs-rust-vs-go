use laravel::prelude::*;

use crate::http::listing::{Listing, PER_PAGE, PageQuery};
use crate::http::resources::OrderResource;
use crate::models::{Order, User};

pub async fn index(user: User, Query(query): Query<PageQuery>) -> laravel::Result<Json<Listing<OrderResource>>> {
    let page = query.number().await?;

    let orders = Order::query()
        .filter(Order::user_id.eq(user.id))
        .with(Order::items_with_products())
        .order_by(Order::id.desc())
        .for_page(page, PER_PAGE)
        .get()
        .await?;

    let data = orders.iter().map(|order| OrderResource::new(order, &user)).collect();

    Ok(Json(Listing::new(data, page)))
}
