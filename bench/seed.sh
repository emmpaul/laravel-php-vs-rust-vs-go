#!/usr/bin/env bash
# Load bench/seed.sql into mt_<app>. Usage: bench/seed.sh <php|go|rust>
set -euo pipefail

app="${1:-}"
case "$app" in
  php|go|rust) ;;
  *) echo "usage: $0 <php|go|rust>" >&2; exit 2 ;;
esac

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

docker compose exec -T postgres \
  psql -U bench -d "mt_${app}" -v ON_ERROR_STOP=1 -q -o /dev/null -f - < "$root/bench/seed.sql"

echo "Seeded mt_${app}"
