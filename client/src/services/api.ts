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
  DEFAULT_WEBOS_BACKEND_URL,
  directHttpGet,
  isNativePlatform,
  isWebOsApp,
  resolveEffectiveProxyBase,
} from '../utils/platform';
import {
  XTREAM_USER_AGENTS,
  buildXtreamCandidateBases,
  isBlockedHtmlResponse,
  isXtreamAuthFailed,
  isXtreamAuthSuccess,
  parseXtreamJson,
  sanitizeServerUrl,
} from '../utils/xtream';

const webDirectCapableOrigins = new Set<string>();
const webDirectFailedOrigins = new Set<string>();

function getOriginKey(urlStr: string): string {
  try {
    return new URL(urlStr).origin.toLowerCase();
  } catch {
    return urlStr.toLowerCase();
  }
}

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

  const resolvedBase = res.headers?.get?.('x-xtream-resolved-base') || '';
  const text = await res.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    if (res.status === 403 || res.status === 451) {
      throw {
        code: 'PROVIDER_BLOCKED',
        message: `HTTP ${res.status}`,
        upstreamStatus: res.status,
      };
    }
    throw { code: 'INVALID_JSON', message: 'Invalid JSON response' };
  }

  if (!res.ok) {
    const errObj = data as {
      code?: string;
      error?: string;
      detail?: string;
      upstreamStatus?: number;
    };
    throw {
      code:
        errObj?.code ||
        (res.status === 403 || res.status === 451 ? 'PROVIDER_BLOCKED' : 'UNREACHABLE'),
      message: errObj?.detail || errObj?.error || `HTTP ${res.status}`,
      upstreamStatus: errObj?.upstreamStatus ?? res.status,
    };
  }

  if (resolvedBase && data && typeof data === 'object' && !Array.isArray(data)) {
    return { ...(data as Record<string, unknown>), resolvedServerUrl: resolvedBase } as T;
  }

  return data as T;
}

function buildDirectXtreamUrlFromBase(
  baseUrl: string,
  username: string,
  password: string,
  action?: string,
  params?: Record<string, string | number>,
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '').replace(/\/player_api\.php$/i, '');
  const search = new URLSearchParams();
  search.set('username', username.trim());
  search.set('password', password.trim());
  if (action) {
    search.set('action', action);
  }
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && k !== 'username' && k !== 'password' && k !== 'action') {
        search.set(k, String(v));
      }
    }
  }
  return `${cleanBase}/player_api.php?${search.toString()}`;
}

const LARGE_NATIVE_ACTIONS = new Set([
  'get_live_streams',
  'get_vod_streams',
  'get_series',
  'get_live_categories',
  'get_vod_categories',
  'get_series_categories',
]);

