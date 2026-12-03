#!/usr/bin/env bash
# Contract run: bench/contract.sh <suite> [php] [go] [rust]   (apps default to all three)
#
# For each app of suites/<suite>/ in turn: migrate, reseed, start it with bench-start.sh, wait for
# /api/health, save the bodies of the suite's CONTRACT_URLS, run the suite's contract.js, stop the app.
# Then, for each URL, compare the saved bodies across the apps that ran (deep equality after JSON
# parsing, key order ignored) and print the first difference.
# Exits non-zero if any app failed to start, failed a contract check, or differs from the others;
# a failing app does not stop the remaining ones.
# Output: bench/results/<suite>/contract/<app>/{server.log,contract.log,<url name>.json}
#         (BENCH_CONTRACT_DIR replaces bench/results/<suite>/contract)
set -uo pipefail

# shellcheck source=bench/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

load_suite "bench/contract.sh <suite> [php] [go] [rust]" "${1:-}" || exit 2
shift
suite_require CONTRACT_URLS || exit 2
suite_files contract.js || exit 2

apps="${*:-$ALL_APPS}"
for a in $apps; do
  valid_app "$a" || { err "unknown app '$a' (expected: php go rust)"; exit 2; }
done
require_tools k6 curl jq lsof perl diff || exit 2

OUT="${BENCH_CONTRACT_DIR:-$BENCH_DIR/results/$SUITE/contract}"
mkdir -p "$OUT"

# name|path pairs from the suite; name is the file name of the saved body
URLS="$CONTRACT_URLS"

trap 'cleanup_all' EXIT
trap 'echo; err "interrupted"; cleanup_all; exit 130' INT TERM

# shellcheck disable=SC2086  # app list is meant to be split
check_ports_free $apps || exit 1

failed=0
results=""   # lines "app|status"
ran=""       # apps whose bodies were saved

for app in $apps; do
  dir="$OUT/$app"
  rm -rf "$dir"
  mkdir -p "$dir"
  echo
  log "===== $app ($(app_url "$app")) ====="
  if ! start_app "$app" "$dir/server.log"; then
    results="$results$app|did not start (see $dir/server.log)
"
    failed=1
    continue
  fi

  url="$(app_url "$app")"
  saved=1
  while IFS='|' read -r name path; do
    code="$(curl -s -o "$dir/$name.json" -w '%{http_code}' --max-time 30 -H 'Accept: application/json' "$url$path")"
    echo "$code" > "$dir/$name.status"
    if [ "$code" != "200" ]; then
      err "$app: GET $path returned $code"
      saved=0
    fi
  done <<EOF
$URLS
EOF
  [ $saved -eq 1 ] || failed=1
  ran="$ran $app"

  log "$app: running contract.js"
  BASE_URL="$url" run_k6 "$dir/contract.log" --quiet --no-color --log-format raw "$SUITE_DIR/contract.js"
  rc=$?
  # Show the failures (and the pass/fail line) without the full k6 summary.
  awk '/^FAIL / { show = 1 } /^[^ ]/ && !/^FAIL / { show = 0 } /^$/ { show = 0 }
       show || /contract check|contract checks|level=error/ { print "    " $0 }' "$dir/contract.log"
  grep -E 'checks_(total|succeeded|failed)' "$dir/contract.log" | sed 's/^ */    /'
  if [ $rc -eq 0 ]; then
    results="$results$app|contract passed
"
  else
    results="$results$app|contract FAILED (k6 exit $rc, see $dir/contract.log)
"
    failed=1
  fi

  stop_app || failed=1
done

# ---------------------------------------------------------------------------------------------
# Cross-app comparison of the saved bodies
# ---------------------------------------------------------------------------------------------
echo
log "===== comparing saved bodies across:${ran:- (none)} ====="
compare=""
# shellcheck disable=SC2086  # app list is meant to be split
set -- $ran
if [ $# -lt 2 ]; then
  log "fewer than two apps ran: nothing to compare"
fi
while IFS='|' read -r name path; do
  [ $# -ge 1 ] || break
  ref="$1"
  status="equal"
  for app in "$@"; do
    f="$OUT/$app/$name.json"
    if ! jq -e . "$f" >/dev/null 2>&1; then
      err "$path: $app body is not valid JSON: $(head -c 300 "$f")"
      status="DIFFERENT"
      failed=1
    fi
  done
  if [ "$status" = "equal" ]; then
    for app in "$@"; do
      [ "$app" = "$ref" ] && continue
      same="$(jq -n --slurpfile a "$OUT/$ref/$name.json" --slurpfile b "$OUT/$app/$name.json" '$a == $b')"
      if [ "$same" != "true" ]; then
        status="DIFFERENT"
        failed=1
        echo
        echo "  $path: $ref and $app differ (first difference, keys sorted):"
        diff -u --label "$ref $path" --label "$app $path" \
          <(jq -S . "$OUT/$ref/$name.json") <(jq -S . "$OUT/$app/$name.json") \
          | awk '/^@@/ { hunks++ } hunks == 2 { exit } { print "    " $0 }' | head -n 60
      fi
    done
  fi
  compare="$compare$path|$status
"
done <<EOF
$URLS
EOF

echo
echo "Contract summary"
printf '%s' "$results" | while IFS='|' read -r app status; do printf '  %-5s %s\n' "$app" "$status"; done
if [ -n "$compare" ]; then
  echo "Cross-app comparison (${ran# })"
  printf '%s' "$compare" | while IFS='|' read -r path status; do printf '  %-32s %s\n' "$path" "$status"; done
fi
if [ $failed -ne 0 ]; then
  echo "RESULT: FAILED"
  exit 1
fi
echo "RESULT: passed"
