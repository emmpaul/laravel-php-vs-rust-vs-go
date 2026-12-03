#!/usr/bin/env bash
# Runs the pending migrations against mt_go. Safe to run repeatedly.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

export DATABASE_URL="${DATABASE_URL:-postgres://bench:bench@127.0.0.1:54329/mt_go}"

go run . migrate --force
