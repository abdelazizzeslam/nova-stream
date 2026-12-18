import type {
  LiveCategory,
  LiveStream,
  SeriesCategory,
  SeriesInfoResponse,
  SeriesItem,
  ShortEpgItem,
  VodCategory,
  VodInfoResponse,
  VodStream,
  XtreamAuthResponse,
} from '../types/iptv';
import {
  directHttpGet,
  isNativePlatform,
  isWebOsApp,
  resolveEffectiveProxyBase,
} from '../utils/platform';
import { sanitizeServerUrl } from '../utils/xtream';

function apiEndpoint(path: string, customProxyBase?: string): string {
  const base = resolveEffectiveProxyBase(customProxyBase);
  return `${base}${path}`;
}

async function postProxyJson<T>(
  path: string,
  body: Record<string, unknown>,
  customProxyBase?: string,
): Promise<T> {
  const res = await fetch(apiEndpoint(path, customProxyBase), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw { code: 'INVALID_JSON', message: 'Invalid JSON response' };
  }

  if (!res.ok) {
    const errObj = data as { code?: string; error?: string; detail?: string };
    throw {
      code: errObj?.code || (res.status === 401 ? 'UNAUTHORIZED' : 'UNREACHABLE'),
      message: errObj?.detail || errObj?.error || `HTTP ${res.status}`,
    };
  }

  return data as T;
}

function buildDirectXtreamUrl(
  serverUrl: string,
  username: string,
  password: string,
  action?: string,
  params?: Record<string, string | number>,
): string {
  const cleanBase = sanitizeServerUrl(serverUrl).replace(/\/player_api\.php$/i, '');
  const target = new URL(`${cleanBase}/player_api.php`);
  target.searchParams.set('username', username.trim());
  target.searchParams.set('password', password.trim());
  if (action) {
    target.searchParams.set('action', action);
  }
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && k !== 'username' && k !== 'password' && k !== 'action') {
        target.searchParams.set(k, String(v));
      }
    }
  }
  return target.toString();
}

const LARGE_NATIVE_ACTIONS = new Set([
  'get_live_streams',
  'get_vod_streams',
  'get_series',
  'get_live_categories',
  'get_vod_categories',
  'get_series_categories',
]);

async function callDirectXtream<T>(
  serverUrl: string,
  username: string,
  password: string,
  action?: string,
  params?: Record<string, string | number>,
): Promise<T> {
  const targetUrl = buildDirectXtreamUrl(serverUrl, username, password, action, params);
  const timeoutMs = action && LARGE_NATIVE_ACTIONS.has(action) ? 60_000 : 25_000;

  let res: { status: number; data: unknown };
  try {
    res = await directHttpGet(targetUrl, timeoutMs);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const parsedTarget = new URL(targetUrl);
    if (!/timeout|timed out/i.test(msg) && !parsedTarget.port) {
      try {
        parsedTarget.protocol = parsedTarget.protocol === 'http:' ? 'https:' : 'http:';
        res = await directHttpGet(parsedTarget.toString(), timeoutMs);
      } catch (altErr) {
        const altMsg = altErr instanceof Error ? altErr.message : String(altErr);
        if (/timeout|timed out/i.test(altMsg)) {
          throw { code: 'TIMEOUT', message: altMsg };
        }
        throw { code: 'UNREACHABLE', message: altMsg };
      }
    } else if (/timeout|timed out/i.test(msg)) {
      throw { code: 'TIMEOUT', message: msg };
    } else {
      throw { code: 'UNREACHABLE', message: msg };
    }
  }

  if (res.status === 401 || res.status === 403) {
    throw { code: 'UNAUTHORIZED', message: 'Invalid credentials' };
  }
  if (res.status < 200 || res.status >= 300) {
    throw { code: 'UNREACHABLE', message: `HTTP ${res.status}` };
  }

  if (typeof res.data === 'string') {
    try {
      return JSON.parse(res.data) as T;
    } catch {
      throw { code: 'INVALID_JSON', message: 'Malformed JSON from upstream' };
    }
  }
  if (res.data === null || res.data === undefined) {
    throw { code: 'INVALID_JSON', message: 'Empty response from upstream' };
  }
  return res.data as T;
}

