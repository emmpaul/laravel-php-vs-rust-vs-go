package products

import (
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/models"
	"app/support/pages"
)

func Index(r *web.Request) *web.Response {
	page, err := pages.Requested(r)
	if err != nil {
		return web.Fail(err)
	}

	products, err := model.Query[models.Product]().
		OrderBy("id").
		ForPage(page, pages.PerPage).
		Get(r)
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(pages.List[models.Product]{Data: products, Page: page, PerPage: pages.PerPage})
}

func Show(r *web.Request) *web.Response {
	product, err := model.FromRoute[models.Product](r, "product")
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(product)
}
