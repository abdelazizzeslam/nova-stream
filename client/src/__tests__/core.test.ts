import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('mpegts.js', () => ({
  default: {
    getFeatureList: () => ({ mseLivePlayback: false }),
    Events: { ERROR: 'error' },
    createPlayer: () => ({}),
  },
}));
import {
  buildXtreamCandidateBases,
  classifyXtreamError,
  cleanCredential,
  decodeBase64Utf8,
  isProtocolCompatible,
  isSubscriptionExpired,
  isXtreamAuthFailed,
  isXtreamAuthSuccess,
  normalizeServerUrl,
  parseXtreamJson,
  projectLiveStream,
  projectSeriesItem,
  projectVodStream,
  resolveInitialStreamRoute,
  resolveSessionServerUrl,
  resolveStreamUrl,
  sanitizeM3uUrl,
  sanitizeServerUrl,
  shouldFallbackToProxy,
  sortRecentlyAdded,
} from '../utils/xtream';
import { authenticateXtream } from '../services/api';
import { fuzzyMatch, normalizeArabic } from '../utils/arabicSearch';
import { parseM3uPlaylist } from '../utils/m3uParser';
import { CATALOG_CACHE_TTL_MS, shouldAutoSyncCatalog } from '../services/cache';
import { CategoryLruCache } from '../services/categoryLru';
import {
  DEFAULT_WEBOS_BACKEND_URL,
  isAndroidDevice,
  isLgTvBrowser,
  isLgTvDevice,
  isTvMode,
  isWebOsApp,
  resolveEffectiveProxyBase,
} from '../utils/platform';
import {
  detectDeviceType,
  extractSubscriptionHost,
  generateDeviceId,
  sanitizePlaylistLabel,
} from '../services/device';
import {
  buildAndroidIntentUrl,
  deriveMp4FallbackUrl,
  getNextVodRecoveryStep,
  isLikelyUnsupportedCodecError,
  isVodVideoStalledOrBlackScreen,
  shouldUseWebOsNativePlayback,
  StreamVideo,
  VOD_WATCHDOG_MS,
} from '../components/Player/StreamVideo';
import { useAppStore } from '../store/useAppStore';

describe('Xtream URL Sanitizer', () => {
  it('prepends http:// when omitted and strips trailing slashes', () => {
    expect(sanitizeServerUrl('  iptv.example.com:8080/  ')).toBe('http://iptv.example.com:8080');
    expect(sanitizeServerUrl('https://stream.myhost.tv///')).toBe('https://stream.myhost.tv');
  });

  it('strips accidental /player_api.php, /get.php, invisible bidi chars, and converts Arabic digits', () => {
    expect(sanitizeServerUrl('http://demo.tv:25461/player_api.php')).toBe('http://demo.tv:25461');
    expect(sanitizeServerUrl('\u200Fhttp://demo.tv:8080/get.php?username=a&password=b')).toBe(
      'http://demo.tv:8080',
    );
    expect(sanitizeServerUrl('demo.tv:٨٠٨٠/')).toBe('http://demo.tv:8080');
    expect(sanitizeM3uUrl('\u200Ehttp://demo.tv:8080/get.php?username=u&password=p')).toBe(
      'http://demo.tv:8080/get.php?username=u&password=p',
    );
    expect(cleanCredential('\u200F  demoUser \u200B')).toBe('demoUser');
  });

  it('normalizes w4k.live variants across casing, spacing, and duplicate schemes', () => {
    expect(sanitizeServerUrl('w4k.live')).toBe('http://w4k.live');
    expect(sanitizeServerUrl('http://w4k.live')).toBe('http://w4k.live');
    expect(sanitizeServerUrl('Http://w4k.live')).toBe('http://w4k.live');
    expect(sanitizeServerUrl('HTTP://w4k.live/')).toBe('http://w4k.live');
    expect(sanitizeServerUrl('http: //w4k.live')).toBe('http://w4k.live');
    expect(sanitizeServerUrl('http://http://w4k.live/')).toBe('http://w4k.live');
    expect(sanitizeServerUrl('https://w4k.live')).toBe('https://w4k.live');
    expect(sanitizeServerUrl('https://w4k.live:8443/')).toBe('https://w4k.live:8443');
  });

  it('preserves explicit https:// and explicit ports (:80, :443, :8080) without downgrading', () => {
    expect(normalizeServerUrl('https://panel.tv')).toBe('https://panel.tv');
    expect(normalizeServerUrl('https://panel.tv:443/')).toBe('https://panel.tv:443');
    expect(normalizeServerUrl('http://panel.tv:80/')).toBe('http://panel.tv:80');
    expect(normalizeServerUrl('http://panel.tv:8080/player_api.php')).toBe('http://panel.tv:8080');
    expect(normalizeServerUrl('panel.tv:443')).toBe('https://panel.tv:443');
    expect(normalizeServerUrl('panel.tv:80')).toBe('http://panel.tv:80');
    expect(buildXtreamCandidateBases('http://panel.tv:80')).toEqual([
      'http://panel.tv:80',
      'https://panel.tv',
      'http://panel.tv',
    ]);
    expect(buildXtreamCandidateBases('https://panel.tv:443')).toEqual([
      'https://panel.tv:443',
      'https://panel.tv',
      'http://panel.tv',
    ]);
    expect(buildXtreamCandidateBases('https://panel.tv')).toEqual([
      'https://panel.tv',
      'http://panel.tv',
    ]);
    expect(buildXtreamCandidateBases('http://panel.tv')).toEqual([
      'http://panel.tv',
      'https://panel.tv',
    ]);
  });

  it('throws on empty or invalid URLs', () => {
    expect(() => sanitizeServerUrl('')).toThrow();
    expect(() => sanitizeServerUrl('ftp://bad.host')).toThrow();
  });
});

