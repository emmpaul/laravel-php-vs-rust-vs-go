# Mini Twitter: Laravel PHP vs Laravel for Go vs Laravel for Rust

The same small JSON API ("mini Twitter") built three times, then load-tested with k6 to compare throughput, latency, error rate and resource use.

| Directory | Stack | Port |
|---|---|---|
| `laravel-php/` | Laravel 13.45, PHP 8.6.0, Octane 2.26 on FrankenPHP 1.14.0 | 8001 |
| `laravel-go/` | Laravel for Go 0.1.0 (`go.laravel.com`), Go 1.27.4 | 8002 |
| `laravel-rust/` | Laravel for Rust 0.1.4 (`laravel-rust` crate), Rust 1.100.1 | 8003 |

The shared page component lives in `frontend/Feed.tsx`; each app copies it unchanged.

## Versions

Versions installed when the apps were built and benchmarked (2026-12-02).

| Component | Version |
|---|---|
| PHP | 8.6.0 (host CLI and the FrankenPHP binary) |
| Laravel framework | 13.45.0 |
| Laravel Octane | 2.26.0 |
| FrankenPHP | 1.14.0 (Caddy 2.11.9) |
| Go | 1.27.4 |
| Laravel for Go | 0.1.0 |
| Rust | 1.100.1, edition 2024 |
| Laravel for Rust | 0.1.4 |
| PostgreSQL | 19.0 (Docker) |
| k6 | 2.4.0 |
| Node.js | 26.14.0 (pinned in `mise.toml`) |
| Frontend | React 19.3, Inertia 3 (`@inertiajs/react`), Tailwind CSS 4.3 |
| Machine | Apple M3 Pro, macOS 27.0.1 |

## Database

One Postgres 19 container serves all three apps:

```sh
docker compose up -d
```

Connection values, identical for every app: host `127.0.0.1`, port `54329`, user `bench`, password `bench` (for example `postgres://bench:bench@127.0.0.1:54329/mt_go`).

| App | Database | Test database |
|---|---|---|
| PHP | `mt_php` | `mt_php_test` |
| Go | `mt_go` | `mt_go_test` |
| Rust | `mt_rust` | `mt_rust_test` |

The six databases are created on first start by `docker/postgres/init.sql`. To recreate them from scratch: `docker compose down -v && docker compose up -d`.

## Seeding

Run the app's migrations first (the tables come from each app), then:

```sh
bench/seed.sh php    # or go, rust
```

It truncates `users`, `posts` and `follows` and loads `bench/seed.sql`: users 1..1001, 50 000 posts, 20 follows for each of users 1..1000. Data is deterministic and the script can be re-run at any time.

## Running each app

Filled in by a later phase.

## Benchmark

Filled in by a later phase.
