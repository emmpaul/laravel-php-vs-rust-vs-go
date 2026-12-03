// Contract test: every [C] behavior of the inventory in suites/shop/SPEC.md, against a freshly
// seeded database.
//
//   BASE_URL=http://127.0.0.1:8001 k6 run suites/shop/contract.js
//
// One VU, one iteration. Read-only checks run first, then the writes, in the order the spec
// requires so every expected stock value stays true:
//   - products 1, 2, 20, 9001, 9002, 10001 and 10002 are used only where a behavior names them;
//   - every other accepted order, and every valid item added to a rejected request, uses only
//     products 100..199;
//   - B-ORDER-02 runs right after B-ORDER-01;
//   - B-STOCK-04 runs before any other accepted order touches product 10001.
// Every order except B-ORDER-03's is placed by user 1001; "naming no user" and "naming no product"
// mean 999999.
// "Nothing written" is checked through the API: the stock of every product named in the request
// (GET /api/products/{id}) and the first id of GET /api/users/1001/orders are the same before and
// after the request.
// Any failed check fails the run (threshold on `checks`). Each failure prints a line starting with
// "FAIL <behavior id>", the difference found, and the request and response involved.

import http from 'k6/http';
import { check } from 'k6';

const BASE = (__ENV.BASE_URL || '').replace(/\/+$/, '');

// 404, 409 and 422 are expected answers in this script: keep http_req_failed meaningful.
http.setResponseCallback(http.expectedStatuses(200, 201, 404, 409, 422));

export function setup() {
  if (!BASE) throw new Error('BASE_URL is required, for example BASE_URL=http://127.0.0.1:8001');
}

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: { checks: ['rate==1'] },
  // Contract failures are reported by the checks; no request should be retried or redirected.
  maxRedirects: 0,
  // B-STOCK-04 and B-STOCK-05 send 20 requests in one http.batch: let all 20 be in flight at once
  // (the default of 6 per host would serialize them).
  batch: 20,
  batchPerHost: 20,
};

// ---------------------------------------------------------------------------------------------
// Fixture values from the spec (seed rules and contract.js fixture rules)
// ---------------------------------------------------------------------------------------------

const BUYER = 1001; // every order is placed by user 1001 (it has no seeded order)
const BUYER_USER = { id: 1001, name: 'User 1001', username: 'user1001' };
const NO_ID = 999999; // "naming no user", "naming no product", unknown path ids
const ORDERS = '/api/orders';
const BUYER_ORDERS = `/api/users/${BUYER}/orders`;
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const SEED_STOCK = 1000000000;
const SEED_ORDERS = 40000; // new orders get ids above this
const SEED_ITEMS = 120000; // new order items get ids above this

// Order 1, exactly as the example in the spec's "Responses" section.
const ORDER_1 = {
  id: 1, total_cents: 24531, created_at: '2026-01-01T00:00:01Z',
  user: { id: 1, name: 'User 1', username: 'user1' },
  items: [
    { id: 1, quantity: 3, unit_price_cents: 8177, product: { id: 1021, name: 'Product 1021', price_cents: 8177 } },
  ],
};

// Seed product n (1..10000): price 100 + ((n * 37) % 9900) cents.
function seedPrice(n) {
  return 100 + ((n * 37) % 9900);
}

function seedProduct(n) {
  return { id: n, name: `Product ${n}`, price_cents: seedPrice(n), stock: SEED_STOCK };
}

function seedTime(seconds) {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, 0) + seconds * 1000).toISOString().replace('.000Z', 'Z');
}

function seedUser(u) {
  return { id: u, name: `User ${u}`, username: `user${u}` };
}

// Seed order i: user ((i - 1) % 1000) + 1, created i seconds after 2026-01-01, n = ((i - 1) % 5) + 1
// items; item k is product ((i * 7 + k * 1013) % 10000) + 1, quantity ((i + k) % 3) + 1. Item ids
// follow (i, k): blocks of five orders hold 15 items, and the order at position m = (i - 1) % 5 of
// its block starts after m * (m + 1) / 2 items of the block.
function seedOrder(i) {
  const m = (i - 1) % 5;
  const firstItem = 15 * Math.floor((i - 1) / 5) + (m * (m + 1)) / 2 + 1;
  const items = [];
  let total = 0;
  for (let k = 1; k <= m + 1; k++) {
    const pid = ((i * 7 + k * 1013) % 10000) + 1;
    const quantity = ((i + k) % 3) + 1;
    const price = seedPrice(pid);
    total += quantity * price;
    items.push({ id: firstItem + k - 1, quantity, unit_price_cents: price, product: { id: pid, name: `Product ${pid}`, price_cents: price } });
  }
  return { id: i, total_cents: total, created_at: seedTime(i), user: seedUser(((i - 1) % 1000) + 1), items };
}

