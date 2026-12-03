// Contract test: every [C] behavior of the spec's inventory, against a freshly seeded database.
//
//   BASE_URL=http://127.0.0.1:8001 k6 run suites/twitter/contract.js
//
// One VU, one iteration. Read-only checks run first, then the writes, in an order that keeps
// every expected value of the spec true. Any failed check fails the run (threshold on `checks`).
// Covers the "Behaviors inventory" of the project spec.

import http from 'k6/http';
import { check } from 'k6';

const BASE = (__ENV.BASE_URL || '').replace(/\/+$/, '');

// 404 and 422 are expected answers in this script: keep http_req_failed meaningful.
http.setResponseCallback(http.expectedStatuses(200, 201, 204, 404, 422));

export function setup() {
  if (!BASE) throw new Error('BASE_URL is required, for example BASE_URL=http://127.0.0.1:8001');
}

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: { checks: ['rate==1'] },
  // Contract failures are reported by the checks; no request should be retried or redirected.
  maxRedirects: 0,
  // B-FOLLOW-06 sends its ten requests in one http.batch: let all ten run at once.
  batch: 10,
  batchPerHost: 10,
};

// ---------------------------------------------------------------------------------------------
// Fixture values from the spec (seed rules and contract.js fixture rules)
// ---------------------------------------------------------------------------------------------

const CREATOR = 1001; // every post is created as user 1001
const FOLLOWER = 1001; // every valid follow is 1001 -> 5
const TARGET = 5;
const NO_USER = 999999; // "naming no user"
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

// Seed post i: author ((i - 1) % 1000) + 1, body "Post number i", created 2026-01-01 00:00:00 + i s.
function seedPost(i) {
  const u = ((i - 1) % 1000) + 1;
  const created = new Date(Date.UTC(2026, 0, 1, 0, 0, 0) + i * 1000).toISOString().replace('.000Z', 'Z');
  return { id: i, body: `Post number ${i}`, created_at: created, user: { id: u, name: `User ${u}`, username: `user${u}` } };
}

// Inclusive descending id range, with a step.
function idsDown(from, to, step) {
  const out = [];
  for (let i = from; i >= to; i -= step || 1) out.push(i);
  return out;
}

function envelope(ids, page) {
  return { data: ids.map(seedPost), page, per_page: 20 };
}

// ---------------------------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------------------------

const GET_PARAMS = { headers: { Accept: 'application/json' } };
const POST_PARAMS = { headers: { Accept: 'application/json', 'Content-Type': 'application/json' } };

function exchange(method, path, payload, res) {
  const x = { method, path, payload, res, status: res.status, json: undefined, jsonError: null };
  const body = res.body;
  if (typeof body === 'string' && body.length > 0) {
    try {
      x.json = JSON.parse(body);
    } catch (e) {
      x.jsonError = String(e);
    }
  }
  return x;
}

function get(path) {
  return exchange('GET', path, undefined, http.get(BASE + path, GET_PARAMS));
}

function post(path, payload) {
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return exchange('POST', path, raw, http.post(BASE + path, raw, POST_PARAMS));
}

function batchPost(path, payload, n) {
  const raw = JSON.stringify(payload);
  const reqs = [];
  for (let i = 0; i < n; i++) reqs.push(['POST', BASE + path, raw, POST_PARAMS]);
  return http.batch(reqs).map((res) => exchange('POST', path, raw, res));
}

function header(res, name) {
  const h = res.headers || {};
  const want = name.toLowerCase();
  for (const k of Object.keys(h)) if (k.toLowerCase() === want) return h[k];
  return undefined;
}

function short(s, n) {
  if (s === null || s === undefined) return String(s);
  s = String(s);
  return s.length > n ? `${s.slice(0, n)}... (${s.length} chars)` : s;
}

