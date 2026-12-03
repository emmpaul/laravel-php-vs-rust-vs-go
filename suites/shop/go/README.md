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

## Mini shop

This installation implements the mini shop API of `suites/shop/SPEC.md`: products, orders placed with a locking checkout, and a user's orders.

- Tests: `go test ./...` (against the `shop_go_test` database; set `TEST_DATABASE_URL` to use another one).
- Benchmark: `./bench-migrate.sh`, then `../../../bench/seed.sh shop go`, then `./bench-start.sh` (serves http://127.0.0.1:8002). The app serves only the JSON API, so `bench-start.sh` builds no frontend assets.

The checkout (`actions.PlaceOrder`) runs the statements of the spec inside `db.Transaction`: the products locked with `LockForUpdate()` in id order, one stock `UPDATE` per item in ascending product id order, the order inserted with `InsertGetID`, the items inserted in one multi-row `Insert`, then the order read back as `GET /api/orders/{id}` reads it. The feature tests compare the SQL the app runs with literal lists of statements.

Where the framework had no direct mechanism, or where its direct mechanism did other work than the spec asks for, the app uses the closest native one:

- Stock update: `Update` on the model query with `"stock": db.Raw("stock - ?", quantity)` and an explicit `updated_at`, not `Decrement`. `Decrement` writes `"stock" = "stock" + $1` with a negative value, and stamps `updated_at` itself at the connection's time precision, which the test harness's connection doesn't carry (tests then stored a rounded-up second). The statement is `update "products" set "stock" = stock - $1, "updated_at" = $2 where "products"."id" = $3`. The `db.Raw` expression is the only raw SQL in the app.
- Order insert: the query builder's `InsertGetID` (`... returning "id"`), since `model.Create` returns the whole row (`returning *`).
- Items insert: the query builder's `Insert` with one row per item, one statement, since `model.InsertMany` wraps its inserts in a transaction of its own (a savepoint inside the checkout).
- Distinct products: `rule.Distinct` only compares values inside one item struct, so `items.N.product_id` has a `rule.Func` that reads every item from `field.Input()` and counts the product ids that are JSON integers. The framework decodes JSON numbers as `float64` (or `int64` past 2^53), so a whole `float64` counts as an integer; floats are outside the contract.
- Unknown products: the action returns a `*web.InputError` whose keys it names `items.N.product_id` itself. Validation errors needed no mapping: the framework already reports nested fields as `items.N.field`.
- Item order: a `has_many` eager load has no order of its own, so `models.WithItems` loads the items with `WithQuery("items", ...)` ordered by id, each with its product.
- A user's orders: the user loaded for the 404 check is set on every order of the page instead of `With("user")`, so the endpoint runs 4 queries. A page without orders runs 2, because the framework skips an eager load that has no keys.
- `page`: `r.Query` silently drops a malformed optional parameter, so the raw value is checked with `validation.Validate` and returned as a `web.InputError` (422 on `errors.page`), in `support/pages` (as in mini Twitter).
- Timezone and whole seconds: as in mini Twitter, `bootstrap` sets `time.Local = time.UTC`, the timestamp columns are `Precision(0)`, the connection's time precision is one second, and the checkout truncates its timestamp to the second before writing it.
- The global `TrimStrings` and `ConvertEmptyStrings` middleware stay removed, as in mini Twitter; the shop's input has no text.
- Timestamps of `products` and `orders` are nullable, like those of `users`, as the spec doesn't say.
- No factories for the new models: the tests insert literal fixtures with explicit ids and prices.
- The Inertia and Vite scaffold of the skeleton (error page, `resources/js/app.tsx`) is left in place but unused by the API; the feed page and its component are gone.
- Test database: `RefreshDatabase` normally uses numbered copies (`shop_go_test_1`); `tests/tests.go` sets the configuration explicitly so tests run on `shop_go_test` itself.