function buildWebDirectCandidates(serverUrl: string): string[] {
  const sanitized = sanitizeServerUrl(serverUrl);
  const parsed = new URL(sanitized);
  const explicitPortMatch = /^https?:\/\/(?:\[[^\]]+\]|[^/:?#]+):(\d+)(?=[/?#]|$)/i.exec(sanitized);
  const explicitPort = explicitPortMatch ? explicitPortMatch[1] : '';
  const port = parsed.port || explicitPort;
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const pageProtocol =
    typeof window !== 'undefined' ? window.location?.protocol || '' : '';

  const candidates: string[] = [];
  const push = (u: string) => {
    if (!candidates.includes(u)) candidates.push(u);
  };

  if (parsed.protocol === 'https:') {
    push(sanitized);
    if (explicitPort === '443') {
      push(`https://${parsed.hostname}${cleanPath}`);
    }
  } else if (pageProtocol === 'https:') {
    // On HTTPS web pages, try HTTPS direct upgrade only for bare or :80 hosts (no mixed content)
    if (!port || port === '80') {
      push(`https://${parsed.hostname}${cleanPath}`);
    }
  } else {
    push(sanitized);
    if (!port || port === '80') {
      push(`https://${parsed.hostname}${cleanPath}`);
    }
  }
  return candidates;
}

async function tryWebDirectXtream<T>(
  serverUrl: string,
  username: string,
  password: string,
  action?: string,
  params?: Record<string, string | number>,
): Promise<T | null> {
  let candidates: string[];
  try {
    candidates = buildWebDirectCandidates(serverUrl);
  } catch {
    return null;
  }
  if (candidates.length === 0) {
    return null;
  }

  for (const candidateBase of candidates) {
    const originKey = getOriginKey(candidateBase);
    if (action && webDirectFailedOrigins.has(originKey)) {
      continue;
    }

    const isVerified = webDirectCapableOrigins.has(originKey);
    const timeoutMs =
      action && isVerified
        ? LARGE_NATIVE_ACTIONS.has(action)
          ? 60_000
          : 20_000
        : 5_000;

    const targetUrl = buildDirectXtreamUrlFromBase(candidateBase, username, password, action, params);
    try {
      const res = await directHttpGet(targetUrl, timeoutMs);
      if (res.status < 200 || res.status >= 300) {
        webDirectFailedOrigins.add(originKey);
        continue;
      }

      let parsed: unknown;
      if (typeof res.data === 'string') {
        if (isBlockedHtmlResponse(res.data)) {
          webDirectFailedOrigins.add(originKey);
          continue;
        }
        parsed = parseXtreamJson(res.data);
      } else if (res.data !== null && res.data !== undefined) {
        parsed = res.data;
      } else {
        webDirectFailedOrigins.add(originKey);
        continue;
      }

      if (!action) {
        const authObj = parsed as Partial<XtreamAuthResponse> | null;
        if (
          authObj &&
          typeof authObj === 'object' &&
          'user_info' in authObj &&
          isXtreamAuthSuccess(authObj.user_info)
        ) {
          webDirectCapableOrigins.add(originKey);
          webDirectFailedOrigins.delete(originKey);
          return { ...(authObj as Record<string, unknown>), resolvedServerUrl: candidateBase } as T;
        }
        // Keep trying /api/xtream proxy so IPTV User-Agent cascade can run
        continue;
      }

      webDirectCapableOrigins.add(originKey);
      webDirectFailedOrigins.delete(originKey);
      return parsed as T;
    } catch {
      webDirectFailedOrigins.add(originKey);
      continue;
    }
  }

  return null;
}

async function callDirectXtream<T>(
  serverUrl: string,
  username: string,
  password: string,
  action?: string,
  params?: Record<string, string | number>,
): Promise<T> {
  const candidates = buildXtreamCandidateBases(serverUrl);
  const userAgents: ReadonlyArray<string | undefined> = isNativePlatform()
    ? XTREAM_USER_AGENTS
    : [undefined];
  const timeoutMs = action
    ? LARGE_NATIVE_ACTIONS.has(action)
      ? 60_000
      : 25_000
    : 12_000;

  let lastAuthZero: unknown = null;
  let lastHttpBlocked: { status?: number; message: string } | null = null;
  let lastConnBlocked: { message: string } | null = null;
  let lastInvalidJson: string | null = null;
  let lastNetworkErr: { isTimeout: boolean; message: string } | null = null;

  for (const candidateBase of candidates) {
    const targetUrl = buildDirectXtreamUrlFromBase(candidateBase, username, password, action, params);
    for (const ua of userAgents) {
      let res: { status: number; data: unknown };
      try {
        res = await directHttpGet(targetUrl, timeoutMs, ua);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isTimeout = /timeout|timed out|abort/i.test(msg);
        if (/ECONNREFUSED|ECONNRESET|socket hang up/i.test(msg) && !lastConnBlocked) {
          lastConnBlocked = { message: msg };
        }
        lastNetworkErr = { isTimeout, message: msg };
        // Connection/TLS error is host/protocol level — move to next candidate base
        break;
      }

      if (res.status === 401 || res.status === 403 || res.status === 451) {
        lastHttpBlocked = { status: res.status, message: `HTTP ${res.status}` };
        continue;
      }
      if (res.status === 429 || res.status === 503) {
        lastHttpBlocked = { status: res.status, message: `HTTP ${res.status}` };
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        lastNetworkErr = { isTimeout: false, message: `HTTP ${res.status}` };
        if (res.status === 404 || res.status === 405) {
          break;
        }
        continue;
      }

      let parsed: unknown;
      if (typeof res.data === 'string') {
        if (isBlockedHtmlResponse(res.data)) {
          lastHttpBlocked = { status: res.status, message: 'Cloudflare/HTML block page returned' };
          continue;
        }
        try {
          parsed = parseXtreamJson(res.data);
        } catch {
          lastInvalidJson = 'Malformed JSON from upstream';
          continue;
        }
      } else if (res.data === null || res.data === undefined) {
        lastHttpBlocked = { status: res.status, message: 'Empty response from upstream' };
        continue;
      } else {
        parsed = res.data;
      }

      if (!action) {
        const authObj = parsed as Partial<XtreamAuthResponse> | null;
        if (
          authObj &&
          typeof authObj === 'object' &&
          'user_info' in authObj &&
          isXtreamAuthSuccess(authObj.user_info)
        ) {
          return { ...(authObj as Record<string, unknown>), resolvedServerUrl: candidateBase } as T;
        }
        if (
          authObj &&
          typeof authObj === 'object' &&
          'user_info' in authObj &&
          isXtreamAuthFailed(authObj.user_info)
        ) {
          lastAuthZero = authObj;
          continue;
        }
        lastInvalidJson = 'Missing user_info in Xtream response';
        continue;
      }

      return parsed as T;
    }
  }

  if (lastAuthZero) {
    return lastAuthZero as T;
  }
  if (lastHttpBlocked) {
    throw {
      code: 'PROVIDER_BLOCKED',
      message: lastHttpBlocked.message,
      ...(lastHttpBlocked.status !== undefined ? { upstreamStatus: lastHttpBlocked.status } : {}),
    };
  }
  if (lastInvalidJson) {
    throw { code: 'INVALID_JSON', message: lastInvalidJson };
  }
  if (lastConnBlocked) {
    throw {
      code: 'PROVIDER_BLOCKED',
      message: lastConnBlocked.message,
    };
  }
  if (lastNetworkErr) {
    throw {
      code: lastNetworkErr.isTimeout ? 'TIMEOUT' : 'UNREACHABLE',
      message: lastNetworkErr.message,
    };
  }
  throw { code: 'UNREACHABLE', message: 'Unable to reach Xtream server' };
}

function isTerminalAuthError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return code === 'INVALID_CREDENTIALS' || code === 'UNAUTHORIZED' || code === 'EXPIRED';
}