function describe(x) {
  const lines = [`    request: ${x.method} ${BASE}${x.path}`];
  if (x.payload !== undefined) lines.push(`    request body: ${short(x.payload, 400)}`);
  lines.push(`    status: ${x.status}${x.res.error ? ` (${x.res.error})` : ''}`);
  lines.push(`    content-type: ${header(x.res, 'Content-Type')}`);
  lines.push(`    response body: ${short(x.res.body, 1500)}`);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Assertion helpers: each returns a list of problems (empty = pass)
// ---------------------------------------------------------------------------------------------

function typeName(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

function show(v) {
  return `${short(JSON.stringify(v), 200)} (${typeName(v)})`;
}

// Strict deep equality: same key sets, same types (1 !== "1"), same array order.
function diff(actual, expected, path) {
  path = path || '$';
  if (typeName(actual) !== typeName(expected)) return [`${path}: expected ${show(expected)}, got ${show(actual)}`];
  if (Array.isArray(expected)) {
    if (actual.length !== expected.length) {
      return [`${path}: expected ${expected.length} items, got ${actual.length}`];
    }
    for (let i = 0; i < expected.length; i++) {
      const d = diff(actual[i], expected[i], `${path}[${i}]`);
      if (d.length) return d;
    }
    return [];
  }
  if (typeof expected === 'object' && expected !== null) {
    const ak = Object.keys(actual).sort();
    const ek = Object.keys(expected).sort();
    if (ak.join(',') !== ek.join(',')) return [`${path}: expected keys [${ek.join(', ')}], got [${ak.join(', ')}]`];
    for (const k of ek) {
      const d = diff(actual[k], expected[k], `${path}.${k}`);
      if (d.length) return d;
    }
    return [];
  }
  return actual === expected ? [] : [`${path}: expected ${show(expected)}, got ${show(actual)}`];
}

function isJsonResponse(x) {
  const p = [];
  const ct = header(x.res, 'Content-Type');
  if (!ct || !String(ct).toLowerCase().startsWith('application/json')) p.push(`Content-Type should start with application/json, got ${ct}`);
  if (x.json === undefined) p.push(x.jsonError ? `body is not valid JSON: ${x.jsonError}` : 'body is empty, expected JSON');
  return p;
}

function statusIs(x, want) {
  return x.status === want ? [] : [`status: expected ${want}, got ${x.status}`];
}

// Status + JSON content type + exact parsed body.
function jsonBodyIs(x, status, expected) {
  const p = statusIs(x, status).concat(isJsonResponse(x));
  if (p.length) return p;
  return diff(x.json, expected);
}

function postShape(p, path) {
  const out = [];
  if (typeName(p) !== 'object') return [`${path}: expected a post object, got ${show(p)}`];
  const keys = Object.keys(p).sort().join(',');
  if (keys !== 'body,created_at,id,user') out.push(`${path}: expected keys [body, created_at, id, user], got [${keys}]`);
  if (typeof p.id !== 'number' || !Number.isInteger(p.id)) out.push(`${path}.id: expected an integer number, got ${show(p.id)}`);
  if (typeof p.body !== 'string') out.push(`${path}.body: expected a string, got ${show(p.body)}`);
  if (typeof p.created_at !== 'string' || !TS_RE.test(p.created_at)) out.push(`${path}.created_at: expected YYYY-MM-DDTHH:MM:SSZ, got ${show(p.created_at)}`);
  const u = p.user;
  if (typeName(u) !== 'object') {
    out.push(`${path}.user: expected an object, got ${show(u)}`);
  } else {
    const uk = Object.keys(u).sort().join(',');
    if (uk !== 'id,name,username') out.push(`${path}.user: expected keys [id, name, username], got [${uk}]`);
    if (typeof u.id !== 'number' || !Number.isInteger(u.id)) out.push(`${path}.user.id: expected an integer number, got ${show(u.id)}`);
  }
  return out;
}

function every(list, fn) {
  for (const item of list) {
    const p = fn(item);
    if (p.length) return p;
  }
  return [];
}

function createdAtFormat(x) {
  const data = x.json && x.json.data;
  if (!Array.isArray(data)) return ['data is not an array'];
  return every(data.map((p, i) => [p, i]), ([p, i]) =>
    typeof p.created_at === 'string' && TS_RE.test(p.created_at) ? [] : [`data[${i}].created_at: expected YYYY-MM-DDTHH:MM:SSZ, got ${show(p.created_at)}`]);
}

function notFound(x) {
  const p = statusIs(x, 404).concat(isJsonResponse(x));
  if (p.length) return p;
  if (typeName(x.json) !== 'object') return [`expected a JSON object, got ${show(x.json)}`];
  const keys = Object.keys(x.json).sort().join(',');
  if (keys !== 'message') return [`expected keys [message], got [${keys}]`];
  return typeof x.json.message === 'string' ? [] : [`message: expected a string, got ${show(x.json.message)}`];
}

function invalid(x, fields) {
  const p = statusIs(x, 422).concat(isJsonResponse(x));
  if (p.length) return p;
  const j = x.json;
  if (typeName(j) !== 'object') return [`expected a JSON object, got ${show(j)}`];
  const keys = Object.keys(j).sort().join(',');
  if (keys !== 'errors,message') return [`expected top-level keys [errors, message], got [${keys}]`];
  if (typeof j.message !== 'string') return [`message: expected a string, got ${show(j.message)}`];
  if (typeName(j.errors) !== 'object') return [`errors: expected an object, got ${show(j.errors)}`];
  const got = Object.keys(j.errors).sort();
  const want = fields.slice().sort();
  if (got.join(',') !== want.join(',')) return [`errors keys: expected exactly [${want.join(', ')}], got [${got.join(', ')}]`];
  for (const k of got) {
    const v = j.errors[k];
    if (!Array.isArray(v) || v.length === 0 || v.some((m) => typeof m !== 'string')) {
      return [`errors.${k}: expected a non-empty array of strings, got ${show(v)}`];
    }
  }
  return [];
}

function emptyNoContent(x) {
  const p = statusIs(x, 204);
  if (x.res.body !== null && x.res.body !== undefined && x.res.body !== '') p.push(`body: expected empty, got ${show(x.res.body)}`);
  return p;
}

// ---------------------------------------------------------------------------------------------
// Check runner
// ---------------------------------------------------------------------------------------------

let failures = 0;

// Records one k6 check. `exchanges` are logged on failure; `assert` returns a list of problems.
function verify(name, exchanges, assert) {
  let problems;
  try {
    problems = assert();
  } catch (e) {
    problems = [`assertion threw: ${e && e.stack ? e.stack : e}`];
  }
  const ok = problems.length === 0;
  check(null, { [name]: () => ok });
  if (!ok) {
    failures++;
    const list = Array.isArray(exchanges) ? exchanges : [exchanges];
    console.error(`FAIL ${name}\n  ${problems.join('\n  ')}\n${list.map(describe).join('\n  --\n')}`);
  }
  return ok;
}

function firstId(path) {
  const x = get(path);
  const d = x.json && x.json.data;
  return { x, id: x.status === 200 && Array.isArray(d) ? (d.length ? d[0].id : null) : 'unavailable' };
}

// "Count unchanged" through the API: the first id of a list is the same after a rejected write.
function unchanged(name, path, before) {
  const after = firstId(path);
  verify(name, after.x, () =>
    before !== 'unavailable' && after.id === before ? [] : [`first id of ${path}: expected ${show(before)}, got ${show(after.id)}`]);
}

// ---------------------------------------------------------------------------------------------
// The contract
// ---------------------------------------------------------------------------------------------

function readChecks() {
  // B-HEALTH-01
  let x = get('/api/health');
  verify('B-HEALTH-01 GET /api/health returns 200 and exactly {"status":"ok"}', x, () => jsonBodyIs(x, 200, { status: 'ok' }));

  // B-LIST-01, B-LIST-04
  x = get('/api/posts');
  verify('B-LIST-01 GET /api/posts (no page) returns posts 50000 down to 49981, page 1, per_page 20', x,
    () => jsonBodyIs(x, 200, envelope(idsDown(50000, 49981), 1)));
  verify('B-LIST-04 first post of GET /api/posts is post 50000 with its author and created_at 2026-01-01T13:53:20Z', x, () => {
    const p = statusIs(x, 200).concat(isJsonResponse(x));
    if (p.length) return p;
    const d = x.json.data;
    if (!Array.isArray(d) || d.length === 0) return ['data is empty or not an array'];
    return diff(d[0], {
      id: 50000, body: 'Post number 50000', created_at: '2026-01-01T13:53:20Z',
      user: { id: 1000, name: 'User 1000', username: 'user1000' },
    }, '$.data[0]');
  });
  verify('B-LIST-04 every post of GET /api/posts has a created_at in YYYY-MM-DDTHH:MM:SSZ format', x, () => createdAtFormat(x));

  // B-LIST-02
  x = get('/api/posts?page=2500');
  verify('B-LIST-02 GET /api/posts?page=2500 returns posts 20 down to 1, page 2500', x,
    () => jsonBodyIs(x, 200, envelope(idsDown(20, 1), 2500)));

  // B-LIST-03
  x = get('/api/posts?page=2501');
  verify('B-LIST-03 GET /api/posts?page=2501 returns 200 with data [] and page 2501', x,
    () => jsonBodyIs(x, 200, { data: [], page: 2501, per_page: 20 }));

  // B-LIST-05
  for (const page of ['0', '-1', 'abc', '10001']) {
    const y = get(`/api/posts?page=${page}`);
    verify(`B-LIST-05 GET /api/posts?page=${page} returns 422 with errors keys exactly [page]`, y, () => invalid(y, ['page']));
  }

  // B-SHOW-01
  x = get('/api/posts/1');
  verify('B-SHOW-01 GET /api/posts/1 returns post 1 by user 1 created 2026-01-01T00:00:01Z', x,
    () => jsonBodyIs(x, 200, {
      id: 1, body: 'Post number 1', created_at: '2026-01-01T00:00:01Z',
      user: { id: 1, name: 'User 1', username: 'user1' },
    }));

  // B-SHOW-02
  for (const id of [String(NO_USER), '0', 'abc']) {
    const y = get(`/api/posts/${id}`);
    verify(`B-SHOW-02 GET /api/posts/${id} returns 404 with a message`, y, () => notFound(y));
  }

  // B-TL-01
  x = get('/api/users/1/timeline');
  verify('B-TL-01 GET /api/users/1/timeline returns posts 49021 down to 49002 (users 2..21), page 1', x,
    () => jsonBodyIs(x, 200, envelope(idsDown(49021, 49002), 1)));
  x = get('/api/users/1/timeline?page=50');
  verify('B-TL-01 GET /api/users/1/timeline?page=50 returns 20 posts, 21 down to 2', x,
    () => jsonBodyIs(x, 200, envelope(idsDown(21, 2), 50)));
  x = get('/api/users/1/timeline?page=51');
  verify('B-TL-01 GET /api/users/1/timeline?page=51 returns 200 with data [] and page 51', x,
    () => jsonBodyIs(x, 200, { data: [], page: 51, per_page: 20 }));

  // B-TL-03
  x = get(`/api/users/${FOLLOWER}/timeline`);
  verify('B-TL-03 GET /api/users/1001/timeline (follows nobody) returns 200 with data []', x,
    () => jsonBodyIs(x, 200, { data: [], page: 1, per_page: 20 }));

  // B-TL-04
  for (const id of [String(NO_USER), 'abc']) {
    const y = get(`/api/users/${id}/timeline`);
    verify(`B-TL-04 GET /api/users/${id}/timeline returns 404 with a message`, y, () => notFound(y));
  }

  // B-TL-05
  for (const page of ['0', '-1', 'abc', '10001']) {
    const y = get(`/api/users/1/timeline?page=${page}`);
    verify(`B-TL-05 GET /api/users/1/timeline?page=${page} returns 422 with errors keys exactly [page]`, y, () => invalid(y, ['page']));
  }

  // B-TL-06
  x = get(`/api/users/${NO_USER}/timeline?page=abc`);
  verify('B-TL-06 GET /api/users/999999/timeline?page=abc returns 404 (unknown user wins over a bad page)', x, () => notFound(x));
}

function createChecks() {
  const LATEST = '/api/posts';
  const base = firstId(LATEST);
  verify('B-CREATE-02 setup: GET /api/posts gives the latest post id 50000 before the writes', base.x,
    () => (base.id === 50000 ? [] : [`expected 50000, got ${show(base.id)}`]));

  // B-CREATE-02
  const userCases = [
    ['absent', { body: 'Contract post' }],
    ['null', { user_id: null, body: 'Contract post' }],
    ['"abc"', { user_id: 'abc', body: 'Contract post' }],
    [`${NO_USER} (no such user)`, { user_id: NO_USER, body: 'Contract post' }],
  ];
  for (const [label, payload] of userCases) {
    const y = post('/api/posts', payload);
    verify(`B-CREATE-02 POST /api/posts with user_id ${label} returns 422 with errors keys exactly [user_id]`, y, () => invalid(y, ['user_id']));
    unchanged(`B-CREATE-02 POST /api/posts with user_id ${label} creates no post`, LATEST, base.id);
  }

  // B-CREATE-03
  const bodyCases = [
    ['absent', { user_id: CREATOR }],
    ['null', { user_id: CREATOR, body: null }],
    ['"" (empty)', { user_id: CREATOR, body: '' }],
    ['"   " (spaces only)', { user_id: CREATOR, body: '   ' }],
    ['of 281 characters', { user_id: CREATOR, body: 'a'.repeat(281) }],
  ];
  for (const [label, payload] of bodyCases) {
    const y = post('/api/posts', payload);
    verify(`B-CREATE-03 POST /api/posts with body ${label} returns 422 with errors keys exactly [body]`, y, () => invalid(y, ['body']));
    unchanged(`B-CREATE-03 POST /api/posts with body ${label} creates no post`, LATEST, base.id);
  }

  // B-CREATE-06
  let x = post('/api/posts', {});
  verify('B-CREATE-06 POST /api/posts with {} returns 422 with errors keys exactly [body, user_id]', x, () => invalid(x, ['user_id', 'body']));
  unchanged('B-CREATE-06 POST /api/posts with {} creates no post', LATEST, base.id);

  const author = { id: CREATOR, name: 'User 1001', username: 'user1001' };
  let lastId = 50000;

  // Creates a post, checks the 201 body, then that GET /api/posts/{id} returns an equal body.
  function created(tag, label, payload, expectedBody) {
    const c = post('/api/posts', payload);
    const ok = verify(`${tag} POST /api/posts ${label} returns 201 with the post resource (new id, body as sent, author 1001)`, c, () => {
      const p = statusIs(c, 201).concat(isJsonResponse(c));
      if (p.length) return p;
      const shape = postShape(c.json, '$');
      if (shape.length) return shape;
      const out = diff(c.json.body, expectedBody, '$.body').concat(diff(c.json.user, author, '$.user'));
      if (c.json.id <= lastId) out.push(`$.id: expected a new id above ${lastId}, got ${c.json.id}`);
      return out;
    });
    if (!ok) return null;
    lastId = c.json.id;
    const g = get(`/api/posts/${c.json.id}`);
    verify(`${tag} GET /api/posts/{id} after POST ${label} returns a body equal to the 201 body`, [c, g], () => jsonBodyIs(g, 200, c.json));
    return c;
  }

  // B-CREATE-01
  const c1 = created('B-CREATE-01', 'with a valid body', { user_id: CREATOR, body: 'Hello from contract.js' }, 'Hello from contract.js');
  if (c1) {
    const l = get(LATEST);
    verify('B-CREATE-01 the created post is the first item of GET /api/posts', [c1, l], () => {
      const p = statusIs(l, 200).concat(isJsonResponse(l));
      if (p.length) return p;
      return diff(l.json.data && l.json.data[0], c1.json, '$.data[0]');
    });
  }

  // B-CREATE-04
  const e280 = 'é'.repeat(280);
  created('B-CREATE-04', 'with a body of 280 "é" (560 bytes)', { user_id: CREATOR, body: e280 }, e280);

  // B-CREATE-05
  created('B-CREATE-05', 'with body "  hi  "', { user_id: CREATOR, body: '  hi  ' }, '  hi  ');

  // B-CREATE-07
  const c7 = created('B-CREATE-07', 'with an extra key "id": 99', { id: 99, user_id: CREATOR, body: 'Extra key ignored' }, 'Extra key ignored');
  if (c7) {
    verify('B-CREATE-07 POST /api/posts ignores the extra "id": 99 (the new post id is not 99)', c7,
      () => (c7.json.id !== 99 ? [] : ['the new post got id 99']));
  }
  const p99 = get('/api/posts/99');
  verify('B-CREATE-07 post 99 is still the seed post after POST with "id": 99', p99, () => jsonBodyIs(p99, 200, seedPost(99)));
}

function followChecks() {
  const TL = `/api/users/${FOLLOWER}/timeline`;
  const followPath = `/api/users/${TARGET}/follow`;

  // B-FOLLOW-03
  for (const [label, payload] of [['a valid follower_id', { follower_id: FOLLOWER }], ['follower_id "abc"', { follower_id: 'abc' }]]) {
    const y = post(`/api/users/${NO_USER}/follow`, payload);
    verify(`B-FOLLOW-03 POST /api/users/999999/follow with ${label} returns 404 with a message`, y, () => notFound(y));
  }

  // User 1001 now has posts (created above) and follows nobody: its timeline is empty, and a
  // wrongly stored self-follow would make its own posts appear there.
  const base = firstId(TL);
  verify('B-FOLLOW-04 setup: user 1001 timeline is empty before the follow checks', base.x,
    () => (base.id === null ? [] : [`expected an empty timeline, got first id ${show(base.id)}`]));

  // B-FOLLOW-04
  const cases = [
    ['absent', {}],
    ['null', { follower_id: null }],
    ['"abc"', { follower_id: 'abc' }],
    [`${NO_USER} (no such user)`, { follower_id: NO_USER }],
  ];
  for (const [label, payload] of cases) {
    const y = post(followPath, payload);
    verify(`B-FOLLOW-04 POST /api/users/5/follow with follower_id ${label} returns 422 with errors keys exactly [follower_id]`, y,
      () => invalid(y, ['follower_id']));
    unchanged(`B-FOLLOW-04 POST /api/users/5/follow with follower_id ${label} leaves user 1001 timeline unchanged`, TL, base.id);
  }

  // B-FOLLOW-05
  const self = post(`/api/users/${FOLLOWER}/follow`, { follower_id: FOLLOWER });
  verify('B-FOLLOW-05 POST /api/users/1001/follow with follower_id 1001 (self-follow) returns 422 with errors keys exactly [follower_id]', self,
    () => invalid(self, ['follower_id']));
  unchanged('B-FOLLOW-05 rejected self-follow creates no follow (user 1001 timeline still empty)', TL, base.id);

  // B-FOLLOW-06 runs first among the valid follows so the ten concurrent requests race on the
  // first insert of the 1001 -> 5 row (a check-then-insert implementation would fail here).
  const batch = batchPost(followPath, { follower_id: FOLLOWER }, 10);
  batch.forEach((y, i) => {
    verify(`B-FOLLOW-06 concurrent follow request ${i + 1} of 10 (1001 -> 5, http.batch) returns 204 with an empty body`, y, () => emptyNoContent(y));
  });

  // Posts by user 5 are 5, 1005, ..., 49005: page 1 of the timeline is 49005 down to 30005.
  const expected = envelope(idsDown(49005, 30005, 1000), 1);

  // B-FOLLOW-01
  let x = post(followPath, { follower_id: FOLLOWER });
  verify('B-FOLLOW-01 POST /api/users/5/follow with follower_id 1001 returns 204 with an empty body', x, () => emptyNoContent(x));
  let t = get(TL);
  verify('B-FOLLOW-01 after following user 5, user 1001 timeline page 1 is posts 49005, 48005, ... 30005', [x, t],
    () => jsonBodyIs(t, 200, expected));

  // B-FOLLOW-02
  x = post(followPath, { follower_id: FOLLOWER });
  verify('B-FOLLOW-02 repeating POST /api/users/5/follow with follower_id 1001 returns 204 again with an empty body', x, () => emptyNoContent(x));
  t = get(TL);
  verify('B-FOLLOW-02 after the repeated follow, user 1001 timeline page 1 is unchanged (no duplicate posts)', [x, t],
    () => jsonBodyIs(t, 200, expected));
}

export default function () {
  try {
    readChecks();
    createChecks();
    followChecks();
  } catch (e) {
    check(null, { 'contract.js ran to the end without a script error': () => false });
    failures++;
    console.error(`FAIL contract.js stopped on a script error: ${e && e.stack ? e.stack : e}`);
  }
  if (failures > 0) console.error(`${failures} contract check(s) failed against ${BASE}`);
  else console.log(`All contract checks passed against ${BASE}`);
}
