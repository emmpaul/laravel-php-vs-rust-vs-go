use laravel::db::{self, col};
use laravel::prelude::*;

use crate::http::listing::{PER_PAGE, PageQuery, PostList};
use crate::models::{Post, User};

pub async fn show(user: User, Query(query): Query<PageQuery>) -> laravel::Result<Json<PostList>> {
    let page = query.number().await?;

    let followed = db::table("follows")
        .select(["followed_id"])
        .filter(col("follower_id").eq(user.id));

    let posts = Post::query()
        .filter(Post::user_id.is_in(followed))
        .with(Post::user)
        .order_by(Post::id.desc())
        .for_page(page, PER_PAGE)
        .get()
        .await?;

    Ok(Json(PostList::new(posts, page)))
}
