# Laravel PHP vs Laravel for Go vs Laravel for Rust

This repository compares three stacks by building the same application once in each and load-testing the three builds with k6, for throughput, latency, error rate and resource use. Each application and its test material form a suite, under `suites/<suite>/`. `bench/` holds the harness that migrates, seeds, starts, checks and loads any suite's apps; it contains nothing specific to a suite.

| Suite | Directory | What it is |
|---|---|---|
| Mini Twitter | `suites/twitter/` | A small JSON API (posts, timelines, follows) and a feed page |
| Mini shop | `suites/shop/` | A small JSON API (products, orders) whose checkout is a multi-table transaction with row locks |

The three stacks, the same in every suite:

| App | Stack | Port |
|---|---|---|
| `php` | Laravel 13.45, PHP 8.6.0, Octane 2.26 on FrankenPHP 1.14.0 | 8001 |
| `go` | Laravel for Go 0.1.0 (`go.laravel.com`), Go 1.27.4 | 8002 |
| `rust` | Laravel for Rust 0.1.4 (`laravel-rust` crate), Rust 1.100.1 | 8003 |

Only one app runs at a time, so every suite uses the same three ports.

## Layout

```
bench/                 harness: lib.sh contract.sh run.sh seed.sh report.sh charts.py
bench/results/         raw results, one directory per suite (ignored by git)
suites/<suite>/
  suite.sh             what the harness needs to know about the suite
  seed.sql             deterministic seed, loaded into each app's database
  contract.js          k6 contract test
  load.js              k6 load scenarios
  php/ go/ rust/       the three apps
  RESULTS.md charts/   committed results of the last full run
docker-compose.yml     Postgres for every app
docker/                Postgres init script
mise.toml              Node.js pin
```

## Mini Twitter

The same small JSON API ("mini Twitter") built three times:

| Directory | Stack | Port |
|---|---|---|
| `suites/twitter/php/` | Laravel PHP | 8001 |
| `suites/twitter/go/` | Laravel for Go | 8002 |
| `suites/twitter/rust/` | Laravel for Rust | 8003 |

The shared page component lives in `suites/twitter/frontend/Feed.tsx`; each app copies it unchanged.

### Results

On the `read` scenario, Laravel for Rust served 15,541 requests/s and Laravel for Go 13,893, about 5.2 and 4.7 times the 2,965 requests/s of Laravel PHP; on the `mixed` read/write scenario the ratios are 4.0 and 3.8, and on the trivial `health` endpoint 8.0 and 7.2. Rust had the lowest tail latency (read p99: 45.7 ms, against 85.0 ms for Go and 217.2 ms for PHP) and used the least memory and CPU in every scenario, while Go had a slightly lower median on `read` (9.8 ms against 11.0 ms). PHP used the most of both, about 200 to 250 MB and 7.6 to 9.8 busy cores.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="suites/twitter/charts/throughput-dark.svg">
  <img alt="Throughput in requests per second for the health, read and mixed scenarios. Health: PHP 12,200, Go 88,032, Rust 98,026. Read: PHP 2,965, Go 13,893, Rust 15,541. Mixed: PHP 2,992, Go 11,352, Rust 12,090." src="suites/twitter/charts/throughput-light.svg">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="suites/twitter/charts/latency-dark.svg">
  <img alt="p50, p95 and p99 latency in ms. Read: PHP 61.1 / 183.0 / 217.2, Go 9.8 / 54.0 / 85.0, Rust 11.0 / 39.3 / 45.7. Mixed: PHP 61.1 / 187.0 / 226.1, Go 11.2 / 69.0 / 111.5, Rust 13.7 / 48.7 / 60.1." src="suites/twitter/charts/latency-light.svg">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="suites/twitter/charts/resources-dark.svg">
  <img alt="Peak memory in MB and mean CPU in % of one core per scenario. Memory: PHP 249.8 / 204.3 / 203.8, Go 89.0 / 126.3 / 115.3, Rust 44.4 / 109.8 / 106.6. CPU: PHP 985 / 778 / 757, Go 443 / 493 / 424, Rust 359 / 301 / 258." src="suites/twitter/charts/resources-light.svg">
