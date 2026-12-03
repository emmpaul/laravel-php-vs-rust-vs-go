# Mini shop API in Laravel PHP, Go and Rust, benchmarked with k6

Date: 2026-12-02

## Goal

Add a second benchmark suite, "mini shop", next to mini Twitter. Mini Twitter measures paginated reads and small independent writes. Mini shop measures what it leaves out: a multi-table database transaction with row locks (checkout), contention on a few hot rows, nested input validation, and nested JSON output.

The same JSON API is built three times, then load-tested with the existing k6 harness.

| Directory | Stack | Port |
|---|---|---|
| `suites/shop/php/` | Laravel 13, PHP 8.6, Octane on FrankenPHP | 8001 |
| `suites/shop/go/` | Laravel for Go 0.1.0 | 8002 |
| `suites/shop/rust/` | Laravel for Rust 0.1.4 | 8003 |

The benchmark is only meaningful if the three apps do the same work: same schema, same data, same SQL statements in the same order for a checkout, same response bodies.

This document assumes the repository is already "suite first": `bench/` is a harness that takes a suite name, and a suite is a directory `suites/<name>/` holding `suite.sh`, `seed.sql`, `contract.js`, `load.js` and one directory per stack. Mini Twitter lives in `suites/twitter/`.

## Out of scope

Authentication, payment, carts, prices with decimals or currencies, cancelling or editing an order, restocking, a frontend page, cache layers, queues, rate limiting, responses for unknown routes or wrong HTTP methods.

## Approach

- No authentication: the caller passes `user_id` in the body, as in mini Twitter.
- Money is an integer number of cents. No decimal type anywhere.
- Checkout uses pessimistic locking: it locks the product rows with `SELECT … FOR UPDATE` in ascending id order inside one transaction. The fixed order makes deadlocks impossible, so no app has retry logic. An atomic conditional `UPDATE … WHERE stock >= ?` without a lock was rejected: it is less work for the database and would not exercise each framework's transaction and locking API, which is the point of this suite.
- A stock shortage answers 409, not 422: it is a conflict with the current state, not an invalid request, and it carries no per-field `errors` object to keep identical across three frameworks.
- The seeded stock is large enough that no load scenario ever runs out. Every load request is expected to succeed, so the error rate stays comparable between apps. Stock shortage is exercised only by the contract test and the feature tests.

## Starting point for each app

Each shop app starts as a copy of the matching mini Twitter app (`suites/twitter/<stack>/` copied to `suites/shop/<stack>/`, without build output and dependencies: `vendor/`, `node_modules/`, `target/`, the built Go binary, `public/build`, `bootstrap/cache/*` are reinstalled or rebuilt, not copied). This keeps the framework versions, the UTC and second-precision settings, the JSON error rendering and the benchmark scripts identical to the first suite.

From that copy, each app:

- removes everything about posts, follows, timelines and the feed page (routes, handlers, models, migrations, factories, tests, the `GET /` page and its component);
- keeps the `users` table exactly as in mini Twitter;
- points at the shop databases (below) everywhere a database name appears;
- updates `bench-start.sh` so it no longer builds frontend assets if nothing needs them;
- replaces the "Mini Twitter" section of its README with a "Mini shop" section listing any deviation from this document.

## Data model

Identical table names, column names and column types in all three apps. Each app creates the tables with its own migrations. All timestamp columns are `timestamp(0) without time zone` holding UTC.

- `users`: `id` bigint PK (auto-increment), `name` varchar(255), `username` varchar(255) unique, `created_at`, `updated_at`
- `products`: `id` bigint PK (auto-increment), `name` varchar(255), `price_cents` integer, `stock` integer with `CHECK (stock >= 0)`, `created_at`, `updated_at`
- `orders`: `id` bigint PK (auto-increment), `user_id` bigint FK → `users.id` (indexed), `total_cents` integer, `created_at`, `updated_at`
- `order_items`: `id` bigint PK (auto-increment), `order_id` bigint FK → `orders.id` (indexed), `product_id` bigint FK → `products.id` (indexed), `quantity` integer, `unit_price_cents` integer, no timestamp columns

