// Load test for the mini shop API. One script, scenario chosen by env var.
//
//   BASE_URL=http://127.0.0.1:8001 SCENARIO=browse SUMMARY_JSON=out.json k6 run suites/shop/load.js
//
// Env:
//   BASE_URL      required, e.g. http://127.0.0.1:8001
//   SCENARIO      browse | checkout | hot (default browse)
//   SUMMARY_JSON  path of the JSON summary to write (handleSummary data, plus a "bench" block)
//   WARMUP=1      warm-up instead: constant 20 VUs for 10 s on the browse mix (SCENARIO ignored)
//   QUICK=1       smoke-test stages (2/4/6 VUs, about 9 s) instead of the benchmark stages
//
// Scenarios (suites/shop/SPEC.md, "Benchmark"):
//   browse    40 % GET /api/products?page=1..500, 30 % GET /api/products/1..10000,
//             20 % GET /api/orders/1..40000, 10 % GET /api/users/1..1000/orders (page 1)
//   checkout  POST /api/orders: random user 1..1000, 1 to 5 distinct products of 11..10000,
//             each quantity 1..3
//   hot       POST /api/orders: random user 1..1000, 1 to 3 distinct products of 1..10 (a few hot
//             rows, so checkouts wait on each other's row locks), each quantity 1..3
//
// Success is status 200 or 201 only; every other outcome (other status, timeout, connection
// failure) counts in the `errors` Rate metric, and http_req_failed is configured to agree. A 409
// counts as an error: the seeded stock (1 000 000 000 per product) cannot run out under load, so a
// stock conflict is a defect.
// Latency figures (p50/p95/p99) are those of successful requests, http_req_duration{expected_response:true}:
// a refused connection takes ~0 ms and would otherwise pull the percentiles down.
// No threshold can fail or abort the run: the thresholds below only make k6 keep per-endpoint
// sub-metrics in the summary.

import http from 'k6/http';
import { Rate } from 'k6/metrics';

const BASE = (__ENV.BASE_URL || '').replace(/\/+$/, '');
const WARMUP = __ENV.WARMUP === '1';
const QUICK = __ENV.QUICK === '1';
const SCENARIO = WARMUP ? 'warmup' : (__ENV.SCENARIO || 'browse');

const MIX = { browse: 'browse', checkout: 'checkout', hot: 'hot', warmup: 'browse' }[SCENARIO];
if (!MIX) throw new Error(`SCENARIO must be browse, checkout or hot, got "${SCENARIO}"`);

const ENDPOINTS = {
  browse: ['list_products', 'show_product', 'show_order', 'user_orders'],
  checkout: ['place_order'],
  hot: ['place_order'],
}[MIX];

const errors = new Rate('errors');

http.setResponseCallback(http.expectedStatuses(200, 201));

const STAGES = QUICK
  ? [
      { duration: '1s', target: 2 }, { duration: '2s', target: 2 },
      { duration: '1s', target: 4 }, { duration: '2s', target: 4 },
      { duration: '1s', target: 6 }, { duration: '2s', target: 6 },
    ]
  : [
      { duration: '10s', target: 50 }, { duration: '30s', target: 50 },
      { duration: '10s', target: 200 }, { duration: '30s', target: 200 },
      { duration: '10s', target: 500 }, { duration: '30s', target: 500 },
    ];

const scenario = WARMUP
  ? { executor: 'constant-vus', vus: 20, duration: QUICK ? '2s' : '10s', gracefulStop: '10s' }
  : { executor: 'ramping-vus', startVUs: 0, stages: STAGES, gracefulRampDown: '5s', gracefulStop: '10s' };

const thresholds = {};
for (const e of ENDPOINTS) {
  thresholds[`http_req_duration{endpoint:${e},expected_response:true}`] = ['max>=0'];
  thresholds[`http_reqs{endpoint:${e}}`] = ['count>=0'];
  thresholds[`errors{endpoint:${e}}`] = ['rate>=0'];
}

export const options = {
  scenarios: { [SCENARIO]: scenario },
  thresholds,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  discardResponseBodies: true,
  // No sleep between requests: each iteration is one request.
};

