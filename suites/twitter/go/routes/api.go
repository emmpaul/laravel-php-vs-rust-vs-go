package routes

import (
	"go.laravel.com/config"
	"go.laravel.com/routing"

	"app/handlers/follows"
	"app/handlers/health"
	"app/handlers/posts"
	"app/handlers/timelines"
)

func API(route *routing.Router, cfg *config.Config) {
	route.Get("/health", health.Show)

	route.Get("/posts", posts.Index)
	route.Post("/posts", posts.Store)
	route.Get("/posts/{post}", posts.Show)

	route.Get("/users/{user}/timeline", timelines.Show)
	route.Post("/users/{user}/follow", follows.Store)
}
