<p align="center"><a href="https://laravel.com" target="_blank"><img src="https://raw.githubusercontent.com/laravel/art/master/logo-lockup/5%20SVG/2%20CMYK/1%20Full%20Color/laravel-logolockup-cmyk-red.svg" width="400" alt="Laravel Logo"></a></p>

## About Laravel

Laravel for Rust is a full-stack web framework built for ambitious applications. We believe building software should be a productive, rewarding experience from day one. Laravel gives you everything you need out of the box by handling the foundational pieces of modern web development, such as:

- [Simple, fast routing engine](https://laravel.com/rust/docs/routing).
- Modern frontends in React or Vue with [Inertia](https://laravel.com/rust/docs/inertia).
- Expressive [request validation](https://laravel.com/rust/docs/validation).
- Multiple back-ends for [session](https://laravel.com/rust/docs/session) and [cache](https://laravel.com/rust/docs/cache) storage.
- Expressive, intuitive [database ORM](https://laravel.com/rust/docs/models).
- Database agnostic [schema migrations](https://laravel.com/rust/docs/migrations).
- [Robust background job processing](https://laravel.com/rust/docs/queues).
- [Concurrent task management](https://laravel.com/rust/docs/tasks).
- [Durable, fault-tolerant workflows](https://laravel.com/rust/docs/workflows).
- [Real-time event broadcasting](https://laravel.com/rust/docs/broadcasting).

Laravel is accessible, powerful, and provides tools required for large, robust applications.

## Learning Laravel

Laravel for Rust has extensive and thorough [documentation](https://laravel.com/rust/docs), making it a breeze to get started with the framework. If you're new to Laravel for Rust, start with the [installation guide](https://laravel.com/rust/docs/installation).

## Code of Conduct

In order to ensure that the Laravel community is welcoming to all, please review and abide by the [Code of Conduct](https://laravel.com/docs/contributions#code-of-conduct).

## Security Vulnerabilities

If you discover a security vulnerability within Laravel, please send an e-mail to Taylor Otwell via [taylor@laravel.com](mailto:taylor@laravel.com). All security vulnerabilities will be promptly addressed.

## License

Laravel for Rust is open-sourced software licensed under the [MIT license](https://opensource.org/licenses/MIT).

## Mini shop benchmark notes

This installation implements the mini shop API of `suites/shop/SPEC.md`.

- Tests: `cargo test` (real Postgres, database `shop_rust_test`; the framework creates numbered copies such as `shop_rust_test_1`).
- Dev server: `laravel migrate`, then `cargo run`, with `.env` pointing at `shop_rust`.
- Benchmark mode: `./bench-migrate.sh`, `../../../bench/seed.sh shop rust`, `./bench-start.sh` (port 8003, settings in `bench-env.sh`). `bench-start.sh` builds no frontend assets: the app only serves JSON.
- The Cargo package is `shop-rust` (binary `target/release/shop-rust`) and `.cargo/config.toml` gives it its own build directory, `{cargo-cache-home}/build/shop-rust`. Cargo names a package's intermediate artifacts after the package name and its path relative to the workspace, so a copy still named `laravel-rust` in the twitter app's build directory would share, and overwrite, the twitter app's artifacts.

Checkout runs on the framework's own APIs, with no raw SQL: `db::transaction`, a model query with `lock_for_update()` ordered by id, the model's `decrement` (which sets `stock = stock - ?` and `updated_at`), `create!` for the order and `OrderItem::insert` with `row!` for the single multi-row items insert. Order reads use route model binding and eager loads (`load` and `with`), the items constrained to `order by id`.

Where the framework had no direct mechanism, the closest native one is used:

- `page` is read by `Query<PageQuery>` as text, then checked by a `#[derive(Validate)]` struct (`regex`, `min_value`, `max_value`). A typed `#[laravel::query]` field would silently fall back to its default on a bad value (or answer 400 when required), while the contract requires a 422 on `page`.
- The duplicate `product_id` check is a custom `ValidationRule` (`DistinctProduct` in `src/http/handlers/orders.rs`) that reads the whole input: the built-in `distinct` on a `Vec` compares whole items. It counts only ids sent as JSON integers.
- Unknown products are an `InvalidInput` error keyed `items.<index>.product_id`, and a stock shortage an error type deriving `Status` with `#[status(409)]`. Both are returned from inside the `db::transaction` closure, which rolls it back.
- The order insert is `insert ... returning *`: `create!` reads the whole new row back from the insert, not only its id.
- Eager-load queries select one extra column, `laravel_through_key`, which the framework adds to match related rows to their parents.
- A page of a user's orders that holds no order runs 2 queries (the user and the empty page), not 4: the framework skips eager loads when there are no parent rows.
- `TrimStrings` and `ConvertEmptyStringsToNull` are global middleware in Laravel for Rust and cannot be excluded per group, so they are removed globally (the app has no HTML forms).
- The framework has no application timezone setting; it always works in UTC.
