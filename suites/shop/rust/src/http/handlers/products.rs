use laravel::prelude::*;

use crate::http::listing::{Listing, PER_PAGE, PageQuery};
use crate::http::resources::ProductResource;
use crate::models::Product;

pub async fn index(Query(query): Query<PageQuery>) -> laravel::Result<Json<Listing<ProductResource>>> {
    let page = query.number().await?;

    let products = Product::query()
        .order_by(Product::id.asc())
        .for_page(page, PER_PAGE)
        .get()
        .await?;

    let data = products.into_iter().map(ProductResource::from).collect();

    Ok(Json(Listing::new(data, page)))
}

pub async fn show(product: Product) -> Json<ProductResource> {
    Json(product.into())
}
