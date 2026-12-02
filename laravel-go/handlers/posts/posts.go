package posts

import (
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/support/pages"
)

type StorePost struct {
	UserID int64  `json:"user_id"`
	Body   string `json:"body"`
}

func (f *StorePost) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.UserID, rule.Bail, rule.Required, model.Exists[models.User]()),
		rule.Field(&f.Body, rule.Required, rule.Max(280)),
	)
}

func Index(r *web.Request) *web.Response {
	page, err := pages.Requested(r)
	if err != nil {
		return web.Fail(err)
	}

	posts, err := model.Query[models.Post]().
		With("user").
		OrderByDesc("id").
		ForPage(page, pages.PerPage).
		Get(r)
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(pages.List{Data: posts, Page: page, PerPage: pages.PerPage})
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[StorePost]()
	if err != nil {
		return web.Fail(err)
	}

	post, err := actions.CreatePost(r, form.UserID, form.Body)
	if err != nil {
		return web.Fail(err)
	}

	return web.Created(post)
}

func Show(r *web.Request) *web.Response {
	post, err := model.Query[models.Post]().With("user").FromRoute(r, "post")
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(post)
}