describe('Arabic Search Normalization', () => {
  it('normalizes Alef, Ta-Marbuta, Alef Maksura, and diacritics', () => {
    expect(normalizeArabic('أَحْمَد')).toBe('احمد');
    expect(normalizeArabic('مدرسة')).toBe('مدرسه');
    expect(normalizeArabic('مستشفى')).toBe('مستشفي');
    expect(fuzzyMatch('احمد', 'قناة أحمد الرياضية 1')).toBe(true);
    expect(fuzzyMatch('الجزيره الاخباريه', 'الجزيرة الإخبارية HD')).toBe(true);
    expect(fuzzyMatch('nova 4k', 'NOVA Sport 1 4K')).toBe(true);
  });
});

describe('Recently Added Strict Descending Sorting', () => {
  it('sorts numeric string and number timestamps strictly descending', () => {
    const items = [
      { id: 1, name: 'Old', added: '1700000100' },
      { id: 2, name: 'Newest', added: '1799999999' },
      { id: 3, name: 'Missing' },
      { id: 4, name: 'Middle', added: 1750000000 },
    ];
    const sorted = sortRecentlyAdded(items);
    expect(sorted.map((x) => x.name)).toEqual(['Newest', 'Middle', 'Old', 'Missing']);
  });
});

describe('Xtream Error Handling & Expiration', () => {
  it('detects expired subscriptions by status or past timestamp', () => {
    expect(isSubscriptionExpired({ status: 'Expired', exp_date: '1900000000' })).toBe(true);
    expect(isSubscriptionExpired({ status: 'Active', exp_date: '1000000000' })).toBe(true);
    expect(
      isSubscriptionExpired({
        status: 'Active',
        exp_date: String(Math.floor(Date.now() / 1000) + 86400),
      }),
    ).toBe(false);
  });

  it('classifies invalid credentials, provider blocks, expired, malformed JSON, and timeout errors', () => {
    expect(classifyXtreamError(null, { auth: 0 }).code).toBe('INVALID_CREDENTIALS');
    expect(classifyXtreamError(null, { auth: '0' }).code).toBe('INVALID_CREDENTIALS');
    expect(classifyXtreamError(null, { auth: 1, status: 'Expired' }).code).toBe('EXPIRED');
    expect(classifyXtreamError({ code: 'INVALID_JSON', message: 'bad json' }).code).toBe(
      'INVALID_JSON',
    );
    expect(classifyXtreamError({ code: 'TIMEOUT', message: 'timed out' }).code).toBe('TIMEOUT');
    const blocked = classifyXtreamError({
      code: 'PROVIDER_BLOCKED',
      message: 'HTTP 403',
      upstreamStatus: 403,
    });
    expect(blocked.code).toBe('PROVIDER_BLOCKED');
    expect(blocked.upstreamStatus).toBe(403);
    expect(classifyXtreamError({ message: 'Upstream returned HTTP 403' }).code).toBe(
      'PROVIDER_BLOCKED',
    );
    expect(classifyXtreamError({ message: 'HTTP 451 Unavailable' }).code).toBe('PROVIDER_BLOCKED');
  });

  it('parses BOM/noisy JSON, rejects Cloudflare HTML, handles auth:"1"/true, and normalizes session URL from server_info', () => {
    expect(
      parseXtreamJson('\uFEFFWarning: noise\n{"user_info":{"auth":"1","status":"Active"}} trailing'),
    ).toEqual({ user_info: { auth: '1', status: 'Active' } });
    expect(() =>
      parseXtreamJson('<!DOCTYPE html><html><body><script>var a={"x":1};</script>Just a moment</body></html>'),
    ).toThrow();

    expect(isXtreamAuthSuccess({ auth: 1 })).toBe(true);
    expect(isXtreamAuthSuccess({ auth: '1' })).toBe(true);
    expect(isXtreamAuthSuccess({ auth: true })).toBe(true);
    expect(isXtreamAuthSuccess({ auth: 0 })).toBe(false);
    expect(isXtreamAuthFailed({ auth: 0 })).toBe(true);
    expect(isXtreamAuthFailed({ auth: '0' })).toBe(true);
    expect(isXtreamAuthFailed({ auth: false })).toBe(true);
    expect(isXtreamAuthFailed({ auth: '1' })).toBe(false);

    expect(
      resolveSessionServerUrl('http://panel.tv:80', {
        url: 'panel.tv',
        port: '80',
        https_port: '443',
        server_protocol: 'https',
      }),
    ).toBe('https://panel.tv');
    // Never downgrade a working HTTPS session
    expect(
      resolveSessionServerUrl('https://panel.tv', {
        url: 'panel.tv',
        port: '80',
        server_protocol: 'http',
      }),
    ).toBe('https://panel.tv');
    // Preserve loopback host/port for mock server & local dev
    expect(
      resolveSessionServerUrl('http://127.0.0.1:54321', {
        url: '127.0.0.1',
        port: '3002',
        server_protocol: 'http',
      }),
    ).toBe('http://127.0.0.1:54321');
  });

  it('tries direct browser fetch FIRST on HTTPS web hosts and falls back to /api/xtream on failure', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    vi.stubGlobal('window', {
      location: { protocol: 'https:' },
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });
    try {
      // Case 1: Direct HTTPS panel succeeds -> never hits /api/xtream
      fetchSpy.mockResolvedValueOnce(
        new Response('{"user_info":{"auth":"1","status":"Active"}}', { status: 200 }),
      );
      const directRes = await authenticateXtream('https://panel-direct.tv', 'u', 'p');
      expect(directRes.user_info.auth).toBe('1');
      expect(directRes.resolvedServerUrl).toBe('https://panel-direct.tv');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(String(fetchSpy.mock.calls[0][0])).toContain(
        'https://panel-direct.tv/player_api.php?',
      );

      // Case 2: Direct fails with CORS -> falls back to /api/xtream and surfaces PROVIDER_BLOCKED
      fetchSpy.mockReset();
      fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: 'Provider blocked cloud proxy or User-Agent',
            code: 'PROVIDER_BLOCKED',
            upstreamStatus: 403,
            detail: 'Upstream returned HTTP 403',
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      await expect(authenticateXtream('https://panel-blocked.tv', 'u', 'p')).rejects.toMatchObject({
        code: 'PROVIDER_BLOCKED',
        upstreamStatus: 403,
      });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(String(fetchSpy.mock.calls[0][0])).toContain(
        'https://panel-blocked.tv/player_api.php?',
      );
      expect(String(fetchSpy.mock.calls[1][0])).toBe('/api/xtream');
    } finally {
      vi.unstubAllGlobals();
      fetchSpy.mockRestore();
    }
  });
});

