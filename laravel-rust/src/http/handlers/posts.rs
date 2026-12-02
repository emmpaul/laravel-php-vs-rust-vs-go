use laravel::http::Created;
use laravel::model::create;
use laravel::prelude::*;

use crate::http::listing::{PER_PAGE, PageQuery, PostList, PostResource};
use crate::models::{Post, User};

#[laravel::input(fills = Post)]
#[validate(anyone)]
pub struct NewPost {
    #[validate(bail, required, exists(User::id))]
    user_id: i64,
    #[validate(required, max_length(280))]
    body: String,
}

pub async fn index(Query(query): Query<PageQuery>) -> laravel::Result<Json<PostList>> {
    let page = query.number().await?;

    let posts = Post::query()
        .with(Post::user)
        .order_by(Post::id.desc())
        .for_page(page, PER_PAGE)
        .get()
        .await?;

    Ok(Json(PostList::new(posts, page)))
}

pub async fn show(mut post: Post) -> laravel::Result<Json<PostResource>> {
    post.load(Post::user).await?;

    Ok(Json(post.into()))
}

pub async fn store(Valid(input): Valid<NewPost>) -> laravel::Result<Created<PostResource>> {
    let mut post = create!(Post { ..input }).await?;
    post.load(Post::user).await?;

    Ok(Created(post.into()))
}
