#!/usr/bin/env bash
# Comparison tables from bench/results/<suite>: bench/report.sh <suite>
#
# Prints one markdown table per scenario of the suite's SCENARIOS, one row per app, then the
# suite's REPORT_NOTE, and writes the same text to bench/results/<suite>/report.md (BENCH_RESULTS_DIR
# replaces bench/results/<suite>). Missing apps or scenarios show n/a.
#   requests/s   k6 http_reqs rate over the whole scenario
#   p50/p95/p99  latency of the successful requests (http_req_duration{expected_response:true}), in ms
#   errors       rate of load.js's `errors` metric (http_req_failed if load.js has none)
#   peak RSS     highest sum of RSS over the server process tree, in MB (1 MB = 1024 KiB)
#   mean CPU     mean of the per-second CPU samples of the tree, in % of one core (100 = one core busy)
set -uo pipefail

# shellcheck source=bench/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

load_suite "bench/report.sh <suite>" "${1:-}" || exit 2
suite_require SCENARIOS LATENCY_SCENARIOS THROUGHPUT_SUBTITLE REPORT_NOTE || exit 2

RESULTS="${BENCH_RESULTS_DIR:-$BENCH_DIR/results/$SUITE}"
APPS="$ALL_APPS"

command -v jq >/dev/null 2>&1 || { echo "report.sh needs jq" >&2; exit 2; }
[ -d "$RESULTS" ] || { echo "no results directory: $RESULTS (run bench/run.sh $SUITE first)" >&2; exit 1; }

# k6 summary -> "rps|p50|p95|p99|errors" (n/a for anything missing)
k6_cols() {
  local f="$1"
  if [ ! -s "$f" ] || ! jq -e . "$f" >/dev/null 2>&1; then
    echo "n/a|n/a|n/a|n/a|n/a"
    return
  fi
  jq -r '
    .metrics as $m
    | (($m["http_req_duration{expected_response:true}"] // $m.http_req_duration).values // {}) as $d
    | [ $m.http_reqs.values.rate, $d.med, $d["p(95)"], $d["p(99)"],
        ($m.errors.values.rate // $m.http_req_failed.values.rate) ] | map(if type == "number" then tostring else "n/a" end) | join(" ")' "$f" |
  awk '{
      fmt[1] = "%.0f"; fmt[2] = "%.2f"; fmt[3] = "%.2f"; fmt[4] = "%.2f"
      for (i = 1; i <= 4; i++) v[i] = ($i == "n/a" ? "n/a" : sprintf(fmt[i], $i))
      v[5] = ($5 == "n/a" ? "n/a" : sprintf("%.2f %%", $5 * 100))
      printf "%s|%s|%s|%s|%s\n", v[1], v[2], v[3], v[4], v[5]
    }'
}

# resources CSV -> "peak_rss_mb|mean_cpu_pct"
res_cols() {
  local f="$1"
  if [ ! -s "$f" ]; then
    echo "n/a|n/a"
    return
  fi
  awk -F, 'NR > 1 {
      if ($4 != "" && $4 + 0 > peak) peak = $4 + 0
      if ($6 != "") { sum += $6; n++ }
      rows++
    }
    END {
      if (rows == 0) { print "n/a|n/a"; exit }
      printf "%.1f|%s\n", peak / 1024, (n ? sprintf("%.1f", sum / n) : "n/a")
    }' "$f"
}

render() {
  echo "# Benchmark results"
  echo
  if [ -s "$RESULTS/machine.txt" ]; then
    echo '```'
    cat "$RESULTS/machine.txt"
    echo '```'
    echo
  fi
  for s in $SCENARIOS; do
    echo "## $s"
    echo
    echo "| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |"
    echo "|---|---:|---:|---:|---:|---:|---:|---:|"
    for a in $APPS; do
      IFS='|' read -r rps p50 p95 p99 errs <<EOF
$(k6_cols "$RESULTS/$a/$s.json")
EOF
      IFS='|' read -r rss cpu <<EOF
$(res_cols "$RESULTS/$a/$s.resources.csv")
EOF
      echo "| $a | $rps | $p50 | $p95 | $p99 | $errs | $rss | $cpu |"
    done
    echo
  done
  echo "$REPORT_NOTE"
}

out="$(render)"
printf '%s\n' "$out"
printf '%s\n' "$out" > "$RESULTS/report.md"
echo >&2
echo "written to $RESULTS/report.md" >&2

# Committed copies, next to the suite: suites/<suite>/RESULTS.md and the SVG charts in
# suites/<suite>/charts/. Only from a full run (machine.txt "stages: full"), so a QUICK smoke test
# never replaces them.
if grep -q '^stages: *full' "$RESULTS/machine.txt" 2>/dev/null; then
  printf '%s\n' "$out" > "$SUITE_DIR/RESULTS.md"
  echo "written to $SUITE_DIR/RESULTS.md" >&2
  if command -v python3 >/dev/null 2>&1; then
    # shellcheck disable=SC2086  # scenario lists are meant to be split
    python3 "$BENCH_DIR/charts.py" "$RESULTS" "$SUITE_DIR/charts" \
      --scenarios $SCENARIOS --latency-scenarios $LATENCY_SCENARIOS \
      --throughput-subtitle "$THROUGHPUT_SUBTITLE" || echo "chart generation failed" >&2
  else
    echo "python3 not found: charts in $SUITE_DIR/charts not updated" >&2
  fi
else
  echo "not a full run (see stages in $RESULTS/machine.txt): suites/$SUITE/RESULTS.md and suites/$SUITE/charts left unchanged" >&2
fi