describe('M3U Parser & UTF-8 EPG Base64 Decoder', () => {
  it('parses #EXTINF metadata and stream URLs', () => {
    const raw = `#EXTM3U
#EXTINF:-1 tvg-id="ch1" tvg-logo="http://x/logo.png" group-title="Sports",NOVA 1
http://x/live/1.m3u8
`;
    const parsed = parseM3uPlaylist(raw);
    expect(parsed.categories).toHaveLength(1);
    expect(parsed.categories[0].category_name).toBe('Sports');
    expect(parsed.streams[0].name).toBe('NOVA 1');
    expect(parsed.streams[0].direct_source).toBe('http://x/live/1.m3u8');
  });

  it('decodes Arabic Base64 UTF-8 strings cleanly', () => {
    const encoded = Buffer.from('الاستوديو التحليلي المباشر', 'utf8').toString('base64');
    expect(decodeBase64Utf8(encoded)).toBe('الاستوديو التحليلي المباشر');
  });
});

describe('Standalone Native Mode & Smart Direct-First Routing', () => {
  it('always routes directly with zero fallback on Native Capacitor APK', () => {
    const httpStream = 'http://provider.tv:8080/live/u/p/1001.m3u8';
    expect(resolveInitialStreamRoute(httpStream, 'smart', { isNative: true })).toBe('direct');
    expect(resolveInitialStreamRoute(httpStream, 'proxy', { isNative: true })).toBe('direct');
    expect(resolveInitialStreamRoute(httpStream, 'direct', { isNative: true })).toBe('direct');
    expect(shouldFallbackToProxy('direct', 'smart', { isNative: true })).toBe(false);
    expect(resolveStreamUrl(httpStream, 'direct')).toBe(httpStream);
  });

  it('uses direct-first for protocol-compatible web streams and falls back to proxy in smart mode', () => {
    const httpStream = 'http://provider.tv:8080/live/u/p/1001.m3u8';
    const httpsStream = 'https://provider.tv/live/u/p/1001.m3u8';

    // Protocol compatibility checks
    expect(isProtocolCompatible(httpStream, 'http:')).toBe(true);
    expect(isProtocolCompatible(httpStream, 'https:')).toBe(false);
    expect(isProtocolCompatible(httpsStream, 'https:')).toBe(true);

    // Smart mode: direct-first when compatible, proxy when mixed-content
    expect(
      resolveInitialStreamRoute(httpStream, 'smart', { isNative: false, pageProtocol: 'http:' }),
    ).toBe('direct');
    expect(
      resolveInitialStreamRoute(httpStream, 'smart', { isNative: false, pageProtocol: 'https:' }),
    ).toBe('proxy');
    expect(
      resolveInitialStreamRoute(httpsStream, 'smart', { isNative: false, pageProtocol: 'https:' }),
    ).toBe('direct');

    // Silent fallback only from direct -> proxy in smart web mode
    expect(shouldFallbackToProxy('direct', 'smart', { isNative: false })).toBe(true);
    expect(shouldFallbackToProxy('proxy', 'smart', { isNative: false })).toBe(false);
    expect(shouldFallbackToProxy('direct', 'direct', { isNative: false })).toBe(false);

    // Explicit proxy & direct URL resolution
    expect(resolveStreamUrl(httpStream, 'proxy')).toBe(
      `/api/stream?url=${encodeURIComponent(httpStream)}`,
    );
    expect(resolveStreamUrl(httpStream, 'direct')).toBe(httpStream);
  });
});

