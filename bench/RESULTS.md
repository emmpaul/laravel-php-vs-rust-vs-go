# Benchmark results

```
date:        2026-12-02 18:41:33 EST
cpu:         Apple M3 Pro
cores:       12 logical, 12 physical (6 performance, 6 efficiency)
ram:         18 GiB
os:          macOS 27.0.1 (26A434), arm64
k6:          k6 v2.4.0 (commit/devel, go1.27.4, darwin/arm64)
apps:        php go rust
stages:      full (10 s ramp + 30 s hold at 50, 200, 500 VUs)
note:        k6, Postgres and the app share this machine; compare the apps with each other, not as absolute capacity.
```

## health

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 12200 | 13.26 | 47.31 | 67.29 | 0.00 % | 249.8 | 984.7 |
| go | 88032 | 1.18 | 6.88 | 12.59 | 0.00 % | 89.0 | 443.2 |
| rust | 98026 | 1.31 | 5.09 | 8.16 | 0.00 % | 44.4 | 358.7 |

## read

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 2965 | 61.05 | 183.05 | 217.22 | 0.00 % | 204.3 | 777.6 |
| go | 13893 | 9.80 | 53.96 | 85.02 | 0.00 % | 126.3 | 492.9 |
| rust | 15541 | 11.01 | 39.31 | 45.72 | 0.00 % | 109.8 | 301.1 |

## mixed

| App | Requests/s | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak RSS (MB) | Mean CPU (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| php | 2992 | 61.09 | 186.98 | 226.06 | 0.00 % | 203.8 | 756.6 |
| go | 11352 | 11.22 | 69.03 | 111.50 | 0.00 % | 115.3 | 424.3 |
| rust | 12090 | 13.72 | 48.66 | 60.12 | 0.00 % | 106.6 | 257.9 |

Requests/s and latency cover the whole scenario, ramps included; latency is that of successful responses. Error rate counts every status other than 200/201/204 plus timeouts and connection failures. Peak RSS sums the server's whole process tree; mean CPU is in % of one core (100 = one core fully busy). k6 and Postgres run on the same machine as the app, so these numbers compare the three apps with each other; they are not absolute capacity figures.
