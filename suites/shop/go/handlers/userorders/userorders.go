package userorders

import (
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/models"
	"app/support/pages"
)

func Index(r *web.Request) *web.Response {
	user, err := model.FromRoute[models.User](r, "user")
	if err != nil {
		return web.Fail(err)
	}

	page, err := pages.Requested(r)
	if err != nil {
		return web.Fail(err)
	}

	orders, err := model.Query[models.Order]().
		WhereEq("user_id", user.ID).
		Scope(models.WithItems).
		OrderByDesc("id").
		ForPage(page, pages.PerPage).
		Get(r)
	if err != nil {
		return web.Fail(err)
	}
	// Every order on the page is the user's, so the user loaded above stands in for a query...
	for i := range orders {
		orders[i].User = &user
	}

	return web.JSON(pages.List[models.Order]{Data: orders, Page: page, PerPage: pages.PerPage})
}