describe('24-Hour Smart Catalog Cache Freshness', () => {
  it('skips auto-sync when cache is younger than 24 hours and triggers sync at >= 24 hours', () => {
    const now = 1_800_000_000_000;
    expect(CATALOG_CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000);

    // Fresh cache (< 24h): skip auto-sync
    expect(shouldAutoSyncCatalog(now - 60_000, true, now)).toBe(false);
    expect(shouldAutoSyncCatalog(now - (CATALOG_CACHE_TTL_MS - 1), true, now)).toBe(false);

    // Stale cache (>= 24h): trigger auto-sync
    expect(shouldAutoSyncCatalog(now - CATALOG_CACHE_TTL_MS, true, now)).toBe(true);
    expect(shouldAutoSyncCatalog(now - CATALOG_CACHE_TTL_MS - 3_600_000, true, now)).toBe(true);

    // Missing/empty cache: trigger auto-sync
    expect(shouldAutoSyncCatalog(now - 60_000, false, now)).toBe(true);
    expect(shouldAutoSyncCatalog(null, true, now)).toBe(true);
    expect(shouldAutoSyncCatalog(0, true, now)).toBe(true);
  });
});

describe('LG webOS Runtime Detection & Render Cloud Fallback', () => {
  it('detects webOSSystem / PalmSystem / file: packaged environments accurately', () => {
    expect(isWebOsApp({ webOSSystem: {}, location: { protocol: 'http:' } })).toBe(true);
    expect(isWebOsApp({ PalmSystem: {}, location: { protocol: 'http:' } })).toBe(true);
    expect(isWebOsApp({ location: { protocol: 'file:' } })).toBe(true);
    expect(isWebOsApp({ location: { protocol: 'http:' } })).toBe(false);
    expect(isWebOsApp({ location: { protocol: 'https:' } })).toBe(false);
  });

  it('bakes Render backend fallback for LG webOS and keeps Smart Direct-First stream fallback', () => {
    expect(DEFAULT_WEBOS_BACKEND_URL).toBe('https://nova-stream-lxlf.onrender.com');
    expect(resolveEffectiveProxyBase('', { webOSSystem: {}, location: { protocol: 'file:' } })).toBe(
      'https://nova-stream-lxlf.onrender.com',
    );
    expect(
      resolveEffectiveProxyBase('http://192.168.1.5:7860/', {
        webOSSystem: {},
        location: { protocol: 'file:' },
      }),
    ).toBe('http://192.168.1.5:7860');
    expect(
      resolveStreamUrl('http://provider.tv/live/u/p/1.m3u8', 'proxy', DEFAULT_WEBOS_BACKEND_URL),
    ).toBe(
      'https://nova-stream-lxlf.onrender.com/api/stream?url=http%3A%2F%2Fprovider.tv%2Flive%2Fu%2Fp%2F1.m3u8',
    );
  });
});

