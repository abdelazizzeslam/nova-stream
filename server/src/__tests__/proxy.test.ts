import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { rewriteHlsManifest, sanitizeUpstreamUrl } from '../utils/hlsRewriter.js';
import { createProxyApp, inferMediaContentType } from '../app.js';
import { createMockXtreamApp } from '../../mock-xtream.js';

describe('HLS Rewriter & Upstream Sanitizer', () => {
  it('rewrites relative segments, variant playlists, and URI attributes', () => {
    const manifest = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-KEY:METHOD=AES-128,URI="keys/enc.key"
#EXTINF:4.0,
seg0.ts
#EXTINF:4.0,
https://cdn.example.com/live/seg1.ts
`;
    const rewritten = rewriteHlsManifest(manifest, 'http://origin.tv:8080/live/stream.m3u8');
    expect(rewritten).toContain(
      'URI="/api/stream?url=http%3A%2F%2Forigin.tv%3A8080%2Flive%2Fkeys%2Fenc.key"',
    );
    expect(rewritten).toContain(
      '/api/stream?url=http%3A%2F%2Forigin.tv%3A8080%2Flive%2Fseg0.ts',
    );
    expect(rewritten).toContain(
      '/api/stream?url=https%3A%2F%2Fcdn.example.com%2Flive%2Fseg1.ts',
    );
  });

  it('sanitizes upstream HTTP/HTTPS URLs including casing and spacing variants', () => {
    expect(sanitizeUpstreamUrl('  example.com:8000/  ')).toBe('http://example.com:8000');
    expect(sanitizeUpstreamUrl('w4k.live')).toBe('http://w4k.live');
    expect(sanitizeUpstreamUrl('Http://w4k.live/')).toBe('http://w4k.live');
    expect(sanitizeUpstreamUrl('HTTP://w4k.live/')).toBe('http://w4k.live');
    expect(sanitizeUpstreamUrl('http: //w4k.live')).toBe('http://w4k.live');
    expect(sanitizeUpstreamUrl('https://w4k.live')).toBe('https://w4k.live');
    expect(sanitizeUpstreamUrl('https://w4k.live:443')).toBe('https://w4k.live:443');
    expect(sanitizeUpstreamUrl('http://w4k.live:80')).toBe('http://w4k.live:80');
    expect(sanitizeUpstreamUrl('w4k.live:443')).toBe('https://w4k.live:443');
    expect(sanitizeUpstreamUrl('https://w4k.live:8080/')).toBe('https://w4k.live:8080');
    expect(() => sanitizeUpstreamUrl('javascript:alert(1)')).toThrow();
  });
});

describe('Proxy Server Integration against Mock Xtream Server', () => {
  let mockServer: http.Server;
  let proxyServer: http.Server;
  let mockUrl = '';
  let proxyUrl = '';

  beforeAll(async () => {
    mockServer = await new Promise<http.Server>((resolve) => {
      const s = createMockXtreamApp().listen(0, '127.0.0.1', () => resolve(s));
    });
    const mockPort = (mockServer.address() as AddressInfo).port;
    mockUrl = `http://127.0.0.1:${mockPort}`;

    proxyServer = await new Promise<http.Server>((resolve) => {
      const s = createProxyApp().listen(0, '127.0.0.1', () => resolve(s));
    });
    const proxyPort = (proxyServer.address() as AddressInfo).port;
    proxyUrl = `http://127.0.0.1:${proxyPort}`;
  });

  afterAll(async () => {
    await Promise.all([
      new Promise<void>((r) => proxyServer?.close(() => r())),
      new Promise<void>((r) => mockServer?.close(() => r())),
    ]);
  });

  it('exposes /api/health with status, uptime, and mode', async () => {
    const healthRes = await fetch(`${proxyUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const data = (await healthRes.json()) as { ok: boolean; status: string; uptime: number; mode: string };
    expect(data.ok).toBe(true);
    expect(data.status).toBe('ok');
    expect(typeof data.uptime).toBe('number');
    expect(typeof data.mode).toBe('string');
  });

  it('authenticates active account and detects expired, invalid, and malformed JSON responses', async () => {
    const okRes = await fetch(`${proxyUrl}/api/xtream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serverUrl: mockUrl, username: 'demo', password: 'demo123' }),
    });
    expect(okRes.status).toBe(200);
    const okData = (await okRes.json()) as { user_info: { auth: number; status: string } };
    expect(okData.user_info.auth).toBe(1);
    expect(okData.user_info.status).toBe('Active');

    const badRes = await fetch(`${proxyUrl}/api/xtream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serverUrl: mockUrl, username: 'wrong', password: 'wrong' }),
    });
    const badData = (await badRes.json()) as { user_info: { auth: number } };
    expect(badData.user_info.auth).toBe(0);

    const brokenRes = await fetch(`${proxyUrl}/api/xtream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serverUrl: mockUrl, username: 'broken', password: 'broken' }),
    });
    expect(brokenRes.status).toBe(502);
    const brokenData = (await brokenRes.json()) as { code: string };
    expect(brokenData.code).toBe('INVALID_JSON');
  });

  it('rewrites HLS manifests and forwards byte Range requests on /api/stream', async () => {
    const hlsRes = await fetch(
      `${proxyUrl}/api/stream?url=${encodeURIComponent(`${mockUrl}/live/demo/demo123/1001.m3u8`)}`,
    );
    expect(hlsRes.status).toBe(200);
    const hlsBody = await hlsRes.text();
    expect(hlsBody).toContain('/api/stream?url=');
    expect(hlsBody).toContain('seg0.ts');

    const mp4Res = await fetch(
      `${proxyUrl}/api/stream?url=${encodeURIComponent(`${mockUrl}/movie/demo/demo123/2003.mp4`)}`,
      { headers: { Range: 'bytes=0-1023' } },
    );
    expect(mp4Res.status).toBe(206);
    expect(mp4Res.headers.get('content-range')).toMatch(/^bytes 0-1023\/\d+/);
    const buf = await mp4Res.arrayBuffer();
    expect(buf.byteLength).toBe(1024);
  });

  it('completes QR pairing lifecycle (create -> status -> submit -> status -> ack)', async () => {
    const created = (await (
      await fetch(`${proxyUrl}/api/pair/create`, { method: 'POST' })
    ).json()) as { code: string };
    expect(created.code).toMatch(/^\d{6}$/);

    const pending = (await (
      await fetch(`${proxyUrl}/api/pair/${created.code}/status`)
    ).json()) as { status: string };
    expect(pending.status).toBe('pending');

    const submitRes = await fetch(`${proxyUrl}/api/pair/${created.code}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'xtream',
        name: '  TV  ',
        serverUrl: `\u200F  ${mockUrl}/player_api.php  `,
        username: ' \u200Edemo ',
        password: ' demo123\u200B ',
      }),
    });
    expect(submitRes.status).toBe(200);

    const statusRes = await fetch(`${proxyUrl}/api/pair/${created.code}/status`);
    expect(statusRes.headers.get('cache-control')).toContain('no-store');
    const completed = (await statusRes.json()) as {
      status: string;
      payload?: { name?: string; serverUrl: string; username: string; password: string };
    };
    expect(completed.status).toBe('completed');
    expect(completed.payload?.name).toBe('TV');
    expect(completed.payload?.serverUrl).toBe(mockUrl);
    expect(completed.payload?.username).toBe('demo');
    expect(completed.payload?.password).toBe('demo123');

    // Verify paired credentials authenticate cleanly against /api/xtream
    const xtreamAuth = await fetch(`${proxyUrl}/api/xtream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serverUrl: completed.payload!.serverUrl,
        username: completed.payload!.username,
        password: completed.payload!.password,
      }),
    });
    expect(xtreamAuth.status).toBe(200);
    const xtreamData = (await xtreamAuth.json()) as { user_info: { auth: number } };
    expect(xtreamData.user_info.auth).toBe(1);

    await fetch(`${proxyUrl}/api/pair/${created.code}/ack`, { method: 'POST' });
    const afterAck = await fetch(`${proxyUrl}/api/pair/${created.code}/status`);
    expect(afterAck.status).toBe(404);
  });

  it('infers media Content-Type accurately when upstream returns generic octet-stream', () => {
    expect(inferMediaContentType('http://cdn.tv/movie/123.mkv?token=abc', 'application/octet-stream')).toBe(
      'video/x-matroska',
    );
    expect(inferMediaContentType('http://cdn.tv/movie/123.mp4', '')).toBe('video/mp4');
    expect(inferMediaContentType('http://cdn.tv/movie/123.mp4', 'video/mp4')).toBe('video/mp4');
    expect(inferMediaContentType('http://cdn.tv/live/123.ts', 'binary/octet-stream')).toBe('video/mp2t');
  });

  it('follows chained 301->302->307 redirects while forwarding Range and returning 206 + inferred Content-Type', async () => {
    const payload = Buffer.alloc(4096, 0x41);
    let redirectServer: http.Server | null = null;
    try {
      redirectServer = await new Promise<http.Server>((resolve) => {
        const srv = http.createServer((req, res) => {
          const reqUrl = req.url || '/';
          if (reqUrl === '/hop1') {
            res.writeHead(301, { Location: '/hop2' });
            res.end();
            return;
          }
          if (reqUrl === '/hop2') {
            res.writeHead(302, { Location: '/hop3' });
            res.end();
            return;
          }
          if (reqUrl === '/hop3') {
            res.writeHead(307, { Location: '/final/movie.mkv?sig=xyz' });
            res.end();
            return;
          }
          if (reqUrl.startsWith('/final/movie.mkv') || reqUrl.startsWith('/final/movie.mp4')) {
            const range = req.headers.range;
            if (range) {
              const m = /bytes=(\d+)-(\d*)/.exec(range);
              const start = m ? Number(m[1]) : 0;
              const end = m && m[2] ? Math.min(Number(m[2]), payload.length - 1) : payload.length - 1;
              if (start >= payload.length || start > end) {
                res.writeHead(416, {
                  'Content-Range': `bytes */${payload.length}`,
                  'Accept-Ranges': 'bytes',
                });
                res.end();
                return;
              }
              const chunk = payload.subarray(start, end + 1);
              res.writeHead(206, {
                'Content-Type': 'application/octet-stream',
                'Content-Range': `bytes ${start}-${end}/${payload.length}`,
                'Content-Length': String(chunk.length),
                'Accept-Ranges': 'bytes',
              });
              if (req.method === 'HEAD') {
                res.end();
                return;
              }
              res.end(chunk);
              return;
            }
            res.writeHead(200, {
              'Content-Type': 'application/octet-stream',
              'Content-Length': String(payload.length),
              'Accept-Ranges': 'bytes',
            });
            res.end(req.method === 'HEAD' ? undefined : payload);
            return;
          }
          res.writeHead(404);
          res.end();
        });
        srv.listen(0, '127.0.0.1', () => resolve(srv));
      });
      const rPort = (redirectServer.address() as AddressInfo).port;
      const rOrigin = `http://127.0.0.1:${rPort}`;

      // 301 -> 302 -> 307 -> .mkv 206 Partial Content
      const mkvRes = await fetch(
        `${proxyUrl}/api/stream?url=${encodeURIComponent(`${rOrigin}/hop1`)}`,
        { headers: { Range: 'bytes=0-1023' } },
      );
      expect(mkvRes.status).toBe(206);
      expect(mkvRes.headers.get('content-range')).toBe(`bytes 0-1023/${payload.length}`);
      expect(mkvRes.headers.get('accept-ranges')).toBe('bytes');
      expect(mkvRes.headers.get('content-length')).toBe('1024');
      expect(mkvRes.headers.get('content-type')).toBe('video/x-matroska');
      const mkvBuf = await mkvRes.arrayBuffer();
      expect(mkvBuf.byteLength).toBe(1024);

      // Direct .mp4 octet-stream inferred as video/mp4
      const mp4Res = await fetch(
        `${proxyUrl}/api/stream?url=${encodeURIComponent(`${rOrigin}/final/movie.mp4`)}`,
        { headers: { Range: 'bytes=100-199' } },
      );
      expect(mp4Res.status).toBe(206);
      expect(mp4Res.headers.get('content-type')).toBe('video/mp4');
      expect(mp4Res.headers.get('content-length')).toBe('100');

      // 416 Range Not Satisfiable forwarded cleanly
      const badRangeRes = await fetch(
        `${proxyUrl}/api/stream?url=${encodeURIComponent(`${rOrigin}/final/movie.mp4`)}`,
        { headers: { Range: `bytes=${payload.length + 10}-${payload.length + 20}` } },
      );
      expect(badRangeRes.status).toBe(416);
      expect(badRangeRes.headers.get('content-range')).toBe(`bytes */${payload.length}`);
      expect(badRangeRes.headers.get('accept-ranges')).toBe('bytes');

      // HEAD support returns headers with empty body
      const headRes = await fetch(
        `${proxyUrl}/api/stream?url=${encodeURIComponent(`${rOrigin}/hop1`)}`,
        { method: 'HEAD', headers: { Range: 'bytes=0-1023' } },
      );
      expect(headRes.status).toBe(206);
      expect(headRes.headers.get('content-type')).toBe('video/x-matroska');
      expect(headRes.headers.get('content-range')).toBe(`bytes 0-1023/${payload.length}`);
    } finally {
      if (redirectServer) {
        await new Promise<void>((r) => redirectServer!.close(() => r()));
      }
    }
  });

  it('retries strict User-Agent cascade (403 -> IPTVSmartersPro / VLC -> 200 auth:"1") with BOM stripping', async () => {
    const seenUAs: string[] = [];
    const strictServer = await new Promise<http.Server>((resolve) => {
      const srv = http.createServer((req, res) => {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        const ua = req.headers['user-agent'] || '';
        seenUAs.push(ua);
        if (u.searchParams.get('username') === 'smarters') {
          if (ua === 'IPTVSmartersPro') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end('\uFEFF{"user_info":{"auth":"1","status":"Active"}}');
            return;
          }
          res.writeHead(403, { 'Content-Type': 'text/plain' });
          res.end('Forbidden');
          return;
        }
        if (u.searchParams.get('username') === 'vlcOnly') {
          if (ua === 'IPTVSmartersPro') {
            res.writeHead(403);
            res.end('Blocked');
            return;
          }
          if (ua.startsWith('Dalvik')) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end('{"user_info":{"auth":0,"status":"Disabled"}}');
            return;
          }
          if (ua.startsWith('VLC/')) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end('{"user_info":{"auth":"1","status":"Active"}}');
            return;
          }
          res.writeHead(403);
          res.end('Blocked');
          return;
        }
        res.writeHead(404);
        res.end();
      });
      srv.listen(0, '127.0.0.1', () => resolve(srv));
    });

    try {
      const sPort = (strictServer.address() as AddressInfo).port;
      const sUrl = `http://127.0.0.1:${sPort}`;

      const resA = await fetch(`${proxyUrl}/api/xtream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serverUrl: sUrl, username: 'smarters', password: 'pw' }),
      });
      expect(resA.status).toBe(200);
      const dataA = (await resA.json()) as { user_info: { auth: string; status: string } };
      expect(dataA.user_info.auth).toBe('1');
      expect(dataA.user_info.status).toBe('Active');
      expect(resA.headers.get('x-xtream-resolved-base')).toBe(sUrl);

      seenUAs.length = 0;
      const resB = await fetch(`${proxyUrl}/api/xtream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serverUrl: sUrl, username: 'vlcOnly', password: 'pw' }),
      });
      expect(resB.status).toBe(200);
      const dataB = (await resB.json()) as { user_info: { auth: string; status: string } };
      expect(dataB.user_info.auth).toBe('1');
      expect(seenUAs[0]).toBe('IPTVSmartersPro');
      expect(seenUAs[1]).toContain('Dalvik');
      expect(seenUAs[2]).toContain('VLC/');
    } finally {
      await new Promise<void>((r) => strictServer.close(() => r()));
    }
  });

  it('returns PROVIDER_BLOCKED (not INVALID_CREDENTIALS) on 403, Cloudflare HTML, or empty body', async () => {
    const blockServer = await new Promise<http.Server>((resolve) => {
      const srv = http.createServer((req, res) => {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        const mode = u.searchParams.get('username');
        if (mode === 'always403') {
          res.writeHead(403, { 'Content-Type': 'text/plain' });
          res.end('Access denied');
          return;
        }
        if (mode === 'cloudflare') {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end('<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><script>var a={"x":1};</script>Cloudflare</body></html>');
          return;
        }
        if (mode === 'empty') {
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          res.end('');
          return;
        }
        res.writeHead(451);
        res.end('Unavailable for legal reasons');
      });
      srv.listen(0, '127.0.0.1', () => resolve(srv));
    });

    try {
      const bPort = (blockServer.address() as AddressInfo).port;
      const bUrl = `http://127.0.0.1:${bPort}`;

      const r403 = await fetch(`${proxyUrl}/api/xtream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serverUrl: bUrl, username: 'always403', password: 'pw' }),
      });
      expect(r403.status).toBe(403);
      const d403 = (await r403.json()) as { code: string; upstreamStatus: number };
      expect(d403.code).toBe('PROVIDER_BLOCKED');
      expect(d403.upstreamStatus).toBe(403);

      const rCf = await fetch(`${proxyUrl}/api/xtream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serverUrl: bUrl, username: 'cloudflare', password: 'pw' }),
      });
      expect(rCf.status).toBe(502);
      const dCf = (await rCf.json()) as { code: string };
      expect(dCf.code).toBe('PROVIDER_BLOCKED');

      const rEmpty = await fetch(`${proxyUrl}/api/xtream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serverUrl: bUrl, username: 'empty', password: 'pw' }),
      });
      expect(rEmpty.status).toBe(502);
      const dEmpty = (await rEmpty.json()) as { code: string };
      expect(dEmpty.code).toBe('PROVIDER_BLOCKED');
    } finally {
      await new Promise<void>((r) => blockServer.close(() => r()));
    }
  });

  it('falls back from https:// to http:// and follows 302 redirect preserving IPTV User-Agent', async () => {
    let seenRedirectUA = '';
    const redirAuthServer = await new Promise<http.Server>((resolve) => {
      const srv = http.createServer((req, res) => {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        if (u.pathname === '/player_api.php') {
          res.writeHead(302, { Location: `/v2/player_api.php${u.search}` });
          res.end();
          return;
        }
        if (u.pathname === '/v2/player_api.php') {
          seenRedirectUA = req.headers['user-agent'] || '';
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('{"user_info":{"auth":1,"status":"Active"}}');
          return;
        }
        res.writeHead(404);
        res.end();
      });
      srv.listen(0, '127.0.0.1', () => resolve(srv));
    });

    try {
      const port = (redirAuthServer.address() as AddressInfo).port;
      // Intentionally request https:// against local HTTP server to test protocol fallback
      const res = await fetch(`${proxyUrl}/api/xtream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverUrl: `https://127.0.0.1:${port}`,
          username: 'demo',
          password: 'pw',
        }),
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('x-xtream-resolved-base')).toBe(`http://127.0.0.1:${port}`);
      const data = (await res.json()) as { user_info: { auth: number; status: string } };
      expect(data.user_info.auth).toBe(1);
      expect(seenRedirectUA).toBe('IPTVSmartersPro');
    } finally {
      await new Promise<void>((r) => redirAuthServer.close(() => r()));
    }
  });

  it('returns 429 CONNECTION_LIMIT when upstream responds with "Connection limit reached" (HTTP 200, 403, or 429)', async () => {
    const limitServer = await new Promise<http.Server>((resolve) => {
      const srv = http.createServer((req, res) => {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        if (u.pathname.endsWith('/limit200.ts')) {
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          res.end('Connection limit reached.');
          return;
        }
        if (u.pathname.endsWith('/limit403.ts')) {
          res.writeHead(403, { 'Content-Type': 'text/html' });
          res.end('<html><body>Connection Limit Reached</body></html>');
          return;
        }
        if (u.pathname.endsWith('/limit429.ts')) {
          res.writeHead(429, { 'Content-Type': 'text/plain' });
          res.end('Too many connections');
          return;
        }
        res.writeHead(404);
        res.end();
      });
      srv.listen(0, '127.0.0.1', () => resolve(srv));
    });

    try {
      const port = (limitServer.address() as AddressInfo).port;
      for (const pathName of ['/live/u/p/limit200.ts', '/live/u/p/limit403.ts', '/live/u/p/limit429.ts']) {
        const upstreamUrl = `http://127.0.0.1:${port}${pathName}`;
        const res = await fetch(`${proxyUrl}/api/stream?url=${encodeURIComponent(upstreamUrl)}`);
        expect(res.status).toBe(429);
        expect(res.headers.get('x-stream-error')).toBe('CONNECTION_LIMIT');
        const body = (await res.json()) as { error: string; code: string };
        expect(body.error).toBe('CONNECTION_LIMIT');

        const errLookup = await fetch(
          `${proxyUrl}/api/stream/last-error?url=${encodeURIComponent(upstreamUrl)}`,
        );
        expect(errLookup.status).toBe(200);
        const errJson = (await errLookup.json()) as { code: string | null };
        expect(errJson.code).toBe('CONNECTION_LIMIT');
      }
    } finally {
      await new Promise<void>((r) => limitServer.close(() => r()));
    }
  });

  it('aborts previous active live upstream connection immediately when switching channels', async () => {
    let resolveStream1Closed!: () => void;
    const stream1Closed = new Promise<void>((resolve) => {
      resolveStream1Closed = resolve;
    });
    const activeUpstreamRes: http.ServerResponse[] = [];

    const liveServer = await new Promise<http.Server>((resolve) => {
      const srv = http.createServer((req, res) => {
        activeUpstreamRes.push(res);
        res.writeHead(200, { 'Content-Type': 'video/mp2t' });
        const marker = (req.url || '').includes('1001.ts') ? 'CH1-' : 'CH2-';
        res.write(Buffer.from(marker.repeat(64)));
        const interval = setInterval(() => {
          if (!res.writableEnded && !res.destroyed) {
            res.write(Buffer.from(marker.repeat(16)));
          }
        }, 50);
        const onGone = () => {
          clearInterval(interval);
          if ((req.url || '').includes('1001.ts')) {
            resolveStream1Closed();
          }
        };
        req.on('close', onGone);
        res.on('close', onGone);
      });
      srv.listen(0, '127.0.0.1', () => resolve(srv));
    });

    const ac1 = new AbortController();
    const ac2 = new AbortController();
    try {
      const port = (liveServer.address() as AddressInfo).port;
      const ch1Url = `http://127.0.0.1:${port}/live/demo/demo123/1001.ts`;
      const ch2Url = `http://127.0.0.1:${port}/live/demo/demo123/1002.ts`;

      // Open channel 1 and read initial chunk
      const r1 = await fetch(`${proxyUrl}/api/stream?url=${encodeURIComponent(ch1Url)}`, {
        signal: ac1.signal,
      });
      expect(r1.status).toBe(200);
      const reader1 = r1.body!.getReader();
      const chunk1 = await reader1.read();
      expect(Buffer.from(chunk1.value!).toString('utf8')).toContain('CH1-');

      // Switch to channel 2 while channel 1 is still open -> channel 1 upstream MUST abort immediately
      const r2 = await fetch(`${proxyUrl}/api/stream?url=${encodeURIComponent(ch2Url)}`, {
        signal: ac2.signal,
      });
      expect(r2.status).toBe(200);
      const reader2 = r2.body!.getReader();
      const chunk2 = await reader2.read();
      expect(Buffer.from(chunk2.value!).toString('utf8')).toContain('CH2-');

      // Wait up to 2s for upstream channel 1 close signal
      await Promise.race([
        stream1Closed,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Stream 1 upstream was not aborted on channel switch')), 2000),
        ),
      ]);

      await reader2.cancel().catch(() => {});
      await reader1.cancel().catch(() => {});
    } finally {
      ac1.abort();
      ac2.abort();
      for (const r of activeUpstreamRes) {
        try {
          r.destroy();
        } catch {
          // ignore
        }
      }
      await new Promise<void>((r) => liveServer.close(() => r()));
    }
  });

  it('proxies VOD Range (206) over 302 redirect with IPTV User-Agent and never aborts concurrent VOD streams', async () => {
    const payload = Buffer.alloc(64, 0x56);
    const seenUAs: string[] = [];
    const vodServer = await new Promise<http.Server>((resolve) => {
      const srv = http.createServer((req, res) => {
        seenUAs.push(req.headers['user-agent'] || '');
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        if (u.pathname === '/movie/u/p/77.mkv') {
          res.writeHead(302, { Location: '/cdn/77.mkv' });
          res.end();
          return;
        }
        if (u.pathname === '/cdn/77.mkv' || u.pathname === '/movie/u/p/88.mp4') {
          const range = req.headers.range;
          if (range === 'bytes=0-15') {
            res.writeHead(206, {
              'Content-Type': 'application/octet-stream',
              'Content-Range': `bytes 0-15/${payload.length}`,
              'Content-Length': '16',
              'Accept-Ranges': 'bytes',
            });
            res.end(payload.subarray(0, 16));
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(payload.length),
            'Accept-Ranges': 'bytes',
          });
          res.write(payload.subarray(0, 16));
          setTimeout(() => {
            if (!res.writableEnded && !res.destroyed) {
              res.end(payload.subarray(16));
            }
          }, 120);
          return;
        }
        res.writeHead(404);
        res.end();
      });
      srv.listen(0, '127.0.0.1', () => resolve(srv));
    });

    try {
      const port = (vodServer.address() as AddressInfo).port;
      const mkvUrl = `http://127.0.0.1:${port}/movie/u/p/77.mkv`;
      const mp4Url = `http://127.0.0.1:${port}/movie/u/p/88.mp4`;

      const rangeRes = await fetch(`${proxyUrl}/api/stream?url=${encodeURIComponent(mkvUrl)}`, {
        headers: { Range: 'bytes=0-15' },
      });
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers.get('content-range')).toBe('bytes 0-15/64');
      expect(rangeRes.headers.get('accept-ranges')).toBe('bytes');
      expect(rangeRes.headers.get('content-length')).toBe('16');
      expect(rangeRes.headers.get('content-type')).toBe('video/x-matroska');
      expect((await rangeRes.arrayBuffer()).byteLength).toBe(16);
      expect(seenUAs[0]).toBe('IPTVSmartersPro');
      expect(seenUAs[1]).toBe('IPTVSmartersPro');

      // Concurrent VOD streams must NEVER abort each other (unlike live slot guard)
      const [c1, c2] = await Promise.all([
        fetch(`${proxyUrl}/api/stream?url=${encodeURIComponent(mkvUrl)}`),
        fetch(`${proxyUrl}/api/stream?url=${encodeURIComponent(mp4Url)}`),
      ]);
      expect(c1.status).toBe(200);
      expect(c2.status).toBe(200);
      expect(c2.headers.get('content-type')).toBe('video/mp4');
      expect((await c1.arrayBuffer()).byteLength).toBe(64);
      expect((await c2.arrayBuffer()).byteLength).toBe(64);
    } finally {
      await new Promise<void>((r) => vodServer.close(() => r()));
    }
  });

  it('returns 403 PROVIDER_BLOCKED and records last-error when upstream blocks all User-Agents', async () => {
    const seenUAs: string[] = [];
    const blockServer = await new Promise<http.Server>((resolve) => {
      const srv = http.createServer((req, res) => {
        seenUAs.push(req.headers['user-agent'] || '');
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Access Denied');
      });
      srv.listen(0, '127.0.0.1', () => resolve(srv));
    });

    try {
      const port = (blockServer.address() as AddressInfo).port;
      const target = `http://127.0.0.1:${port}/series/u/p/55.mkv`;
      const res = await fetch(`${proxyUrl}/api/stream?url=${encodeURIComponent(target)}`);
      expect(res.status).toBe(403);
      expect(res.headers.get('x-stream-error')).toBe('PROVIDER_BLOCKED');
      const body = (await res.json()) as { code: string };
      expect(body.code).toBe('PROVIDER_BLOCKED');
      expect(seenUAs.length).toBeGreaterThanOrEqual(2);
      expect(seenUAs[0]).toBe('IPTVSmartersPro');

      const errLookup = await fetch(
        `${proxyUrl}/api/stream/last-error?url=${encodeURIComponent(target)}`,
      );
      expect(errLookup.status).toBe(200);
      const errJson = (await errLookup.json()) as { code: string | null };
      expect(errJson.code).toBe('PROVIDER_BLOCKED');
    } finally {
      await new Promise<void>((r) => blockServer.close(() => r()));
    }
  });
});