export async function authenticateXtream(
  serverUrl: string,
  username: string,
  password: string,
  customProxyBase?: string,
): Promise<XtreamAuthResponse> {
  if (isNativePlatform()) {
    try {
      return await callDirectXtream<XtreamAuthResponse>(serverUrl, username, password);
    } catch (directErr) {
      if (isTerminalAuthError(directErr)) {
        throw directErr;
      }
      try {
        return await postProxyJson<XtreamAuthResponse>(
          '/api/xtream',
          { serverUrl, username, password },
          customProxyBase || DEFAULT_WEBOS_BACKEND_URL,
        );
      } catch (proxyErr) {
        const proxyCode = (proxyErr as { code?: string } | null)?.code;
        const directCode = (directErr as { code?: string } | null)?.code;
        if (proxyCode === 'PROVIDER_BLOCKED' || directCode !== 'PROVIDER_BLOCKED') {
          throw proxyErr;
        }
        throw directErr;
      }
    }
  }
  if (isWebOsApp()) {
    try {
      return await callDirectXtream<XtreamAuthResponse>(serverUrl, username, password);
    } catch (err) {
      if (isTerminalAuthError(err)) {
        throw err;
      }
      return postProxyJson<XtreamAuthResponse>(
        '/api/xtream',
        { serverUrl, username, password },
        customProxyBase,
      );
    }
  }

  // Web: clear cached failures on a fresh login and try direct browser fetch from user's home IP first
  webDirectFailedOrigins.clear();
  const directWebRes = await tryWebDirectXtream<XtreamAuthResponse>(serverUrl, username, password);
  if (directWebRes) {
    return directWebRes;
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
    try {
      return await callDirectXtream<T>(serverUrl, username, password, action, params);
    } catch (directErr) {
      if (isTerminalAuthError(directErr)) {
        throw directErr;
      }
      return postProxyJson<T>(
        '/api/xtream',
        { serverUrl, username, password, action, params },
        customProxyBase || DEFAULT_WEBOS_BACKEND_URL,
      );
    }
  }
  if (isWebOsApp()) {
    try {
      return await callDirectXtream<T>(serverUrl, username, password, action, params);
    } catch (err) {
      if (isTerminalAuthError(err)) {
        throw err;
      }
      return postProxyJson<T>(
        '/api/xtream',
        { serverUrl, username, password, action, params },
        customProxyBase,
      );
    }
  }

  const directWebRes = await tryWebDirectXtream<T>(serverUrl, username, password, action, params);
  if (directWebRes !== null) {
    return directWebRes;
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