If a framework's migration builder cannot express the `CHECK` constraint, the migration adds it with a raw statement. The constraint is a safety net: correct code never trips it.

### Seed

One file, `suites/shop/seed.sql`, loaded by `bench/seed.sh shop <app>`. It truncates the four tables, inserts deterministic data with `generate_series` and arithmetic (no `random()`), and resets the id sequences. All seeded `created_at` / `updated_at` are `'2026-01-01 00:00:00'` unless stated.

- Users 1..1001: `name = 'User N'`, `username = 'userN'`. User 1001 has no orders.
- Products 1..10000: `name = 'Product N'`, `price_cents = 100 + ((N * 37) % 9900)`, `stock = 1000000000`.
- Product 10001: `name = 'Limited product'`, `price_cents = 500`, `stock = 5`.
- Product 10002: `name = 'Sold out product'`, `price_cents = 700`, `stock = 0`.
- Orders 1..40000: order `i` belongs to user `((i - 1) % 1000) + 1`, `created_at = updated_at = '2026-01-01 00:00:00' + i seconds`.
- Order items: order `i` has `n = ((i - 1) % 5) + 1` items. Item `k` (1..n) has `product_id = ((i * 7 + k * 1013) % 10000) + 1`, `quantity = ((i + k) % 3) + 1`, `unit_price_cents` = that product's `price_cents`. Items are inserted in ascending (`i`, `k`) order, so their ids follow that order (120 000 items in total). The five `k * 1013` offsets are distinct modulo 10000, so an order never holds the same product twice.
- `orders.total_cents` = the sum of `quantity * unit_price_cents` over the order's items.
- Seeded orders do not reduce the seeded stock.

Worked values, used by the contract:

- Product 1: `price_cents` 137. Product 20: 840. Product 10000: 3800 (`370000 % 9900 = 3700`).
- Order 1 (user 1, `2026-01-01T00:00:01Z`): one item, id 1, product `((7 + 1013) % 10000) + 1 = 1021`, quantity `((1 + 1) % 3) + 1 = 3`, unit price `100 + ((1021 * 37) % 9900) = 100 + 8077 = 8177`, total 24531.
- User 1's orders are 1, 1001, …, 39001 (40 orders): page 1 is 39001 down to 20001, page 2 is 19001 down to 1, page 3 is empty.

## API contract

### Requests

Every client sends `Accept: application/json`, and `Content-Type: application/json` with a JSON object body on POST.

### Responses

- Bodies are JSON; the `Content-Type` header starts with `application/json`.
- Ids, `page`, `per_page`, quantities, stock and all `*_cents` values are JSON integers, never strings.
- Timestamps are UTC, formatted `YYYY-MM-DDTHH:MM:SSZ`.
- Key order and escaping are free: responses are compared after JSON parsing.

Product resource:

```json
{"id": 1, "name": "Product 1", "price_cents": 137, "stock": 1000000000}
```

Order resource:

```json
{"id": 1, "total_cents": 24531, "created_at": "2026-01-01T00:00:01Z",
 "user": {"id": 1, "name": "User 1", "username": "user1"},
 "items": [
   {"id": 1, "quantity": 3, "unit_price_cents": 8177,
    "product": {"id": 1021, "name": "Product 1021", "price_cents": 8177}}
 ]}
```

`items` is ordered by `order_items.id` ascending. The product nested in an item has no `stock` key, and its `price_cents` is the product's current price (the price at purchase time is `unit_price_cents`).

List envelope: `{"data": [...], "page": 1, "per_page": 20}`. No total count, 20 per page, offset pagination. An empty page still echoes the requested `page`.

