package tests

import (
	"testing"

	"go.laravel.com/config"
	"go.laravel.com/laraveltest"

	"app/bootstrap"
)

// The suite names the test database, shop_go_test, so the configuration
// sets it explicitly instead of letting RefreshDatabase derive numbered copies...
const testDatabaseURL = "postgres://bench:bench@127.0.0.1:54329/shop_go_test"

func New(t testing.TB, with ...laraveltest.Option) *laraveltest.Client {
	env := config.ReadTestingEnv(config.Root()).With(map[string]string{
		"APP_ENV":              "testing",
		"APP_DEBUG":            "true",
		"BCRYPT_ROUNDS":        "4",
		"BROADCAST_CONNECTION": "discard",
		"CACHE_STORE":          "memory",
		"FEATURE_STORE":        "memory",
		"INERTIA_SSR":          "false",
		"MAIL_MAILER":          "log",
		"OTEL_SDK_DISABLED":    "true",
		"QUEUE_CONNECTION":     "sync",
		"SEARCH_ENGINE":        "database",
		"SESSION_DRIVER":       "memory",
		"SMS_SENDER":           "log",
		"WORKFLOW_STORE":       "memory",
	})

	options := bootstrap.Options()
	options.Env = env
	options.Config = config.FromEnv(env)
	options.Config.Database.URL = env.String("TEST_DATABASE_URL", testDatabaseURL)

	with = append([]laraveltest.Option{laraveltest.RefreshDatabase}, with...)

	return laraveltest.New(t, options, with...)
}
