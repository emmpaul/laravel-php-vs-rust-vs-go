# shellcheck shell=bash disable=SC2034  # sourced by bench/lib.sh, which reads these variables
# Mini shop suite: what the bench/ harness needs to know about it. Plain bash assignments only.
# The suite's other files: SPEC.md, seed.sql, contract.js, load.js, and one app per stack in php/, go/, rust/.

# bench/seed.sh loads seed.sql into the database <DB_PREFIX>_<app> (shop_php, shop_go, shop_rust).
DB_PREFIX=shop

# bench/run.sh runs load.js once per scenario, in this order (passed as SCENARIO=<name>);
# bench/report.sh and the throughput and resources charts show them in this order.
# checkout runs before hot: the orders it creates are still there when hot runs (same for every app).
SCENARIOS="browse checkout hot"

# Scenarios drawn in the latency chart, one panel each.
LATENCY_SCENARIOS="browse checkout hot"

# bench/contract.sh saves these response bodies on every app and compares them across apps.
# One "name|path" per line; name is the file name of the saved body.
# Every order of user 1 has one item and every order of user 5 has five, so users_5_orders
# compares nested items in a list.
CONTRACT_URLS="products|/api/products
products_page7|/api/products?page=7
products_123|/api/products/123
orders_1|/api/orders/1
orders_5|/api/orders/5
users_1_orders|/api/users/1/orders
users_1_orders_page2|/api/users/1/orders?page=2
users_5_orders|/api/users/5/orders"

# What load.js does, for the run's machine.txt ("stages: full (...)") and the warm-up log line.
LOAD_STAGES="10 s ramp + 30 s hold at 50, 200, 500 VUs"
WARMUP_DESC="browse mix, 20 VUs, 10 s"

# Subtitle of the throughput chart. bench/charts.py appends what the data says about errors.
THROUGHPUT_SUBTITLE="Whole run including ramps to 50, 200 and 500 virtual users"

# Paragraph under the tables of RESULTS.md (bench/report.sh).
REPORT_NOTE="Requests/s and latency cover the whole scenario, ramps included; latency is that of successful responses. Error rate counts every status other than 200/201 plus timeouts and connection failures; a 409 (stock shortage) counts as an error, since the seeded stock is large enough that no order can run short. Peak RSS sums the server's whole process tree; mean CPU is in % of one core (100 = one core fully busy). k6 and Postgres run on the same machine as the app, so these numbers compare the three apps with each other; they are not absolute capacity figures."