Errors:
- 404 and 409: `{"message": "<any text>"}`
- 422: `{"message": "<any text>", "errors": {"<field>": ["<any text>", ...]}}`. Wording is free. The set of keys under `errors` is fixed: every field that fails the checks of the stage that rejects the request is reported, and no other key (the stages are listed under "Input rules"). Fields inside `items` are keyed `items.<index>.<field>` with a zero-based index, for example `items.0.quantity`.

### Routes

| Route | Behavior |
|---|---|
| `GET /api/health` | `200 {"status":"ok"}`, no database access |
| `GET /api/products?page=N` | List envelope of product resources, ordered by `id` ascending |
| `GET /api/products/{id}` | `200` product resource, `404` if absent |
| `POST /api/orders` | Body `{"user_id": int, "items": [{"product_id": int, "quantity": int}, ...]}`. `201` with the created order resource, `409` if a product lacks stock |
| `GET /api/orders/{id}` | `200` order resource, `404` if absent |
| `GET /api/users/{id}/orders?page=N` | List envelope of that user's order resources, ordered by `orders.id` descending. `404` if the user is absent |

Order reads use eager loading, not joins, so the three apps issue the same queries. This is checked by code review.

- `GET /api/orders/{id}` runs exactly 4 queries: the order by id, `users WHERE id IN (...)`, `order_items WHERE order_id IN (...) ORDER BY id`, `products WHERE id IN (...)`.
- `GET /api/users/{id}/orders` runs exactly 4 queries: the user by id (the 404 check), the page of orders, the items, the products (an empty page may skip the last two). The `user` of every order in the response is the user already loaded; it is not queried again.

### Checkout: `POST /api/orders`

After the body passes validation (below), the app runs exactly this, in one database transaction:

1. One `SELECT` of the requested products with `WHERE id IN (...) ORDER BY id FOR UPDATE`.
2. If a requested id is missing from the result: roll back, answer 422 with `items.<index>.product_id` for each such item.
3. If any item's `quantity` is greater than its product's `stock`: roll back, answer 409.
4. One `UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?` per item, in ascending product id order, with `updated_at` set to the current time. The quantity may be bound or written as a literal, whichever the framework's decrement produces.
5. One `INSERT` of the order, returning its id, with `total_cents` = the sum of `quantity * price_cents` computed by the app from the locked rows.
6. One multi-row `INSERT` of the order's items, in the order the items were sent, with `unit_price_cents` = the product's `price_cents` read in step 1.
7. Commit.
8. After the commit, the app reads the order back exactly as `GET /api/orders/{id}` does (the same 4 queries) and answers 201 with that order resource.

The existence of the products is established by step 1, not by a per-item validation rule: a per-item `exists` rule costs one query per item in some of the frameworks and would make the apps do different work. The existence of `user_id` is checked by validation, before the transaction (one query).

The 201 body is always built from the read in step 8, never from data held in memory. This keeps the work identical (no framework needs `RETURNING` on a multi-row insert, which only some of them offer) and makes the 201 body equal a later `GET /api/orders/{id}`, timestamps included.

A successful checkout therefore issues exactly: the `user_id` existence query, `BEGIN`, the locking `SELECT`, one `UPDATE` per item, the order `INSERT`, the items `INSERT`, `COMMIT`, then the 4 read queries.

Each step uses the framework's own transaction, locking, query builder or ORM API. Raw SQL is a fallback only where the framework lacks the feature, and is noted in that app's README.

### Input rules

