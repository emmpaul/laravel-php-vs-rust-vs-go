# Benchmark results

```
date:        2026-12-02 21:22:14 EST
cpu:         Apple M3 Pro
cores:       12 logical, 12 physical (6 performance, 6 efficiency)
ram:         18 GiB
os:          macOS 27.0.1 (26A434), arm64
k6:          k6 v2.4.0 (commit/devel, go1.27.4, darwin/arm64)
apps:        php go rust
stages:      full (10 s ramp + 30 s hold at 50, 200, 500 VUs)
note:        k6, Postgres and the app share this machine; compare the apps with each other, not as absolute capacity.
```

## browse

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 3419 | 52.45 | 158.86 | 188.66 | 0.00 % | 251.3 | 814.9 |
| go | 15464 | 5.79 | 60.72 | 106.73 | 0.00 % | 144.2 | 460.7 |
| rust | 15091 | 7.49 | 65.80 | 75.92 | 0.00 % | 127.6 | 258.7 |

## checkout

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 1121 | 168.81 | 467.17 | 684.43 | 0.00 % | 219.5 | 505.1 |
| go | 3037 | 52.72 | 224.91 | 313.48 | 0.00 % | 132.5 | 313.4 |
| rust | 3271 | 56.25 | 158.76 | 208.15 | 0.00 % | 122.8 | 212.8 |

## hot

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 676 | 279.00 | 767.08 | 831.60 | 0.00 % | 200.0 | 195.0 |
| go | 1337 | 120.23 | 492.79 | 696.02 | 0.00 % | 104.6 | 103.1 |
| rust | 1413 | 121.02 | 413.77 | 521.03 | 0.00 % | 107.5 | 54.2 |

Requests/s and latency cover the whole scenario, ramps included; latency is that of successful responses. Error rate counts every status other than 200/201 plus timeouts and connection failures; a 409 (stock shortage) counts as an error, since the seeded stock is large enough that no order can run short. Peak RSS sums the server's whole process tree; mean CPU is in % of one core (100 = one core fully busy). k6 and Postgres run on the same machine as the app, so these numbers compare the three apps with each other; they are not absolute capacity figures.
