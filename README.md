# Mini Twitter: Laravel PHP vs Laravel for Go vs Laravel for Rust

The same small JSON API ("mini Twitter") built three times, then load-tested with k6 to compare throughput, latency, error rate and resource use.

| Directory | Stack | Port |
|---|---|---|
| `laravel-php/` | Laravel 13.45, PHP 8.6.0, Octane 2.26 on FrankenPHP 1.14.0 | 8001 |
| `laravel-go/` | Laravel for Go 0.1.0 (`go.laravel.com`), Go 1.27.4 | 8002 |
| `laravel-rust/` | Laravel for Rust 0.1.4 (`laravel-rust` crate), Rust 1.100.1 | 8003 |

The shared page component lives in `frontend/Feed.tsx`; each app copies it unchanged.

## Results

On the `read` scenario, Laravel for Rust served 15,541 requests/s and Laravel for Go 13,893, about 5.2 and 4.7 times the 2,965 requests/s of Laravel PHP; on the `mixed` read/write scenario the ratios are 4.0 and 3.8, and on the trivial `health` endpoint 8.0 and 7.2. Rust had the lowest tail latency (read p99: 45.7 ms, against 85.0 ms for Go and 217.2 ms for PHP) and used the least memory and CPU in every scenario, while Go had a slightly lower median on `read` (9.8 ms against 11.0 ms). PHP used the most of both, about 200 to 250 MB and 7.6 to 9.8 busy cores.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="bench/charts/throughput-dark.svg">
  <img alt="Throughput in requests per second for the health, read and mixed scenarios. Health: PHP 12,200, Go 88,032, Rust 98,026. Read: PHP 2,965, Go 13,893, Rust 15,541. Mixed: PHP 2,992, Go 11,352, Rust 12,090." src="bench/charts/throughput-light.svg">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="bench/charts/latency-dark.svg">
  <img alt="p50, p95 and p99 latency in ms. Read: PHP 61.1 / 183.0 / 217.2, Go 9.8 / 54.0 / 85.0, Rust 11.0 / 39.3 / 45.7. Mixed: PHP 61.1 / 187.0 / 226.1, Go 11.2 / 69.0 / 111.5, Rust 13.7 / 48.7 / 60.1." src="bench/charts/latency-light.svg">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="bench/charts/resources-dark.svg">
  <img alt="Peak memory in MB and mean CPU in % of one core per scenario. Memory: PHP 249.8 / 204.3 / 203.8, Go 89.0 / 126.3 / 115.3, Rust 44.4 / 109.8 / 106.6. CPU: PHP 985 / 778 / 757, Go 443 / 493 / 424, Rust 359 / 301 / 258." src="bench/charts/resources-light.svg">
</picture>

### Exact numbers

Requests/s and latency over the whole scenario; latency of successful responses in ms; peak RSS of the server's process tree in MB; mean CPU in % of one core. The machine description is in [`bench/RESULTS.md`](bench/RESULTS.md).

#### health

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 12200 | 13.26 | 47.31 | 67.29 | 0.00 % | 249.8 | 984.7 |
| go | 88032 | 1.18 | 6.88 | 12.59 | 0.00 % | 89.0 | 443.2 |
| rust | 98026 | 1.31 | 5.09 | 8.16 | 0.00 % | 44.4 | 358.7 |

#### read

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 2965 | 61.05 | 183.05 | 217.22 | 0.00 % | 204.3 | 777.6 |
| go | 13893 | 9.80 | 53.96 | 85.02 | 0.00 % | 126.3 | 492.9 |
| rust | 15541 | 11.01 | 39.31 | 45.72 | 0.00 % | 109.8 | 301.1 |

#### mixed

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 2992 | 61.09 | 186.98 | 226.06 | 0.00 % | 203.8 | 756.6 |
| go | 11352 | 11.22 | 69.03 | 111.50 | 0.00 % | 115.3 | 424.3 |
| rust | 12090 | 13.72 | 48.66 | 60.12 | 0.00 % | 106.6 | 257.9 |

### How to read this

- k6, Postgres and the app all ran on one machine (Apple M3 Pro, 12 cores), so the figures compare the apps with each other; they are not absolute capacity.
- PHP ran under Octane on FrankenPHP with 20 workers, so at most 20 requests are in progress at once and the rest queue. Go and Rust handle requests concurrently with a database pool of 20. This is part of why PHP latency grows at 200 and 500 virtual users.
- PHP ran with opcache on (confirmed from inside a running worker), JIT off (the default), `opcache.validate_timestamps` on, and Octane's default worker recycling (`--max-requests=500`).
- Latency and requests/s cover the whole run, ramps included. Every run had a 0 % error rate.
- Before the benchmark, the three apps passed the same 84-check contract test and returned identical JSON for the compared read endpoints.
- Laravel for Go is at 0.1.0 and Laravel for Rust at 0.1.4: early releases.

The charts and `bench/RESULTS.md` are written by `bench/report.sh` from the raw results of a full run (`bench/charts.py`, Python 3 standard library).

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

Start the database first (`docker compose up -d`).

**Tests** (each suite uses its own test database):

```sh
cd laravel-php && php artisan test --compact
cd laravel-go && go test ./...
cd laravel-rust && cargo test
```

**Benchmark mode**: migrate, seed, then start the server in the foreground (it builds the frontend and the app first). Run from the repository root:

| App | Commands | Feed page |
|---|---|---|
| PHP | `laravel-php/bench-migrate.sh`, `bench/seed.sh php`, `laravel-php/bench-start.sh` | http://127.0.0.1:8001/ |
| Go | `laravel-go/bench-migrate.sh`, `bench/seed.sh go`, `laravel-go/bench-start.sh` | http://127.0.0.1:8002/ |
| Rust | `laravel-rust/bench-migrate.sh`, `bench/seed.sh rust`, `laravel-rust/bench-start.sh` | http://127.0.0.1:8003/ |

Use `127.0.0.1`, not `localhost`: in production mode the Go app rejects other hosts.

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

Prints one markdown table per scenario, one row per app: requests/s, p50, p95 and p99 latency of successful requests (ms), error rate, peak RSS of the process tree (MB) and mean CPU (% of one core, so 400 % means four busy cores). A missing app or scenario shows `n/a`. The same text, with the machine description, goes to `bench/results/report.md`. After a full run (not `QUICK=1`) it also writes the committed copies used by this README: `bench/RESULTS.md` and, with `python3` (standard library only), the light and dark SVG charts in `bench/charts/`. The same results always give byte-identical files.

### Caveat

k6, Postgres and the app under test share one machine, so k6 competes with the app for CPU. The results compare the three apps under equal conditions; they are not absolute capacity figures.
