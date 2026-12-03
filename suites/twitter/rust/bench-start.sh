#!/usr/bin/env bash
# Build the frontend and a release binary, then serve http://127.0.0.1:8003 in the foreground.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
source ./bench-env.sh

if [[ ! -d node_modules ]]; then
    npm ci
fi
npm run build
bench_build_binary
bench_ensure_app_key

exec "$bench_binary"
