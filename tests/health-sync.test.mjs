import test from 'node:test';
import assert from 'node:assert/strict';
import {HEALTH_SYNC_KEY,normalizeEndpoint,normalizeToken,readSyncConfig,writeSyncConfig,clearSyncConfig,syncEnvelope,fetchHealthSync} from '../dist/health-sync.js';
import {HEALTH_KEY} from '../dist/health.js';
import {Storage,createAppHarness} from './helpers/app-harness.mjs';

const TOKEN = '0123456789abcdef0123456789abcdef';
const ENDPOINT = 'https://sync.test';
const envelope = {
  format: 'rainlift-health',
  version: 1,
  timeZone: 'Asia/Shanghai',
  exportedAt: '2026-11-30T08:00:00+08:00',
  records: [{
    id: 'sync-test-step',
    type: 'steps',
    source: { name: '合成测试 iPhone' },
    start: '2026-11-30T07:00:00+08:00',
    end: '2026-11-30T07:30:00+08:00',
    unit: 'count',
    value: 321,
    aggregation: 'sample'
  }]
};
const response = (status = 200, body = { storedAt: '2026-11-30T00:10:00.000Z', payload: envelope }) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' }
});
const tick = () => new Promise(resolve => setImmediate(resolve));

test('endpoint and token validation reject unsafe values', () => {
  assert.equal(normalizeEndpoint('https://sync.test/'), 'https://sync.test');
  assert.equal(normalizeEndpoint('https://sync.test/path/'), 'https://sync.test/path');
  assert.equal(normalizeEndpoint('http://localhost:8787'), 'http://localhost:8787');
  assert.throws(() => normalizeEndpoint('http://sync.test'), /HTTPS/);
  assert.throws(() => normalizeEndpoint('https://user:pass@sync.test'), /账号/);
  assert.throws(() => normalizeEndpoint('https://sync.test?x=1'), /查询参数/);
  assert.throws(() => normalizeEndpoint('not a url'), /完整网址/);
  assert.equal(normalizeToken('  ' + TOKEN + '  '), TOKEN);
  assert.throws(() => normalizeToken('short'), /16/);
  assert.throws(() => normalizeToken(TOKEN.slice(0, 10) + ' ' + TOKEN.slice(10)), /空格/);
});

test('config survives a roundtrip, rejects corruption and clears', () => {
  const storage = new Storage();
  assert.equal(readSyncConfig(storage), null);
  const saved = writeSyncConfig(storage, { endpoint: ENDPOINT, token: TOKEN, autoImport: true });
  assert.equal(saved.autoImport, true);
  assert.deepEqual(readSyncConfig(storage), saved);
  storage.setItem(HEALTH_SYNC_KEY, '{broken');
  assert.equal(readSyncConfig(storage), null);
  storage.setItem(HEALTH_SYNC_KEY, JSON.stringify({ ...saved, token: 'short' }));
  assert.equal(readSyncConfig(storage), null);
  writeSyncConfig(storage, saved);
  clearSyncConfig(storage);
  assert.equal(storage.getItem(HEALTH_SYNC_KEY), null);
});

test('fetch uses the token, maps errors and never echoes secrets', async () => {
  let seen;
  const ok = await fetchHealthSync({ endpoint: ENDPOINT + '/', token: TOKEN }, {
    fetchImpl: async (url, options) => { seen = { url, options }; return response(); }
  });
  assert.equal(seen.url, 'https://sync.test/health');
  assert.equal(seen.options.method, 'GET');
  assert.equal(seen.options.headers.Authorization, 'Bearer ' + TOKEN);
  assert.deepEqual(ok.payload, envelope);
  assert.equal(ok.storedAt, '2026-11-30T00:10:00.000Z');

  const cases = [
    [response(401), /令牌/],
    [response(404, { error: 'no data yet' }), /还没有数据/],
    [response(500, { error: 'boom' }), /返回 500/],
    [new Response('not json', { status: 200 }), /有效 JSON/],
    [new Response(JSON.stringify({ payload: null }), { status: 200 }), /格式不正确/]
  ];
  for (const [fake, expected] of cases) await assert.rejects(fetchHealthSync({ endpoint: ENDPOINT, token: TOKEN }, { fetchImpl: async () => fake }), expected);

  await assert.rejects(fetchHealthSync({ endpoint: ENDPOINT, token: TOKEN }, { fetchImpl: async () => { throw Error('offline ' + TOKEN); } }), error => /无法连接/.test(error.message) && !error.message.includes(TOKEN));
});

