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

## Mini Twitter benchmark notes

This installation implements the mini Twitter API.

- Tests: `cargo test` (real Postgres, database `mt_rust_test`; the framework creates numbered copies such as `mt_rust_test_1`).
- Dev server: `laravel migrate`, then `npm run dev` (or `cargo run`), with `.env` pointing at `mt_rust`.
- Benchmark mode: `./bench-migrate.sh`, `../../../bench/seed.sh twitter rust`, `./bench-start.sh` (port 8003, settings in `bench-env.sh`).

Where the framework had no direct mechanism, the closest native one is used:

- `page` is read by `Query<PageQuery>` as text, then checked by a `#[derive(Validate)]` struct (`regex`, `min_value`, `max_value`). A typed `#[laravel::query]` field would silently fall back to its default on a bad value (or answer 400 when required), while the contract requires a 422 on `page`.
- The self-follow check is an `invalid!` error in the handler: no built-in rule compares a body field with a route parameter.
- The follow insert uses the query builder's `insert_or_ignore` (`ON CONFLICT DO NOTHING`) rather than `belongs_to_many::attach`.
- `TrimStrings` and `ConvertEmptyStringsToNull` are global middleware in Laravel for Rust and cannot be excluded per group, so they are removed globally (the app has no HTML forms).
- The framework has no application timezone setting; it always works in UTC.
