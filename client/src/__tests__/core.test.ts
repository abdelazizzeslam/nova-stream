import { describe, expect, it } from 'vitest';
import {
  classifyXtreamError,
  cleanCredential,
  decodeBase64Utf8,
  isProtocolCompatible,
  isSubscriptionExpired,
  resolveInitialStreamRoute,
  resolveStreamUrl,
  sanitizeM3uUrl,
  sanitizeServerUrl,
  shouldFallbackToProxy,
  sortRecentlyAdded,
} from '../utils/xtream';
import { fuzzyMatch, normalizeArabic } from '../utils/arabicSearch';
import { parseM3uPlaylist } from '../utils/m3uParser';
import { CATALOG_CACHE_TTL_MS, shouldAutoSyncCatalog } from '../services/cache';
import { isWebOsApp } from '../utils/platform';
import { generateDeviceId, sanitizePlaylistLabel } from '../services/device';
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

  it('classifies unauthorized, expired, malformed JSON, and timeout errors', () => {
    expect(classifyXtreamError(null, { auth: 0 }).code).toBe('UNAUTHORIZED');
    expect(classifyXtreamError(null, { auth: 1, status: 'Expired' }).code).toBe('EXPIRED');
    expect(classifyXtreamError({ code: 'INVALID_JSON', message: 'bad json' }).code).toBe(
      'INVALID_JSON',
    );
    expect(classifyXtreamError({ code: 'TIMEOUT', message: 'timed out' }).code).toBe('TIMEOUT');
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

describe('LG webOS Runtime Detection', () => {
  it('detects webOSSystem / PalmSystem / file: packaged environments accurately', () => {
    expect(isWebOsApp({ webOSSystem: {}, location: { protocol: 'http:' } })).toBe(true);
    expect(isWebOsApp({ PalmSystem: {}, location: { protocol: 'http:' } })).toBe(true);
    expect(isWebOsApp({ location: { protocol: 'file:' } })).toBe(true);
    expect(isWebOsApp({ location: { protocol: 'http:' } })).toBe(false);
    expect(isWebOsApp({ location: { protocol: 'https:' } })).toBe(false);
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
