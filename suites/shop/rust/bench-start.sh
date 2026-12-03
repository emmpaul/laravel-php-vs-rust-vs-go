#!/usr/bin/env bash
# Build a release binary, then serve http://127.0.0.1:8003 in the foreground. The API needs no frontend assets.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
source ./bench-env.sh

bench_build_binary
bench_ensure_app_key

exec "$bench_binary"
