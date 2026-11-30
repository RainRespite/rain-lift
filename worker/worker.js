// Rain Lift health sync: stores the latest rainlift-health v1 payload in KV.
// The phone Shortcut POSTs here; the PWA reads with the same bearer token.
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_RECORDS = 10000;
const STORE_KEY = 'health:latest';
const DEFAULT_ORIGIN = 'https://rainrespite.github.io';
const encoder = new TextEncoder();

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }
});

function tokenMatches(request, env) {
  const expected = env.SYNC_TOKEN;
  if (typeof expected !== 'string' || expected.length < 16) return false;
  const header = request.headers.get('Authorization') ?? '';
  const a = encoder.encode(header);
  const b = encoder.encode('Bearer ' + expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function allowedOrigin(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin) return null;
  const list = (env.ALLOWED_ORIGINS || DEFAULT_ORIGIN).split(',').map(value => value.trim()).filter(Boolean);
  return list.includes(origin) ? origin : null;
}

const corsHeaders = origin => (origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {});

function preflight(origin) {
  return new Response(null, {
    status: 204,
    headers: {
      ...corsHeaders(origin),
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '86400'
    }
  });
}

function validatePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return '请求体必须是 JSON 对象。';
  if (payload.format !== 'rainlift-health' || payload.version !== 1) return '格式必须是 rainlift-health v1。';
  if (typeof payload.timeZone !== 'string' || typeof payload.exportedAt !== 'string') return '缺少时区或导出时间。';
  if (!Array.isArray(payload.records)) return 'records 必须是数组。';
  if (payload.records.length > MAX_RECORDS) return '记录超过 10000 条。';
  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = allowedOrigin(request, env);
    if (request.headers.get('Origin') && !origin) return json({ error: 'origin not allowed' }, 403);

    if (request.method === 'OPTIONS') return origin ? preflight(origin) : new Response(null, { status: 403 });
    const cors = corsHeaders(origin);

    if (url.pathname === '/' && request.method === 'GET') {
      return json({ ok: true, service: 'rainlift-health-sync' }, 200, cors);
    }

    if (url.pathname === '/health' && request.method === 'GET') {
      if (!tokenMatches(request, env)) return json({ error: 'unauthorized' }, 401, cors);
      const stored = await env.HEALTH.get(STORE_KEY);
      if (!stored) return json({ error: 'no data yet' }, 404, cors);
      return new Response(stored, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors } });
    }

    if (url.pathname === '/ingest' && request.method === 'POST') {
      if (!tokenMatches(request, env)) return json({ error: 'unauthorized' }, 401, cors);
      const declared = Number(request.headers.get('Content-Length'));
      if (Number.isFinite(declared) && declared > MAX_BYTES) return json({ error: 'payload too large' }, 413, cors);
      const raw = await request.text();
      const bytes = encoder.encode(raw).length;
      if (bytes > MAX_BYTES) return json({ error: 'payload too large' }, 413, cors);
      let payload;
      try { payload = JSON.parse(raw); } catch { return json({ error: 'invalid json' }, 400, cors); }
      const problem = validatePayload(payload);
      if (problem) return json({ error: problem }, 400, cors);
      const storedAt = new Date().toISOString();
      await env.HEALTH.put(STORE_KEY, JSON.stringify({ storedAt, bytes, payload }));
      return json({ ok: true, storedAt, bytes, records: payload.records.length }, 200, cors);
    }

    return json({ error: 'not found' }, 404, cors);
  }
};