export async function authenticateXtream(
  serverUrl: string,
  username: string,
  password: string,
  customProxyBase?: string,
): Promise<XtreamAuthResponse> {
  if (isNativePlatform()) {
    return callDirectXtream<XtreamAuthResponse>(serverUrl, username, password);
  }
  if (isWebOsApp()) {
    try {
      return await callDirectXtream<XtreamAuthResponse>(serverUrl, username, password);
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'UNAUTHORIZED' || code === 'EXPIRED') {
        throw err;
      }
      return postProxyJson<XtreamAuthResponse>(
        '/api/xtream',
        { serverUrl, username, password },
        customProxyBase,
      );
    }
  }
  return postProxyJson<XtreamAuthResponse>(
    '/api/xtream',
    { serverUrl, username, password },
    customProxyBase,
  );
}

export async function fetchXtreamAction<T>(
  serverUrl: string,
  username: string,
  password: string,
  action: string,
  params?: Record<string, string | number>,
  customProxyBase?: string,
): Promise<T> {
  if (isNativePlatform()) {
    return callDirectXtream<T>(serverUrl, username, password, action, params);
  }
  if (isWebOsApp()) {
    try {
      return await callDirectXtream<T>(serverUrl, username, password, action, params);
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'UNAUTHORIZED' || code === 'EXPIRED') {
        throw err;
      }
      return postProxyJson<T>(
        '/api/xtream',
        { serverUrl, username, password, action, params },
        customProxyBase,
      );
    }
  }
  return postProxyJson<T>(
    '/api/xtream',
    { serverUrl, username, password, action, params },
    customProxyBase,
  );
}

export const fetchLiveCategories = (
  serverUrl: string,
  username: string,
  password: string,
  proxyBase?: string,
) => fetchXtreamAction<LiveCategory[]>(serverUrl, username, password, 'get_live_categories', undefined, proxyBase);

export const fetchLiveStreams = (
  serverUrl: string,
  username: string,
  password: string,
  proxyBase?: string,
  categoryId?: string,
) =>
  fetchXtreamAction<LiveStream[]>(
    serverUrl,
    username,
    password,
    'get_live_streams',
    categoryId ? { category_id: categoryId } : undefined,
    proxyBase,
  );

export const fetchVodCategories = (
  serverUrl: string,
  username: string,
  password: string,
  proxyBase?: string,
) => fetchXtreamAction<VodCategory[]>(serverUrl, username, password, 'get_vod_categories', undefined, proxyBase);

export const fetchVodStreams = (
  serverUrl: string,
  username: string,
  password: string,
  proxyBase?: string,
  categoryId?: string,
) =>
  fetchXtreamAction<VodStream[]>(
    serverUrl,
    username,
    password,
    'get_vod_streams',
    categoryId ? { category_id: categoryId } : undefined,
    proxyBase,
  );

export const fetchVodInfo = (
  serverUrl: string,
  username: string,
  password: string,
  vodId: number,
  proxyBase?: string,
) =>
  fetchXtreamAction<VodInfoResponse>(
    serverUrl,
    username,
    password,
    'get_vod_info',
    { vod_id: vodId },
    proxyBase,
  );

export const fetchSeriesCategories = (
  serverUrl: string,
  username: string,
  password: string,
  proxyBase?: string,
) =>
  fetchXtreamAction<SeriesCategory[]>(
    serverUrl,
    username,
    password,
    'get_series_categories',
    undefined,
    proxyBase,
  );

export const fetchSeries = (
  serverUrl: string,
  username: string,
  password: string,
  proxyBase?: string,
  categoryId?: string,
) =>
  fetchXtreamAction<SeriesItem[]>(
    serverUrl,
    username,
    password,
    'get_series',
    categoryId ? { category_id: categoryId } : undefined,
    proxyBase,
  );

export const fetchSeriesInfo = (
  serverUrl: string,
  username: string,
  password: string,
  seriesId: number,
  proxyBase?: string,
) =>
  fetchXtreamAction<SeriesInfoResponse>(
    serverUrl,
    username,
    password,
    'get_series_info',
    { series_id: seriesId },
    proxyBase,
  );

export async function fetchShortEpg(
  serverUrl: string,
  username: string,
  password: string,
  streamId: number,
  proxyBase?: string,
): Promise<ShortEpgItem[]> {
  const res = await fetchXtreamAction<{ epg_listings?: ShortEpgItem[] }>(
    serverUrl,
    username,
    password,
    'get_short_epg',
    { stream_id: streamId, limit: 4 },
    proxyBase,
  );
  return Array.isArray(res?.epg_listings) ? res.epg_listings : [];
}

