use laravel::validation::Validate;
use serde::Serialize;

use crate::models::{Post, User};

pub const PER_PAGE: u64 = 20;

/// The raw `page` parameter, read as text so a malformed value fails validation instead of falling back...
#[laravel::query]
pub struct PageQuery {
    page: Option<String>,
}

#[derive(Validate)]
struct PageNumber {
    #[validate(bail, regex(r"\A[0-9]+\z"), min_value(1), max_value(10000))]
    page: Option<String>,
}

impl PageQuery {
    pub async fn number(self) -> laravel::Result<u64> {
        let input = PageNumber { page: self.page };
        input.validate().await?;

        Ok(input.page.map_or(1, |page| page.parse().unwrap_or(1)))
    }
}

#[derive(Serialize)]
pub struct PostList {
    data: Vec<PostResource>,
    page: u64,
    per_page: u64,
}

impl PostList {
    pub fn new(posts: Vec<Post>, page: u64) -> Self {
        Self {
            data: posts.into_iter().map(PostResource::from).collect(),
            page,
            per_page: PER_PAGE,
        }
    }
}

#[derive(Serialize)]
pub struct PostResource {
    id: i64,
    body: String,
    created_at: String,
    user: Author,
}

#[derive(Serialize)]
struct Author {
    id: i64,
    name: String,
    username: String,
}

impl PostResource {
    pub fn new(post: Post, author: User) -> Self {
        Self {
            id: post.id,
            created_at: post.created_at.strftime("%Y-%m-%dT%H:%M:%SZ").to_string(),
            body: post.body,
            user: Author {
                id: author.id,
                name: author.name,
                username: author.username,
            },
        }
    }
}

impl From<Post> for PostResource {
    fn from(post: Post) -> Self {
        let author = (*post.user).clone();

        Self::new(post, author)
    }
}
