package routes

import (
	"go.laravel.com/config"
	"go.laravel.com/routing"

	"app/handlers/health"
	"app/handlers/orders"
	"app/handlers/products"
	"app/handlers/userorders"
)

func API(route *routing.Router, cfg *config.Config) {
	route.Get("/health", health.Show)

	route.Get("/products", products.Index)
	route.Get("/products/{product}", products.Show)

	route.Post("/orders", orders.Store)
	route.Get("/orders/{order}", orders.Show)

	route.Get("/users/{user}/orders", userorders.Index)
}