test('fetch aborts on timeout', async () => {
  const impl = (url, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => {
    const error = Error('aborted');
    error.name = 'AbortError';
    reject(error);
  }));
  await assert.rejects(fetchHealthSync({ endpoint: ENDPOINT, token: TOKEN }, { fetchImpl: impl, timeoutMs: 10 }), /同步超时/);
});

test('opening the health page auto-fetches, previews, and imports only after confirmation', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url, options) => { calls++; assert.equal(options.headers.Authorization, 'Bearer ' + TOKEN); return response(); };
  try {
    const storage = new Storage();
    writeSyncConfig(storage, { endpoint: ENDPOINT, token: TOKEN, autoImport: false });
    const app = createAppHarness(null, { storage });
    app.action('health-open');
    await tick(); await tick();
    assert.equal(calls, 1);
    assert.match(app.modalHtml, /新增 1 条/);
    assert.equal(storage.getItem(HEALTH_KEY), null);
    app.modalAction('confirm');
    assert.equal(JSON.parse(storage.getItem(HEALTH_KEY)).records.length, 1);
    assert.ok(JSON.parse(storage.getItem(HEALTH_SYNC_KEY)).lastSyncAt);
  } finally { globalThis.fetch = original; }
});

test('auto-import stores records without a dialog and reports the counts', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => response();
  try {
    const storage = new Storage();
    writeSyncConfig(storage, { endpoint: ENDPOINT, token: TOKEN, autoImport: true });
    const app = createAppHarness(null, { storage });
    app.action('health-open');
    await tick(); await tick();
    assert.equal(app.modalOpen, false);
    assert.equal(JSON.parse(storage.getItem(HEALTH_KEY)).records.length, 1);
    assert.match(app.toast, /自动同步已导入 1 条/);
  } finally { globalThis.fetch = original; }
});

test('sync failures are shown without touching health data, and recent syncs are throttled', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return response(401, { error: 'unauthorized' }); };
  try {
    const storage = new Storage();
    writeSyncConfig(storage, { endpoint: ENDPOINT, token: TOKEN, autoImport: true });
    const app = createAppHarness(null, { storage });
    app.action('health-open');
    await tick(); await tick();
    assert.equal(calls, 1);
    assert.equal(storage.getItem(HEALTH_KEY), null);
    assert.match(app.html, /上次同步失败/);
    const saved = JSON.parse(storage.getItem(HEALTH_SYNC_KEY));
    assert.match(saved.lastError, /令牌/);

    writeSyncConfig(storage, { ...saved, lastSyncAt: new Date().toISOString(), lastError: null });
    app.action('health-open');
    await tick();
    assert.equal(calls, 1);
  } finally { globalThis.fetch = original; }
});

test('no configuration means no network traffic on the health page', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return response(); };
  try {
    const app = createAppHarness(null, { storage: new Storage() });
    app.action('health-open');
    await tick(); await tick();
    assert.equal(calls, 0);
    assert.doesNotMatch(app.html, /上次同步失败/);
  } finally { globalThis.fetch = original; }
});

test('saving the form validates locally before any request', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return response(); };
  try {
    const storage = new Storage();
    const app = createAppHarness(null, { storage });
    app.action('health-open');
    await app.change('health-sync-endpoint', 'http://insecure.test');
    await app.change('health-sync-token', 'short');
    app.action('health-sync-save');
    await tick();
    assert.equal(calls, 0);
    assert.match(app.toast, /同步设置未保存/);
    assert.equal(storage.getItem(HEALTH_SYNC_KEY), null);
  } finally { globalThis.fetch = original; }
});