| Input | Valid | Result otherwise |
|---|---|---|
| Path `{id}` | Digits naming an existing row | 404, including `abc` and `0` |
| `page` | Absent (means 1), or an integer 1..10000 in plain digits | 422 `errors.page`. Includes `0`, `-1`, `abc`, `10001`. |
| `user_id` | A JSON integer naming an existing user | 422 `errors.user_id`. Includes absent, `null`, `"abc"`. |
| `items` | A JSON array of 1 to 10 objects | 422 `errors.items`. Includes absent, `null`, `[]`, 11 items, the string `"abc"`. |
| `items.N.product_id` | A JSON integer | 422 `errors["items.N.product_id"]`. Includes absent, `null`, `"abc"`. |
| `items.N.product_id` | Also: not used by another item of the same request | 422 with the key of every item that shares the id (two items with product 5 at indexes 0 and 1 give `items.0.product_id` and `items.1.product_id`) |
| `items.N.product_id` | Also: names an existing product (checked in the transaction, step 2) | 422 `errors["items.N.product_id"]` |
| `items.N.quantity` | A JSON integer 1..10 | 422 `errors["items.N.quantity"]`. Includes absent, `null`, `"abc"`, `0`, `-1`, `11`. |

- Unknown keys in the body or in an item are ignored (a `total_cents` or `unit_price_cents` sent by the client has no effect).
- The path resource is resolved before the query is validated: an unknown `{id}` gives 404 even with an invalid `page`.
- A type mismatch in a field is a 422 on that field, never a 400.
- `POST /api/orders` is checked in three stages, and the first stage that fails answers:
  1. Validation (422): the rules on `user_id`, `items`, `items.N.product_id` (type and distinctness) and `items.N.quantity`. `errors` holds exactly the fields that fail these rules. Product existence is not a validation rule: an unknown product id in a request that fails validation is not reported. No transaction is opened.
  2. Unknown products (422, checkout step 2): `errors` holds exactly the `items.N.product_id` keys of the items whose product does not exist.
  3. Stock (409, checkout step 3).

  So a request with an unknown product and an insufficient stock answers 422, and a request with a bad quantity in one item and an unknown product in another reports only the quantity.
- The distinctness rule compares the `product_id` values that are JSON integers; an item whose `product_id` is absent, `null` or not an integer is reported once, for its type, and takes no part in the comparison.
- A request that answers 404, 409 or 422 changes nothing in the database.

Not part of the contract (apps may differ, nothing tests or benchmarks them): malformed JSON, a body that is not a JSON object, an `items` element that is not an object, a missing `Content-Type`, numeric strings (`"5"`), floats, booleans, numbers outside int32 for quantities or int64 for ids, path ids too large for int64, `page` forms such as `01`, `+2`, `1.0`, empty or repeated, path ids with leading zeros, `items` sent as a JSON object instead of an array, the errors reported for the fields of its elements (`items.N.*`) when `items` itself is invalid.

## Behaviors inventory

Each behavior holds for all three apps. Feature tests in each app cover every B-ID with their own fixtures, except where marked "contract only". `contract.js` covers the B-IDs marked **[C]** against the seeded database with the expected values given. In `contract.js`, every order except B-ORDER-03's is placed by user 1001, "naming no user" and "naming no product" mean 999999, and "nothing written" is checked through the API (the stock in `GET /api/products/{id}` and the first id of `GET /api/users/1001/orders` are the same before and after).

Health
- **B-HEALTH-01 [C]** `GET /api/health` returns 200 and exactly `{"status":"ok"}`.

List products
- **B-PLIST-01** With 25 products, a request without `page` returns the 20 lowest ids in ascending order, `page` 1, `per_page` 20. **[C]** on the seed: ids 1 to 20; the first item is `{"id":1,"name":"Product 1","price_cents":137,"stock":1000000000}` and the last has id 20 and `price_cents` 840.
- **B-PLIST-02** With 25 products, `page=2` returns the 5 highest ids in ascending order. **[C]** on the seed: `page=501` returns exactly ids 10001 and 10002.
- **B-PLIST-03 [C]** A page beyond the data returns 200 with `data: []` (seed: `page=502`, echoed as `"page": 502`).
- **B-PLIST-04 [C]** `page=0`, `page=-1`, `page=abc` and `page=10001` each return 422 whose `errors` keys are exactly `page`.