describe('Privacy-Safe Device ID & Playlist Label Sanitizer', () => {
  it('generates CNV-XXXX-XXXX IDs excluding confusing 0/O/1/I characters', () => {
    for (let i = 0; i < 30; i++) {
      const id = generateDeviceId();
      expect(id).toMatch(/^CNV-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/);
      expect(id).not.toMatch(/[0O1I]/);
    }
  });

  it('sanitizes playlist labels, enforces 60-char max, and rejects URLs/credentials', () => {
    expect(sanitizePlaylistLabel('  \u200Fصالة   المنزل 4K\u200B  ')).toBe('صالة المنزل 4K');
    expect(sanitizePlaylistLabel('X'.repeat(85))?.length).toBe(60);
    expect(sanitizePlaylistLabel('http://secret.tv:8080/get.php')).toBeUndefined();
    expect(sanitizePlaylistLabel('https://myhost.tv/player_api.php')).toBeUndefined();
    expect(sanitizePlaylistLabel('   ')).toBeUndefined();
  });

  it('detects device_type accurately and extracts normalized subscription host without secrets', () => {
    expect(detectDeviceType({ isWebOs: true })).toBe('lg_tv');
    expect(
      detectDeviceType({ isWebOs: false, platformName: 'android', userAgent: 'Android TV Build/RTM1' }),
    ).toBe('android_tv');
    expect(
      detectDeviceType({ isWebOs: false, platformName: 'android', userAgent: 'Dalvik/2.1.0 Android 13 Mobile' }),
    ).toBe('mobile');
    expect(
      detectDeviceType({ isWebOs: false, platformName: 'web', userAgent: 'Mozilla/5.0 iPhone Mobile' }),
    ).toBe('mobile');
    expect(
      detectDeviceType({ isWebOs: false, platformName: 'web', userAgent: 'Mozilla/5.0 Windows NT 10.0 Win64' }),
    ).toBe('desktop');

    expect(extractSubscriptionHost('https://Panel.TV:443/player_api.php?username=a&password=b')).toBe('panel.tv');
    expect(extractSubscriptionHost('http://Panel.TV:8080/')).toBe('panel.tv:8080');
    expect(extractSubscriptionHost('panel.tv:80')).toBe('panel.tv');
    expect(extractSubscriptionHost('')).toBeNull();
  });
});

describe('Continue Watching Progress Removal', () => {
  it('removes a single Continue Watching entry via removeWatchProgress without affecting others', () => {
    useAppStore.setState({
      activeProfileId: 'prof-test-1',
      watchProgressByProfile: {},
    });

    const store = useAppStore.getState();
    store.saveWatchProgress({
      key: 'vod:2003',
      mediaType: 'vod',
      itemId: '2003',
      title: 'العاصفة الرقمية 2026',
      streamUrl: 'http://example.com/2003.mp4',
      position: 120,
      duration: 600,
      updatedAt: 1000,
    });
    store.saveWatchProgress({
      key: 'series:3002:s1:e1',
      mediaType: 'episode',
      itemId: 'e1',
      title: 'أفق المستقبل',
      streamUrl: 'http://example.com/e1.mp4',
      position: 240,
      duration: 1200,
      updatedAt: 2000,
      seriesId: 3002,
      seasonNum: '1',
      episodeNum: 1,
    });

    expect(Object.keys(useAppStore.getState().watchProgressByProfile['prof-test-1'] || {})).toEqual([
      'vod:2003',
      'series:3002:s1:e1',
    ]);

    useAppStore.getState().removeWatchProgress('vod:2003');
    const remaining = useAppStore.getState().watchProgressByProfile['prof-test-1'] || {};
    expect(remaining['vod:2003']).toBeUndefined();
    expect(remaining['series:3002:s1:e1']?.position).toBe(240);
  });
});

