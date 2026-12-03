#!/usr/bin/env bash
# Load suites/<suite>/seed.sql into the database <DB_PREFIX>_<app> declared by the suite.
# Usage: bench/seed.sh <suite> <php|go|rust>
set -euo pipefail

# shellcheck source=bench/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

load_suite "bench/seed.sh <suite> <php|go|rust>" "${1:-}" || exit 2
suite_require DB_PREFIX || exit 2
suite_files seed.sql || exit 2

app="${2:-}"
case "$app" in
  php|go|rust) ;;
  *) echo "usage: bench/seed.sh <suite> <php|go|rust>" >&2; exit 2 ;;
esac

db="${DB_PREFIX}_${app}"
cd "$BENCH_ROOT"

docker compose exec -T postgres \
  psql -U bench -d "$db" -v ON_ERROR_STOP=1 -q -o /dev/null -f - < "$SUITE_DIR/seed.sql"

echo "Seeded $db"
