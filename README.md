# Mini Twitter: Laravel PHP vs Laravel for Go vs Laravel for Rust

The same small JSON API ("mini Twitter") built three times, then load-tested with k6 to compare throughput, latency, error rate and resource use.

| Directory | Stack | Port |
|---|---|---|
| `laravel-php/` | Laravel 13, PHP 8.5 | 8001 |
| `laravel-go/` | Laravel for Go | 8002 |
| `laravel-rust/` | Laravel for Rust | 8003 |

The shared page component lives in `frontend/Feed.tsx`; each app copies it unchanged.

## Database

One Postgres 17 container serves all three apps:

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