describe('LG webOS OOM Prevention: Lean Projections, Category LRU & Slim Persistence', () => {
  it('strips unused raw Xtream fields in lean projections', () => {
    const rawLive = {
      num: 1,
      stream_id: 1001,
      name: 'Channel 1',
      category_id: '101',
      stream_icon: 'http://logo.png',
      epg_channel_id: 'epg1',
      added: '1700000',
      custom_sid: 'huge-unused-string',
      tv_archive: 1,
      tv_archive_duration: 7,
    } as Record<string, unknown>;
    const live = projectLiveStream(rawLive);
    expect(live).toEqual({
      stream_id: 1001,
      name: 'Channel 1',
      category_id: '101',
      stream_icon: 'http://logo.png',
    });
    expect('epg_channel_id' in live).toBe(false);
    expect('custom_sid' in live).toBe(false);

    const rawVod = {
      num: 2,
      stream_id: 2003,
      name: 'Movie 1',
      category_id: '203',
      stream_icon: 'http://poster.png',
      container_extension: 'mp4',
      rating: '8.9',
      added: '1750000',
      rating_5based: 4.5,
      custom_sid: 'unused',
    } as Record<string, unknown>;
    const vod = projectVodStream(rawVod);
    expect(vod).toEqual({
      stream_id: 2003,
      name: 'Movie 1',
      category_id: '203',
      stream_icon: 'http://poster.png',
      container_extension: 'mp4',
      rating: '8.9',
      added: '1750000',
    });
    expect('rating_5based' in vod).toBe(false);

    const rawSeries = {
      num: 3,
      series_id: 3001,
      name: 'Series 1',
      category_id: '301',
      cover: 'http://cover.png',
      plot: 'Long plot description that wastes RAM across 10k series',
      cast: 'Actor A, Actor B',
      backdrop_path: ['http://bg1.png', 'http://bg2.png'],
      last_modified: '1760000',
    } as Record<string, unknown>;
    const ser = projectSeriesItem(rawSeries);
    expect(ser).toEqual({
      series_id: 3001,
      name: 'Series 1',
      category_id: '301',
      cover: 'http://cover.png',
      last_modified: '1760000',
    });
    expect('plot' in ser).toBe(false);
    expect('backdrop_path' in ser).toBe(false);
  });

  it('evicts least-recently-used categories when exceeding maxEntries = 3', () => {
    const lru = new CategoryLruCache<number[]>(3);
    lru.set('cat-1', [1]);
    lru.set('cat-2', [2]);
    lru.set('cat-3', [3]);
    expect(lru.size).toBe(3);

    // Access cat-1 so cat-2 becomes least recently used
    expect(lru.get('cat-1')).toEqual([1]);

    lru.set('cat-4', [4]);
    expect(lru.size).toBe(3);
    expect(lru.get('cat-2')).toBeUndefined();
    expect(lru.get('cat-1')).toEqual([1]);
    expect(lru.get('cat-3')).toEqual([3]);
    expect(lru.get('cat-4')).toEqual([4]);
  });

  it('never persists large stream or category arrays into Zustand persist storage', () => {
    useAppStore.setState({
      liveCategories: [{ category_id: '101', category_name: 'Sports' }],
      liveStreams: [{ stream_id: 1, name: 'Ch 1', category_id: '101' }],
      vodStreams: [{ stream_id: 2, name: 'Vod 1', category_id: '201' }],
      series: [{ series_id: 3, name: 'Ser 1', category_id: '301' }],
    });
    const persistOpts = useAppStore.persist.getOptions();
    const partialized = persistOpts.partialize!(useAppStore.getState()) as unknown as Record<
      string,
      unknown
    >;
    expect(partialized.liveStreams).toBeUndefined();
    expect(partialized.vodStreams).toBeUndefined();
    expect(partialized.series).toBeUndefined();
    expect(partialized.liveCategories).toBeUndefined();
    expect(partialized.vodCategories).toBeUndefined();
    expect(partialized.seriesCategories).toBeUndefined();
    expect(partialized.epgByStreamId).toBeUndefined();
  });
});