Show product
- **B-PSHOW-01 [C]** An existing id returns 200 and the product resource (seed: product 10001 is `Limited product`, `price_cents` 500, `stock` 5; product 10000 has `price_cents` 3800).
- **B-PSHOW-02 [C]** An unknown id (seed: 999999), `0` and `abc` each return 404 with a `message` key.

Show order
- **B-OSHOW-01 [C]** An existing id returns 200 and the order resource with its user, and its items in ascending item id order, each with its product (seed: order 1 equals the example in "Responses" above; order 5 has 5 items; order 38005 has items 114011 to 114015 with products 7049, 8062, 9075, 88, 1101 in that order, which item id order and product id order would sort differently).
- **B-OSHOW-02 [C]** An unknown id (seed: 999999), `0` and `abc` each return 404 with a `message` key.

List a user's orders
- **B-ULIST-01** A user with 25 orders (another user also has orders): page 1 returns that user's 20 highest order ids in descending order, each a full order resource; page 2 returns the remaining 5; page 3 returns `data: []`; no order of the other user appears. **[C]** on the seed: user 1, page 1 returns ids 39001, 38001, … down to 20001; page 2 returns 19001 down to 1 and its last item equals order 1's resource; `page=3` returns `data: []`.
- **B-ULIST-02 [C]** A user with no orders gets 200 with `data: []` (seed: user 1001, before any order is placed).
- **B-ULIST-03 [C]** An unknown user id (seed: 999999) or `abc` returns 404, including with `page=abc`.
- **B-ULIST-04 [C]** `page=0`, `page=-1`, `page=abc` and `page=10001` on an existing user each return 422 whose `errors` keys are exactly `page`.

Place an order
- **B-ORDER-01 [C]** A valid body with two items returns 201 with the order resource: a new id, the user, `items` in the order sent, each `unit_price_cents` equal to the product's `price_cents`, `total_cents` equal to the sum of `quantity * unit_price_cents`, a `created_at` in the contract format. `GET /api/orders/{id}` then returns a body equal to the 201 body, and the order is the first item of `GET /api/users/{user}/orders`. (Seed: user 1001 orders 2 × product 1 and 3 × product 20, sent in the order [20, 1]: `total_cents` is `3 * 840 + 2 * 137 = 2794`, and the items come back in the order [20, 1].)
- **B-ORDER-02 [C]** After a successful order, each ordered product's `stock` is lower by exactly the ordered quantity, and no other product's stock changed (seed, after B-ORDER-01: product 1 has 999999998, product 20 has 999999997, product 2 still has 1000000000).
- **B-ORDER-03 [C]** `user_id` absent, `null`, `"abc"`, or naming no user returns 422 whose `errors` keys are exactly `user_id`; nothing is written.
- **B-ORDER-04 [C]** `items` absent, `null`, `[]`, `"abc"`, or holding 11 valid items returns 422 whose `errors` keys are exactly `items`; nothing is written. An `items` array of exactly 10 valid items is accepted (201).
- **B-ORDER-05 [C]** In an item, `quantity` absent, `null`, `"abc"`, `0`, `-1` or `11` returns 422 whose `errors` keys are exactly `items.0.quantity` (the bad item is sent first, followed by one valid item); a `quantity` of exactly 10 is accepted.
- **B-ORDER-06 [C]** In an item, `product_id` absent, `null` or `"abc"` returns 422 whose `errors` keys are exactly `items.1.product_id` (the bad item is sent second, after one valid item); nothing is written.
- **B-ORDER-07 [C]** Two items with the same `product_id` at indexes 0 and 2, with a different product at index 1, return 422 whose `errors` keys are exactly `items.0.product_id` and `items.2.product_id`; nothing is written.
- **B-ORDER-08 [C]** An item naming no product (seed: 999999, sent second after a valid item for product 2) returns 422 whose `errors` keys are exactly `items.1.product_id`; product 2's stock is unchanged.
- **B-ORDER-09 [C]** An empty object `{}` returns 422 whose `errors` keys are exactly `user_id` and `items`.
- **B-ORDER-11 [C]** A bad quantity in one item and an unknown product in another report only the quantity (seed: quantity 0 × product 100, then 1 × product 999999: `errors` keys are exactly `items.0.quantity`; nothing is written).
- **B-ORDER-10 [C]** Extra keys are ignored: a body that also sends `"id": 99`, `"total_cents": 1`, and `"unit_price_cents": 1` inside the item returns 201 with an id other than 99, the computed `total_cents` and the product's real `unit_price_cents`.

