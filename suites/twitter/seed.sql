-- Deterministic benchmark seed, shared by the three apps.
-- Load after the app's migrations: bench/seed.sh twitter <php|go|rust>
-- Re-runnable: truncates first, then resets the id sequences.

BEGIN;

TRUNCATE TABLE follows, posts, users RESTART IDENTITY;

-- Users 1..1000, then user 1001 (follows nobody, no posts).
INSERT INTO users (id, name, username, created_at, updated_at)
SELECT n, 'User ' || n, 'user' || n,
       TIMESTAMP '2026-01-01 00:00:00', TIMESTAMP '2026-01-01 00:00:00'
FROM generate_series(1, 1001) AS n;

-- Posts 1..50000: post i belongs to user ((i - 1) % 1000) + 1, created i seconds after 2026-01-01.
INSERT INTO posts (id, user_id, body, created_at, updated_at)
SELECT i, ((i - 1) % 1000) + 1, 'Post number ' || i,
       TIMESTAMP '2026-01-01 00:00:00' + i * INTERVAL '1 second',
       TIMESTAMP '2026-01-01 00:00:00' + i * INTERVAL '1 second'
FROM generate_series(1, 50000) AS i;

-- Follows: user u (1..1000) follows ((u + k - 1) % 1000) + 1 for k in 1..20.
INSERT INTO follows (follower_id, followed_id)
SELECT u, ((u + k - 1) % 1000) + 1
FROM generate_series(1, 1000) AS u
CROSS JOIN generate_series(1, 20) AS k;

-- Next inserted ids: users 1002, posts 50001.
SELECT setval(pg_get_serial_sequence('users', 'id'), (SELECT max(id) FROM users));
SELECT setval(pg_get_serial_sequence('posts', 'id'), (SELECT max(id) FROM posts));

COMMIT;
