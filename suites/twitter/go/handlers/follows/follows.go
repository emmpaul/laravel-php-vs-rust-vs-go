package follows

import (
	"context"

	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
)

type StoreFollow struct {
	FollowerID int64 `json:"follower_id"`
	followed   models.User
}

func (f *StoreFollow) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.FollowerID,
			rule.Bail,
			rule.Required,
			rule.Func(f.isSomeoneElse),
			model.Exists[models.User](),
		),
	)
}

func (f *StoreFollow) isSomeoneElse(_ context.Context, field validation.Field) error {
	if f.FollowerID == f.followed.ID {
		return field.Fail("A user cannot follow themself.")
	}

	return nil
}

func Store(r *web.Request) *web.Response {
	followed, err := model.FromRoute[models.User](r, "user")
	if err != nil {
		return web.Fail(err)
	}

	form := StoreFollow{followed: followed}
	if err := r.ValidateInto(&form); err != nil {
		return web.Fail(err)
	}

	if err := actions.Follow(r, form.FollowerID, followed.ID); err != nil {
		return web.Fail(err)
	}

	return web.NoContent()
}
