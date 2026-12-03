#!/usr/bin/env bash
# Builds an optimized binary, then replaces this shell with the server in
# benchmark mode on port 8002. The shop app serves only the JSON API, so no
# frontend assets are built.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

go build -trimpath -ldflags="-s -w" -o app .

export APP_ENV=production
export APP_DEBUG=false
export APP_URL=http://127.0.0.1:8002
export SERVER_HOST=127.0.0.1
export SERVER_PORT=8002
export LOG_LEVEL=error
export DATABASE_URL="${DATABASE_URL:-postgres://bench:bench@127.0.0.1:54329/shop_go}"
export DB_MAX_CONNECTIONS=20
export SESSION_DRIVER=cookie
export CACHE_STORE=memory
export QUEUE_CONNECTION=sync
export OTEL_SDK_DISABLED=true

exec ./app