</picture>

#### Exact numbers

Requests/s and latency over the whole scenario; latency of successful responses in ms; peak RSS of the server's process tree in MB; mean CPU in % of one core. The machine description is in [`suites/twitter/RESULTS.md`](suites/twitter/RESULTS.md).

##### health

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 12200 | 13.26 | 47.31 | 67.29 | 0.00 % | 249.8 | 984.7 |
| go | 88032 | 1.18 | 6.88 | 12.59 | 0.00 % | 89.0 | 443.2 |
| rust | 98026 | 1.31 | 5.09 | 8.16 | 0.00 % | 44.4 | 358.7 |

##### read

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 2965 | 61.05 | 183.05 | 217.22 | 0.00 % | 204.3 | 777.6 |
| go | 13893 | 9.80 | 53.96 | 85.02 | 0.00 % | 126.3 | 492.9 |
| rust | 15541 | 11.01 | 39.31 | 45.72 | 0.00 % | 109.8 | 301.1 |

##### mixed

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 2992 | 61.09 | 186.98 | 226.06 | 0.00 % | 203.8 | 756.6 |
| go | 11352 | 11.22 | 69.03 | 111.50 | 0.00 % | 115.3 | 424.3 |
| rust | 12090 | 13.72 | 48.66 | 60.12 | 0.00 % | 106.6 | 257.9 |

#### How to read this

- k6, Postgres and the app all ran on one machine (Apple M3 Pro, 12 cores), so the figures compare the apps with each other; they are not absolute capacity.
- PHP ran under Octane on FrankenPHP with 20 workers, so at most 20 requests are in progress at once and the rest queue. Go and Rust handle requests concurrently with a database pool of 20. This is part of why PHP latency grows at 200 and 500 virtual users.
- PHP ran with opcache on (confirmed from inside a running worker), JIT off (the default), `opcache.validate_timestamps` on, and Octane's default worker recycling (`--max-requests=500`).
- Latency and requests/s cover the whole run, ramps included. Every run had a 0 % error rate.
- Before the benchmark, the three apps passed the same 84-check contract test and returned identical JSON for the compared read endpoints.
- Laravel for Go is at 0.1.0 and Laravel for Rust at 0.1.4: early releases.

The charts and `suites/twitter/RESULTS.md` are written by `bench/report.sh twitter` from the raw results of a full run (`bench/charts.py`, Python 3 standard library).

### Databases and seed

| App | Database | Test database |
|---|---|---|
| PHP | `mt_php` | `mt_php_test` |
| Go | `mt_go` | `mt_go_test` |
| Rust | `mt_rust` | `mt_rust_test` |

