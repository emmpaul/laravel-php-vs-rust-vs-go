#!/usr/bin/env bash
# Benchmark run: bench/run.sh <suite> [php] [go] [rust]   (apps default to all three)
#
# For each app of suites/<suite>/ in turn (never two at once): migrate, reseed, start it with
# bench-start.sh, wait for /api/health, warm up (the suite's load.js with WARMUP=1, discarded),
# then run load.js once per scenario of the suite's SCENARIOS, in that order, while sampling the
# server process tree's RSS and CPU once per second, then stop the app.
#
# Writes bench/results/<suite>/<app>/<scenario>.json          k6 summary (handleSummary data)
#        bench/results/<suite>/<app>/<scenario>.resources.csv one sample per second
#        bench/results/<suite>/<app>/<scenario>.log           k6 console output
#        bench/results/<suite>/<app>/server.log               migrate, seed and server output
#        bench/results/<suite>/machine.txt                    machine description
# BENCH_RESULTS_DIR replaces bench/results/<suite>.
# An app's previous results are deleted when its run starts.
# QUICK=1 bench/run.sh <suite> shortens every k6 stage (smoke test of the tooling, not a benchmark).
set -uo pipefail

# shellcheck source=bench/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

load_suite "bench/run.sh <suite> [php] [go] [rust]" "${1:-}" || exit 2
shift
suite_require SCENARIOS LOAD_STAGES WARMUP_DESC || exit 2
suite_files load.js || exit 2

apps="${*:-$ALL_APPS}"
for a in $apps; do
  valid_app "$a" || { err "unknown app '$a' (expected: php go rust)"; exit 2; }
done
require_tools k6 curl lsof perl || exit 2

RESULTS="${BENCH_RESULTS_DIR:-$BENCH_DIR/results/$SUITE}"

trap 'cleanup_all' EXIT
trap 'echo; err "interrupted"; cleanup_all; exit 130' INT TERM

# shellcheck disable=SC2086  # app list is meant to be split
check_ports_free $apps || exit 1
for a in $apps; do
  d="$(app_dir "$a")"
  for f in bench-migrate.sh bench-start.sh; do
    [ -x "$d/$f" ] || { err "$a: $d/$f is missing or not executable"; exit 1; }
  done
done

mkdir -p "$RESULTS"

write_machine_info() {
  local f="$RESULTS/machine.txt" mem
  {
    echo "date:        $(date '+%Y-%m-%d %H:%M:%S %Z')"
    if [ "$(uname -s)" = "Darwin" ]; then
      echo "cpu:         $(sysctl -n machdep.cpu.brand_string 2>/dev/null)"
      echo "cores:       $(sysctl -n hw.ncpu) logical, $(sysctl -n hw.physicalcpu) physical" \
        "($(sysctl -n hw.perflevel0.physicalcpu 2>/dev/null || echo '?') performance, $(sysctl -n hw.perflevel1.physicalcpu 2>/dev/null || echo '?') efficiency)"
      mem="$(sysctl -n hw.memsize)"
      echo "ram:         $(( mem / 1024 / 1024 / 1024 )) GiB"
      echo "os:          $(sw_vers -productName) $(sw_vers -productVersion) ($(sw_vers -buildVersion)), $(uname -m)"
    else
      echo "cpu:         $(awk -F': ' '/model name/ { print $2; exit }' /proc/cpuinfo 2>/dev/null)"
      echo "cores:       $(getconf _NPROCESSORS_ONLN) logical"
      echo "ram:         $(awk '/MemTotal/ { printf "%d GiB", $2 / 1024 / 1024 }' /proc/meminfo 2>/dev/null)"
      echo "os:          $(uname -srm)"
    fi
    echo "k6:          $(k6 version 2>/dev/null | head -n 1)"
    echo "apps:        $apps"
    echo "stages:      $([ "${QUICK:-}" = "1" ] && echo 'QUICK (smoke test, not a benchmark)' || echo "full ($LOAD_STAGES)")"
    echo "note:        k6, Postgres and the app share this machine; compare the apps with each other, not as absolute capacity."
  } > "$f"
  log "machine info written to $f"
}

write_machine_info

failed=0
summary=""

for app in $apps; do
  dir="$RESULTS/$app"
  url="$(app_url "$app")"
  rm -rf "$dir"
  mkdir -p "$dir"
  echo
  log "===== $app ($url) ====="
  if ! start_app "$app" "$dir/server.log"; then
    summary="$summary  $app: did not start (see $dir/server.log)
"
    failed=1
    continue
  fi

  log "$app: warm-up ($WARMUP_DESC, discarded)"
  if ! WARMUP=1 BASE_URL="$url" run_k6 "$dir/warmup.log" --quiet --no-color "$SUITE_DIR/load.js"; then
    err "$app: warm-up k6 run failed (see $dir/warmup.log)"
    failed=1
  fi

  for s in $SCENARIOS; do
    log "$app: scenario $s"
    start_sampler "$APP_PID" "$dir/$s.resources.csv"
    SCENARIO="$s" WARMUP="" BASE_URL="$url" SUMMARY_JSON="$dir/$s.json" \
      run_k6 "$dir/$s.log" --quiet --no-color "$SUITE_DIR/load.js"
    rc=$?
    stop_sampler
    grep -vE '^[[:space:]]*$' "$dir/$s.log" | sed 's/^/    /'
    if [ "$rc" -ne 0 ] || [ ! -s "$dir/$s.json" ]; then
      err "$app: k6 scenario $s failed (exit $rc, see $dir/$s.log)"
      summary="$summary  $app/$s: k6 failed (exit $rc)
"
      failed=1
    fi
    if [ -z "$(alive_pids "$APP_PID")" ]; then
      err "$app: the server died during scenario $s; last lines of $dir/server.log:"
      tail -n 40 "$dir/server.log" >&2
      summary="$summary  $app/$s: server died
"
      failed=1
      break
    fi
  done

  stop_app || failed=1
done

echo
if [ -n "$summary" ]; then
  echo "Problems:"
  printf '%s' "$summary"
fi
log "results in $RESULTS; build the tables with bench/report.sh $SUITE"
exit $failed
