# Mini shop in Laravel PHP

Laravel 13 on PHP 8.6, served by Octane on FrankenPHP (port 8001). It implements the mini shop API of [`../SPEC.md`](../SPEC.md) and started as a copy of the mini Twitter app (`suites/twitter/php/`), so framework versions, UTC and second-precision timestamps, JSON error rendering and the benchmark scripts are the same as in the first suite.

- `./bench-migrate.sh` migrates `shop_php`; `./bench-start.sh` caches config and routes into bench-only files and starts Octane with 20 workers in production mode.
- `php artisan test --compact` runs the Pest feature tests against `shop_php_test` (`phpunit.xml`).

## Mini shop

Where the code is:

- Routes: `routes/api.php`, path ids constrained with `whereNumber`. 404s are rendered as `{"message": "Not found."}` in `bootstrap/app.php`.
- Validation: `app/Http/Requests/ListPageRequest.php` (`page`) and `PlaceOrderRequest.php` (the order body).
- Business operations: `app/Actions/` with one `handle` method each. `PlaceOrder` holds the checkout transaction and the read-back.
- JSON shape: `app/Http/Resources/`. A 409 is rendered by `app/Exceptions/InsufficientStockException.php`.

Differences from `SPEC.md`, and choices the spec leaves open:

- **Stock update statement.** Each stock update goes through Eloquent's `decrement()`, which puts the quantity into the SQL as a literal and binds only `updated_at` and the id: `update "products" set "stock" = "stock" - 3, "updated_at" = ? where "id" = ?`. The spec writes `stock = stock - ?`. The statement count, order and effect are the same. Binding the quantity would need raw SQL, and the spec allows raw SQL only where the framework lacks the feature.
- **Raw SQL.** Only the `CHECK (stock >= 0)` constraint in the products migration, because the schema builder has no `check()`.
- **Empty pages.** Eloquent skips eager loading when a page has no orders, so an empty page of `GET /api/users/{id}/orders` runs 2 queries (the user and the page of orders), not 4. A page with orders runs exactly 4.
- **Query text.** The user's orders query comes from the `User::orders()` relation. That relation adds `and "orders"."user_id" is not null`, and `chaperone()` sets every order's user to the user already loaded, so the user is not queried again. The `user_id` existence check is Laravel's `exists` rule: `select count(*) as aggregate from "users" where "id" = ?`.
- **`page` validation.** It uses the non-strict `integer` rule. A query string value is always a string, so `integer:strict` would reject every page. The body fields use `bail` and `integer:strict` as the spec asks.
- **Duplicate product ids.** They are caught by Laravel's built-in `distinct:strict` rule, not a custom rule. Strict comparison matters: a loose comparison would treat a `null` product id as equal to `0`.
- **`items` rule.** It also has Laravel's `list` rule, so a JSON object sent as `items` gets 422 `errors.items`. The spec leaves that case out of the contract.
- **Message texts.** A 409 says `Not enough stock for product N.`, naming the first item in the order sent that lacks stock. A 422 for an unknown product uses Laravel's `validation.exists` text (`The selected items.1.product_id is invalid.`).
- **Frontend.** The Inertia and Vite scaffolding of the starter kit is still there (`package.json`, `vite.config.ts`, `resources/js/app.tsx`, `resources/views/app.blade.php`, the `HandleInertiaRequests` middleware and the composer packages). It is unused: there is no page and no web route, and `bench-start.sh` builds no assets, so `npm ci` is not needed.
- **FrankenPHP binary.** `frankenphp` is gitignored. Here it is a hard link to `suites/twitter/php/frankenphp`, to avoid a second 200 MB download; `bench-start.sh` downloads it when it is missing.
- **Tests and transactions.** `RefreshDatabase` runs each test inside a transaction, so the checkout's `DB::transaction` is a savepoint in tests. The statement-sequence tests read `begin`, `commit` and `rollback` from the connection's transaction events, which fire for savepoints too, because the query log does not record them. Like the Go and Rust harnesses, the tests cannot run two checkouts at once: B-STOCK-04 and B-STOCK-05 are proven only by `contract.js`.
