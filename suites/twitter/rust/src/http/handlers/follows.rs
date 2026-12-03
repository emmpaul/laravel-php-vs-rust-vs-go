use laravel::db::{self, values};
use laravel::http::NoContent;
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct NewFollow {
    #[validate(bail, required, exists(User::id))]
    follower_id: i64,
}

pub async fn store(user: User, Valid(input): Valid<NewFollow>) -> laravel::Result<NoContent> {
    if input.follower_id == user.id {
        invalid!(follower_id => "A user cannot follow themself.");
    }

    db::table("follows")
        .insert_or_ignore([values! { follower_id: input.follower_id, followed_id: user.id }])
        .await?;

    Ok(NoContent)
}
