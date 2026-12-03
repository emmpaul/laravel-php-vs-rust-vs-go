// Package pages reads the page of a post list from the query string.
package pages

import (
	"context"
	"strconv"

	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/models"
)

const (
	PerPage = 20
	Last    = 10000
)

// A List is one page of posts, newest first.
type List struct {
	Data    []models.Post `json:"data"`
	Page    int           `json:"page"`
	PerPage int           `json:"per_page"`
}

type input struct {
	Page string `json:"page"`
}

// Requested returns the page the query string asks for, 1 when it names none.
// r.Query drops a malformed optional parameter instead of rejecting it, so
// the raw value is validated here to answer 422 on errors.page...
func Requested(r *web.Request) (int, error) {
	values, present := r.URL.Query()["page"]
	if !present {
		return 1, nil
	}

	in := input{Page: values[0]}
	failed, err := validation.Validate(r, &in,
		rule.Field(&in.Page, rule.Bail, rule.Required, rule.Regex(`^[0-9]+$`), rule.Func(inRange)),
	)
	if err != nil {
		return 0, err
	}
	if len(failed) > 0 {
		return 0, &web.InputError{Fields: failed}
	}

	page, _ := strconv.Atoi(in.Page)

	return page, nil
}

func inRange(_ context.Context, field validation.Field) error {
	page, err := strconv.Atoi(field.String())
	if err != nil || page < 1 || page > Last {
		return field.Fail("The :attribute field must be between 1 and " + strconv.Itoa(Last) + ".")
	}

	return nil
}
