#!/usr/bin/env bash
# Run the migrations against shop_rust in benchmark mode. Idempotent: already-run migrations are skipped.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
source ./bench-env.sh

bench_build_binary
"$bench_binary" migrate --force