// Inclusive descending id range, with a step.
function idsDown(from, to, step) {
  const out = [];
  for (let i = from; i >= to; i -= step || 1) out.push(i);
  return out;
}

function range(from, to) {
  const out = [];
  for (let i = from; i <= to; i++) out.push(i);
  return out;
}

function envelope(data, page) {
  return { data, page, per_page: 20 };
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

// All payloads in one http.batch (up to 20 in flight at once, see options).
function batchPost(path, payloads) {
  const raws = payloads.map((p) => JSON.stringify(p));
  const reqs = raws.map((raw) => ['POST', BASE + path, raw, POST_PARAMS]);
  return http.batch(reqs).map((res, i) => exchange('POST', path, raws[i], res));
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

function isInt(v) {
  return typeof v === 'number' && Number.isInteger(v);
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

// 404 and 409 bodies: exactly {"message": "<any text>"}.
function messageOnly(x, status) {
  const p = statusIs(x, status).concat(isJsonResponse(x));
  if (p.length) return p;
  if (typeName(x.json) !== 'object') return [`expected a JSON object, got ${show(x.json)}`];
  const keys = Object.keys(x.json).sort().join(',');
  if (keys !== 'message') return [`expected keys exactly [message] (no errors key), got [${keys}]`];
  return typeof x.json.message === 'string' ? [] : [`message: expected a string, got ${show(x.json.message)}`];
}

function notFound(x) {
  return messageOnly(x, 404);
}

function conflict(x) {
  return messageOnly(x, 409);
}

// 422 with a message and exactly these keys under errors, each a non-empty array of strings.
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

// Ids of the rows created so far: a created order must get ids above these.
const created = { order: SEED_ORDERS, item: SEED_ITEMS };

// A 201 order resource for user 1001. `want` lists the items in the order they were sent, each
// { product_id, quantity, price, name } with price the product's price_cents and name its name
// (default "Product <id>"); `total` is the expected
// total_cents. The order id must be new (above `floor.order`), the item ids new (above
// `floor.item`) and ascending, created_at in the contract format; everything else must equal the
// expected values exactly.
function orderCreated(x, want, total, floor) {
  const p = statusIs(x, 201).concat(isJsonResponse(x));
  if (p.length) return p;
  const j = x.json;
  if (typeName(j) !== 'object') return [`expected an order object, got ${show(j)}`];
  const keys = Object.keys(j).sort().join(',');
  if (keys !== 'created_at,id,items,total_cents,user') return [`$: expected keys [created_at, id, items, total_cents, user], got [${keys}]`];
  if (!isInt(j.id)) return [`$.id: expected an integer number, got ${show(j.id)}`];
  if (j.id <= floor.order) return [`$.id: expected a new order id above ${floor.order}, got ${j.id}`];
  if (typeof j.created_at !== 'string' || !TS_RE.test(j.created_at)) return [`$.created_at: expected YYYY-MM-DDTHH:MM:SSZ, got ${show(j.created_at)}`];
  if (!Array.isArray(j.items) || j.items.length !== want.length) {
    return [`$.items: expected an array of ${want.length} items, got ${show(j.items)}`];
  }
  const sentOrder = want.map((w) => w.product_id).join(', ');
  const gotOrder = j.items.map((it) => (it && it.product ? it.product.id : '?')).join(', ');
  if (gotOrder !== sentOrder) return [`$.items: expected the products in the order sent [${sentOrder}], got [${gotOrder}]`];
  let prev = floor.item;
  for (let i = 0; i < j.items.length; i++) {
    const id = j.items[i] && j.items[i].id;
    if (!isInt(id)) return [`$.items[${i}].id: expected an integer number, got ${show(id)}`];
    if (id <= prev) return [`$.items[${i}].id: expected a new item id above ${prev} (new ids, ascending), got ${id}`];
    prev = id;
  }
  return diff(j, {
    id: j.id,
    total_cents: total,
    created_at: j.created_at,
    user: BUYER_USER,
    items: want.map((w, i) => ({
      id: j.items[i].id,
      quantity: w.quantity,
      unit_price_cents: w.price,
      product: { id: w.product_id, name: w.name || `Product ${w.product_id}`, price_cents: w.price },
    })),
  });
}

function noteCreated(x) {
  if (x.status !== 201 || typeName(x.json) !== 'object') return;
  if (isInt(x.json.id) && x.json.id > created.order) created.order = x.json.id;
  for (const it of Array.isArray(x.json.items) ? x.json.items : []) {
    if (it && isInt(it.id) && it.id > created.item) created.item = it.id;
  }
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

// ---------------------------------------------------------------------------------------------
// "Nothing written": the stock of the named products and the first id of user 1001's orders,
// read through the API before and after a rejected request.
// ---------------------------------------------------------------------------------------------

function snapshot(productIds) {
  const exchanges = [];
  const l = get(BUYER_ORDERS);
  exchanges.push(l);
  const d = l.json && l.json.data;
  const s = {
    firstOrder: l.status === 200 && Array.isArray(d) ? (d.length ? d[0].id : null) : 'unavailable',
    stocks: {},
    exchanges,
  };
  for (const id of productIds) {
    const g = get(`/api/products/${id}`);
    exchanges.push(g);
    s.stocks[id] = g.status === 200 && g.json && isInt(g.json.stock) ? g.json.stock : 'unavailable';
  }
  return s;
}

function sameSnapshot(before, after, productIds) {
  const p = [];
  if (before.firstOrder === 'unavailable') p.push(`before the request, GET ${BUYER_ORDERS} did not answer 200 with a data array`);
  else if (after.firstOrder !== before.firstOrder) {
    p.push(`first id of GET ${BUYER_ORDERS}: ${show(before.firstOrder)} before, ${show(after.firstOrder)} after (an order was written)`);
  }
  for (const id of productIds) {
    if (before.stocks[id] === 'unavailable') p.push(`before the request, GET /api/products/${id} did not answer 200 with an integer stock`);
    else if (after.stocks[id] !== before.stocks[id]) {
      p.push(`stock of product ${id}: ${show(before.stocks[id])} before, ${show(after.stocks[id])} after`);
    }
  }
  return p;
}

// Integer product ids named by a request body, de-duplicated (unknown ids included: their GET
// answers 404, which the snapshot records as "unavailable" and the comparison reports).
function namedProducts(payload) {
  const ids = [];
  const items = payload && Array.isArray(payload.items) ? payload.items : [];
  for (const it of items) {
    const id = it && it.product_id;
    if (isInt(id) && id !== NO_ID && ids.indexOf(id) < 0) ids.push(id);
  }
  return ids;
}

// A POST /api/orders that must be rejected: checks the answer, then that nothing was written.
function rejected(tag, label, payload, outcome, assert) {
  const ids = namedProducts(payload);
  const before = snapshot(ids);
  const x = post(ORDERS, payload);
  verify(`${tag} POST /api/orders ${label} returns ${outcome}`, x, () => assert(x));
  const after = snapshot(ids);
  const what = ids.length ? `stock of product${ids.length > 1 ? 's' : ''} ${ids.join(', ')} and ` : '';
  verify(`${tag} POST /api/orders ${label} writes nothing (${what}first id of GET ${BUYER_ORDERS} unchanged)`,
    [x].concat(after.exchanges), () => sameSnapshot(before, after, ids));
  return x;
}

// A POST /api/orders that must be accepted: checks the 201 body against the expected items.
// Returns the exchange when the answer is a 201 with an integer id (even if the body differs, so
// the follow-up checks still run and report), else null.
function accepted(tag, label, payload, want, total) {
  const floor = { order: created.order, item: created.item };
  const x = post(ORDERS, payload);
  verify(`${tag} POST /api/orders ${label} returns 201 with the order resource (new id, user 1001, items in the order sent, total_cents ${total})`,
    x, () => orderCreated(x, want, total, floor));
  noteCreated(x);
  return x.status === 201 && x.json && isInt(x.json.id) ? x : null;
}

// Items of a request as { product_id, quantity, price } with the seed price of each product.
function priced(items) {
  return items.map((it) => ({ product_id: it.product_id, quantity: it.quantity, price: seedPrice(it.product_id) }));
}

function totalOf(want) {
  return want.reduce((s, w) => s + w.quantity * w.price, 0);
}

function statusCounts(xs) {
  const c = {};
  for (const x of xs) c[x.status] = (c[x.status] || 0) + 1;
  return c;
}

function countsText(c) {
  return Object.keys(c).sort().map((s) => `${c[s]} × ${s}`).join(', ') || 'none';
}

// One example exchange per distinct status, for a readable failure log.
function examplesByStatus(xs) {
  const seen = {};
  return xs.filter((x) => (seen[x.status] ? false : (seen[x.status] = true)));
}

// ---------------------------------------------------------------------------------------------
// The contract: read-only checks
// ---------------------------------------------------------------------------------------------

function readChecks() {
  // B-HEALTH-01
  let x = get('/api/health');
  verify('B-HEALTH-01 GET /api/health returns 200 and exactly {"status":"ok"}', x, () => jsonBodyIs(x, 200, { status: 'ok' }));

  // B-PLIST-01
  x = get('/api/products');
  verify('B-PLIST-01 GET /api/products (no page) returns products 1 to 20 in ascending id order, page 1, per_page 20', x,
    () => jsonBodyIs(x, 200, envelope(range(1, 20).map(seedProduct), 1)));
  verify('B-PLIST-01 first product of GET /api/products is {"id":1,"name":"Product 1","price_cents":137,"stock":1000000000}', x, () => {
    const p = statusIs(x, 200).concat(isJsonResponse(x));
    if (p.length) return p;
    const d = x.json.data;
    if (!Array.isArray(d) || d.length === 0) return ['data is empty or not an array'];
    return diff(d[0], { id: 1, name: 'Product 1', price_cents: 137, stock: 1000000000 }, '$.data[0]');
  });
  verify('B-PLIST-01 last product of GET /api/products has id 20 and price_cents 840', x, () => {
    const p = statusIs(x, 200).concat(isJsonResponse(x));
    if (p.length) return p;
    const d = x.json.data;
    if (!Array.isArray(d) || d.length === 0) return ['data is empty or not an array'];
    const last = d[d.length - 1] || {};
    return diff({ id: last.id, price_cents: last.price_cents }, { id: 20, price_cents: 840 }, `$.data[${d.length - 1}]`);
  });

  // B-PLIST-02
  x = get('/api/products?page=501');
  verify('B-PLIST-02 GET /api/products?page=501 returns exactly products 10001 (Limited product) and 10002 (Sold out product), page 501', x,
    () => jsonBodyIs(x, 200, envelope([
      { id: 10001, name: 'Limited product', price_cents: 500, stock: 5 },
      { id: 10002, name: 'Sold out product', price_cents: 700, stock: 0 },
    ], 501)));

  // B-PLIST-03
  x = get('/api/products?page=502');
  verify('B-PLIST-03 GET /api/products?page=502 returns 200 with data [] and page 502', x,
    () => jsonBodyIs(x, 200, { data: [], page: 502, per_page: 20 }));

  // B-PLIST-04
  for (const page of ['0', '-1', 'abc', '10001']) {
    const y = get(`/api/products?page=${page}`);
    verify(`B-PLIST-04 GET /api/products?page=${page} returns 422 with errors keys exactly [page]`, y, () => invalid(y, ['page']));
  }

  // B-PSHOW-01
  x = get('/api/products/10001');
  verify('B-PSHOW-01 GET /api/products/10001 returns {"id":10001,"name":"Limited product","price_cents":500,"stock":5}', x,
    () => jsonBodyIs(x, 200, { id: 10001, name: 'Limited product', price_cents: 500, stock: 5 }));
  x = get('/api/products/10000');
  verify('B-PSHOW-01 GET /api/products/10000 returns product 10000 with price_cents 3800', x,
    () => jsonBodyIs(x, 200, { id: 10000, name: 'Product 10000', price_cents: 3800, stock: 1000000000 }));

  // B-PSHOW-02
  for (const id of [String(NO_ID), '0', 'abc']) {
    const y = get(`/api/products/${id}`);
    verify(`B-PSHOW-02 GET /api/products/${id} returns 404 with a message`, y, () => notFound(y));
  }

  // B-OSHOW-01
  x = get('/api/orders/1');
  verify('B-OSHOW-01 GET /api/orders/1 equals the order resource example of the spec (user 1, 1 × item 1, product 1021, total 24531)', x,
    () => jsonBodyIs(x, 200, ORDER_1));
  x = get('/api/orders/5');
  verify('B-OSHOW-01 GET /api/orders/5 returns order 5 with its 5 items (ids 11 to 15) in ascending item id order', x,
    () => jsonBodyIs(x, 200, seedOrder(5)));
  verify('B-OSHOW-01 GET /api/orders/5 has 5 items', x, () => {
    const p = statusIs(x, 200).concat(isJsonResponse(x));
    if (p.length) return p;
    const items = x.json && x.json.items;
    return Array.isArray(items) && items.length === 5 ? [] : [`$.items: expected 5 items, got ${show(items)}`];
  });
  // Order 38005: item id order and product id order differ, so sorting items by product shows here.
  x = get('/api/orders/38005');
  verify('B-OSHOW-01 GET /api/orders/38005 returns items 114011 to 114015 with products 7049, 8062, 9075, 88, 1101 in that order', x, () => {
    const p = statusIs(x, 200).concat(isJsonResponse(x));
    if (p.length) return p;
    const items = x.json && x.json.items;
    if (!Array.isArray(items)) return [`$.items: expected an array, got ${show(items)}`];
    const gotItems = items.map((it) => (it ? it.id : undefined));
    const gotProducts = items.map((it) => (it && it.product ? it.product.id : undefined));
    const out = [];
    const wantItems = [114011, 114012, 114013, 114014, 114015];
    const wantProducts = [7049, 8062, 9075, 88, 1101];
    if (diff(gotItems, wantItems).length) out.push(`item ids: expected [${wantItems.join(', ')}], got ${show(gotItems)}`);
    if (diff(gotProducts, wantProducts).length) out.push(`product ids: expected [${wantProducts.join(', ')}], got ${show(gotProducts)}`);
    return out;
  });

  // B-OSHOW-02
  for (const id of [String(NO_ID), '0', 'abc']) {
    const y = get(`/api/orders/${id}`);
    verify(`B-OSHOW-02 GET /api/orders/${id} returns 404 with a message`, y, () => notFound(y));
  }

  // B-ULIST-01: user 1's orders are 1, 1001, ..., 39001, one item each.
  x = get('/api/users/1/orders');
  verify('B-ULIST-01 GET /api/users/1/orders returns orders 39001, 38001, ... 20001 (full order resources), page 1', x,
    () => jsonBodyIs(x, 200, envelope(idsDown(39001, 20001, 1000).map(seedOrder), 1)));
  x = get('/api/users/1/orders?page=2');
  verify('B-ULIST-01 GET /api/users/1/orders?page=2 returns orders 19001, 18001, ... 1001, 1 (full order resources), page 2', x,
    () => jsonBodyIs(x, 200, envelope(idsDown(19001, 1, 1000).map(seedOrder), 2)));
  verify('B-ULIST-01 last item of GET /api/users/1/orders?page=2 equals the order 1 example of the spec', x, () => {
    const p = statusIs(x, 200).concat(isJsonResponse(x));
    if (p.length) return p;
    const d = x.json.data;
    if (!Array.isArray(d) || d.length === 0) return ['data is empty or not an array'];
    return diff(d[d.length - 1], ORDER_1, `$.data[${d.length - 1}]`);
  });
  x = get('/api/users/1/orders?page=3');
  verify('B-ULIST-01 GET /api/users/1/orders?page=3 returns 200 with data [] and page 3', x,
    () => jsonBodyIs(x, 200, { data: [], page: 3, per_page: 20 }));

  // B-ULIST-02
  x = get(BUYER_ORDERS);
  verify('B-ULIST-02 GET /api/users/1001/orders (no orders yet) returns 200 with data [], page 1', x,
    () => jsonBodyIs(x, 200, { data: [], page: 1, per_page: 20 }));

  // B-ULIST-03
  for (const path of [`/api/users/${NO_ID}/orders`, '/api/users/abc/orders', `/api/users/${NO_ID}/orders?page=abc`, '/api/users/abc/orders?page=abc']) {
    const y = get(path);
    verify(`B-ULIST-03 GET ${path} returns 404 with a message`, y, () => notFound(y));
  }

  // B-ULIST-04
  for (const page of ['0', '-1', 'abc', '10001']) {
    const y = get(`/api/users/1/orders?page=${page}`);
    verify(`B-ULIST-04 GET /api/users/1/orders?page=${page} returns 422 with errors keys exactly [page]`, y, () => invalid(y, ['page']));
  }
}

// ---------------------------------------------------------------------------------------------
// The contract: rejected orders (nothing written), before any accepted order
// ---------------------------------------------------------------------------------------------

function rejectedOrderChecks() {
  const one = (productId, quantity) => ({ product_id: productId, quantity });
  const userOnly = (fields) => (x) => invalid(x, fields);

  // B-ORDER-03
  const validItems = [one(100, 1)];
  for (const [label, payload] of [
    ['absent', { items: validItems }],
    ['null', { user_id: null, items: validItems }],
    ['"abc"', { user_id: 'abc', items: validItems }],
    [`${NO_ID} (no such user)`, { user_id: NO_ID, items: validItems }],
  ]) {
    rejected('B-ORDER-03', `with user_id ${label}`, payload, '422 with errors keys exactly [user_id]', userOnly(['user_id']));
  }

  // B-ORDER-04
  for (const [label, payload] of [
    ['absent', { user_id: BUYER }],
    ['null', { user_id: BUYER, items: null }],
    ['[] (empty)', { user_id: BUYER, items: [] }],
    ['"abc"', { user_id: BUYER, items: 'abc' }],
    ['holding 11 valid items (products 106 to 116)', { user_id: BUYER, items: range(106, 116).map((p) => one(p, 1)) }],
  ]) {
    rejected('B-ORDER-04', `with items ${label}`, payload, '422 with errors keys exactly [items]', userOnly(['items']));
  }

  // B-ORDER-05: the bad item first, followed by one valid item.
  for (const [label, bad] of [
    ['absent', { product_id: 101 }],
    ['null', { product_id: 101, quantity: null }],
    ['"abc"', { product_id: 101, quantity: 'abc' }],
    ['0', one(101, 0)],
    ['-1', one(101, -1)],
    ['11', one(101, 11)],
  ]) {
    rejected('B-ORDER-05', `with the first item's quantity ${label} (then 1 × product 102)`, { user_id: BUYER, items: [bad, one(102, 1)] },
      '422 with errors keys exactly [items.0.quantity]', userOnly(['items.0.quantity']));
  }

  // B-ORDER-06: one valid item, then the bad item.
  for (const [label, bad] of [
    ['absent', { quantity: 1 }],
    ['null', { product_id: null, quantity: 1 }],
    ['"abc"', { product_id: 'abc', quantity: 1 }],
  ]) {
    rejected('B-ORDER-06', `with 1 × product 103, then an item whose product_id is ${label}`, { user_id: BUYER, items: [one(103, 1), bad] },
      '422 with errors keys exactly [items.1.product_id]', userOnly(['items.1.product_id']));
  }

  // B-ORDER-07
  rejected('B-ORDER-07', 'with product 104 at indexes 0 and 2 and product 105 at index 1',
    { user_id: BUYER, items: [one(104, 1), one(105, 1), one(104, 1)] },
    '422 with errors keys exactly [items.0.product_id, items.2.product_id]', userOnly(['items.0.product_id', 'items.2.product_id']));

  // B-ORDER-08
  rejected('B-ORDER-08', `with 1 × product 2 then 1 × product ${NO_ID} (no such product)`,
    { user_id: BUYER, items: [one(2, 1), one(NO_ID, 1)] },
    '422 with errors keys exactly [items.1.product_id]', userOnly(['items.1.product_id']));

  // B-ORDER-09
  rejected('B-ORDER-09', 'with {} (empty object)', {}, '422 with errors keys exactly [items, user_id]', userOnly(['user_id', 'items']));

  // B-ORDER-11: validation (the bad quantity) answers before the existence of products is looked up.
  rejected('B-ORDER-11', `with quantity 0 × product 100, then 1 × product ${NO_ID} (no such product)`,
    { user_id: BUYER, items: [one(100, 0), one(NO_ID, 1)] },
    '422 with errors keys exactly [items.0.quantity] (the unknown product is not reported)', userOnly(['items.0.quantity']));

  // B-STOCK-01
  rejected('B-STOCK-01', 'with 1 × product 10002 (stock 0)', { user_id: BUYER, items: [one(10002, 1)] },
    '409 with a message and no errors key', conflict);
  rejected('B-STOCK-01', 'with 6 × product 10001 (stock 5)', { user_id: BUYER, items: [one(10001, 6)] },
    '409 with a message and no errors key', conflict);

  // B-STOCK-02
  rejected('B-STOCK-02', 'with 1 × product 2 (fits) and 1 × product 10002 (stock 0)', { user_id: BUYER, items: [one(2, 1), one(10002, 1)] },
    '409 with a message and no errors key', conflict);

  // B-STOCK-06: unknown products (step 2) answer before the stock check (step 3).
  rejected('B-STOCK-06', `with 1 × product 10002 (stock 0), then 1 × product ${NO_ID} (no such product)`,
    { user_id: BUYER, items: [one(10002, 1), one(NO_ID, 1)] },
    '422 with errors keys exactly [items.1.product_id], not 409', userOnly(['items.1.product_id']));
}

// ---------------------------------------------------------------------------------------------
// The contract: accepted orders
// ---------------------------------------------------------------------------------------------

function acceptedOrderChecks() {
  // B-ORDER-01: 3 × product 20 and 2 × product 1, sent in the order [20, 1].
  const want01 = [
    { product_id: 20, quantity: 3, price: 840 },
    { product_id: 1, quantity: 2, price: 137 },
  ];
  const c = accepted('B-ORDER-01', '(user 1001: 3 × product 20, then 2 × product 1)',
    { user_id: BUYER, items: [{ product_id: 20, quantity: 3 }, { product_id: 1, quantity: 2 }] }, want01, 2794);
  if (c) {
    const g = get(`${ORDERS}/${c.json.id}`);
    verify('B-ORDER-01 GET /api/orders/{id} of the new order returns a body equal to the 201 body', [c, g], () => jsonBodyIs(g, 200, c.json));
    const l = get(BUYER_ORDERS);
    verify('B-ORDER-01 the new order is the first item of GET /api/users/1001/orders, equal to the 201 body', [c, l], () => {
      const p = statusIs(l, 200).concat(isJsonResponse(l));
      if (p.length) return p;
      return diff(l.json.data && l.json.data[0], c.json, '$.data[0]');
    });
  }

  // B-ORDER-02, immediately after B-ORDER-01.
  for (const [id, stock, label] of [
    [1, 999999998, 'product 1 has stock 999999998 (2 ordered)'],
    [20, 999999997, 'product 20 has stock 999999997 (3 ordered)'],
    [2, 1000000000, 'product 2 (not ordered) still has stock 1000000000'],
  ]) {
    const g = get(`/api/products/${id}`);
    verify(`B-ORDER-02 after B-ORDER-01, ${label}`, g,
      () => jsonBodyIs(g, 200, { id, name: `Product ${id}`, price_cents: seedPrice(id), stock }));
  }

  // B-ORDER-04: exactly 10 valid items is accepted (products 120 to 129, quantities 1, 2, 3, 1, ...).
  const ten = range(120, 129).map((p, i) => ({ product_id: p, quantity: (i % 3) + 1 }));
  const want04 = priced(ten);
  accepted('B-ORDER-04', 'with exactly 10 valid items (products 120 to 129)', { user_id: BUYER, items: ten }, want04, totalOf(want04));

  // B-ORDER-05: a quantity of exactly 10 is accepted.
  const q10 = [{ product_id: 130, quantity: 10 }, { product_id: 131, quantity: 1 }];
  const want05 = priced(q10);
  accepted('B-ORDER-05', 'with the first item\'s quantity 10 (10 × product 130, then 1 × product 131)',{ user_id: BUYER, items: q10 }, want05, totalOf(want05));

  // B-ORDER-10: extra keys are ignored.
  const want10 = priced([{ product_id: 150, quantity: 2 }]);
  const c10 = accepted('B-ORDER-10', 'with extra keys "id": 99, "total_cents": 1 and, in the item, "unit_price_cents": 1 (2 × product 150)',
    { id: 99, user_id: BUYER, total_cents: 1, items: [{ product_id: 150, quantity: 2, unit_price_cents: 1 }] }, want10, totalOf(want10));
  if (c10) {
    verify('B-ORDER-10 POST /api/orders ignores the extra "id": 99 (the new order id is not 99)', c10,
      () => (c10.json.id !== 99 ? [] : ['the new order got id 99']));
  }
}

// ---------------------------------------------------------------------------------------------
// The contract: concurrency (contract only)
// ---------------------------------------------------------------------------------------------

function concurrencyChecks() {
  // B-STOCK-04: 20 orders of 1 × product 10001 (stock 5) at the same time.
  const floor04 = { order: created.order, item: created.item };
  const limited = { user_id: BUYER, items: [{ product_id: 10001, quantity: 1 }] };
  const xs = batchPost(ORDERS, range(1, 20).map(() => limited));
  xs.forEach(noteCreated);
  const counts = statusCounts(xs);
  verify('B-STOCK-04 20 concurrent orders of 1 × product 10001 (stock 5, one http.batch) give exactly 5 × 201 and 15 × 409, no other status',
    examplesByStatus(xs), () => {
      const want = { 201: 5, 409: 15 };
      return countsText(counts) === countsText(want) ? [] : [`statuses: expected ${countsText(want)}, got ${countsText(counts)}`];
    });
  const ok201 = xs.filter((x) => x.status === 201);
  const want04 = [{ product_id: 10001, quantity: 1, price: 500, name: 'Limited product' }];
  const bad201 = ok201.map((x) => [x, orderCreated(x, want04, 500, floor04)]).filter(([, p]) => p.length);
  verify('B-STOCK-04 every 201 answer is an order of user 1001 holding 1 × product 10001 (Limited product) at 500 cents, total_cents 500',
    bad201.length ? [bad201[0][0]] : [], () => (bad201.length ? [`${bad201.length} of ${ok201.length} answers 201 differ; first: ${bad201[0][1].join('; ')}`] : []));
  const ids = ok201.map((x) => x.json && x.json.id);
  verify('B-STOCK-04 the 201 answers carry distinct order ids', ok201.slice(0, 1), () =>
    (new Set(ids).size === ids.length ? [] : [`order ids: ${ids.join(', ')}`]));
  const conflicts = xs.filter((x) => x.status === 409);
  const bad409 = conflicts.filter((x) => conflict(x).length);
  verify('B-STOCK-04 every 409 answer is {"message": ...} with no errors key', bad409.slice(0, 1),
    () => (bad409.length ? [`${bad409.length} of ${conflicts.length} answers 409 differ; first: ${conflict(bad409[0]).join('; ')}`] : []));

  // B-STOCK-03 (contract: B-STOCK-04's final state) and B-STOCK-04: stock 0, then one more order is 409.
  const g = get('/api/products/10001');
  verify('B-STOCK-03/B-STOCK-04 after the concurrent orders, GET /api/products/10001 shows stock 0', [g].concat(examplesByStatus(xs)),
    () => jsonBodyIs(g, 200, { id: 10001, name: 'Limited product', price_cents: 500, stock: 0 }));
  rejected('B-STOCK-03/B-STOCK-04', 'with 1 × product 10001 once its stock is 0', limited, '409 with a message and no errors key', conflict);

  // B-STOCK-05: 20 orders at the same time, 10 × [9001, 9002] and 10 × [9002, 9001], alternating.
  const floor05 = { order: created.order, item: created.item };
  const ab = [{ product_id: 9001, quantity: 1 }, { product_id: 9002, quantity: 1 }];
  const ba = [{ product_id: 9002, quantity: 1 }, { product_id: 9001, quantity: 1 }];
  const sent = range(1, 20).map((i) => (i % 2 ? ab : ba));
  const ys = batchPost(ORDERS, sent.map((items) => ({ user_id: BUYER, items })));
  ys.forEach(noteCreated);
  const counts05 = statusCounts(ys);
  verify('B-STOCK-05 20 concurrent orders, 10 × [product 9001, product 9002] and 10 × [product 9002, product 9001] (one http.batch), all return 201',
    examplesByStatus(ys), () => (countsText(counts05) === countsText({ 201: 20 }) ? [] : [`statuses: expected 20 × 201, got ${countsText(counts05)}`]));
  const bad05 = ys.map((y, i) => [y, y.status === 201 ? orderCreated(y, priced(sent[i]), 12911, floor05) : []]).filter(([, p]) => p.length);
  verify('B-STOCK-05 every 201 answer holds its two items in the order sent, unit prices 6437 and 6474, total_cents 12911',
    bad05.length ? [bad05[0][0]] : [], () => (bad05.length ? [`${bad05.length} answers 201 differ; first: ${bad05[0][1].join('; ')}`] : []));
  for (const [id, price] of [[9001, 6437], [9002, 6474]]) {
    const p = get(`/api/products/${id}`);
    verify(`B-STOCK-05 after the 20 concurrent orders, GET /api/products/${id} shows stock 999999980`, p,
      () => jsonBodyIs(p, 200, { id, name: `Product ${id}`, price_cents: price, stock: 999999980 }));
  }
}

export default function () {
  try {
    readChecks();
    rejectedOrderChecks();
    acceptedOrderChecks();
    concurrencyChecks();
  } catch (e) {
    check(null, { 'contract.js ran to the end without a script error': () => false });
    failures++;
    console.error(`FAIL contract.js stopped on a script error: ${e && e.stack ? e.stack : e}`);
  }
  if (failures > 0) console.error(`${failures} contract check(s) failed against ${BASE}`);
  else console.log(`All contract checks passed against ${BASE}`);
}
