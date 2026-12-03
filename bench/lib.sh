#!/usr/bin/env bash
# Shared helpers for the bench/ scripts. Source it; do not run it.
# Works with the macOS system bash 3.2 and BSD userland (ps, lsof).
#
# The harness knows no suite: each script takes a suite name, and load_suite sources
# suites/<suite>/suite.sh, which declares everything suite-specific (README: "What a suite provides").
#
# Overrides (mainly to test the scripts with a stand-in server):
#   BENCH_DIR_PHP / BENCH_DIR_GO / BENCH_DIR_RUST     app directory (default suites/<suite>/<app>)
#   BENCH_PORT_PHP / BENCH_PORT_GO / BENCH_PORT_RUST  port (default 8001 / 8002 / 8003)
#   BENCH_SEED_CMD        command run as "<cmd> <app>" to reseed (default bench/seed.sh <suite> <app>)
#   BENCH_HEALTH_TIMEOUT  seconds to wait for /api/health after start (default 600)
#   BENCH_STOP_TIMEOUT    seconds between SIGTERM and SIGKILL when stopping (default 15)

BENCH_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BENCH_DIR="$BENCH_ROOT/bench"
SUITES_DIR="$BENCH_ROOT/suites"
# shellcheck disable=SC2034  # used by the scripts that source this file
ALL_APPS="php go rust"

log() { printf '[%s] %s\n' "$(date '+%H:%M:%S')" "$*"; }
err() { printf '[%s] ERROR: %s\n' "$(date '+%H:%M:%S')" "$*" >&2; }

upper() { printf '%s' "$1" | tr '[:lower:]' '[:upper:]'; }

# ---------------------------------------------------------------------------------------------
# Suites
# ---------------------------------------------------------------------------------------------

