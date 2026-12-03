<p align="center"><a href="https://laravel.com" target="_blank"><img src="https://raw.githubusercontent.com/laravel/art/master/logo-lockup/5%20SVG/2%20CMYK/1%20Full%20Color/laravel-logolockup-cmyk-red.svg" width="400" alt="Laravel Logo"></a></p>

## About Laravel

Laravel for Go is a full-stack web framework built for ambitious applications. We believe building software should be a productive, rewarding experience from day one. Laravel gives you everything you need out of the box by handling the foundational pieces of modern web development, such as:

- [Simple, fast routing engine](https://laravel.com/go/docs/routing).
- Expressive [request validation](https://laravel.com/go/docs/validation).
- Multiple back-ends for [session](https://laravel.com/go/docs/session) and [cache](https://laravel.com/go/docs/cache) storage.
- Expressive, intuitive [database ORM](https://laravel.com/go/docs/models).
- Database agnostic [schema migrations](https://laravel.com/go/docs/migrations).
- [Robust background job processing](https://laravel.com/go/docs/queues).
- [Concurrent task management](https://laravel.com/go/docs/tasks).
- [Durable, fault-tolerant workflows](https://laravel.com/go/docs/workflows).
- [Real-time event broadcasting](https://laravel.com/go/docs/broadcasting).
- Modern full-stack frontend integration with [Inertia](https://laravel.com/go/docs/inertia).

Laravel is accessible, powerful, and provides tools required for large, robust applications.

## Learning Laravel

Laravel for Go has extensive and thorough [documentation](https://laravel.com/go/docs), making it a breeze to get started with the framework. If you're new to Laravel for Go, start with the [installation guide](https://laravel.com/go/docs/installation).

## Code of Conduct

In order to ensure that the Laravel community is welcoming to all, please review and abide by the [Code of Conduct](https://laravel.com/docs/contributions#code-of-conduct).

## Security Vulnerabilities

If you discover a security vulnerability within Laravel, please send an e-mail to Taylor Otwell via [taylor@laravel.com](mailto:taylor@laravel.com). All security vulnerabilities will be promptly addressed.

## License

Laravel for Go is open-sourced software licensed under the [MIT license](https://opensource.org/licenses/MIT).

## Mini Twitter benchmark app

This installation implements the mini Twitter API.

- Tests: `go test ./...` (against the `mt_go_test` database; set `TEST_DATABASE_URL` to use another one).
- Dev: `npm run dev` (Go server on `SERVER_PORT=8002` from `.env`, plus Vite).
- Benchmark: `./bench-migrate.sh`, then `../../../bench/seed.sh twitter go`, then `./bench-start.sh` (serves http://127.0.0.1:8002).

Where the framework had no direct mechanism, the app uses the closest native one:

- `page`: `r.Query` silently drops a malformed optional parameter, so the raw value is checked with `validation.Validate` and returned as a `web.InputError` (422 on `errors.page`), in `support/pages`.
- Timezone: Laravel for Go has no application timezone setting, so `bootstrap` sets `time.Local = time.UTC`, and post timestamps are formatted in UTC with whole seconds.
- Whole-second timestamps: the `created_at` / `updated_at` columns are declared with `Precision(0)`, the connection's time precision is set to one second in `Configure`, and new posts truncate their timestamps before the insert.
- Untrimmed bodies: the global `TrimStrings` and `ConvertEmptyStrings` middleware are removed (the API is the only input-bearing surface).
- Test database: `RefreshDatabase` normally uses numbered copies (`mt_go_test_1`); `tests/tests.go` sets the configuration explicitly so tests run on `mt_go_test` itself.
- Follows: inserted with the query builder's `InsertOrIgnore` (`ON CONFLICT DO NOTHING`), since the ORM's models need a single `id` key.
