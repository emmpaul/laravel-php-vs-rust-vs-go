#!/usr/bin/env bash
# Start the app in benchmark mode: Laravel Octane on FrankenPHP, 20 workers, port 8001,
# APP_ENV=production, APP_DEBUG=false, request logging off. Builds the config and route
# caches, then execs the server in the foreground. The mini shop app serves JSON only, so
# no frontend assets are built.
#
# The config and route caches are written to bench-only files (APP_CONFIG_CACHE,
# APP_ROUTES_CACHE below), not to the default bootstrap/cache/config.php and routes file,
# so `php artisan test` and local development never pick them up. Nothing to clear afterwards.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

export APP_ENV=production
export APP_DEBUG=false
export LOG_LEVEL=error
export OCTANE_SERVER=frankenphp
export DB_CONNECTION=pgsql
export DB_HOST=127.0.0.1
export DB_PORT=54329
export DB_DATABASE=shop_php
export DB_USERNAME=bench
export DB_PASSWORD=bench
export APP_CONFIG_CACHE=bootstrap/cache/bench-config.php
export APP_ROUTES_CACHE=bootstrap/cache/bench-routes-v7.php

if [[ ! -f .env ]]; then
  cp .env.example .env
  php artisan key:generate --force --no-interaction
fi

[[ -d vendor ]] || composer install --no-interaction

# Use the FrankenPHP binary in this directory (it embeds its own PHP) rather than an
# older one that may sit on the PATH.
if [[ ! -x ./frankenphp ]]; then
  case "$(uname -s)" in
    Darwin) asset="frankenphp-mac-$(uname -m)" ;;
    Linux) asset="frankenphp-linux-$(uname -m)" ;;
    *) echo "Unsupported OS for FrankenPHP: $(uname -s)" >&2; exit 1 ;;
  esac
  curl -fsSL -o frankenphp "https://github.com/php/frankenphp/releases/latest/download/${asset}"
  chmod +x frankenphp
fi
export PATH="$PWD:$PATH"

php artisan config:cache --no-interaction
php artisan route:cache --no-interaction

exec php artisan octane:start \
  --server=frankenphp \
  --host=127.0.0.1 \
  --port=8001 \
  --workers=20 \
  --no-interaction
