// Load test for the mini-twitter API. One script, scenario chosen by env var.
//
//   BASE_URL=http://127.0.0.1:8001 SCENARIO=read SUMMARY_JSON=out.json k6 run suites/twitter/load.js
//
// Env:
//   BASE_URL      required, e.g. http://127.0.0.1:8001
//   SCENARIO      health | read | mixed (default read)
//   SUMMARY_JSON  path of the JSON summary to write (handleSummary data, plus a "bench" block)
//   WARMUP=1      warm-up instead: constant 20 VUs for 10 s on the read mix (SCENARIO ignored)
//   QUICK=1       smoke-test stages (2/4/6 VUs, about 9 s) instead of the benchmark stages
//
// Success is status 200, 201 or 204; every other outcome (other status, timeout, connection
// failure) counts in the `errors` Rate metric, and http_req_failed is configured to agree.
// Latency figures (p50/p95/p99) are those of successful requests, http_req_duration{expected_response:true}:
// a refused connection takes ~0 ms and would otherwise pull the percentiles down.
// No threshold can fail or abort the run: the thresholds below only make k6 keep per-endpoint
// sub-metrics in the summary.

import http from 'k6/http';
import { Rate } from 'k6/metrics';

const BASE = (__ENV.BASE_URL || '').replace(/\/+$/, '');
const WARMUP = __ENV.WARMUP === '1';
const QUICK = __ENV.QUICK === '1';
const SCENARIO = WARMUP ? 'warmup' : (__ENV.SCENARIO || 'read');

const MIX = { health: 'health', read: 'read', mixed: 'mixed', warmup: 'read' }[SCENARIO];
if (!MIX) throw new Error(`SCENARIO must be health, read or mixed, got "${SCENARIO}"`);

const ENDPOINTS = {
  health: ['health'],
  read: ['list_posts', 'show_post', 'timeline'],
  mixed: ['list_posts', 'show_post', 'timeline', 'create_post', 'follow'],
}[MIX];

const errors = new Rate('errors');

http.setResponseCallback(http.expectedStatuses(200, 201, 204));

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

function record(res, endpoint) {
  const ok = res.status === 200 || res.status === 201 || res.status === 204;
  errors.add(!ok, { endpoint });
}

function health() {
  record(http.get(`${BASE}/api/health`, GET_PARAMS('health', '/api/health')), 'health');
}

function readMix() {
  const r = Math.random();
  if (r < 0.5) {
    record(http.get(`${BASE}/api/posts?page=${rand(1, 50)}`, GET_PARAMS('list_posts', '/api/posts?page={1-50}')), 'list_posts');
  } else if (r < 0.8) {
    record(http.get(`${BASE}/api/posts/${rand(1, 50000)}`, GET_PARAMS('show_post', '/api/posts/{id}')), 'show_post');
  } else {
    record(http.get(`${BASE}/api/users/${rand(1, 1000)}/timeline`, GET_PARAMS('timeline', '/api/users/{id}/timeline')), 'timeline');
  }
}

function createPost() {
  const body = JSON.stringify({ user_id: rand(1, 1000), body: 'bench post' });
  record(http.post(`${BASE}/api/posts`, body, POST_PARAMS('create_post', 'POST /api/posts')), 'create_post');
}

function follow() {
  const target = rand(1, 1000);
  let follower = rand(1, 999);
  if (follower >= target) follower += 1; // uniform over 1..1000 minus the target
  const body = JSON.stringify({ follower_id: follower });
  record(http.post(`${BASE}/api/users/${target}/follow`, body, POST_PARAMS('follow', 'POST /api/users/{id}/follow')), 'follow');
}

export default function () {
  if (MIX === 'health') return health();
  if (MIX === 'read') return readMix();
  const r = Math.random();
  if (r < 0.9) return readMix();
  if (r < 0.98) return createPost();
  return follow();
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
