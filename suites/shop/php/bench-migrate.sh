#!/usr/bin/env bash
# Run the migrations against the benchmark database (shop_php). Idempotent: already-run
# migrations are skipped. Exits non-zero if a migration fails.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

export DB_CONNECTION=pgsql
export DB_HOST=127.0.0.1
export DB_PORT=54329
export DB_DATABASE=shop_php
export DB_USERNAME=bench
export DB_PASSWORD=bench

if [[ ! -f .env ]]; then
  cp .env.example .env
  php artisan key:generate --force --no-interaction
fi

exec php artisan migrate --force --no-interaction