describe('LG webOS Native Playback First & Unsupported Codec Detection', () => {
  it('prefers native <video> hardware playback on LG webOS for HLS before falling back to hls.js', () => {
    // webOS HLS native-first even if canPlayType returns empty or non-empty
    expect(
      shouldUseWebOsNativePlayback({
        isWebOs: true,
        isHls: true,
        isTs: false,
        nativeHlsFailed: false,
        canPlayNativeHls: true,
      }),
    ).toBe(true);
    expect(
      shouldUseWebOsNativePlayback({
        isWebOs: true,
        isHls: true,
        isTs: false,
        nativeHlsFailed: false,
        canPlayNativeHls: false,
      }),
    ).toBe(true);

    // After native playback fails, fall back to hls.js
    expect(
      shouldUseWebOsNativePlayback({
        isWebOs: true,
        isHls: true,
        isTs: false,
        nativeHlsFailed: true,
        canPlayNativeHls: true,
      }),
    ).toBe(false);

    // Non-webOS desktop browsers stay on hls.js path
    expect(
      shouldUseWebOsNativePlayback({
        isWebOs: false,
        isHls: true,
        isTs: false,
        nativeHlsFailed: false,
        canPlayNativeHls: true,
      }),
    ).toBe(false);

    // TS fallback streams use mpegts.js path
    expect(
      shouldUseWebOsNativePlayback({
        isWebOs: true,
        isHls: false,
        isTs: true,
        nativeHlsFailed: false,
        canPlayNativeHls: true,
      }),
    ).toBe(false);
  });

  it('detects unsupported codec/container errors for VOD movies and excludes live TV', () => {
    expect(
      isLikelyUnsupportedCodecError({
        mediaType: 'vod',
        rawUrl: 'http://provider.tv/movie/u/p/101.mkv',
      }),
    ).toBe(true);
    expect(
      isLikelyUnsupportedCodecError({
        mediaType: 'episode',
        rawUrl: 'http://provider.tv/series/u/p/202.mp4',
        mediaErrorCode: 3,
      }),
    ).toBe(true);
    expect(
      isLikelyUnsupportedCodecError({
        mediaType: 'vod',
        rawUrl: 'http://provider.tv/movie/u/p/303.mp4',
        mediaErrorCode: 4,
      }),
    ).toBe(true);
    expect(
      isLikelyUnsupportedCodecError({
        mediaType: 'vod',
        rawUrl: 'http://provider.tv/movie/u/p/404.mp4',
        errorMessage: 'AC3 audio codec not supported',
      }),
    ).toBe(true);
    expect(
      isLikelyUnsupportedCodecError({
        mediaType: 'vod',
        rawUrl: 'http://provider.tv/movie/u/p/505.mp4',
        mediaErrorCode: 2,
        errorMessage: 'network error',
      }),
    ).toBe(false);
    expect(
      isLikelyUnsupportedCodecError({
        mediaType: 'live',
        rawUrl: 'http://provider.tv/live/u/p/1.ts',
        mediaErrorCode: 4,
        errorMessage: 'codec error',
      }),
    ).toBe(false);
  });
});

