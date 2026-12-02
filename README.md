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

Everything lives in `bench/` and needs k6, `curl`, `jq`, `lsof` and `perl` on the host (macOS has the last three). Start the database first (`docker compose up -d`) and stop any app you started by hand: the scripts refuse to start if port 8001, 8002 or 8003 is taken. The scripts drive each app through two executables at its root: `bench-migrate.sh` (run migrations, idempotent) and `bench-start.sh` (build, then `exec` the server in benchmark mode in the foreground). Each script takes the apps to run as arguments (`php`, `go`, `rust`; default all three) and works from any directory.

For every app, in turn and never two at once, both runners do the same clean start: `bench-migrate.sh`, `bench/seed.sh <app>`, `bench-start.sh` in the background in its own process group, then wait for `GET /api/health` to answer 200 (up to 10 minutes, since the first start compiles; the server log tail is printed if it dies or times out). When done they stop the whole server process tree (SIGTERM, SIGKILL after 15 s) and check the port is free.

### 1. Contract: `bench/contract.sh`

```sh
bench/contract.sh            # or: bench/contract.sh go rust
```

For each app: clean start, save the bodies of `/api/posts`, `/api/posts?page=7`, `/api/posts/123`, `/api/users/1/timeline` and `/api/users/1/timeline?page=3`, run `bench/contract.js` (one k6 check per **[C]** behavior of the spec, against the freshly seeded data), stop the app. Then it compares the saved bodies across the apps after JSON parsing (key order ignored) and prints the first difference. It exits non-zero if any app fails to start, fails a check, or differs from the others; one failing app does not stop the others. Output: `bench/results/contract/<app>/` (`contract.log`, `server.log`, saved bodies). The contract must pass on all three apps before any load run.

To run the contract alone against an app you started yourself on a freshly seeded database: `BASE_URL=http://127.0.0.1:8002 k6 run bench/contract.js`. It writes, so reseed before running it again.

### 2. Load: `bench/run.sh`

```sh
bench/run.sh                 # about 7 minutes per app, plus build time
```

For each app: clean start, a 10 s warm-up (read mix, 20 VUs, discarded), then the scenarios of `bench/load.js` in this order, then stop the app:

| Scenario | Requests |
|---|---|
| `health` | `GET /api/health` only |
| `read` | 50 % `GET /api/posts?page=1..50`, 30 % `GET /api/posts/1..50000`, 20 % `GET /api/users/1..1000/timeline` |
| `mixed` | 90 % the read mix, 8 % `POST /api/posts` (random author, body `bench post`), 2 % `POST /api/users/{id}/follow` (random target and follower, never equal) |

Each scenario ramps 10 s to 50 VUs and holds 30 s, then 200 VUs, then 500 VUs (2 minutes), with no pause between requests. Success is a 200, 201 or 204; every other status, timeout or connection failure counts as an error. Nothing aborts a run on errors. While a scenario runs, the RSS and CPU time of the server's whole process tree (Octane's FrankenPHP children included) are sampled once per second.

Results land in `bench/results/` (ignored by git):

- `<app>/<scenario>.json`: k6 summary, with per-endpoint latency, request counts and error rates (`http_req_duration{endpoint:…}`, `errors{endpoint:…}`)
- `<app>/<scenario>.resources.csv`: one row per second (`procs`, `rss_kb`, `cpu_time_s`, `cpu_pct`)
- `<app>/<scenario>.log`, `<app>/server.log`: k6 and server output
- `machine.txt`: CPU, cores, RAM, OS, k6 version, date

`QUICK=1 bench/run.sh` shortens every stage to a few seconds at 2 to 6 VUs. It only checks that the tooling works; its numbers mean nothing.

### 3. Report: `bench/report.sh`

```sh
bench/report.sh
```

Prints one markdown table per scenario, one row per app: requests/s, p50, p95 and p99 latency of successful requests (ms), error rate, peak RSS of the process tree (MB) and mean CPU (% of one core, so 400 % means four busy cores). A missing app or scenario shows `n/a`. The same text, with the machine description, goes to `bench/results/report.md`.

### Caveat

k6, Postgres and the app under test share one machine, so k6 competes with the app for CPU. The results compare the three apps under equal conditions; they are not absolute capacity figures.
