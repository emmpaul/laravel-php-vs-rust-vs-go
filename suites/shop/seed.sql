-- Deterministic benchmark seed, shared by the three apps.
-- Load after the app's migrations: bench/seed.sh shop <php|go|rust>
-- Re-runnable: truncates first, then resets the id sequences.

BEGIN;

TRUNCATE TABLE order_items, orders, products, users RESTART IDENTITY;

-- Users 1..1000, then user 1001 (no orders).
INSERT INTO users (id, name, username, created_at, updated_at)
SELECT n, 'User ' || n, 'user' || n,
       TIMESTAMP '2026-01-01 00:00:00', TIMESTAMP '2026-01-01 00:00:00'
FROM generate_series(1, 1001) AS n;

-- Products 1..10000: price 100 + ((N * 37) % 9900) cents (100..9999), stock large enough that no
-- load scenario can run out.
INSERT INTO products (id, name, price_cents, stock, created_at, updated_at)
SELECT n, 'Product ' || n, 100 + ((n * 37) % 9900), 1000000000,
       TIMESTAMP '2026-01-01 00:00:00', TIMESTAMP '2026-01-01 00:00:00'
FROM generate_series(1, 10000) AS n;

-- Products 10001 and 10002: low stock, for the contract's stock checks.
INSERT INTO products (id, name, price_cents, stock, created_at, updated_at) VALUES
  (10001, 'Limited product', 500, 5, TIMESTAMP '2026-01-01 00:00:00', TIMESTAMP '2026-01-01 00:00:00'),
  (10002, 'Sold out product', 700, 0, TIMESTAMP '2026-01-01 00:00:00', TIMESTAMP '2026-01-01 00:00:00');

-- Order items, by formula, staged once so the orders' totals and the items come from the same rows.
-- Order i (1..40000) has n = ((i - 1) % 5) + 1 items; item k (1..n) is product
-- ((i * 7 + k * 1013) % 10000) + 1, quantity ((i + k) % 3) + 1. The five k * 1013 offsets are
-- distinct modulo 10000, so an order never holds the same product twice.
-- Item ids follow (i, k): orders come in blocks of five holding 1 + 2 + 3 + 4 + 5 = 15 items, and
-- the order at position m = (i - 1) % 5 of its block starts after m * (m + 1) / 2 items of the block.
CREATE TEMPORARY TABLE seed_items ON COMMIT DROP AS
SELECT 15 * ((i - 1) / 5) + ((i - 1) % 5) * ((i - 1) % 5 + 1) / 2 + k AS id,
       i AS order_id,
       ((i * 7 + k * 1013) % 10000) + 1 AS product_id,
       ((i + k) % 3) + 1 AS quantity
FROM generate_series(1, 40000) AS i
CROSS JOIN LATERAL generate_series(1, ((i - 1) % 5) + 1) AS k;

-- Orders 1..40000: order i belongs to user ((i - 1) % 1000) + 1, created i seconds after
-- 2026-01-01, total = sum of quantity * unit price over its items (every order has at least one).
INSERT INTO orders (id, user_id, total_cents, created_at, updated_at)
SELECT s.order_id, ((s.order_id - 1) % 1000) + 1, sum(s.quantity * p.price_cents),
       TIMESTAMP '2026-01-01 00:00:00' + s.order_id * INTERVAL '1 second',
       TIMESTAMP '2026-01-01 00:00:00' + s.order_id * INTERVAL '1 second'
FROM seed_items AS s
JOIN products AS p ON p.id = s.product_id
GROUP BY s.order_id
ORDER BY s.order_id;

-- 120000 items, unit price = the product's price. Seeded orders do not reduce the seeded stock.
INSERT INTO order_items (id, order_id, product_id, quantity, unit_price_cents)
SELECT s.id, s.order_id, s.product_id, s.quantity, p.price_cents
FROM seed_items AS s
JOIN products AS p ON p.id = s.product_id
ORDER BY s.id;

-- Next inserted ids: users 1002, products 10003, orders 40001, order_items 120001.
SELECT setval(pg_get_serial_sequence('users', 'id'), (SELECT max(id) FROM users));
SELECT setval(pg_get_serial_sequence('products', 'id'), (SELECT max(id) FROM products));
SELECT setval(pg_get_serial_sequence('orders', 'id'), (SELECT max(id) FROM orders));
SELECT setval(pg_get_serial_sequence('order_items', 'id'), (SELECT max(id) FROM order_items));

COMMIT;