describe('LG TV Built-In Browser Detection & Direct VOD Watchdog Recovery', () => {
  it('classifies LG Smart TV built-in browsers as lg_tv (never android_tv)', () => {
    const lgUAs = [
      'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/87.0.4280.88 Safari/537.36 WebAppManager',
      'Mozilla/5.0 (Linux; NetCast; U) AppleWebKit/537.31 (KHTML, like Gecko) Chrome/38.0.2125.122 Safari/537.31',
      'Mozilla/5.0 (X11; Linux x86_64) LG Browser SmartTV',
      'Mozilla/5.0 (SMART-TV; Linux; LGE) AppleWebKit/537.36 Chrome/94.0.4606.128 Safari/537.36',
    ];
    for (const ua of lgUAs) {
      expect(isLgTvBrowser(ua)).toBe(true);
      expect(isLgTvDevice({}, ua)).toBe(true);
      expect(isTvMode({}, ua)).toBe(true);
      expect(isAndroidDevice(ua)).toBe(false);
      expect(detectDeviceType({ isWebOs: false, platformName: 'web', userAgent: ua })).toBe('lg_tv');
    }

    const shieldUa =
      'Mozilla/5.0 (Linux; Android 11; SHIELD Android TV Build/RQ1A.210105.003) AppleWebKit/537.36 Chrome/91.0.4472.120 Mobile Safari/537.36';
    expect(isLgTvBrowser(shieldUa)).toBe(false);
    expect(isAndroidDevice(shieldUa)).toBe(true);
    expect(detectDeviceType({ isWebOs: false, platformName: 'web', userAgent: shieldUa })).toBe(
      'android_tv',
    );
  });

  it('renders Direct VOD <video> with preload="auto", playsInline, and NEVER crossOrigin', () => {
    const html = renderToStaticMarkup(
      createElement(StreamVideo, {
        rawUrl: 'https://cdn.example.com/series/u/p/42.mp4',
        mediaType: 'episode',
      }),
    );
    expect(html).toContain('<video');
    expect(html).toContain('preload="auto"');
    expect(html.toLowerCase()).toContain('playsinline');
    expect(html.toLowerCase()).not.toContain('crossorigin');
  });

  it('implements 8s black-screen watchdog (videoWidth=0) and .mkv -> .mp4 -> proxy -> fail chain', () => {
    expect(VOD_WATCHDOG_MS).toBe(8000);

    // Stalled before readyState 2
    expect(
      isVodVideoStalledOrBlackScreen({ readyState: 0, paused: false, ended: false, videoWidth: 0 }),
    ).toBe(true);
    // Audio-only black screen: playing with readyState 4 but videoWidth === 0
    expect(
      isVodVideoStalledOrBlackScreen({ readyState: 4, paused: false, ended: false, videoWidth: 0 }),
    ).toBe(true);
    // Healthy video
    expect(
      isVodVideoStalledOrBlackScreen({ readyState: 4, paused: false, ended: false, videoWidth: 1920 }),
    ).toBe(false);

    expect(deriveMp4FallbackUrl('https://host/series/u/p/99.mkv?token=1')).toBe(
      'https://host/series/u/p/99.mp4?token=1',
    );
    expect(deriveMp4FallbackUrl('https://host/series/u/p/99.mp4')).toBeNull();

    // Step 1: .mkv -> .mp4
    expect(
      getNextVodRecoveryStep({
        originalUrl: 'http://host/series/u/p/99.mkv',
        currentUrl: 'http://host/series/u/p/99.mkv',
        currentRoute: 'direct',
        triedMp4Variant: false,
        triedProxyFallback: false,
        isNativeStandalone: false,
        proxyBlockedOrLimited: false,
      }),
    ).toEqual({
      action: 'mp4_variant',
      nextUrl: 'http://host/series/u/p/99.mp4',
      nextRoute: 'direct',
    });

    // Step 2: proxy fallback after .mp4 variant fails
    expect(
      getNextVodRecoveryStep({
        originalUrl: 'http://host/series/u/p/99.mkv',
        currentUrl: 'http://host/series/u/p/99.mp4',
        currentRoute: 'direct',
        triedMp4Variant: true,
        triedProxyFallback: false,
        isNativeStandalone: false,
        proxyBlockedOrLimited: false,
      }),
    ).toEqual({
      action: 'proxy_fallback',
      nextUrl: 'http://host/series/u/p/99.mkv',
      nextRoute: 'proxy',
    });

    // Step 3: fail when proxy already tried or blocked/limited
    expect(
      getNextVodRecoveryStep({
        originalUrl: 'http://host/series/u/p/99.mkv',
        currentUrl: 'http://host/series/u/p/99.mp4',
        currentRoute: 'proxy',
        triedMp4Variant: true,
        triedProxyFallback: true,
        isNativeStandalone: false,
        proxyBlockedOrLimited: false,
      }),
    ).toEqual({ action: 'fail' });
    expect(
      getNextVodRecoveryStep({
        originalUrl: 'http://host/series/u/p/99.mp4',
        currentUrl: 'http://host/series/u/p/99.mp4',
        currentRoute: 'direct',
        triedMp4Variant: false,
        triedProxyFallback: false,
        isNativeStandalone: false,
        proxyBlockedOrLimited: true,
      }),
    ).toEqual({ action: 'fail' });
  });

  it('builds Android intent:// URIs for external players (VLC / MX)', () => {
    expect(buildAndroidIntentUrl('http://host:8080/movie/u/p/1.mkv')).toBe(
      'intent://host:8080/movie/u/p/1.mkv#Intent;scheme=http;type=video/*;end',
    );
    expect(buildAndroidIntentUrl('https://cdn.example.com/series/u/p/2.mp4')).toBe(
      'intent://cdn.example.com/series/u/p/2.mp4#Intent;scheme=https;type=video/*;end',
    );
    expect(buildAndroidIntentUrl('javascript:alert(1)')).toBeNull();
    expect(buildAndroidIntentUrl('')).toBeNull();
  });
});
