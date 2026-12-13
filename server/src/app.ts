import express, { type Request, type Response } from 'express';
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

export interface ProxyAppOptions {
  clientDistPath?: string;
  port?: number;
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

  app.use(cors({ origin: '*', exposedHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length'] }));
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

  // Streaming & media proxy with Range support + HLS manifest rewriting
  app.get('/api/stream', async (req, res) => {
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
    req.on('close', () => {
      clearTimeout(connectTimer);
      if (!res.writableEnded) {
        clientClosed = true;
        controller.abort();
      }
    });

    const headers: Record<string, string> = {
      ...UPSTREAM_HEADERS,
    };
    if (typeof req.headers.range === 'string') {
      headers.Range = req.headers.range;
    }

    try {
      const upstream = await fetch(targetUrl, {
        headers,
        signal: controller.signal,
        redirect: 'follow',
      });
      clearTimeout(connectTimer);

      if (!upstream.ok && upstream.status !== 206) {
        console.error(`[Proxy /api/stream] HTTP ${upstream.status} from ${safeTarget}`);
        res.status(upstream.status).json({
          error: `Stream returned HTTP ${upstream.status}`,
          code: 'STREAM_ERROR',
          upstreamStatus: upstream.status,
          detail: `Upstream stream returned HTTP ${upstream.status}`,
        });
        return;
      }

      const contentType = upstream.headers.get('content-type') || '';
      const finalUrl = upstream.url || targetUrl;
      const isHls =
        /\.m3u8(\?|$)/i.test(finalUrl) ||
        /mpegurl/i.test(contentType);

      if (isHls) {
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
      if (contentType) res.setHeader('Content-Type', contentType);
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const acceptRanges = upstream.headers.get('accept-ranges');
      res.setHeader('Accept-Ranges', acceptRanges || 'bytes');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');

      if (!upstream.body) {
        res.end();
        return;
      }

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
  });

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
