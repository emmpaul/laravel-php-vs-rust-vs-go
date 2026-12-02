package timelines

import (
	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/models"
	"app/support/pages"
)

func Show(r *web.Request) *web.Response {
	user, err := model.FromRoute[models.User](r, "user")
	if err != nil {
		return web.Fail(err)
	}

	page, err := pages.Requested(r)
	if err != nil {
		return web.Fail(err)
	}

	followed := db.Table("follows").Select("followed_id").WhereEq("follower_id", user.ID)
	posts, err := model.Query[models.Post]().
		WhereIn("user_id", followed).
		With("user").
		OrderByDesc("id").
		ForPage(page, pages.PerPage).
		Get(r)
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(pages.List{Data: posts, Page: page, PerPage: pages.PerPage})
}