export async function fetchXmltvEpg(
  serverUrl: string,
  username: string,
  password: string,
  proxyBase?: string,
): Promise<string> {
  if (isNativePlatform()) {
    const cleanBase = sanitizeServerUrl(serverUrl).replace(/\/player_api\.php$/i, '');
    const target = new URL(`${cleanBase}/xmltv.php`);
    target.searchParams.set('username', username.trim());
    target.searchParams.set('password', password.trim());
    const res = await directHttpGet(target.toString(), 30_000);
    if (res.status < 200 || res.status >= 300) {
      throw { code: 'UNREACHABLE', message: `HTTP ${res.status}` };
    }
    return typeof res.data === 'string' ? res.data : String(res.data ?? '');
  }
  if (isWebOsApp()) {
    try {
      const cleanBase = sanitizeServerUrl(serverUrl).replace(/\/player_api\.php$/i, '');
      const target = new URL(`${cleanBase}/xmltv.php`);
      target.searchParams.set('username', username.trim());
      target.searchParams.set('password', password.trim());
      const res = await directHttpGet(target.toString(), 20_000);
      if (res.status >= 200 && res.status < 300) {
        return typeof res.data === 'string' ? res.data : String(res.data ?? '');
      }
    } catch {
      // Fall back to Render proxy on CORS/network errors
    }
  }
  const res = await fetch(apiEndpoint('/api/epg', proxyBase), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ serverUrl, username, password }),
  });
  if (!res.ok) {
    throw { code: 'UNREACHABLE', message: `HTTP ${res.status}` };
  }
  return res.text();
}

export async function fetchM3uPlaylist(url: string, proxyBase?: string): Promise<string> {
  if (isNativePlatform()) {
    const cleanUrl = sanitizeServerUrl(url);
    const res = await directHttpGet(cleanUrl, 20_000);
    if (res.status < 200 || res.status >= 300) {
      throw { code: 'UNREACHABLE', message: `HTTP ${res.status}` };
    }
    return typeof res.data === 'string' ? res.data : String(res.data ?? '');
  }
  if (isWebOsApp()) {
    try {
      const cleanUrl = sanitizeServerUrl(url);
      const res = await directHttpGet(cleanUrl, 18_000);
      if (res.status >= 200 && res.status < 300) {
        return typeof res.data === 'string' ? res.data : String(res.data ?? '');
      }
    } catch {
      // Fall back to Render proxy on CORS/network errors
    }
  }
  const res = await fetch(apiEndpoint('/api/m3u', proxyBase), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  if (!res.ok) {
    throw { code: 'UNREACHABLE', message: `HTTP ${res.status}` };
  }
  return res.text();
}

export async function createPairingSession(pairingBase?: string) {
  const res = await fetch(apiEndpoint('/api/pair/create', pairingBase), { method: 'POST' });
  if (!res.ok) throw new Error('Failed to create pairing session');
  return res.json() as Promise<{ code: string; expiresAt: number }>;
}

export async function getPairingStatus(code: string, pairingBase?: string) {
  const res = await fetch(apiEndpoint(`/api/pair/${encodeURIComponent(code)}/status`, pairingBase), {
    cache: 'no-store',
  });
  return res.json() as Promise<{
    status: 'pending' | 'completed' | 'expired' | 'not_found';
    expiresAt?: number;
    payload?:
      | { type: 'xtream'; name?: string; serverUrl: string; username: string; password: string }
      | { type: 'm3u'; name?: string; m3uUrl: string };
  }>;
}

export async function submitPairingCredentials(
  code: string,
  payload:
    | { type: 'xtream'; name?: string; serverUrl: string; username: string; password: string }
    | { type: 'm3u'; name?: string; m3uUrl: string },
  pairingBase?: string,
) {
  const res = await fetch(apiEndpoint(`/api/pair/${encodeURIComponent(code)}/submit`, pairingBase), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.reason || 'Pairing submit failed');
  }
  return res.json() as Promise<{ ok: boolean }>;
}

export async function ackPairingSession(code: string, pairingBase?: string) {
  await fetch(apiEndpoint(`/api/pair/${encodeURIComponent(code)}/ack`, pairingBase), {
    method: 'POST',
  }).catch(() => {});
}

export async function getNetworkInfo(pairingBase?: string) {
  const res = await fetch(apiEndpoint('/api/network-info', pairingBase));
  if (!res.ok) return { lanIps: [] as string[], port: 7860 };
  return res.json() as Promise<{ lanIps: string[]; port: number }>;
}