export function setup() {
  if (!BASE) throw new Error('BASE_URL is required, for example BASE_URL=http://127.0.0.1:8001');
}

const GET_PARAMS = (endpoint, name) => ({ headers: { Accept: 'application/json' }, tags: { endpoint, name } });
const POST_PARAMS = (endpoint, name) => ({
  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  tags: { endpoint, name },
});

function rand(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

// `count` distinct integers drawn uniformly from min..max (count is at most 5, the range at least 10).
function distinct(count, min, max) {
  const out = [];
  while (out.length < count) {
    const v = rand(min, max);
    if (out.indexOf(v) < 0) out.push(v);
  }
  return out;
}

function record(res, endpoint) {
  const ok = res.status === 200 || res.status === 201;
  errors.add(!ok, { endpoint });
}

function browse() {
  const r = Math.random();
  if (r < 0.4) {
    record(http.get(`${BASE}/api/products?page=${rand(1, 500)}`, GET_PARAMS('list_products', '/api/products?page={1-500}')), 'list_products');
  } else if (r < 0.7) {
    record(http.get(`${BASE}/api/products/${rand(1, 10000)}`, GET_PARAMS('show_product', '/api/products/{id}')), 'show_product');
  } else if (r < 0.9) {
    record(http.get(`${BASE}/api/orders/${rand(1, 40000)}`, GET_PARAMS('show_order', '/api/orders/{id}')), 'show_order');
  } else {
    record(http.get(`${BASE}/api/users/${rand(1, 1000)}/orders`, GET_PARAMS('user_orders', '/api/users/{id}/orders')), 'user_orders');
  }
}

// One order of 1..maxItems distinct products of min..max, each quantity 1..3, by a random user.
function placeOrder(maxItems, min, max) {
  const items = distinct(rand(1, maxItems), min, max).map((product_id) => ({ product_id, quantity: rand(1, 3) }));
  const body = JSON.stringify({ user_id: rand(1, 1000), items });
  record(http.post(`${BASE}/api/orders`, body, POST_PARAMS('place_order', 'POST /api/orders')), 'place_order');
}

export default function () {
  if (MIX === 'browse') return browse();
  if (MIX === 'checkout') return placeOrder(5, 11, 10000);
  return placeOrder(3, 1, 10);
}

// ---------------------------------------------------------------------------------------------
// Summary: JSON file for report.sh, short text on stdout
// ---------------------------------------------------------------------------------------------

function ms(v) {
  return typeof v === 'number' ? `${v.toFixed(2)} ms` : 'n/a';
}

function pct(v) {
  return typeof v === 'number' ? `${(v * 100).toFixed(2)} %` : 'n/a';
}

function line(label, m, reqs, err) {
  const d = (m && m.values) || {};
  const r = (reqs && reqs.values) || {};
  const e = (err && err.values) || {};
  return `  ${label.padEnd(14)} reqs=${String(r.count ?? 'n/a').padEnd(9)} rps=${(typeof r.rate === 'number' ? r.rate.toFixed(1) : 'n/a').padEnd(9)}`
    + ` p50=${ms(d.med).padEnd(11)} p95=${ms(d['p(95)']).padEnd(11)} p99=${ms(d['p(99)']).padEnd(11)} errors=${pct(e.rate)}`;
}

export function handleSummary(data) {
  data.bench = { scenario: SCENARIO, base_url: BASE, quick: QUICK, warmup: WARMUP, endpoints: ENDPOINTS };
  const m = data.metrics;
  const out = [`\nscenario ${SCENARIO} against ${BASE}${QUICK ? ' (QUICK stages)' : ''}`];
  out.push(line('all', m['http_req_duration{expected_response:true}'], m.http_reqs, m.errors));
  for (const e of ENDPOINTS) {
    out.push(line(e, m[`http_req_duration{endpoint:${e},expected_response:true}`], m[`http_reqs{endpoint:${e}}`], m[`errors{endpoint:${e}}`]));
  }
  const files = { stdout: `${out.join('\n')}\n\n` };
  if (__ENV.SUMMARY_JSON) files[__ENV.SUMMARY_JSON] = JSON.stringify(data, null, 2);
  return files;
}