# Names of the directories of suites/ that hold a suite.sh, space separated.
list_suites() {
  local f out=""
  for f in "$SUITES_DIR"/*/suite.sh; do
    [ -f "$f" ] && out="$out $(basename "$(dirname "$f")")"
  done
  printf '%s' "${out# }"
}

# load_suite <usage> <name>: source suites/<name>/suite.sh and set SUITE and SUITE_DIR.
# A missing or unknown name prints the usage line and the suites found, and returns 2.
load_suite() {
  local usage="$1" name="${2:-}" name_ok
  if [ -z "$name" ]; then
    printf 'usage: %s\nsuites under suites/: %s\n' "$usage" "$(list_suites)" >&2
    return 2
  fi
  case "$name" in
    *[!A-Za-z0-9_-]*) name_ok=0 ;;
    *) name_ok=1 ;;
  esac
  if [ "$name_ok" -ne 1 ] || [ ! -f "$SUITES_DIR/$name/suite.sh" ]; then
    printf "unknown suite '%s'\nusage: %s\nsuites under suites/: %s\n" "$name" "$usage" "$(list_suites)" >&2
    return 2
  fi
  SUITE="$name"
  SUITE_DIR="$SUITES_DIR/$name"
  # shellcheck source=/dev/null  # the suite's file, chosen at run time
  . "$SUITE_DIR/suite.sh"
}

# suite_require VAR... : fail (return 2) if suite.sh left any of these variables empty.
suite_require() {
  local v bad=0
  for v in "$@"; do
    if [ -z "${!v:-}" ]; then
      err "suites/$SUITE/suite.sh does not set $v"
      bad=2
    fi
  done
  return $bad
}

# suite_files FILE... : fail (return 2) if any of these files is missing from suites/<suite>/.
suite_files() {
  local f bad=0
  for f in "$@"; do
    if [ ! -f "$SUITE_DIR/$f" ]; then
      err "suites/$SUITE/$f is missing"
      bad=2
    fi
  done
  return $bad
}

app_dir() {
  local var
  var="BENCH_DIR_$(upper "$1")"
  printf '%s' "${!var:-$SUITE_DIR/$1}"
}

app_port() {
  local var def
  case "$1" in php) def=8001 ;; go) def=8002 ;; rust) def=8003 ;; *) def="" ;; esac
  var="BENCH_PORT_$(upper "$1")"
  printf '%s' "${!var:-$def}"
}

app_url() { printf 'http://127.0.0.1:%s' "$(app_port "$1")"; }

valid_app() { case "$1" in php|go|rust) return 0 ;; *) return 1 ;; esac; }

require_tools() {
  local t missing=""
  for t in "$@"; do command -v "$t" >/dev/null 2>&1 || missing="$missing $t"; done
  if [ -n "$missing" ]; then err "missing required tools:$missing"; return 1; fi
}

now() { perl -MTime::HiRes=time -e 'printf "%.3f\n", time'; }

# PIDs listening on a TCP port (empty if free).
port_pids() { lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null | sort -u | tr '\n' ' '; }

port_free() { [ -z "$(port_pids "$1")" ]; }

describe_port() { lsof -nP -iTCP:"$1" -sTCP:LISTEN 2>/dev/null; }

# Refuse to go on if any app's port is taken. Usage: check_ports_free app...
check_ports_free() {
  local app port bad=0
  for app in "$@"; do
    port="$(app_port "$app")"
    if ! port_free "$port"; then
      err "port $port ($app) is already in use; stop whatever listens there first:"
      describe_port "$port" >&2
      bad=1
    fi
  done
  return $bad
}

# The PID and all its descendants, space separated (root first). Walks ppid links from one ps call.
tree_pids() {
  ps -A -o pid=,ppid= | awk -v root="$1" '
    { pid[NR] = $1; ppid[NR] = $2 }
    END {
      inset[root] = 1; out = root; changed = 1
      while (changed) {
        changed = 0
        for (i = 1; i <= NR; i++)
          if (!(pid[i] in inset) && (ppid[i] in inset)) { inset[pid[i]] = 1; out = out " " pid[i]; changed = 1 }
      }
      print out
    }'
}

# PIDs from the list that still exist (zombies count as gone).
alive_pids() {
  local p st out=""
  for p in "$@"; do
    st="$(ps -o stat= -p "$p" 2>/dev/null | tr -d ' ')"
    [ -n "$st" ] && [ "${st#Z}" = "$st" ] && out="$out $p"
  done
  printf '%s' "${out# }"
}

http_status() {
  curl -s -o /dev/null -w '%{http_code}' --max-time "${2:-2}" -H 'Accept: application/json' "$1" 2>/dev/null
}

# ---------------------------------------------------------------------------------------------
# App lifecycle. One app at a time: APP_NAME / APP_PID / APP_PGID describe it.
# ---------------------------------------------------------------------------------------------

APP_NAME=""
APP_PID=""
APP_PGID=""
APP_KNOWN_PIDS=""

# seed_app <app>: reload the suite's seed into the app's database (or run BENCH_SEED_CMD <app>).
seed_app() {
  if [ -n "${BENCH_SEED_CMD:-}" ]; then
    # shellcheck disable=SC2086  # the override is a command line, meant to be split
    $BENCH_SEED_CMD "$1"
  else
    "$BENCH_DIR/seed.sh" "$SUITE" "$1"
  fi
}

# start_app <app> <logfile>: migrate, reseed, start bench-start.sh in its own process group,
# wait for /api/health = 200. Returns non-zero (app stopped) on any failure.
start_app() {
  local app="$1" logfile="$2" dir port url timeout start elapsed code last_note f
  dir="$(app_dir "$app")"
  port="$(app_port "$app")"
  url="$(app_url "$app")"
  timeout="${BENCH_HEALTH_TIMEOUT:-600}"

  for f in bench-migrate.sh bench-start.sh; do
    if [ ! -x "$dir/$f" ]; then err "$app: $dir/$f is missing or not executable"; return 1; fi
  done
  if ! port_free "$port"; then
    err "$app: port $port is already in use, refusing to start:"
    describe_port "$port" >&2
    return 1
  fi

  : > "$logfile"
  log "$app: migrating ($dir/bench-migrate.sh)"
  if ! (cd "$dir" && ./bench-migrate.sh) >> "$logfile" 2>&1; then
    err "$app: bench-migrate.sh failed; last lines of $logfile:"
    tail -n 30 "$logfile" >&2
    return 1
  fi
  log "$app: seeding"
  if ! seed_app "$app" >> "$logfile" 2>&1; then
    err "$app: seeding failed; last lines of $logfile:"
    tail -n 30 "$logfile" >&2
    return 1
  fi

  log "$app: starting ($dir/bench-start.sh), log in $logfile"
  # perl puts the server in a new process group, then execs: $! is the server's PID and PGID.
  (cd "$dir" && exec perl -e 'setpgrp(0, 0) or die "setpgrp: $!"; exec { $ARGV[0] } @ARGV or die "exec $ARGV[0]: $!"' ./bench-start.sh) >> "$logfile" 2>&1 < /dev/null &
  APP_NAME="$app"
  APP_PID=$!
  APP_PGID=$APP_PID
  APP_KNOWN_PIDS="$APP_PID"

  start=$(date +%s)
  last_note=$start
  while :; do
    code="$(http_status "$url/api/health" 2)"
    if [ "$code" = "200" ]; then
      APP_KNOWN_PIDS="$(tree_pids "$APP_PID")"
      log "$app: healthy on port $port after $(( $(date +%s) - start )) s (pid $APP_PID, tree: $APP_KNOWN_PIDS)"
      return 0
    fi
    if [ -z "$(alive_pids "$APP_PID")" ]; then
      err "$app: bench-start.sh exited before /api/health answered 200; last lines of $logfile:"
      tail -n 40 "$logfile" >&2
      stop_app
      return 1
    fi
    elapsed=$(( $(date +%s) - start ))
    if [ "$elapsed" -ge "$timeout" ]; then
      err "$app: /api/health did not answer 200 within $timeout s (last status: ${code:-none}); last lines of $logfile:"
      tail -n 40 "$logfile" >&2
      stop_app
      return 1
    fi
    if [ $(( $(date +%s) - last_note )) -ge 30 ]; then
      log "$app: still waiting for /api/health (${elapsed}s; first start may compile)"
      last_note=$(date +%s)
    fi
    sleep 1
  done
}

# stop_app: SIGTERM the process group and every PID of the tree (as seen now and at start),
# SIGKILL what is left after BENCH_STOP_TIMEOUT, then check the port is free.
stop_app() {
  [ -n "$APP_PID" ] || return 0
  local app="$APP_NAME" port pids left waited=0 limit="${BENCH_STOP_TIMEOUT:-15}" rc=0
  port="$(app_port "$app")"
  # Union of the current tree and the tree seen earlier (children may have been reparented).
  # shellcheck disable=SC2046,SC2086  # PID lists are meant to be split
  pids="$(printf '%s\n' $(tree_pids "$APP_PID") $APP_KNOWN_PIDS | sort -un | tr '\n' ' ')"
  log "$app: stopping (pgid $APP_PGID, pids $pids)"
  kill -TERM -- "-$APP_PGID" 2>/dev/null
  # shellcheck disable=SC2086
  kill -TERM $pids 2>/dev/null
  while :; do
    # shellcheck disable=SC2086
    left="$(alive_pids $pids)"
    [ -z "$left" ] && break
    if [ "$waited" -ge $(( limit * 10 )) ]; then
      log "$app: still running after ${limit}s, sending SIGKILL to $left"
      kill -KILL -- "-$APP_PGID" 2>/dev/null
      # shellcheck disable=SC2086
      kill -KILL $left 2>/dev/null
      sleep 1
      break
    fi
    sleep 0.1
    waited=$((waited + 1))
  done
  wait "$APP_PID" 2>/dev/null
  # shellcheck disable=SC2086
  left="$(alive_pids $pids)"
  if [ -n "$left" ]; then err "$app: processes survived SIGKILL: $left"; rc=1; fi
  waited=0
  while ! port_free "$port"; do
    if [ "$waited" -ge 100 ]; then
      err "$app: port $port is still in use after stopping the app:"
      describe_port "$port" >&2
      rc=1
      break
    fi
    sleep 0.1
    waited=$((waited + 1))
  done
  [ $rc -eq 0 ] && log "$app: stopped, port $port is free"
  APP_NAME="" APP_PID="" APP_PGID="" APP_KNOWN_PIDS=""
  return $rc
}

# ---------------------------------------------------------------------------------------------
# Resource sampler: once per second, RSS and CPU of the whole process tree of a PID.
# CSV columns: epoch_s, elapsed_s, procs, rss_kb (sum), cpu_time_s (sum of user+system time of
# the live processes), cpu_pct (CPU time used since the previous sample / wall time, 100 = one core).
# ---------------------------------------------------------------------------------------------

SAMPLER_PID=""
SAMPLER_STOP=""

sample_once() {
  ps -A -o pid=,ppid=,rss=,time= | awk -v root="$1" '
    function secs(t,   n, a, d, i, s) {
      d = 0
      if (index(t, "-")) { split(t, a, "-"); d = a[1]; t = a[2] }
      n = split(t, a, ":"); s = 0
      for (i = 1; i <= n; i++) s = s * 60 + a[i]
      return d * 86400 + s
    }
    { pid[NR] = $1; ppid[NR] = $2; rss[NR] = $3; tm[NR] = $4 }
    END {
      inset[root] = 1; changed = 1
      while (changed) {
        changed = 0
        for (i = 1; i <= NR; i++)
          if (!(pid[i] in inset) && (ppid[i] in inset)) { inset[pid[i]] = 1; changed = 1 }
      }
      n = 0; r = 0; c = 0
      for (i = 1; i <= NR; i++) if (pid[i] in inset) { n++; r += rss[i]; c += secs(tm[i]) }
      printf "%d %d %.2f\n", n, r, c
    }'
}

# start_sampler <root-pid> <csv>
start_sampler() {
  local root="$1" csv="$2"
  SAMPLER_STOP="$(mktemp "${TMPDIR:-/tmp}/bench-sampler.XXXXXX")"
  rm -f "$SAMPLER_STOP"
  (
    echo "epoch_s,elapsed_s,procs,rss_kb,cpu_time_s,cpu_pct"
    t0="$(now)"; prev_t=""; prev_c=""; tick=0
    while [ ! -e "$SAMPLER_STOP" ]; do
      t="$(now)"
      # shellcheck disable=SC2046  # three numbers, meant to be split
      set -- $(sample_once "$root")
      n="$1"; r="$2"; c="$3"
      if [ "${n:-0}" -eq 0 ]; then break; fi
      pct="$(awk -v t="$t" -v pt="$prev_t" -v c="$c" -v pc="$prev_c" 'BEGIN {
        if (pt == "" || t - pt <= 0) { print ""; exit }
        v = (c - pc) / (t - pt) * 100; if (v < 0) v = 0; printf "%.1f", v }')"
      awk -v t="$t" -v t0="$t0" -v n="$n" -v r="$r" -v c="$c" -v p="$pct" \
        'BEGIN { printf "%.3f,%.3f,%d,%d,%.2f,%s\n", t, t - t0, n, r, c, p }'
      prev_t="$t"; prev_c="$c"
      tick=$((tick + 1))
      # Sleep until the next whole second after t0.
      sleep "$(awk -v t0="$t0" -v k="$tick" -v t="$(now)" 'BEGIN { s = t0 + k - t; if (s < 0.05) s = 0.05; printf "%.3f", s }')"
    done
  ) > "$csv" &
  SAMPLER_PID=$!
}

stop_sampler() {
  [ -n "$SAMPLER_PID" ] || return 0
  touch "$SAMPLER_STOP"
  wait "$SAMPLER_PID" 2>/dev/null
  rm -f "$SAMPLER_STOP"
  SAMPLER_PID="" SAMPLER_STOP=""
}

# run_k6 <logfile> <k6 run arguments...>: runs k6 in the background and waits for it, so a
# signal sent to the calling script runs its trap at once instead of after k6 finishes.
# Environment for k6 (BASE_URL, SCENARIO...) is passed by the caller, e.g. VAR=x run_k6 ...
K6_PID=""
run_k6() {
  local logfile="$1" rc
  shift
  k6 run "$@" > "$logfile" 2>&1 < /dev/null &
  K6_PID=$!
  wait "$K6_PID"
  rc=$?
  K6_PID=""
  return $rc
}

# Called from the scripts' EXIT/INT/TERM traps.
cleanup_all() {
  if [ -n "$K6_PID" ]; then
    kill -TERM "$K6_PID" 2>/dev/null
    wait "$K6_PID" 2>/dev/null
    K6_PID=""
  fi
  stop_sampler
  stop_app
}
