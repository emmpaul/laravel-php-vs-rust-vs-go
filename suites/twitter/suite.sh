# shellcheck shell=bash disable=SC2034  # sourced by bench/lib.sh, which reads these variables
# Mini Twitter suite: what the bench/ harness needs to know about it. Plain bash assignments only.
# The suite's other files: seed.sql, contract.js, load.js, and one app per stack in php/, go/, rust/.

# bench/seed.sh loads seed.sql into the database <DB_PREFIX>_<app> (mt_php, mt_go, mt_rust).
DB_PREFIX=mt

# bench/run.sh runs load.js once per scenario, in this order (passed as SCENARIO=<name>);
# bench/report.sh and the throughput and resources charts show them in this order.
SCENARIOS="health read mixed"

# Scenarios drawn in the latency chart, one panel each.
LATENCY_SCENARIOS="read mixed"

# bench/contract.sh saves these response bodies on every app and compares them across apps.
# One "name|path" per line; name is the file name of the saved body.
CONTRACT_URLS="posts|/api/posts
posts_page7|/api/posts?page=7
posts_123|/api/posts/123
users_1_timeline|/api/users/1/timeline
users_1_timeline_page3|/api/users/1/timeline?page=3"

# What load.js does, for the run's machine.txt ("stages: full (...)") and the warm-up log line.
LOAD_STAGES="10 s ramp + 30 s hold at 50, 200, 500 VUs"
WARMUP_DESC="read mix, 20 VUs, 10 s"

# Subtitle of the throughput chart. bench/charts.py appends what the data says about errors.
THROUGHPUT_SUBTITLE="Whole run including ramps to 50, 200 and 500 virtual users"

# Paragraph under the tables of RESULTS.md (bench/report.sh).
REPORT_NOTE="Requests/s and latency cover the whole scenario, ramps included; latency is that of successful responses. Error rate counts every status other than 200/201/204 plus timeouts and connection failures. Peak RSS sums the server's whole process tree; mean CPU is in % of one core (100 = one core fully busy). k6 and Postgres run on the same machine as the app, so these numbers compare the three apps with each other; they are not absolute capacity figures."
