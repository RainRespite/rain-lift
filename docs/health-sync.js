// Opt-in bridge to a self-hosted Worker. Only used after the user configures
// an endpoint and token; the rest of the app stays local-only.
export const HEALTH_SYNC_KEY = 'rainlift.health.sync.v1';
const MAX_ENDPOINT = 500;
const MAX_TOKEN = 200;

const fail = message => { throw Error(message); };
const bounded = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

export function normalizeEndpoint(value) {
  if (!bounded(value, MAX_ENDPOINT)) fail('请填写同步服务地址。');
  let url;
  try { url = new URL(value.trim()); } catch { fail('同步服务地址必须是完整网址。'); }
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) fail('同步服务地址必须是 HTTPS（本机调试除外）。');
  if (url.username || url.password || url.search || url.hash) fail('同步服务地址不能包含账号、查询参数或片段。');
  return url.href.replace(/\/+$/, '');
}

export function normalizeToken(value) {
  const token = typeof value === 'string' ? value.trim() : '';
  if (token.length < 16 || token.length > MAX_TOKEN || /\s/.test(token)) fail('同步令牌应为 16–200 位且不含空格。');
  return token;
}

export function readSyncConfig(storage) {
  try {
    const raw = storage.getItem(HEALTH_SYNC_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null;
    return {
      endpoint: normalizeEndpoint(saved.endpoint),
      token: normalizeToken(saved.token),
      autoImport: saved.autoImport === true,
      lastSyncAt: typeof saved.lastSyncAt === 'string' ? saved.lastSyncAt : null,
      lastStoredAt: typeof saved.lastStoredAt === 'string' ? saved.lastStoredAt : null,
      lastError: typeof saved.lastError === 'string' && saved.lastError.length <= 300 ? saved.lastError : null
    };
  } catch { return null; }
}

export function writeSyncConfig(storage, config) {
  const next = {
    endpoint: normalizeEndpoint(config?.endpoint),
    token: normalizeToken(config?.token),
    autoImport: config?.autoImport === true,
    lastSyncAt: typeof config?.lastSyncAt === 'string' ? config.lastSyncAt : null,
    lastStoredAt: typeof config?.lastStoredAt === 'string' ? config.lastStoredAt : null,
    lastError: typeof config?.lastError === 'string' && config.lastError.length <= 300 ? config.lastError : null
  };
  storage.setItem(HEALTH_SYNC_KEY, JSON.stringify(next));
  return next;
}

export function clearSyncConfig(storage) {
  storage.removeItem(HEALTH_SYNC_KEY);
}

export function syncEnvelope(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('同步服务器返回格式不正确。');
  if (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload)) fail('同步服务器返回格式不正确。');
  return { payload: input.payload, storedAt: typeof input.storedAt === 'string' ? input.storedAt : null };
}

export async function fetchHealthSync(config, { fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  const endpoint = normalizeEndpoint(config?.endpoint);
  const token = normalizeToken(config?.token);
  if (typeof fetchImpl !== 'function') fail('当前浏览器不支持自动同步。');
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let response;
  try {
    response = await fetchImpl(endpoint + '/health', {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      signal: controller?.signal,
      cache: 'no-store'
    });
  } catch (error) {
    if (error?.name === 'AbortError') fail('同步超时，请检查网络后重试。');
    fail('无法连接同步服务器，请检查地址和网络。');
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (response.status === 401 || response.status === 403) fail('同步令牌不正确或请求被拒绝。');
  if (response.status === 404) fail('同步服务器还没有数据，请先运行一次快捷指令。');
  if (!response.ok) fail('同步服务器返回 ' + response.status + '，请稍后重试。');
  let body;
  try { body = await response.json(); } catch { fail('同步服务器返回的不是有效 JSON。'); }
  return syncEnvelope(body);
}
