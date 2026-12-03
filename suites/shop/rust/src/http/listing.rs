use laravel::validation::Validate;
use serde::Serialize;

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
pub struct Listing<T> {
    data: Vec<T>,
    page: u64,
    per_page: u64,
}

impl<T> Listing<T> {
    pub fn new(data: Vec<T>, page: u64) -> Self {
        Self {
            data,
            page,
            per_page: PER_PAGE,
        }
    }
}