Stock
- **B-STOCK-01 [C]** An order whose quantity is greater than the product's stock returns 409 with a `message` key and no `errors` key; nothing is written (seed: 1 × product 10002, whose stock is 0; and 6 × product 10001, whose stock is 5).
- **B-STOCK-02 [C]** An order is all or nothing: one item that fits and one that does not returns 409, and the stock of the product that fits is unchanged (seed: 1 × product 2 and 1 × product 10002; product 2's stock is unchanged).
- **B-STOCK-03 [C]** An order for exactly the remaining stock succeeds and leaves stock 0; the next order for 1 returns 409 (feature tests: a product with stock 3, an order of 3, then an order of 1. Contract: covered by B-STOCK-04's final state).
- **B-STOCK-04 [C]** (contract only) Stock is never oversold under concurrency: 20 orders of 1 × product 10001 (stock 5) sent at the same time with k6 `http.batch` (20 parallel connections) give exactly 5 responses 201 and 15 responses 409, no other status; `GET /api/products/10001` then shows `stock` 0; one more order returns 409.
- **B-STOCK-05 [C]** (contract only) Opposite item orders do not deadlock: 20 orders sent at the same time, 10 with items [product 9001, product 9002] and 10 with items [product 9002, product 9001], each quantity 1, all return 201; both products then show `stock` 999999980.
- **B-STOCK-06 [C]** An unknown product together with an insufficient stock returns 422 (`items.<index>.product_id`), not 409 (seed: 1 × product 10002, then 1 × product 999999: `errors` keys are exactly `items.1.product_id`; nothing is written).

`contract.js` runs the read-only checks first, then the checks that write. Rules that keep the expected stock values valid:

- Products 1, 2, 20, 9001, 9002, 10001 and 10002 are used only where a behavior names them.
- Every other accepted order (B-ORDER-04's 10 items, B-ORDER-05's quantity 10, B-ORDER-10) and every valid item added to a rejected request uses only products 100..199.
- B-ORDER-02 runs immediately after B-ORDER-01.
- B-STOCK-04 runs before any other accepted order touches product 10001 (B-STOCK-01's 6 × product 10001 runs before it and writes nothing).
- The script sets the k6 options `batch: 20` and `batchPerHost: 20`; the default of 6 per host would not put 20 requests in flight together.

True concurrency cannot be exercised by the feature tests: the Go and Rust test harnesses run each test inside one transaction. B-STOCK-04 and B-STOCK-05 are therefore proven only by the contract run, which is mandatory before any load run.

## Per-app implementation rules

- **PHP**: Laravel's schema builder has no `check()`; the migration adds the `CHECK` constraint with a raw statement. Form Requests for validation, single-`handle` Action classes for business operations (`PlaceOrder` holds the transaction), thin controllers, API Resources for the JSON shape. Follow Laravel Boost guidelines. Route parameters are constrained to digits (`whereNumber`). Integer rules use `integer:strict` with `bail`.
- **Go** and **Rust**: follow the app's `AGENTS.md` and the version-matched framework docs; use the framework's own router, validation, ORM, transactions, locking and migrations rather than raw libraries. Both schema builders have a check-constraint method. Neither framework's built-in distinct rule compares one field across the items of an array, so the duplicate `product_id` rule is a custom rule that reads the whole input.
- The `errors` keys for nested fields are exactly `items.<index>.<field>`. If a framework names them differently, the app maps them.
- Feature tests in each app cover every B-ID not marked "contract only" against the app's test database. Expected values are hand-written literals. Each test is shown to fail when the behavior it names is broken (for a test written with the code, by breaking the code once and watching it go red).
- A shop app changes nothing outside its own directory.

## Infrastructure

- Same Postgres container. `docker/postgres/init.sql` gains six databases; on an existing volume they are created by hand with `CREATE DATABASE`, since the init script only runs on first start.

  | App | Database | Test database |
  |---|---|---|
  | PHP | `shop_php` | `shop_php_test` |
  | Go | `shop_go` | `shop_go_test` |
  | Rust | `shop_rust` | `shop_rust_test` |

- Same ports as mini Twitter (8001, 8002, 8003): only one app of one suite runs at a time.
- Same benchmark mode as mini Twitter: Octane with 20 workers for PHP, pools capped at 20 for Go and Rust, production mode, logging at error level.
- App to harness interface, unchanged: executable `bench-migrate.sh` and `bench-start.sh` at the app root, and `GET /api/health`.

## Benchmark (`suites/shop/`)

- `suite.sh`: database prefix `shop`, scenarios `browse checkout hot`, latency chart scenarios `browse checkout hot`, compared read URLs `/api/products`, `/api/products?page=7`, `/api/products/123`, `/api/orders/1`, `/api/orders/5`, `/api/users/1/orders`, `/api/users/1/orders?page=2`, `/api/users/5/orders` (every order of user 1 has one item and every order of user 5 has five, so this last URL compares nested items in a list).
- `contract.js` (k6, 1 VU, 1 iteration): every **[C]** behavior above. Expected statuses are 200, 201, 404, 409 and 422.
- `load.js`: one script, scenario chosen by env var, same stages as mini Twitter (10 s ramp and 30 s hold at 50, 200 and 500 VUs; no sleep).
  - `browse`: 40 % list products (random page 1..500), 30 % show product (random id 1..10000), 20 % show order (random id 1..40000), 10 % a user's orders page 1 (random user 1..1000)
  - `checkout`: 100 % `POST /api/orders`, random user 1..1000, 1 to 5 distinct products drawn from 11..10000, each quantity 1..3
  - `hot`: 100 % `POST /api/orders`, random user 1..1000, 1 to 3 distinct products drawn from 1..10, each quantity 1..3
  - Warm-up: the `browse` mix.
  - Success is status 200 or 201. Every other outcome, 409 included, counts as an error: with the seeded stock no order can run short, so a 409 under load is a defect.
- The database is reseeded before each app's run, as today. Orders created by `checkout` are still there when `hot` runs; this is the same for the three apps.

## Work breakdown

1. Repository restructuring (in progress, separate task).
2. Infrastructure: the six databases, `suites/shop/seed.sql`, `suites/shop/suite.sh`.
3. The three apps, in parallel, one agent per stack, all working from this document.
4. `contract.js` and `load.js`, in parallel with step 3, from this document only.
5. Contract run on the three apps; fix divergences.
6. Benchmark run, results and charts, README section.

## Risks

- Laravel for Go 0.1.0 and Laravel for Rust 0.1.4 are early releases. Their sources show transactions (`db.Transaction`, `db::transaction`) and row locks (`LockForUpdate()`, `lock_for_update()`), but nothing in this repository has used them yet. If one misbehaves, the fallback is raw SQL inside the framework's transaction, noted in the app's README.
- Nested validation error keys (`items.0.quantity`) may be named differently by each framework; the contract fixes the names and each app maps them if needed.
- Under `hot`, throughput is bounded by lock waits in Postgres, so the gap between stacks may shrink. That is a result, not a failure of the suite.
- PHP holds at most 20 transactions in flight (20 workers); Go and Rust queue on a pool of 20. Same cap, different queueing point, as in mini Twitter.
- k6, Postgres and the app share one machine; results compare the apps with each other and are not absolute capacity figures.