The six databases are created on first start by `docker/postgres/init.sql` (see [Database](#database)). Run the app's migrations first (the tables come from each app), then:

```sh
bench/seed.sh twitter php    # or go, rust
```

It truncates `users`, `posts` and `follows` and loads `suites/twitter/seed.sql`: users 1..1001, 50 000 posts, 20 follows for each of users 1..1000. Data is deterministic and the script can be re-run at any time.

### Running each app

Start the database first (`docker compose up -d`).

**Tests** (each app uses its own test database):

```sh
cd suites/twitter/php && php artisan test --compact
cd suites/twitter/go && go test ./...
cd suites/twitter/rust && cargo test
```

**Benchmark mode**: migrate, seed, then start the server in the foreground (it builds the frontend and the app first). Run from the repository root:

| App | Commands | Feed page |
|---|---|---|
| PHP | `suites/twitter/php/bench-migrate.sh`, `bench/seed.sh twitter php`, `suites/twitter/php/bench-start.sh` | http://127.0.0.1:8001/ |
| Go | `suites/twitter/go/bench-migrate.sh`, `bench/seed.sh twitter go`, `suites/twitter/go/bench-start.sh` | http://127.0.0.1:8002/ |
| Rust | `suites/twitter/rust/bench-migrate.sh`, `bench/seed.sh twitter rust`, `suites/twitter/rust/bench-start.sh` | http://127.0.0.1:8003/ |

Use `127.0.0.1`, not `localhost`: in production mode the Go app rejects other hosts.

### What the harness runs for this suite

The contract run saves the bodies of `/api/posts`, `/api/posts?page=7`, `/api/posts/123`, `/api/users/1/timeline` and `/api/users/1/timeline?page=3` on each app and compares them across the apps. `suites/twitter/contract.js` has one k6 check per **[C]** behavior of the spec, against the freshly seeded data.

The load run plays these scenarios of `suites/twitter/load.js`, in this order, after a 10 s warm-up (read mix, 20 VUs, discarded):

| Scenario | Requests |
|---|---|
| `health` | `GET /api/health` only |
| `read` | 50 % `GET /api/posts?page=1..50`, 30 % `GET /api/posts/1..50000`, 20 % `GET /api/users/1..1000/timeline` |
| `mixed` | 90 % the read mix, 8 % `POST /api/posts` (random author, body `bench post`), 2 % `POST /api/users/{id}/follow` (random target and follower, never equal) |

Each scenario ramps 10 s to 50 VUs and holds 30 s, then 200 VUs, then 500 VUs (2 minutes), with no pause between requests. Success is a 200, 201 or 204; every other status, timeout or connection failure counts as an error. Nothing aborts a run on errors. A full run takes about 7 minutes per app, plus build time.

## Mini shop

The same small JSON API ("mini shop") built three times, in `suites/shop/php/`, `suites/shop/go/` and `suites/shop/rust/`. Mini Twitter measures paginated reads and small independent writes; this suite measures what it leaves out: a checkout that locks product rows and writes three tables in one transaction, contention on a few hot rows, nested input validation and nested JSON. The full specification, with the list of behaviors every app implements, is [`suites/shop/SPEC.md`](suites/shop/SPEC.md). There is no frontend page.

A checkout (`POST /api/orders`) runs the same statements in the three apps: one `SELECT … FOR UPDATE` of the ordered products in ascending id order, one stock `UPDATE` per item, one `INSERT` for the order, one multi-row `INSERT` for its items, then the order is read back for the response. Locking in a fixed order rules out deadlocks, so no app retries.

### Results

The gap between the stacks shrinks as the database does more of the work. On `browse` (reads only), Laravel for Go served 15,464 requests/s and Laravel for Rust 15,091, about 4.5 and 4.4 times the 3,419 requests/s of Laravel PHP, close to the ratios of mini Twitter's `read` scenario. On `checkout` (one transaction per request, products spread over the catalogue) the ratios fall to 2.7 and 2.9 (PHP 1,121, Go 3,037, Rust 3,271). On `hot`, where every order competes for the same 10 products and requests wait on row locks, they fall to 2.0 and 2.1 (PHP 676, Go 1,337, Rust 1,413).

Rust had the lowest tail latency in the three scenarios (p99 on `checkout`: 208.2 ms, against 313.5 ms for Go and 684.4 ms for PHP) and used the least CPU; Go had the lowest median on `browse` and `checkout`. Under `hot` the apps mostly wait: mean CPU drops to about half a core for Rust, one core for Go and two for PHP.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="suites/shop/charts/throughput-dark.svg">
  <img alt="Throughput in requests per second for the browse, checkout and hot scenarios. Browse: PHP 3,419, Go 15,464, Rust 15,091. Checkout: PHP 1,121, Go 3,037, Rust 3,271. Hot: PHP 676, Go 1,337, Rust 1,413." src="suites/shop/charts/throughput-light.svg">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="suites/shop/charts/latency-dark.svg">
  <img alt="p50, p95 and p99 latency in ms. Browse: PHP 52.5 / 158.9 / 188.7, Go 5.8 / 60.7 / 106.7, Rust 7.5 / 65.8 / 75.9. Checkout: PHP 168.8 / 467.2 / 684.4, Go 52.7 / 224.9 / 313.5, Rust 56.3 / 158.8 / 208.2. Hot: PHP 279.0 / 767.1 / 831.6, Go 120.2 / 492.8 / 696.0, Rust 121.0 / 413.8 / 521.0." src="suites/shop/charts/latency-light.svg">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="suites/shop/charts/resources-dark.svg">
  <img alt="Peak memory in MB and mean CPU in % of one core per scenario. Memory: PHP 251.3 / 219.5 / 200.0, Go 144.2 / 132.5 / 104.6, Rust 127.6 / 122.8 / 107.5. CPU: PHP 815 / 505 / 195, Go 461 / 313 / 103, Rust 259 / 213 / 54." src="suites/shop/charts/resources-light.svg">
</picture>

#### Exact numbers

Same columns as mini Twitter. The machine description is in [`suites/shop/RESULTS.md`](suites/shop/RESULTS.md).

##### browse

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 3419 | 52.45 | 158.86 | 188.66 | 0.00 % | 251.3 | 814.9 |
| go | 15464 | 5.79 | 60.72 | 106.73 | 0.00 % | 144.2 | 460.7 |
| rust | 15091 | 7.49 | 65.80 | 75.92 | 0.00 % | 127.6 | 258.7 |

##### checkout

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 1121 | 168.81 | 467.17 | 684.43 | 0.00 % | 219.5 | 505.1 |
| go | 3037 | 52.72 | 224.91 | 313.48 | 0.00 % | 132.5 | 313.4 |
| rust | 3271 | 56.25 | 158.76 | 208.15 | 0.00 % | 122.8 | 212.8 |

##### hot

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 676 | 279.00 | 767.08 | 831.60 | 0.00 % | 200.0 | 195.0 |
| go | 1337 | 120.23 | 492.79 | 696.02 | 0.00 % | 104.6 | 103.1 |
| rust | 1413 | 121.02 | 413.77 | 521.03 | 0.00 % | 107.5 | 54.2 |

#### How to read this

- Same machine, same benchmark mode and same caveats as mini Twitter: k6, Postgres and the app share one machine, PHP runs 20 Octane workers, Go and Rust use a database pool of 20.
- Under `checkout` and even more under `hot`, part of each request is spent in Postgres or waiting for a row lock, which no framework can shorten. That is why the ratios shrink; it is a property of the workload, not a defect of the faster stacks.
- Every run had a 0 % error rate. A 409 (not enough stock) would count as an error: the seeded stock is one billion units per product, so no order can run short under load.
- Before the benchmark, the three apps passed the same 108-check contract test and returned identical JSON for eight compared read URLs. The contract includes two concurrency checks: 20 simultaneous orders for a product with 5 units in stock give exactly 5 successes and 15 refusals, and 20 simultaneous orders listing two products in opposite orders all succeed.
- The apps' own tests run each test inside one database transaction, so they cannot exercise real concurrency; the two checks above are proven only by the contract run.

### Databases and seed

| App | Database | Test database |
|---|---|---|
| PHP | `shop_php` | `shop_php_test` |
| Go | `shop_go` | `shop_go_test` |
| Rust | `shop_rust` | `shop_rust_test` |

`docker/postgres/init.sql` creates them on first start. On a Postgres volume created before this suite existed, create them once by hand:

```sh
grep '^CREATE DATABASE shop' docker/postgres/init.sql | docker compose exec -T postgres psql -U bench -d bench
```

Run the app's migrations first, then `bench/seed.sh shop php` (or `go`, `rust`). It truncates `users`, `products`, `orders` and `order_items` and loads `suites/shop/seed.sql`: users 1..1001, 10 002 products, 40 000 orders with 120 000 items. Data is deterministic.

### Running each app

```sh
cd suites/shop/php && php artisan test --compact
cd suites/shop/go && go test ./...
cd suites/shop/rust && cargo test
```

Benchmark mode works as in mini Twitter, from the repository root: `suites/shop/<app>/bench-migrate.sh`, `bench/seed.sh shop <app>`, `suites/shop/<app>/bench-start.sh`. The whole suite: `bench/contract.sh shop`, `bench/run.sh shop`, `bench/report.sh shop`.

### What the harness runs for this suite

The contract run compares `/api/products`, `/api/products?page=7`, `/api/products/123`, `/api/orders/1`, `/api/orders/5`, `/api/users/1/orders`, `/api/users/1/orders?page=2` and `/api/users/5/orders` across the apps.

The load run plays these scenarios of `suites/shop/load.js`, in this order, after a 10 s warm-up (browse mix, 20 VUs, discarded):

| Scenario | Requests |
|---|---|
| `browse` | 40 % `GET /api/products?page=1..500`, 30 % `GET /api/products/1..10000`, 20 % `GET /api/orders/1..40000`, 10 % `GET /api/users/1..1000/orders` |
| `checkout` | `POST /api/orders` only: random user, 1 to 5 distinct products from 11..10000, quantity 1 to 3 each |
| `hot` | `POST /api/orders` only: random user, 1 to 3 distinct products from 1..10, quantity 1 to 3 each |

Same stages as mini Twitter (50, 200, then 500 VUs). Success is a 200 or 201.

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

One Postgres 19 container serves every app of every suite:

```sh
docker compose up -d
```

Connection values, identical for every app: host `127.0.0.1`, port `54329`, user `bench`, password `bench` (for example `postgres://bench:bench@127.0.0.1:54329/mt_go`). Each suite's `suite.sh` sets the prefix of its databases (`DB_PREFIX`); the database of an app is `<prefix>_<app>`.

The databases are created on first start by `docker/postgres/init.sql`, which only runs when the data volume is created. To recreate them from scratch: `docker compose down -v && docker compose up -d` (this deletes every database).

## Benchmark harness

Everything lives in `bench/` and needs k6, `curl`, `jq`, `lsof` and `perl` on the host (macOS has the last three). Start the database first (`docker compose up -d`) and stop any app you started by hand: the scripts refuse to start if port 8001, 8002 or 8003 is taken. Each script takes the suite as its first argument, then the apps to run (`php`, `go`, `rust`; default all three), and works from any directory. Without a suite, or with an unknown one, it prints its usage and the suites found under `suites/`.

The harness drives each app through two executables at its root: `bench-migrate.sh` (run migrations, idempotent) and `bench-start.sh` (build, then `exec` the server in benchmark mode in the foreground). The app must answer `GET /api/health` with 200 once it is up, on its stack's port.

For every app, in turn and never two at once, both runners do the same clean start: `bench-migrate.sh`, `bench/seed.sh <suite> <app>`, `bench-start.sh` in the background in its own process group, then wait for `GET /api/health` to answer 200 (up to 10 minutes, since the first start compiles; the server log tail is printed if it dies or times out). When done they stop the whole server process tree (SIGTERM, SIGKILL after 15 s) and check the port is free.

### 1. Contract: `bench/contract.sh`

```sh
bench/contract.sh twitter            # or: bench/contract.sh twitter go rust
```

For each app: clean start, save the bodies of the suite's `CONTRACT_URLS`, run the suite's `contract.js`, stop the app. Then it compares the saved bodies across the apps after JSON parsing (key order ignored) and prints the first difference. It exits non-zero if any app fails to start, fails a check, or differs from the others; one failing app does not stop the others. Output: `bench/results/<suite>/contract/<app>/` (`contract.log`, `server.log`, saved bodies). The contract must pass on all three apps before any load run.

To run the contract alone against an app you started yourself on a freshly seeded database: `BASE_URL=http://127.0.0.1:8002 k6 run suites/twitter/contract.js`. It writes, so reseed before running it again.

### 2. Load: `bench/run.sh`

```sh
bench/run.sh twitter
```

For each app: clean start, a warm-up (the suite's `load.js` with `WARMUP=1`, discarded), then `load.js` once per scenario of the suite's `SCENARIOS`, in order, then stop the app. While a scenario runs, the RSS and CPU time of the server's whole process tree (Octane's FrankenPHP children included) are sampled once per second.

Results land in `bench/results/<suite>/` (ignored by git):

- `<app>/<scenario>.json`: k6 summary, with per-endpoint latency, request counts and error rates (`http_req_duration{endpoint:…}`, `errors{endpoint:…}`)
- `<app>/<scenario>.resources.csv`: one row per second (`procs`, `rss_kb`, `cpu_time_s`, `cpu_pct`)
- `<app>/<scenario>.log`, `<app>/server.log`: k6 and server output
- `machine.txt`: CPU, cores, RAM, OS, k6 version, date

An app's previous results are deleted when its run starts. `QUICK=1 bench/run.sh twitter` shortens every stage to a few seconds at 2 to 6 VUs. It only checks that the tooling works; its numbers mean nothing.

### 3. Report: `bench/report.sh`

```sh
bench/report.sh twitter
```

Prints one markdown table per scenario, one row per app: requests/s, p50, p95 and p99 latency of successful requests (ms), error rate, peak RSS of the process tree (MB) and mean CPU (% of one core, so 400 % means four busy cores). A missing app or scenario shows `n/a`. The same text, with the machine description, goes to `bench/results/<suite>/report.md`. After a full run (not `QUICK=1`) it also writes the committed copies used by this README: `suites/<suite>/RESULTS.md` and, with `python3` (standard library only), the light and dark SVG charts in `suites/<suite>/charts/`. The same results always give byte-identical files.

### Overrides

Environment variables, mainly to test the scripts with a stand-in server:

| Variable | Effect |
|---|---|
| `BENCH_RESULTS_DIR` | replaces `bench/results/<suite>` for `run.sh` and `report.sh` |
| `BENCH_CONTRACT_DIR` | replaces `bench/results/<suite>/contract` for `contract.sh` |
| `BENCH_DIR_PHP`, `BENCH_DIR_GO`, `BENCH_DIR_RUST` | app directory (default `suites/<suite>/<app>`) |
| `BENCH_PORT_PHP`, `BENCH_PORT_GO`, `BENCH_PORT_RUST` | port (default 8001, 8002, 8003) |
| `BENCH_SEED_CMD` | command run as `<cmd> <app>` to reseed (default `bench/seed.sh <suite> <app>`) |
| `BENCH_HEALTH_TIMEOUT` | seconds to wait for `/api/health` after start (default 600) |
| `BENCH_STOP_TIMEOUT` | seconds between SIGTERM and SIGKILL when stopping (default 15) |

### What a suite provides

A suite is a directory `suites/<suite>/` with:

- `php/`, `go/`, `rust/`: the apps, each with `bench-migrate.sh` and `bench-start.sh` and serving `GET /api/health` on its stack's port.
- `seed.sql`: loaded by `bench/seed.sh` into `<DB_PREFIX>_<app>` after the app's migrations. The databases must exist (see [Database](#database)).
- `contract.js`: run by k6 with `BASE_URL`; it must exit non-zero when a check fails. Lines starting with `FAIL ` and lines containing `contract check` are echoed to the console.
- `load.js`: run by k6 with `BASE_URL`, `SCENARIO` (one of `SCENARIOS`), `WARMUP=1` for the warm-up, `QUICK=1` for short stages, and `SUMMARY_JSON`, the path where its `handleSummary` must write the k6 summary. The report reads `http_reqs`, `http_req_duration{expected_response:true}` and the `errors` rate (`http_req_failed` if there is no `errors` metric).
- `suite.sh`: bash assignments read by the harness; `suites/twitter/suite.sh` documents each one.

### Caveat

k6, Postgres and the app under test share one machine, so k6 competes with the app for CPU. The results compare the three apps under equal conditions; they are not absolute capacity figures.
