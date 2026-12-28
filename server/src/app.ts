import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { rewriteHlsManifest, sanitizeUpstreamUrl } from './utils/hlsRewriter.js';
import {
  acknowledgePairingSession,
  createPairingSession,
  getPairingStatus,
  submitPairingSession,
  type PairingPayload,
} from './pairing.js';
import { getLanIpv4Addresses } from './network.js';
import {
  computeDeviceAccess,
  createSupabaseDeviceStoreFromEnv,
  hostMatchesSubscription,
  normalizeAppVersion,
  normalizeDeviceId,
  normalizeDeviceType,
  normalizePlatform,
  normalizeSubscriptionHost,
  normalizeSubscriptionUser,
  sanitizePlaylistLabel,
  signAdminToken,
  verifyAdminPassword,
  verifyAdminToken,
  type AppSettingsRecord,
  type DefaultMode,
  type DeviceRecord,
  type DeviceStatus,
  type DeviceStore,
} from './devices.js';

export interface ProxyAppOptions {
  clientDistPath?: string;
  port?: number;
  deviceStore?: DeviceStore | null;
  adminPassword?: string;
}

export const XTREAM_USER_AGENTS = [
  'IPTVSmartersPro',
  'Dalvik/2.1.0 (Linux; U; Android 11; TV Build/RTM1)',
  'VLC/3.0.20 LibVLC/3.0.20',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
] as const;

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const UPSTREAM_TIMEOUT_MS = 25_000;
const XTREAM_AUTH_ATTEMPT_TIMEOUT_MS = 12_000;
const LARGE_CATALOG_TIMEOUT_MS = 60_000;
const EXPLICIT_PORT_RE = /^https?:\/\/(?:\[[^\]]+\]|[^/:?#]+):(\d+)(?=[/?#]|$)/i;

export function buildXtreamCandidateBases(cleanBase: string): string[] {
  const sanitized = cleanBase.replace(/\/+$/, '');
  const explicitPortMatch = EXPLICIT_PORT_RE.exec(sanitized);
  const explicitPort = explicitPortMatch ? explicitPortMatch[1] : '';
  const parsed = new URL(sanitized);
  const protocol = parsed.protocol;
  const oppProtocol = protocol === 'https:' ? 'http:' : 'https:';
  const hostname = parsed.hostname;
  const port = parsed.port || explicitPort;
  const cleanPath = parsed.pathname.replace(/\/+$/, '');

  const candidates: string[] = [sanitized];
  const push = (url: string) => {
    if (!candidates.includes(url)) {
      candidates.push(url);
    }
  };

  if (port === '80' && protocol === 'http:') {
    push(`https://${hostname}${cleanPath}`);
    push(`http://${hostname}${cleanPath}`);
  } else if (port === '443' && protocol === 'https:') {
    push(`https://${hostname}${cleanPath}`);
    push(`http://${hostname}${cleanPath}`);
  } else if (port === '80' && protocol === 'https:') {
    push(`https://${hostname}${cleanPath}`);
    push(`http://${hostname}:80${cleanPath}`);
    push(`http://${hostname}${cleanPath}`);
  } else if (port === '443' && protocol === 'http:') {
    push(`https://${hostname}${cleanPath}`);
    push(`http://${hostname}${cleanPath}`);
  } else if (!port) {
    push(`${oppProtocol}//${hostname}${cleanPath}`);
  } else {
    push(`${oppProtocol}//${hostname}:${port}${cleanPath}`);
    push(`https://${hostname}${cleanPath}`);
    push(`http://${hostname}${cleanPath}`);
  }

  return candidates;
}

export function isBlockedHtmlResponse(rawText: string): boolean {
  const trimmed = (rawText ?? '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) return true;
  if (/^<(?:!doctype|html|head|body)\b/i.test(trimmed) || trimmed.startsWith('<')) {
    return true;
  }
  return /cloudflare|cf-browser-verification|just a moment|attention required|access denied|403 forbidden|error 1020|ray id/i.test(
    trimmed,
  );
}

export function parseXtreamJson(rawText: string): unknown {
  const cleaned = (rawText ?? '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new Error('Empty JSON response');
  }
  if (/^<(?:!doctype|html|head|body)\b/i.test(cleaned)) {
    throw new Error('HTML response instead of JSON');
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    const objStart = cleaned.indexOf('{');
    const arrStart = cleaned.indexOf('[');
    let start = -1;
    let end = -1;
    if (objStart !== -1 && (arrStart === -1 || objStart < arrStart)) {
      start = objStart;
      end = cleaned.lastIndexOf('}');
    } else if (arrStart !== -1) {
      start = arrStart;
      end = cleaned.lastIndexOf(']');
    }
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('Malformed JSON response');
  }
}

export function isXtreamAuthSuccess(userInfo?: { auth?: unknown } | null): boolean {
  return Boolean(
    userInfo &&
      (userInfo.auth === 1 || userInfo.auth === '1' || userInfo.auth === true),
  );
}

export function isXtreamAuthFailed(userInfo?: { auth?: unknown } | null): boolean {
  return Boolean(
    userInfo &&
      typeof userInfo === 'object' &&
      !isXtreamAuthSuccess(userInfo) &&
      (userInfo.auth === 0 || userInfo.auth === '0' || userInfo.auth === false),
  );
}
const LARGE_CATALOG_ACTIONS = new Set([
  'get_live_streams',
  'get_vod_streams',
  'get_series',
  'get_live_categories',
  'get_vod_categories',
  'get_series_categories',
]);
const STREAM_USER_AGENTS = [
  'IPTVSmartersPro',
  'VLC/3.0.20 LibVLC/3.0.20',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
] as const;

const UPSTREAM_HEADERS: Record<string, string> = {
  'User-Agent': DEFAULT_USER_AGENT,
  Accept: '*/*',
};

const MAX_STREAM_REDIRECTS = 8;
const STREAM_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const STREAM_ERROR_TTL_MS = 15_000;
const CONNECTION_LIMIT_RE =
  /connection\s+limit\s+reached|max(?:imum)?\s+connections?\s+reached|too\s+many\s+connections|user\s+already\s+connected/i;

export function isConnectionLimitText(text: string): boolean {
  if (!text) return false;
  return CONNECTION_LIMIT_RE.test(text);
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function isLiveSlotCandidate(urlStr: string): {
  isLive: boolean;
  isHlsSegment: boolean;
  upstreamHost: string;
} {
  try {
    const parsed = new URL(urlStr);
    const upstreamHost = parsed.host.toLowerCase();
    const isVodPath =
      /\/(?:movie|series)\//i.test(parsed.pathname) ||
      /\.(?:mp4|mkv|avi|mov|m4v|webm|ogv|flv|wmv)(\?|$)/i.test(parsed.pathname);
    const isHlsSegment = /(?:^|\/)seg\d+\.ts$/i.test(parsed.pathname);
    const isLive =
      !isVodPath &&
      (/\/live\//i.test(parsed.pathname) ||
        /\.ts(\?|$)/i.test(parsed.pathname) ||
        /\.m3u8(\?|$)/i.test(parsed.pathname));
    return { isLive, isHlsSegment, upstreamHost };
  } catch {
    return { isLive: false, isHlsSegment: false, upstreamHost: 'unknown' };
  }
}

const MEDIA_CONTENT_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.avi': 'video/x-msvideo',
  '.ogv': 'video/ogg',
  '.ogg': 'video/ogg',
  '.m3u8': 'application/vnd.apple.mpegurl; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.aac': 'audio/aac',
};

export function inferMediaContentType(urlStr: string, upstreamContentType: string): string {
  const trimmed = (upstreamContentType || '').trim();
  const baseType = trimmed.split(';')[0]?.trim().toLowerCase() || '';
  if (
    baseType &&
    baseType !== 'application/octet-stream' &&
    baseType !== 'binary/octet-stream' &&
    baseType !== 'text/plain'
  ) {
    return trimmed;
  }
  try {
    const pathname = new URL(urlStr).pathname.toLowerCase();
    const ext = path.extname(pathname);
    if (ext && MEDIA_CONTENT_TYPES[ext]) {
      return MEDIA_CONTENT_TYPES[ext];
    }
  } catch {
    // ignore invalid URL
  }
  return trimmed || 'application/octet-stream';
}

export async function fetchStreamWithRedirects(
  initialUrl: string,
  opts: {
    method: 'GET' | 'HEAD';
    headers: Record<string, string>;
    signal: AbortSignal;
  },
): Promise<{ upstream: globalThis.Response; finalUrl: string }> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= MAX_STREAM_REDIRECTS; hop++) {
    const upstream = await fetch(currentUrl, {
      method: opts.method,
      headers: opts.headers,
      signal: opts.signal,
      redirect: 'manual',
    });

    if (!STREAM_REDIRECT_STATUSES.has(upstream.status)) {
      return { upstream, finalUrl: currentUrl };
    }

    const location = upstream.headers.get('location');
    if (!location || !location.trim()) {
      return { upstream, finalUrl: currentUrl };
    }

    upstream.body?.cancel().catch(() => {});

    if (hop >= MAX_STREAM_REDIRECTS) {
      throw new Error(`Too many redirects (exceeded ${MAX_STREAM_REDIRECTS})`);
    }

    let nextParsed: URL;
    try {
      nextParsed = new URL(location.trim(), currentUrl);
    } catch {
      throw new Error('Invalid redirect URL');
    }
    if ((nextParsed.protocol !== 'http:' && nextParsed.protocol !== 'https:') || !nextParsed.hostname) {
      throw new Error('Unsupported redirect protocol');
    }
    currentUrl = nextParsed.toString();
  }

  throw new Error(`Too many redirects (exceeded ${MAX_STREAM_REDIRECTS})`);
}

function redactUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    if (u.searchParams.has('password')) {
      u.searchParams.set('password', '***');
    }
    u.pathname = u.pathname.replace(
      /(\/(?:live|movie|series)\/[^/]+\/)([^/]+)(\/)/i,
      '$1***$3',
    );
    return u.toString();
  } catch {
    return rawUrl;
  }
}

function extractXtreamInputs(req: Request) {
  const src = req.method === 'POST' && req.body && typeof req.body === 'object' ? req.body : req.query;
  const serverUrl = String(src.serverUrl ?? '');
  const username = String(src.username ?? '');
  const password = String(src.password ?? '');
  const action = src.action ? String(src.action) : '';
  const params =
    src.params && typeof src.params === 'object' ? (src.params as Record<string, string>) : {};
  return { serverUrl, username, password, action, params };
}

function classifyFetchError(err: unknown): {
  status: number;
  code: string;
  message: string;
  detail: string;
} {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  const cause =
    err instanceof Error && 'cause' in err && err.cause
      ? err.cause instanceof Error
        ? `${(err.cause as Error & { code?: string }).code || err.cause.name}: ${err.cause.message}`
        : String(err.cause)
      : '';
  const detail = cause && cause !== msg ? `${msg} (${cause})` : msg || 'Unknown fetch error';

  if (
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    /timeout|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT/i.test(detail)
  ) {
    return {
      status: 504,
      code: 'TIMEOUT',
      message: 'Upstream server timed out after 25s',
      detail,
    };
  }
  return {
    status: 502,
    code: 'UNREACHABLE',
    message: detail || 'Upstream server unreachable',
    detail,
  };
}

