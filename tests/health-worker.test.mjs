import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/worker.js';

const TOKEN = 'test-token-0123456789abcdef';
const ORIGIN = 'https://rainrespite.github.io';

class KV {
  values = new Map();
  async get(key) { return this.values.get(key) ?? null; }
  async put(key, value) { this.values.set(key, value); }
}

function env(overrides = {}) {
  return { SYNC_TOKEN: TOKEN, ALLOWED_ORIGINS: ORIGIN, HEALTH: new KV(), ...overrides };
}

const payload = {
  format: 'rainlift-health',
  version: 1,
  timeZone: 'Asia/Shanghai',
  exportedAt: '2026-11-30T08:00:00+08:00',
  records: [{
    id: 'worker-test-step',
    type: 'steps',
    source: { name: '合成测试 iPhone' },
    start: '2026-11-30T07:00:00+08:00',
    end: '2026-11-30T07:30:00+08:00',
    unit: 'count',
    value: 321,
    aggregation: 'sample'
  }]
};

const request = (path, { method = 'GET', token = TOKEN, body, origin, headers = {} } = {}) => new Request('https://worker.test' + path, {
  method,
  headers: {
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
    ...(origin ? { Origin: origin } : {}),
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...headers
  },
  body
});

const ingest = (data, options = {}) => worker.fetch(request('/ingest', { method: 'POST', body: JSON.stringify(data), ...options }), options.env ?? env());

test('ingest stores the latest payload and health returns it', async () => {
  const shared = env();
  const post = await ingest(payload, { env: shared });
  assert.equal(post.status, 200);
  const receipt = await post.json();
  assert.equal(receipt.ok, true);
  assert.equal(receipt.records, 1);

  const get = await worker.fetch(request('/health'), shared);
  assert.equal(get.status, 200);
  const envelope = await get.json();
  assert.equal(envelope.storedAt, receipt.storedAt);
  assert.deepEqual(envelope.payload, payload);
});

test('auth is required for ingest and health; unconfigured token fails closed', async () => {
  assert.equal((await ingest(payload, { token: null })).status, 401);
  assert.equal((await ingest(payload, { token: 'wrong' })).status, 401);
  assert.equal((await worker.fetch(request('/health', { token: 'wrong' }), env())).status, 401);
  assert.equal((await ingest(payload, { env: env({ SYNC_TOKEN: '' }) })).status, 401);
});

test('empty store returns 404 and malformed payloads are rejected without writing', async () => {
  const shared = env();
  assert.equal((await worker.fetch(request('/health'), shared)).status, 404);
  const bad = [{ ...payload, format: 'other' }, { ...payload, records: 'no' }, { ...payload, timeZone: undefined }, { ...payload, records: new Array(10001).fill(payload.records[0]) }];
  for (const data of bad) {
    const response = await ingest(data, { env: shared });
    assert.equal(response.status, 400);
  }
  assert.equal(await shared.HEALTH.get('health:latest'), null);
});

test('payloads over 2 MiB are rejected', async () => {
  const shared = env();
  const huge = JSON.stringify({ ...payload, padding: 'x'.repeat(2 * 1024 * 1024) });
  const response = await worker.fetch(request('/ingest', { method: 'POST', body: huge }), shared);
  assert.equal(response.status, 413);
  assert.equal(await shared.HEALTH.get('health:latest'), null);
});

test('CORS allows the configured origin only and preflights both methods', async () => {
  const shared = env();
  const preflight = await worker.fetch(request('/ingest', { method: 'OPTIONS', token: null, origin: ORIGIN }), shared);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  assert.match(preflight.headers.get('Access-Control-Allow-Methods'), /POST/);

  const foreign = await worker.fetch(request('/health', { token: TOKEN, origin: 'https://evil.test' }), shared);
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers.get('Access-Control-Allow-Origin'), null);

  const post = await ingest(payload, { env: shared, origin: ORIGIN });
  assert.equal(post.headers.get('Access-Control-Allow-Origin'), ORIGIN);
});

test('unsupported routes and methods return 404 or 405-free defaults', async () => {
  const shared = env();
  assert.equal((await worker.fetch(request('/unknown'), shared)).status, 404);
  assert.equal((await worker.fetch(request('/ingest'), shared)).status, 404);
});
