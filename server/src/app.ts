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

const DEFAULT_USER_AGENT = 'NOVA-STREAM/1.0 IPTV-Player';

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

function classifyFetchError(err: unknown): { status: number; code: string; message: string } {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (name === 'AbortError' || name === 'TimeoutError' || /timeout/i.test(msg)) {
    return { status: 504, code: 'TIMEOUT', message: 'Upstream server timed out' };
  }
  return { status: 502, code: 'UNREACHABLE', message: msg || 'Upstream server unreachable' };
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

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const upstream = await fetch(target.toString(), {
        headers: { 'User-Agent': DEFAULT_USER_AGENT, Accept: 'application/json' },
        signal: controller.signal,
      });

      if (upstream.status === 401 || upstream.status === 403) {
        res.status(401).json({ error: 'Invalid credentials', code: 'UNAUTHORIZED' });
        return;
      }

      const rawText = await upstream.text();
      if (!upstream.ok && !rawText) {
        res.status(upstream.status).json({
          error: `Upstream returned HTTP ${upstream.status}`,
          code: 'UPSTREAM_ERROR',
        });
        return;
      }

      try {
        const parsed = JSON.parse(rawText);
        res.status(upstream.ok ? 200 : upstream.status).json(parsed);
      } catch {
        res.status(502).json({ error: 'Upstream returned malformed JSON', code: 'INVALID_JSON' });
      }
    } catch (err) {
      const info = classifyFetchError(err);
      res.status(info.status).json({ error: info.message, code: info.code });
    } finally {
      clearTimeout(timer);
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
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const upstream = await fetch(target.toString(), {
        headers: { 'User-Agent': DEFAULT_USER_AGENT },
        signal: controller.signal,
      });
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: `Upstream returned ${upstream.status}`, code: 'UPSTREAM_ERROR' });
        return;
      }
      const xml = await upstream.text();
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.send(xml);
    } catch (err) {
      const info = classifyFetchError(err);
      res.status(info.status).json({ error: info.message, code: info.code });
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
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const upstream = await fetch(targetUrl, {
        headers: { 'User-Agent': DEFAULT_USER_AGENT },
        signal: controller.signal,
      });
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: `Upstream returned ${upstream.status}`, code: 'UPSTREAM_ERROR' });
        return;
      }
      const text = await upstream.text();
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send(text);
    } catch (err) {
      const info = classifyFetchError(err);
      res.status(info.status).json({ error: info.message, code: info.code });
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
    req.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    const headers: Record<string, string> = {
      'User-Agent': DEFAULT_USER_AGENT,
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

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).json({ error: `Stream returned ${upstream.status}`, code: 'STREAM_ERROR' });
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
      if (controller.signal.aborted) return;
      const info = classifyFetchError(err);
      if (!res.headersSent) {
        res.status(info.status).json({ error: info.message, code: info.code });
      } else {
        res.end();
      }
    }
  });

  // QR Code TV Login pairing endpoints
  app.post('/api/pair/create', (_req, res) => {
    const session = createPairingSession();
    res.json({ code: session.code, expiresAt: session.expiresAt });
  });

  app.get('/api/pair/:code/status', (req, res) => {
    const result = getPairingStatus(req.params.code);
    if (result.status === 'not_found') {
      res.status(404).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/pair/:code/submit', (req, res) => {
    const payload = req.body as PairingPayload;
    const result = submitPairingSession(req.params.code, payload);
    if (!result.ok) {
      const codeStatus =
        result.reason === 'not_found' ? 404 : result.reason === 'expired' ? 410 : 400;
      res.status(codeStatus).json(result);
      return;
    }
    res.json({ ok: true });
  });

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
