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
  normalizeAppVersion,
  normalizeDeviceId,
  normalizePlatform,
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

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const UPSTREAM_TIMEOUT_MS = 25_000;
const LARGE_CATALOG_TIMEOUT_MS = 60_000;
const LARGE_CATALOG_ACTIONS = new Set([
  'get_live_streams',
  'get_vod_streams',
  'get_series',
  'get_live_categories',
  'get_vod_categories',
  'get_series_categories',
]);
const UPSTREAM_HEADERS: Record<string, string> = {
  'User-Agent': DEFAULT_USER_AGENT,
  Accept: '*/*',
};

const MAX_STREAM_REDIRECTS = 8;
const STREAM_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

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

  app.use(
    cors({
      origin: '*',
      exposedHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length', 'Content-Type'],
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

  // Xtream Codes player_api.php proxy (GET & POST)
  const handleXtream = async (req: Request, res: Response) => {
    const { serverUrl, username, password, action, params } = extractXtreamInputs(req);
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

    const target = new URL(`${cleanBase}/player_api.php`);
    target.searchParams.set('username', username.trim());
    target.searchParams.set('password', password.trim());
    if (action) {
      target.searchParams.set('action', action);
    }
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && k !== 'username' && k !== 'password' && k !== 'action') {
        target.searchParams.set(k, String(v));
      }
    }

    const timeoutMs = LARGE_CATALOG_ACTIONS.has(action)
      ? LARGE_CATALOG_TIMEOUT_MS
      : UPSTREAM_TIMEOUT_MS;
    const safeTarget = redactUrl(target.toString());

    const fetchUpstreamOnce = async (urlStr: string): Promise<globalThis.Response> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(urlStr, {
          headers: UPSTREAM_HEADERS,
          signal: controller.signal,
          redirect: 'follow',
        });
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      let upstream: globalThis.Response;
      try {
        upstream = await fetchUpstreamOnce(target.toString());
      } catch (firstErr) {
        const firstInfo = classifyFetchError(firstErr);
        if (firstInfo.code !== 'TIMEOUT' && !target.port) {
          const altTarget = new URL(target.toString());
          altTarget.protocol = target.protocol === 'http:' ? 'https:' : 'http:';
          console.error(
            `[Proxy /api/xtream] Primary protocol failed (${firstInfo.detail}) for ${safeTarget}; retrying ${redactUrl(altTarget.toString())}`,
          );
          upstream = await fetchUpstreamOnce(altTarget.toString());
        } else {
          throw firstErr;
        }
      }

      if (upstream.status === 401 || upstream.status === 403) {
        console.error(`[Proxy /api/xtream] HTTP ${upstream.status} from ${safeTarget}`);
        res.status(401).json({
          error: 'Invalid credentials',
          code: 'UNAUTHORIZED',
          upstreamStatus: upstream.status,
          detail: `Upstream returned HTTP ${upstream.status}`,
        });
        return;
      }

      const rawText = await upstream.text();
      if (!upstream.ok && !rawText) {
        console.error(`[Proxy /api/xtream] Empty HTTP ${upstream.status} from ${safeTarget}`);
        res.status(upstream.status).json({
          error: `Upstream returned HTTP ${upstream.status}`,
          code: 'UPSTREAM_ERROR',
          upstreamStatus: upstream.status,
          detail: `Upstream returned empty body with HTTP ${upstream.status}`,
        });
        return;
      }

      try {
        const parsed = JSON.parse(rawText);
        if (!upstream.ok) {
          console.error(`[Proxy /api/xtream] HTTP ${upstream.status} JSON from ${safeTarget}`);
        }
        res.status(upstream.ok ? 200 : upstream.status).json(parsed);
      } catch {
        const preview = rawText.slice(0, 160).replace(/\s+/g, ' ');
        console.error(
          `[Proxy /api/xtream] Invalid JSON (HTTP ${upstream.status}) from ${safeTarget}: ${preview}`,
        );
        res.status(502).json({
          error: 'Upstream returned malformed JSON',
          code: 'INVALID_JSON',
          upstreamStatus: upstream.status,
          detail: `Non-JSON response (HTTP ${upstream.status}): ${preview || '<empty>'}`,
        });
      }
    } catch (err) {
      const info = classifyFetchError(err);
      console.error(`[Proxy /api/xtream] ${info.code} (${info.status}) for ${safeTarget}: ${info.detail}`);
      res.status(info.status).json({ error: info.message, code: info.code, detail: info.detail });
    }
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

  // Streaming & media proxy with Range support, redirect chasing + HLS manifest rewriting
  const handleStream = async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url ?? '');
    let targetUrl: string;
    try {
      targetUrl = sanitizeUpstreamUrl(rawUrl);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message, code: 'INVALID_URL' });
      return;
    }

    const controller = new AbortController();
    let clientClosed = false;
    const connectTimer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    const safeTarget = redactUrl(targetUrl);
    res.on('close', () => {
      clearTimeout(connectTimer);
      if (!res.writableEnded) {
        clientClosed = true;
        controller.abort();
      }
    });

    const headers: Record<string, string> = {
      ...UPSTREAM_HEADERS,
      'Accept-Encoding': 'identity',
    };
    if (typeof req.headers.range === 'string' && req.headers.range.trim()) {
      headers.Range = req.headers.range.trim();
    }
    if (typeof req.headers['if-range'] === 'string' && req.headers['if-range'].trim()) {
      headers['If-Range'] = req.headers['if-range'].trim();
    }

    const isHead = req.method === 'HEAD';

    try {
      const { upstream, finalUrl } = await fetchStreamWithRedirects(targetUrl, {
        method: isHead ? 'HEAD' : 'GET',
        headers,
        signal: controller.signal,
      });
      clearTimeout(connectTimer);

      if (upstream.status === 416) {
        res.status(416);
        const contentRange = upstream.headers.get('content-range');
        if (contentRange) res.setHeader('Content-Range', contentRange);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader(
          'Access-Control-Expose-Headers',
          'Content-Range, Accept-Ranges, Content-Length, Content-Type',
        );
        upstream.body?.cancel().catch(() => {});
        res.end();
        return;
      }

      if (!upstream.ok && upstream.status !== 206) {
        upstream.body?.cancel().catch(() => {});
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
      const isHls =
        /\.m3u8(\?|$)/i.test(finalUrl) ||
        /\.m3u8(\?|$)/i.test(targetUrl) ||
        /mpegurl/i.test(rawContentType);

      if (isHls) {
        if (isHead) {
          upstream.body?.cancel().catch(() => {});
          res.status(200);
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.end();
          return;
        }
        const manifestText = await upstream.text();
        const rewritten = rewriteHlsManifest(manifestText, finalUrl, '/api/stream?url=');
        res.status(200);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.send(rewritten);
        return;
      }

      res.status(upstream.status);
      const resolvedContentType = inferMediaContentType(finalUrl, rawContentType);
      if (resolvedContentType) res.setHeader('Content-Type', resolvedContentType);
      const contentLength = upstream.headers.get('content-length');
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
        'Content-Range, Accept-Ranges, Content-Length, Content-Type',
      );
      res.setHeader('Cache-Control', 'no-store');

      if (isHead || !upstream.body) {
        upstream.body?.cancel().catch(() => {});
        res.end();
        return;
      }

      res.flushHeaders();
      const nodeStream = Readable.fromWeb(upstream.body as unknown as NodeReadableStream);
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

  // Privacy-safe Device ID registration & licensing heartbeat
  app.post('/api/device/heartbeat', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const deviceId = normalizeDeviceId(body.device_id);
    if (!deviceId) {
      res.status(400).json({ error: 'Invalid device_id', code: 'INVALID_DEVICE_ID' });
      return;
    }

    const platform = normalizePlatform(body.platform);
    const appVersion = normalizeAppVersion(body.app_version);
    const playlistLabel = sanitizePlaylistLabel(body.playlist_label);

    if (!deviceStore) {
      res.json({
        allowed: true,
        status: 'active',
        expires_at: null,
        support_contact: '',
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
          app_version: appVersion,
          playlist_label: playlistLabel,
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
              app_version: appVersion,
            };
            if (playlistLabel) {
              patch.playlist_label = playlistLabel;
            }
            device = (await deviceStore.updateDevice(deviceId, patch)) ?? retryExisting;
          } else {
            throw new Error(code ? `Device insert failed (${code})` : 'Device insert failed');
          }
        }
      } else {
        const patch: Partial<DeviceRecord> = {
          last_seen: nowIso,
          platform,
          app_version: appVersion,
        };
        if (playlistLabel) {
          patch.playlist_label = playlistLabel;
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
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[Device Heartbeat] Fail-open on backend error for ${deviceId}: ${message}`);
      res.json({
        allowed: true,
        status: 'active',
        expires_at: null,
        support_contact: '',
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
      const onlineThresholdMs = now.getTime() - 5 * 60 * 1000;
      let onlineNow = 0;
      let activeCount = 0;
      let blockedOrExpiredCount = 0;

      for (const d of sortedDevices) {
        const lastSeenMs = new Date(d.last_seen).getTime();
        if (Number.isFinite(lastSeenMs) && lastSeenMs >= onlineThresholdMs) {
          onlineNow++;
        }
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