export function createProxyApp(options: ProxyAppOptions = {}): express.Express {
  const app = express();
  const port = options.port ?? Number(process.env.PORT || 7860);
  const deviceStore =
    options.deviceStore !== undefined ? options.deviceStore : createSupabaseDeviceStoreFromEnv();
  const adminPassword =
    options.adminPassword !== undefined ? options.adminPassword : (process.env.ADMIN_PASSWORD || '');

  const activeLiveStreams = new Map<
    string,
    { token: symbol; targetUrl: string; abort: () => void }
  >();
  const recentStreamErrors = new Map<string, { code: string; at: number }>();

  app.use(
    cors({
      origin: '*',
      exposedHeaders: [
        'Content-Range',
        'Accept-Ranges',
        'Content-Length',
        'Content-Type',
        'X-Xtream-Resolved-Base',
        'X-Stream-Error',
      ],
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      status: 'ok',
      uptime: Math.floor(process.uptime()),
      mode: process.env.NODE_ENV || 'development',
      service: 'nova-stream-proxy',
      timestamp: Date.now(),
    });
  });

  app.get('/api/network-info', (_req, res) => {
    res.json({ lanIps: getLanIpv4Addresses(), port });
  });

  type XtreamQueryResult =
    | { ok: true; data: unknown; resolvedBase: string }
    | { ok: true; data: unknown; resolvedBase: null; authZero: true }
    | { ok: false; status: number; code: string; error: string; detail: string; upstreamStatus?: number };

  const queryXtreamUpstream = async (input: {
    serverUrl: string;
    username: string;
    password: string;
    action?: string;
    params?: Record<string, string>;
  }): Promise<XtreamQueryResult> => {
    const action = input.action || '';
    const params = input.params || {};
    let cleanBase: string;
    try {
      cleanBase = sanitizeUpstreamUrl(input.serverUrl).replace(/\/player_api\.php$/i, '');
    } catch (err) {
      return { ok: false, status: 400, code: 'INVALID_URL', error: (err as Error).message, detail: (err as Error).message };
    }

    const candidateBases = buildXtreamCandidateBases(cleanBase);
    const search = new URLSearchParams();
    search.set('username', input.username.trim());
    search.set('password', input.password.trim());
    if (action) {
      search.set('action', action);
    }
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && k !== 'username' && k !== 'password' && k !== 'action') {
        search.set(k, String(v));
      }
    }
    const queryStr = search.toString();

    const timeoutMs = LARGE_CATALOG_ACTIONS.has(action)
      ? LARGE_CATALOG_TIMEOUT_MS
      : action
        ? UPSTREAM_TIMEOUT_MS
        : XTREAM_AUTH_ATTEMPT_TIMEOUT_MS;
    const primarySafeTarget = redactUrl(`${cleanBase}/player_api.php?${queryStr}`);

    let lastAuthZero: unknown = null;
    let lastHttpBlocked: { status: number; detail: string } | null = null;
    let lastConnBlocked: { status: number; detail: string } | null = null;
    let lastInvalidJson: { status: number; preview: string } | null = null;
    let lastNetworkErr: unknown = null;

    for (const candidateBase of candidateBases) {
      const requestUrl = `${candidateBase}/player_api.php?${queryStr}`;
      const safeTarget = redactUrl(requestUrl);

      for (const userAgent of XTREAM_USER_AGENTS) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let upstream: globalThis.Response;
        try {
          const result = await fetchStreamWithRedirects(requestUrl, {
            method: 'GET',
            headers: {
              'User-Agent': userAgent,
              Accept: 'application/json, text/plain, */*',
            },
            signal: controller.signal,
          });
          upstream = result.upstream;
        } catch (err) {
          clearTimeout(timer);
          const info = classifyFetchError(err);
          lastNetworkErr = err;
          if (/ECONNREFUSED|ECONNRESET|UND_ERR_SOCKET|socket hang up/i.test(info.detail)) {
            if (!lastConnBlocked) {
              lastConnBlocked = {
                status: 502,
                detail: `Upstream refused/reset connection from cloud proxy (${info.detail})`,
              };
            }
          }
          console.error(
            `[Proxy /api/xtream] ${info.code} for ${safeTarget} (UA=${userAgent.slice(0, 20)}): ${info.detail}`,
          );
          break;
        }

        try {
          if (
            upstream.status === 401 ||
            upstream.status === 403 ||
            upstream.status === 451 ||
            upstream.status === 429 ||
            upstream.status === 503
          ) {
            const preview = (await upstream.text().catch(() => '')).slice(0, 160).replace(/\s+/g, ' ');
            lastHttpBlocked = {
              status: upstream.status,
              detail: `Upstream returned HTTP ${upstream.status}${preview ? `: ${preview}` : ''}`,
            };
            console.error(
              `[Proxy /api/xtream] HTTP ${upstream.status} from ${safeTarget} (UA=${userAgent.slice(0, 20)})`,
            );
            continue;
          }

          if (!upstream.ok) {
            const rawErrText = await upstream.text().catch(() => '');
            if (!rawErrText.trim() || isBlockedHtmlResponse(rawErrText)) {
              lastHttpBlocked = {
                status: upstream.status,
                detail: `Upstream returned HTTP ${upstream.status} (${rawErrText.trim() ? 'HTML/challenge' : 'empty body'})`,
              };
            } else {
              lastNetworkErr = new Error(`Upstream returned HTTP ${upstream.status}`);
            }
            console.error(
              `[Proxy /api/xtream] HTTP ${upstream.status} from ${safeTarget} (UA=${userAgent.slice(0, 20)})`,
            );
            if (upstream.status === 404 || upstream.status === 405) {
              break;
            }
            continue;
          }

          const rawText = await upstream.text();
          if (!rawText.trim() || isBlockedHtmlResponse(rawText)) {
            const preview = rawText.slice(0, 160).replace(/\s+/g, ' ');
            lastHttpBlocked = {
              status: upstream.status,
              detail: rawText.trim()
                ? `Cloudflare/HTML block page returned (HTTP ${upstream.status}): ${preview}`
                : `Upstream returned empty body (HTTP ${upstream.status})`,
            };
            console.error(
              `[Proxy /api/xtream] Blocked/empty HTTP ${upstream.status} from ${safeTarget} (UA=${userAgent.slice(0, 20)}): ${preview || '<empty>'}`,
            );
            continue;
          }

          let parsed: unknown;
          try {
            parsed = parseXtreamJson(rawText);
          } catch {
            const preview = rawText.slice(0, 160).replace(/\s+/g, ' ');
            lastInvalidJson = { status: upstream.status, preview };
            console.error(
              `[Proxy /api/xtream] Invalid JSON (HTTP ${upstream.status}) from ${safeTarget}: ${preview}`,
            );
            continue;
          }

          if (!action) {
            const authObj = parsed as { user_info?: { auth?: unknown } } | null;
            if (
              authObj &&
              typeof authObj === 'object' &&
              'user_info' in authObj &&
              isXtreamAuthSuccess(authObj.user_info)
            ) {
              return { ok: true, data: parsed, resolvedBase: candidateBase };
            }
            if (
              authObj &&
              typeof authObj === 'object' &&
              'user_info' in authObj &&
              isXtreamAuthFailed(authObj.user_info)
            ) {
              lastAuthZero = parsed;
              continue;
            }
            const preview = rawText.slice(0, 160).replace(/\s+/g, ' ');
            lastInvalidJson = { status: upstream.status, preview };
            continue;
          }

          return { ok: true, data: parsed, resolvedBase: candidateBase };
        } finally {
          clearTimeout(timer);
        }
      }
    }

    if (lastAuthZero) {
      return { ok: true, data: lastAuthZero, resolvedBase: null, authZero: true };
    }

    if (lastHttpBlocked) {
      const statusOut =
        lastHttpBlocked.status === 403 || lastHttpBlocked.status === 451
          ? lastHttpBlocked.status
          : 502;
      console.error(
        `[Proxy /api/xtream] PROVIDER_BLOCKED (${statusOut}) for ${primarySafeTarget}: ${lastHttpBlocked.detail}`,
      );
      return {
        ok: false,
        status: statusOut,
        code: 'PROVIDER_BLOCKED',
        upstreamStatus: lastHttpBlocked.status,
        error: 'Provider blocked cloud proxy or User-Agent',
        detail: lastHttpBlocked.detail,
      };
    }

    if (lastInvalidJson) {
      return {
        ok: false,
        status: 502,
        code: 'INVALID_JSON',
        upstreamStatus: lastInvalidJson.status,
        error: 'Upstream returned malformed JSON',
        detail: `Non-JSON response (HTTP ${lastInvalidJson.status}): ${lastInvalidJson.preview || '<empty>'}`,
      };
    }

    if (lastConnBlocked) {
      console.error(
        `[Proxy /api/xtream] PROVIDER_BLOCKED (502) for ${primarySafeTarget}: ${lastConnBlocked.detail}`,
      );
      return {
        ok: false,
        status: 502,
        code: 'PROVIDER_BLOCKED',
        upstreamStatus: lastConnBlocked.status,
        error: 'Provider blocked cloud proxy or User-Agent',
        detail: lastConnBlocked.detail,
      };
    }

    const info = classifyFetchError(lastNetworkErr || new Error('Upstream server unreachable'));
    console.error(`[Proxy /api/xtream] ${info.code} (${info.status}) for ${primarySafeTarget}: ${info.detail}`);
    return {
      ok: false,
      status: info.status,
      code: info.code,
      error: info.message,
      detail: info.detail,
    };
  };

  // Xtream Codes player_api.php proxy (GET & POST)
  const handleXtream = async (req: Request, res: Response) => {
    const { serverUrl, username, password, action, params } = extractXtreamInputs(req);
    if (!serverUrl.trim() || !username.trim() || !password.trim()) {
      res.status(400).json({ error: 'Missing serverUrl, username, or password', code: 'BAD_REQUEST' });
      return;
    }

    const result = await queryXtreamUpstream({ serverUrl, username, password, action, params });
    if (!result.ok) {
      res.status(result.status).json({
        error: result.error,
        code: result.code,
        ...(result.upstreamStatus !== undefined ? { upstreamStatus: result.upstreamStatus } : {}),
        detail: result.detail,
      });
      return;
    }
    if (result.resolvedBase) {
      res.setHeader('X-Xtream-Resolved-Base', result.resolvedBase);
    }
    res.status(200).json(result.data);
  };

  app.post('/api/xtream', handleXtream);
  app.get('/api/xtream', handleXtream);

  // XMLTV EPG proxy
  const handleEpg = async (req: Request, res: Response) => {
    const { serverUrl, username, password } = extractXtreamInputs(req);
    if (!serverUrl.trim() || !username.trim() || !password.trim()) {
      res.status(400).json({ error: 'Missing serverUrl, username, or password', code: 'BAD_REQUEST' });
      return;
    }
    let cleanBase: string;
    try {
      cleanBase = sanitizeUpstreamUrl(serverUrl).replace(/\/player_api\.php$/i, '');
    } catch (err) {
      res.status(400).json({ error: (err as Error).message, code: 'INVALID_URL' });
      return;
    }
    const target = new URL(`${cleanBase}/xmltv.php`);
    target.searchParams.set('username', username.trim());
    target.searchParams.set('password', password.trim());

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    const safeTarget = redactUrl(target.toString());
    try {
      const upstream = await fetch(target.toString(), {
        headers: UPSTREAM_HEADERS,
        signal: controller.signal,
      });
      if (!upstream.ok) {
        console.error(`[Proxy /api/epg] HTTP ${upstream.status} from ${safeTarget}`);
        res.status(upstream.status).json({
          error: `Upstream returned HTTP ${upstream.status}`,
          code: 'UPSTREAM_ERROR',
          upstreamStatus: upstream.status,
          detail: `Upstream EPG returned HTTP ${upstream.status}`,
        });
        return;
      }
      const xml = await upstream.text();
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.send(xml);
    } catch (err) {
      const info = classifyFetchError(err);
      console.error(`[Proxy /api/epg] ${info.code} (${info.status}) for ${safeTarget}: ${info.detail}`);
      res.status(info.status).json({ error: info.message, code: info.code, detail: info.detail });
    } finally {
      clearTimeout(timer);
    }
  };

  app.post('/api/epg', handleEpg);
  app.get('/api/epg', handleEpg);

  // M3U playlist proxy
  const handleM3u = async (req: Request, res: Response) => {
    const rawUrl = req.method === 'POST' ? req.body?.url : req.query.url;
    let targetUrl: string;
    try {
      targetUrl = sanitizeUpstreamUrl(String(rawUrl ?? ''));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message, code: 'INVALID_URL' });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    const safeTarget = redactUrl(targetUrl);
    try {
      const upstream = await fetch(targetUrl, {
        headers: UPSTREAM_HEADERS,
        signal: controller.signal,
      });
      if (!upstream.ok) {
        console.error(`[Proxy /api/m3u] HTTP ${upstream.status} from ${safeTarget}`);
        res.status(upstream.status).json({
          error: `Upstream returned HTTP ${upstream.status}`,
          code: 'UPSTREAM_ERROR',
          upstreamStatus: upstream.status,
          detail: `Upstream M3U returned HTTP ${upstream.status}`,
        });
        return;
      }
      const text = await upstream.text();
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send(text);
    } catch (err) {
      const info = classifyFetchError(err);
      console.error(`[Proxy /api/m3u] ${info.code} (${info.status}) for ${safeTarget}: ${info.detail}`);
      res.status(info.status).json({ error: info.message, code: info.code, detail: info.detail });
    } finally {
      clearTimeout(timer);
    }
  };

  app.post('/api/m3u', handleM3u);
  app.get('/api/m3u', handleM3u);

  // Zero-upstream-traffic lookup for recent stream errors (e.g. CONNECTION_LIMIT for <video> / mpegts.js)
  app.get('/api/stream/last-error', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Access-Control-Allow-Origin', '*');
    const rawUrl = String(req.query.url ?? '');
    const now = Date.now();
    for (const [k, v] of recentStreamErrors.entries()) {
      if (now - v.at > STREAM_ERROR_TTL_MS) {
        recentStreamErrors.delete(k);
      }
    }
    let upstreamHost = 'unknown';
    try {
      upstreamHost = new URL(sanitizeUpstreamUrl(rawUrl)).host.toLowerCase();
    } catch {
      res.json({ code: null });
      return;
    }
    const clientIp = getClientIp(req);
    const entry = recentStreamErrors.get(`${clientIp}|${upstreamHost}`);
    res.json({ code: entry && now - entry.at <= STREAM_ERROR_TTL_MS ? entry.code : null });
  });

  // Streaming & media proxy with Range support, redirect chasing, live slot guard & HLS manifest rewriting
  const handleStream = async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url ?? '');
    let targetUrl: string;
    try {
      targetUrl = sanitizeUpstreamUrl(rawUrl);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message, code: 'INVALID_URL' });
      return;
    }

    const isHead = req.method === 'HEAD';
    const clientIp = getClientIp(req);
    const liveInfo = isLiveSlotCandidate(targetUrl);
    const errorKey = `${clientIp}|${liveInfo.upstreamHost}`;
    const slotParam = typeof req.query.slot === 'string' && req.query.slot.trim() ? req.query.slot.trim() : '';
    const slotKey = slotParam
      ? `${clientIp}|${liveInfo.upstreamHost}|slot:${slotParam}`
      : `${clientIp}|${liveInfo.upstreamHost}`;
    const shouldGuardSlot = !isHead && liveInfo.isLive && !liveInfo.isHlsSegment;
    const streamToken = Symbol('live-stream');

    const controller = new AbortController();
    let clientClosed = false;
    let activeUpstreamBody: { cancel: () => Promise<unknown> } | null = null;
    let activeNodeStream: Readable | null = null;
    const connectTimer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    const safeTarget = redactUrl(targetUrl);

    const abortUpstream = () => {
      clearTimeout(connectTimer);
      if (clientClosed) return;
      clientClosed = true;
      try {
        controller.abort();
      } catch {
        // ignore
      }
      if (activeNodeStream && !activeNodeStream.destroyed) {
        try {
          activeNodeStream.destroy();
        } catch {
          // ignore
        }
      }
      if (activeUpstreamBody) {
        const bodyRef = activeUpstreamBody;
        activeUpstreamBody = null;
        bodyRef.cancel().catch(() => {});
      }
    };

    req.on('aborted', abortUpstream);
    req.on('close', () => {
      if (req.destroyed && !res.writableEnded) {
        abortUpstream();
      }
    });
    res.on('close', () => {
      clearTimeout(connectTimer);
      if (!res.writableEnded) {
        abortUpstream();
      }
    });

    if (shouldGuardSlot) {
      const prev = activeLiveStreams.get(slotKey);
      if (prev) {
        console.error(
          `[Proxy /api/stream] Aborting previous live upstream connection for ${slotKey} before opening ${safeTarget}`,
        );
        prev.abort();
      }
      activeLiveStreams.set(slotKey, {
        token: streamToken,
        targetUrl,
        abort: abortUpstream,
      });
    }

    const respondConnectionLimit = () => {
      recentStreamErrors.set(errorKey, { code: 'CONNECTION_LIMIT', at: Date.now() });
      console.error(`[Proxy /api/stream] CONNECTION_LIMIT (429) from ${safeTarget}`);
      if (!res.headersSent) {
        res.status(429);
        res.setHeader('X-Stream-Error', 'CONNECTION_LIMIT');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader(
          'Access-Control-Expose-Headers',
          'Content-Range, Accept-Ranges, Content-Length, Content-Type, X-Stream-Error',
        );
        res.json({ error: 'CONNECTION_LIMIT', code: 'CONNECTION_LIMIT' });
      } else {
        res.end();
      }
    };

    const respondProviderBlocked = (statusCode: number, detail: string) => {
      recentStreamErrors.set(errorKey, { code: 'PROVIDER_BLOCKED', at: Date.now() });
      console.error(`[Proxy /api/stream] PROVIDER_BLOCKED (${statusCode}) from ${safeTarget}: ${detail}`);
      if (!res.headersSent) {
        res.status(statusCode);
        res.setHeader('X-Stream-Error', 'PROVIDER_BLOCKED');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader(
          'Access-Control-Expose-Headers',
          'Content-Range, Accept-Ranges, Content-Length, Content-Type, X-Stream-Error',
        );
        res.json({
          error: 'PROVIDER_BLOCKED',
          code: 'PROVIDER_BLOCKED',
          upstreamStatus: statusCode,
          detail,
        });
      } else {
        res.end();
      }
    };

    const baseHeaders: Record<string, string> = {
      Accept: '*/*',
      'Accept-Encoding': 'identity',
    };
    if (typeof req.headers.range === 'string' && req.headers.range.trim()) {
      baseHeaders.Range = req.headers.range.trim();
    }
    if (typeof req.headers['if-range'] === 'string' && req.headers['if-range'].trim()) {
      baseHeaders['If-Range'] = req.headers['if-range'].trim();
    }

    try {
      let upstream: globalThis.Response | null = null;
      let finalUrl = targetUrl;
      let lastBlocked: { status: number; detail: string } | null = null;

      for (let uaIdx = 0; uaIdx < STREAM_USER_AGENTS.length; uaIdx++) {
        const ua = STREAM_USER_AGENTS[uaIdx];
        const attempt = await fetchStreamWithRedirects(targetUrl, {
          method: isHead ? 'HEAD' : 'GET',
          headers: { ...baseHeaders, 'User-Agent': ua },
          signal: controller.signal,
        });
        const candUpstream = attempt.upstream;
        finalUrl = attempt.finalUrl;
        activeUpstreamBody = candUpstream.body as { cancel: () => Promise<unknown> } | null;

        if (clientClosed) {
          abortUpstream();
          return;
        }

        if (
          candUpstream.status === 401 ||
          candUpstream.status === 403 ||
          candUpstream.status === 451
        ) {
          const snippet = isHead
            ? ''
            : (await candUpstream.text().catch(() => '')).slice(0, 2048);
          if (isHead) {
            candUpstream.body?.cancel().catch(() => {});
          }
          activeUpstreamBody = null;
          if (isConnectionLimitText(snippet)) {
            clearTimeout(connectTimer);
            respondConnectionLimit();
            return;
          }
          const preview = snippet.slice(0, 160).replace(/\s+/g, ' ');
          lastBlocked = {
            status: candUpstream.status,
            detail: `Upstream stream returned HTTP ${candUpstream.status}${preview ? `: ${preview}` : ''}`,
          };
          if (uaIdx + 1 < STREAM_USER_AGENTS.length) {
            continue;
          }
          clearTimeout(connectTimer);
          respondProviderBlocked(lastBlocked.status, lastBlocked.detail);
          return;
        }

        upstream = candUpstream;
        break;
      }

      clearTimeout(connectTimer);
      if (!upstream) {
        respondProviderBlocked(lastBlocked?.status ?? 403, lastBlocked?.detail || 'Provider blocked stream');
        return;
      }

      if (upstream.status === 416) {
        res.status(416);
        const contentRange = upstream.headers.get('content-range');
        if (contentRange) res.setHeader('Content-Range', contentRange);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader(
          'Access-Control-Expose-Headers',
          'Content-Range, Accept-Ranges, Content-Length, Content-Type, X-Stream-Error',
        );
        upstream.body?.cancel().catch(() => {});
        activeUpstreamBody = null;
        res.end();
        return;
      }

      if (!upstream.ok && upstream.status !== 206) {
        if (upstream.status === 429) {
          upstream.body?.cancel().catch(() => {});
          activeUpstreamBody = null;
          respondConnectionLimit();
          return;
        }
        if (upstream.status === 503) {
          const snippet = (await upstream.text().catch(() => '')).slice(0, 2048);
          activeUpstreamBody = null;
          if (isConnectionLimitText(snippet)) {
            respondConnectionLimit();
            return;
          }
        } else {
          upstream.body?.cancel().catch(() => {});
          activeUpstreamBody = null;
        }
        console.error(`[Proxy /api/stream] HTTP ${upstream.status} from ${safeTarget}`);
        res.status(upstream.status).json({
          error: `Stream returned HTTP ${upstream.status}`,
          code: 'STREAM_ERROR',
          upstreamStatus: upstream.status,
          detail: `Upstream stream returned HTTP ${upstream.status}`,
        });
        return;
      }

      const rawContentType = upstream.headers.get('content-type') || '';
      const baseContentType = rawContentType.split(';')[0]?.trim().toLowerCase() || '';
      const isHls =
        /\.m3u8(\?|$)/i.test(finalUrl) ||
        /\.m3u8(\?|$)/i.test(targetUrl) ||
        /mpegurl/i.test(rawContentType);

      if (isHls) {
        if (isHead) {
          upstream.body?.cancel().catch(() => {});
          activeUpstreamBody = null;
          res.status(200);
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.end();
          return;
        }
        const manifestText = await upstream.text();
        activeUpstreamBody = null;
        if (isConnectionLimitText(manifestText)) {
          respondConnectionLimit();
          return;
        }
        const rewritten = rewriteHlsManifest(manifestText, finalUrl, '/api/stream?url=');
        res.status(200);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.send(rewritten);
        return;
      }

      const contentLength = upstream.headers.get('content-length');
      const contentLengthNum = contentLength ? Number(contentLength) : NaN;
      const shouldInspectSmallBody =
        !isHead &&
        upstream.status === 200 &&
        Boolean(upstream.body) &&
        !baseContentType.startsWith('image/') &&
        (baseContentType.startsWith('text/') ||
          baseContentType === 'application/json' ||
          (Number.isFinite(contentLengthNum) &&
            contentLengthNum > 0 &&
            contentLengthNum <= 1024 &&
            !baseContentType.startsWith('video/') &&
            !baseContentType.startsWith('audio/')));

      if (shouldInspectSmallBody) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        activeUpstreamBody = null;
        const smallText = buf.length <= 4096 ? buf.toString('utf8') : '';
        if (smallText && isConnectionLimitText(smallText)) {
          respondConnectionLimit();
          return;
        }
        if (
          smallText &&
          !/^<svg\b/i.test(smallText.replace(/^\uFEFF/, '').trimStart()) &&
          isBlockedHtmlResponse(smallText)
        ) {
          respondProviderBlocked(
            502,
            `Cloudflare/HTML block page returned (HTTP ${upstream.status}): ${smallText.slice(0, 160).replace(/\s+/g, ' ')}`,
          );
          return;
        }
        res.status(upstream.status);
        const resolvedContentType = inferMediaContentType(finalUrl, rawContentType);
        if (resolvedContentType) res.setHeader('Content-Type', resolvedContentType);
        res.setHeader('Content-Length', String(buf.length));
        res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader(
          'Access-Control-Expose-Headers',
          'Content-Range, Accept-Ranges, Content-Length, Content-Type, X-Stream-Error',
        );
        res.setHeader('Cache-Control', 'no-store');
        res.end(buf);
        return;
      }

      res.status(upstream.status);
      const resolvedContentType = inferMediaContentType(finalUrl, rawContentType);
      if (resolvedContentType) res.setHeader('Content-Type', resolvedContentType);
      const contentEncoding = upstream.headers.get('content-encoding');
      if (contentLength && !contentEncoding) res.setHeader('Content-Length', contentLength);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const acceptRanges = upstream.headers.get('accept-ranges');
      res.setHeader('Accept-Ranges', acceptRanges || 'bytes');
      const etag = upstream.headers.get('etag');
      if (etag) res.setHeader('ETag', etag);
      const lastModified = upstream.headers.get('last-modified');
      if (lastModified) res.setHeader('Last-Modified', lastModified);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader(
        'Access-Control-Expose-Headers',
        'Content-Range, Accept-Ranges, Content-Length, Content-Type, X-Stream-Error',
      );
      res.setHeader('Cache-Control', 'no-store');

      if (isHead || !upstream.body) {
        upstream.body?.cancel().catch(() => {});
        activeUpstreamBody = null;
        res.end();
        return;
      }

      res.flushHeaders();
      const nodeStream = Readable.fromWeb(upstream.body as unknown as NodeReadableStream);
      activeNodeStream = nodeStream;
      try {
        await pipeline(nodeStream, res);
      } catch (pipeErr) {
        const msg = pipeErr instanceof Error ? pipeErr.message : '';
        if (!controller.signal.aborted && !/Premature close|aborted/i.test(msg)) {
          if (!res.headersSent) {
            res.status(502).end();
          } else {
            res.end();
          }
        }
      } finally {
        activeNodeStream = null;
        activeUpstreamBody = null;
      }
    } catch (err) {
      clearTimeout(connectTimer);
      if (clientClosed) return;
      const info = classifyFetchError(err);
      console.error(`[Proxy /api/stream] ${info.code} (${info.status}) for ${safeTarget}: ${info.detail}`);
      if (!res.headersSent) {
        res.status(info.status).json({ error: info.message, code: info.code, detail: info.detail });
      } else {
        res.end();
      }
    } finally {
      clearTimeout(connectTimer);
      if (shouldGuardSlot && activeLiveStreams.get(slotKey)?.token === streamToken) {
        activeLiveStreams.delete(slotKey);
      }
    }
  };

  app.get('/api/stream', handleStream);
  app.head('/api/stream', handleStream);

  // QR Code TV Login pairing endpoints
  app.post('/api/pair/create', (_req, res) => {
    const session = createPairingSession();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ code: session.code, expiresAt: session.expiresAt });
  });

  const handlePairStatus = (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const result = getPairingStatus(req.params.code);
    if (result.status === 'not_found') {
      res.status(404).json(result);
      return;
    }
    res.json(result);
  };

  const handlePairSubmit = (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const payload = req.body as PairingPayload;
    const result = submitPairingSession(req.params.code, payload);
    if (!result.ok) {
      const codeStatus =
        result.reason === 'not_found' ? 404 : result.reason === 'expired' ? 410 : 400;
      console.error(`[Pairing /api/pair/${req.params.code}] Submit rejected: ${result.reason}`);
      res.status(codeStatus).json(result);
      return;
    }
    res.json({ ok: true });
  };

  app.get(['/api/pair/:code/status', '/api/pair/:code'], handlePairStatus);
  app.post(['/api/pair/:code/submit', '/api/pair/:code'], handlePairSubmit);

  app.post('/api/pair/:code/ack', (req, res) => {
    acknowledgePairingSession(req.params.code);
    res.json({ ok: true });
  });

  // Privacy-safe Device ID registration, telemetry & licensing heartbeat
  app.post(['/api/device/heartbeat', '/api/devices/heartbeat'], async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const deviceId = normalizeDeviceId(body.device_id);
    if (!deviceId) {
      res.status(400).json({ error: 'Invalid device_id', code: 'INVALID_DEVICE_ID' });
      return;
    }

    const platform = normalizePlatform(body.platform);
    const deviceType = normalizeDeviceType(body.device_type, platform);
    const appVersion = normalizeAppVersion(body.app_version);
    const playlistLabel = sanitizePlaylistLabel(body.playlist_label);
    const clearSubscription = body.clear_subscription === true;
    // Privacy-safe: NEVER read, log, or persist plaintext IPTV passwords
    const hasSubHost = 'subscription_host' in body;
    const subscriptionHost = normalizeSubscriptionHost(body.subscription_host);
    const hasSubUser = 'subscription_user' in body;
    const subscriptionUser = normalizeSubscriptionUser(body.subscription_user);
    const hasPlaylistName = 'playlist_name' in body;
    const playlistName = sanitizePlaylistLabel(body.playlist_name);
    const isPlaying = typeof body.is_playing === 'boolean' ? body.is_playing : false;

    if (!deviceStore) {
      res.json({
        allowed: true,
        status: 'active',
        expires_at: null,
        support_contact: '',
        kicked: false,
        kick_reason: null,
      });
      return;
    }

    try {
      const now = new Date();
      const nowIso = now.toISOString();
      const [settings, existing] = await Promise.all([
        deviceStore.getSettings(),
        deviceStore.getDevice(deviceId),
      ]);

      let device: DeviceRecord | null = existing;
      let kicked = false;
      let kickRequestedAt: string | null = null;
      let kickReason: DeviceRecord['kick_reason'] = null;

      if (!device) {
        let initialStatus: DeviceStatus = 'active';
        let expiresAt: string | null = null;
        if (settings.default_mode === 'trial') {
          const days = Math.max(1, Number(settings.trial_days) || 7);
          expiresAt = new Date(now.getTime() + days * 86_400_000).toISOString();
        } else if (settings.default_mode === 'locked') {
          initialStatus = 'pending';
        }

        const newRecord: DeviceRecord = {
          device_id: deviceId,
          platform,
          device_type: deviceType,
          app_version: appVersion,
          playlist_label: playlistLabel,
          subscription_host: clearSubscription ? null : subscriptionHost,
          subscription_user: clearSubscription ? null : subscriptionUser,
          playlist_name: clearSubscription ? null : (playlistName || playlistLabel),
          is_playing: clearSubscription ? false : isPlaying,
          kick_requested_at: null,
          kick_reason: null,
          exclusive_lock_at: null,
          exclusive_owner: false,
          status: initialStatus,
          expires_at: expiresAt,
          admin_note: null,
          last_seen: nowIso,
          created_at: nowIso,
        };

        try {
          device = await deviceStore.insertDevice(newRecord);
        } catch (insertErr) {
          const code = (insertErr as { code?: string })?.code;
          const retryExisting = await deviceStore.getDevice(deviceId);
          if (retryExisting) {
            const patch: Partial<DeviceRecord> = {
              last_seen: nowIso,
              platform,
              device_type: deviceType,
              app_version: appVersion,
              is_playing: clearSubscription ? false : isPlaying,
            };
            if (playlistLabel) patch.playlist_label = playlistLabel;
            if (clearSubscription) {
              patch.subscription_host = null;
              patch.subscription_user = null;
              patch.playlist_name = null;
            } else {
              if (subscriptionHost) patch.subscription_host = subscriptionHost;
              if (subscriptionUser) patch.subscription_user = subscriptionUser;
              if (playlistName) patch.playlist_name = playlistName;
            }
            device = (await deviceStore.updateDevice(deviceId, patch)) ?? retryExisting;
          } else {
            throw new Error(code ? `Device insert failed (${code})` : 'Device insert failed');
          }
        }
      } else {
        kicked = Boolean(device.kick_requested_at);
        kickRequestedAt = device.kick_requested_at ?? null;
        kickReason = kicked ? (device.kick_reason ?? 'admin_kick') : null;

        const patch: Partial<DeviceRecord> = {
          last_seen: nowIso,
          platform,
          device_type: deviceType,
          app_version: appVersion,
        };
        if (playlistLabel) {
          patch.playlist_label = playlistLabel;
        }
        if (kicked) {
          patch.kick_requested_at = null;
          patch.kick_reason = null;
          patch.is_playing = false;
          patch.subscription_host = null;
          patch.subscription_user = null;
          patch.playlist_name = null;
          patch.exclusive_owner = false;
        } else if (clearSubscription) {
          patch.is_playing = false;
          patch.subscription_host = null;
          patch.subscription_user = null;
          patch.playlist_name = null;
        } else {
          if ('is_playing' in body) patch.is_playing = isPlaying;
          if (hasSubHost) patch.subscription_host = subscriptionHost;
          if (hasSubUser) patch.subscription_user = subscriptionUser;
          if (hasPlaylistName) patch.playlist_name = playlistName;
        }
        device = (await deviceStore.updateDevice(deviceId, patch)) ?? {
          ...device,
          ...patch,
        };
      }

      const allowed = computeDeviceAccess(device, now);
      res.json({
        allowed,
        status: device.status,
        expires_at: device.expires_at ?? null,
        support_contact: settings.support_contact || '',
        kicked,
        kick_requested_at: kickRequestedAt,
        kick_reason: kickReason,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[Device Heartbeat] Fail-open on backend error for ${deviceId}: ${message}`);
      res.json({
        allowed: true,
        status: 'active',
        expires_at: null,
        support_contact: '',
        kicked: false,
      });
    }
  });

  // Admin Login
  app.post('/api/admin/login', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!adminPassword) {
      res.status(503).json({ error: 'Admin password is not configured', code: 'ADMIN_UNCONFIGURED' });
      return;
    }
    const password =
      req.body && typeof req.body === 'object' && typeof (req.body as { password?: unknown }).password === 'string'
        ? (req.body as { password: string }).password
        : '';
    if (!verifyAdminPassword(password, adminPassword)) {
      res.status(401).json({ error: 'Invalid admin password', code: 'UNAUTHORIZED' });
      return;
    }
    const signed = signAdminToken(adminPassword);
    res.json(signed);
  });

  const requireAdminAuth = (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!adminPassword) {
      res.status(503).json({ error: 'Admin password is not configured', code: 'ADMIN_UNCONFIGURED' });
      return;
    }
    const token = req.header('x-admin-token');
    if (!verifyAdminToken(token, adminPassword)) {
      res.status(401).json({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
      return;
    }
    if (!deviceStore) {
      res.status(503).json({ error: 'Supabase device store is not configured', code: 'DB_UNCONFIGURED' });
      return;
    }
    next();
  };

  // Admin Overview
  app.get('/api/admin/overview', requireAdminAuth, async (_req, res) => {
    try {
      const [settings, devices] = await Promise.all([
        deviceStore!.getSettings(),
        deviceStore!.listDevices(),
      ]);
      const sortedDevices = [...devices].sort(
        (a, b) => new Date(b.last_seen).getTime() - new Date(a.last_seen).getTime(),
      );
      const now = new Date();
      const onlineThresholdMs = now.getTime() - 2 * 60 * 1000;
      let onlineNow = 0;
      let activeCount = 0;
      let blockedOrExpiredCount = 0;
      let tvCount = 0;
      let mobileCount = 0;
      let desktopCount = 0;
      let playingNow = 0;

      for (const d of sortedDevices) {
        const lastSeenMs = new Date(d.last_seen).getTime();
        const isOnline = Number.isFinite(lastSeenMs) && lastSeenMs >= onlineThresholdMs;
        if (isOnline) {
          onlineNow++;
          if (d.is_playing) playingNow++;
        }
        if (d.device_type === 'lg_tv' || d.device_type === 'android_tv') tvCount++;
        else if (d.device_type === 'mobile') mobileCount++;
        else desktopCount++;

        if (computeDeviceAccess(d, now)) {
          activeCount++;
        } else if (
          d.status === 'blocked' ||
          (d.status === 'active' && d.expires_at && new Date(d.expires_at).getTime() <= now.getTime())
        ) {
          blockedOrExpiredCount++;
        }
      }

      res.json({
        stats: {
          total: sortedDevices.length,
          online_now: onlineNow,
          active: activeCount,
          blocked_or_expired: blockedOrExpiredCount,
          tv_count: tvCount,
          mobile_count: mobileCount,
          desktop_count: desktopCount,
          playing_now: playingNow,
        },
        settings,
        devices: sortedDevices,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[Admin Overview] Error: ${message}`);
      res.status(500).json({ error: 'Failed to load admin overview', code: 'INTERNAL_ERROR' });
    }
  });

  // Admin Device Update
  app.patch('/api/admin/devices/:device_id', requireAdminAuth, async (req, res) => {
    const deviceId = normalizeDeviceId(req.params.device_id);
    if (!deviceId) {
      res.status(400).json({ error: 'Invalid device_id', code: 'INVALID_DEVICE_ID' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const patch: Partial<DeviceRecord> = {};

    if ('status' in body) {
      if (body.status !== 'active' && body.status !== 'blocked' && body.status !== 'pending') {
        res.status(400).json({ error: 'Invalid status', code: 'BAD_REQUEST' });
        return;
      }
      patch.status = body.status;
    }

    if ('admin_note' in body) {
      if (body.admin_note === null) {
        patch.admin_note = null;
      } else if (typeof body.admin_note === 'string') {
        const cleanedNote = body.admin_note.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 300);
        patch.admin_note = cleanedNote || null;
      } else {
        res.status(400).json({ error: 'Invalid admin_note', code: 'BAD_REQUEST' });
        return;
      }
    }

    if ('expires_at' in body) {
      if (body.expires_at === null || body.expires_at === '') {
        patch.expires_at = null;
      } else if (typeof body.expires_at === 'string') {
        const parsed = new Date(body.expires_at);
        if (Number.isNaN(parsed.getTime())) {
          res.status(400).json({ error: 'Invalid expires_at timestamp', code: 'BAD_REQUEST' });
          return;
        }
        patch.expires_at = parsed.toISOString();
      } else {
        res.status(400).json({ error: 'Invalid expires_at', code: 'BAD_REQUEST' });
        return;
      }
    }

    if (Object.keys(patch).length === 0) {
      res.status(400).json({ error: 'No valid fields to update', code: 'BAD_REQUEST' });
      return;
    }

    try {
      const updated = await deviceStore!.updateDevice(deviceId, patch);
      if (!updated) {
        res.status(404).json({ error: 'Device not found', code: 'NOT_FOUND' });
        return;
      }
      res.json({ device: updated });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[Admin Device Patch] Error for ${deviceId}: ${message}`);
      res.status(500).json({ error: 'Failed to update device', code: 'INTERNAL_ERROR' });
    }
  });

  // Admin Device Delete
  app.delete('/api/admin/devices/:device_id', requireAdminAuth, async (req, res) => {
    const deviceId = normalizeDeviceId(req.params.device_id);
    if (!deviceId) {
      res.status(400).json({ error: 'Invalid device_id', code: 'INVALID_DEVICE_ID' });
      return;
    }
    try {
      const deleted = await deviceStore!.deleteDevice(deviceId);
      if (!deleted) {
        res.status(404).json({ error: 'Device not found', code: 'NOT_FOUND' });
        return;
      }
      res.json({ ok: true, device_id: deviceId });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[Admin Device Delete] Error for ${deviceId}: ${message}`);
      res.status(500).json({ error: 'Failed to delete device', code: 'INTERNAL_ERROR' });
    }
  });

  // Admin Device Instant Kick / Force Logout
  app.post('/api/admin/devices/:device_id/kick', requireAdminAuth, async (req, res) => {
    const deviceId = normalizeDeviceId(req.params.device_id);
    if (!deviceId) {
      res.status(400).json({ error: 'Invalid device_id', code: 'INVALID_DEVICE_ID' });
      return;
    }
    try {
      const updated = await deviceStore!.updateDevice(deviceId, {
        kick_requested_at: new Date().toISOString(),
        kick_reason: 'admin_kick',
        is_playing: false,
        exclusive_owner: false,
      });
      if (!updated) {
        res.status(404).json({ error: 'Device not found', code: 'NOT_FOUND' });
        return;
      }
      res.json({ ok: true, device: updated });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[Admin Device Kick] Error for ${deviceId}: ${message}`);
      res.status(500).json({ error: 'Failed to kick device', code: 'INTERNAL_ERROR' });
    }
  });

  // Admin Force Exclusive: run ONLY on target device and immediately kick all other matching CINEVA devices
  app.post('/api/admin/devices/:device_id/exclusive', requireAdminAuth, async (req, res) => {
    const targetId = normalizeDeviceId(req.params.device_id);
    if (!targetId) {
      res.status(400).json({ error: 'Invalid device_id', code: 'INVALID_DEVICE_ID' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    try {
      const target = await deviceStore!.getDevice(targetId);
      if (!target) {
        res.status(404).json({ error: 'Device not found', code: 'NOT_FOUND' });
        return;
      }

      const hasSub = Boolean(target.subscription_host && target.subscription_user);
      const scope: 'same_subscription' | 'all_other_devices' =
        body.scope === 'all_other_devices'
          ? 'all_other_devices'
          : hasSub
            ? 'same_subscription'
            : 'all_other_devices';

      const nowIso = new Date().toISOString();
      const updatedTarget =
        (await deviceStore!.updateDevice(targetId, {
          status: 'active',
          kick_requested_at: null,
          kick_reason: null,
          exclusive_lock_at: nowIso,
          exclusive_owner: true,
        })) ?? {
          ...target,
          status: 'active' as const,
          kick_requested_at: null,
          kick_reason: null,
          exclusive_lock_at: nowIso,
          exclusive_owner: true,
        };

      const allDevices = await deviceStore!.listDevices();
      const targetUserLower = (target.subscription_user || '').toLowerCase();
      const toKick = allDevices.filter((d) => {
        if (d.device_id === targetId) return false;
        if (scope === 'all_other_devices') return true;
        if (!d.subscription_user || d.subscription_user.toLowerCase() !== targetUserLower) {
          return false;
        }
        return hostMatchesSubscription(d.subscription_host, target.subscription_host);
      });

      await Promise.all(
        toKick.map((d) =>
          deviceStore!.updateDevice(d.device_id, {
            kick_requested_at: nowIso,
            kick_reason: 'exclusive_transfer',
            is_playing: false,
            exclusive_owner: false,
          }),
        ),
      );

      res.json({
        ok: true,
        target_device_id: targetId,
        kicked_count: toKick.length,
        kicked_device_ids: toKick.map((d) => d.device_id),
        scope,
        device: updatedTarget,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[Admin Device Exclusive] Error for ${targetId}: ${message}`);
      res.status(500).json({ error: 'Failed to enforce exclusive device mode', code: 'INTERNAL_ERROR' });
    }
  });

  // Admin Xtream Subscription Inspector (reuses hardened UA/protocol/redirect cascade, NEVER stores passwords)
  app.post('/api/admin/inspect-subscription', requireAdminAuth, async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const serverUrl = String(body.serverUrl ?? '').trim();
    const username = String(body.username ?? '').trim();
    const password = String(body.password ?? '').trim();
    if (!serverUrl || !username || !password) {
      res.status(400).json({ error: 'Missing serverUrl, username, or password', code: 'BAD_REQUEST' });
      return;
    }

    const normalizedHost = normalizeSubscriptionHost(serverUrl);
    if (!normalizedHost) {
      res.status(400).json({ error: 'Invalid server URL', code: 'INVALID_URL' });
      return;
    }

    const upstream = await queryXtreamUpstream({ serverUrl, username, password });
    if (!upstream.ok) {
      res.status(upstream.status).json({
        error: upstream.error,
        code: upstream.code,
        ...(upstream.upstreamStatus !== undefined ? { upstreamStatus: upstream.upstreamStatus } : {}),
        detail: upstream.detail,
      });
      return;
    }

    const payload = upstream.data as {
      user_info?: {
        auth?: unknown;
        status?: unknown;
        exp_date?: unknown;
        active_cons?: unknown;
        max_connections?: unknown;
        is_trial?: unknown;
        created_at?: unknown;
      };
    };
    const userInfo = payload?.user_info || {};
    const authenticated = isXtreamAuthSuccess(userInfo);
    const statusStr = String(userInfo.status || (authenticated ? 'Active' : 'Disabled'));
    const expSec =
      userInfo.exp_date && userInfo.exp_date !== 'null' ? Number(userInfo.exp_date) : NaN;
    const expIso =
      Number.isFinite(expSec) && expSec > 0 ? new Date(expSec * 1000).toISOString() : null;
    const expired =
      statusStr.toLowerCase() === 'expired' ||
      (Number.isFinite(expSec) && expSec > 0 && expSec * 1000 < Date.now());
    const createdSec =
      userInfo.created_at && userInfo.created_at !== 'null' ? Number(userInfo.created_at) : NaN;
    const createdIso =
      Number.isFinite(createdSec) && createdSec > 0
        ? new Date(createdSec * 1000).toISOString()
        : null;
    const activeConsNum = Number(userInfo.active_cons ?? 0);
    const maxConsRaw = userInfo.max_connections;
    const maxConsNum =
      maxConsRaw !== undefined && maxConsRaw !== null && maxConsRaw !== '' && Number.isFinite(Number(maxConsRaw))
        ? Number(maxConsRaw)
        : null;

    const resolvedHost = normalizeSubscriptionHost(upstream.resolvedBase || serverUrl) || normalizedHost;
    const allDevices = await deviceStore!.listDevices();
    const userLower = username.toLowerCase();
    const connectedDevices = allDevices
      .filter((d) => {
        if (!d.subscription_user || d.subscription_user.toLowerCase() !== userLower) return false;
        return (
          hostMatchesSubscription(d.subscription_host, resolvedHost) ||
          hostMatchesSubscription(d.subscription_host, normalizedHost)
        );
      })
      .sort((a, b) => new Date(b.last_seen).getTime() - new Date(a.last_seen).getTime());

    const onlineThresholdMs = Date.now() - 2 * 60 * 1000;
    let onlineNow = 0;
    let tvCount = 0;
    let mobileCount = 0;
    let desktopCount = 0;
    for (const d of connectedDevices) {
      const ms = new Date(d.last_seen).getTime();
      if (Number.isFinite(ms) && ms >= onlineThresholdMs) onlineNow++;
      if (d.device_type === 'lg_tv' || d.device_type === 'android_tv') tvCount++;
      else if (d.device_type === 'mobile') mobileCount++;
      else desktopCount++;
    }

    res.json({
      subscription: {
        authenticated,
        status: statusStr,
        expired,
        exp_date: expIso,
        active_cons: Number.isFinite(activeConsNum) ? activeConsNum : 0,
        max_connections: maxConsNum,
        is_trial: String(userInfo.is_trial || '0') === '1',
        created_at: createdIso,
        normalized_host: resolvedHost,
        username,
        resolved_server_url: upstream.resolvedBase || serverUrl,
      },
      connected_summary: {
        total: connectedDevices.length,
        online_now: onlineNow,
        tv_count: tvCount,
        mobile_count: mobileCount,
        desktop_count: desktopCount,
      },
      connected_devices: connectedDevices,
    });
  });

  // Admin Global Settings Update
  app.patch('/api/admin/settings', requireAdminAuth, async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const patch: Partial<AppSettingsRecord> = {};

    if ('default_mode' in body) {
      if (body.default_mode !== 'open' && body.default_mode !== 'trial' && body.default_mode !== 'locked') {
        res.status(400).json({ error: 'Invalid default_mode', code: 'BAD_REQUEST' });
        return;
      }
      patch.default_mode = body.default_mode as DefaultMode;
    }

    if ('trial_days' in body) {
      const n = Number(body.trial_days);
      if (!Number.isFinite(n) || Math.round(n) < 1 || Math.round(n) > 3650) {
        res.status(400).json({ error: 'trial_days must be between 1 and 3650', code: 'BAD_REQUEST' });
        return;
      }
      patch.trial_days = Math.round(n);
    }

    if ('support_contact' in body) {
      if (typeof body.support_contact !== 'string') {
        res.status(400).json({ error: 'Invalid support_contact', code: 'BAD_REQUEST' });
        return;
      }
      patch.support_contact = body.support_contact
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .trim()
        .slice(0, 200);
    }

    if (Object.keys(patch).length === 0) {
      res.status(400).json({ error: 'No valid settings fields provided', code: 'BAD_REQUEST' });
      return;
    }

    try {
      const settings = await deviceStore!.updateSettings(patch);
      res.json({ settings });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[Admin Settings Patch] Error: ${message}`);
      res.status(500).json({ error: 'Failed to update settings', code: 'INTERNAL_ERROR' });
    }
  });

  // Serve built frontend in production when present
  const distDir = options.clientDistPath;
  if (distDir && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}
