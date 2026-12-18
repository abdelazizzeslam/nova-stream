import type {
  AppError,
  Language,
  LiveStream,
  PlaybackMode,
  SeriesItem,
  StreamRoute,
  UserProfile,
  VodStream,
  XtreamUserInfo,
} from '../types/iptv';

const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

export function cleanCredential(value: string): string {
  return (value ?? '').replace(INVISIBLE_CHARS_RE, '').trim();
}

export function normalizeDigits(value: string): string {
  return (value ?? '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function parseHttpUrl(raw: string): URL {
  let cleaned = normalizeDigits(cleanCredential(raw));
  for (let i = 0; i < 2; i++) {
    cleaned = cleaned
      .replace(/^(https?)\s*:\s*\/\s*\/?\s*/i, (_, p: string) => `${p.toLowerCase()}://`)
      .replace(/^(https?)\s*\/\s*\/\s*/i, (_, p: string) => `${p.toLowerCase()}://`)
      .replace(/^(?:https?:\/\/)+(?=(?:https?:\/\/))/i, '');
  }
  if (!cleaned) {
    throw new Error('Server URL is required');
  }

  const hasExplicitScheme =
    /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i.test(cleaned) ||
    /^(javascript|data|file|ftp|mailto):/i.test(cleaned);
  const withScheme = hasExplicitScheme ? cleaned : `http://${cleaned}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Invalid server URL');
  }

  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
    throw new Error('Unsupported URL protocol');
  }
  return parsed;
}

/**
 * Smart Xtream Server URL Sanitizer:
 * - Strips invisible bidi/zero-width chars & normalizes Arabic-Indic digits
 * - Trims whitespace and fixes http// typos
 * - Prepends http:// when protocol is missing
 * - Strips trailing slashes and accidental /player_api.php, /get.php, /xmltv.php suffixes
 */
export function sanitizeServerUrl(raw: string): string {
  const parsed = parseHttpUrl(raw);
  const cleanPath = parsed.pathname
    .replace(/\/(?:player_api|get|xmltv|panel_api)\.php$/i, '')
    .replace(/\/+$/, '');
  return `${parsed.protocol}//${parsed.host}${cleanPath}`;
}

export function sanitizeM3uUrl(raw: string): string {
  const parsed = parseHttpUrl(raw);
  return parsed.toString().replace(/\/+$/, '');
}

export function isSubscriptionExpired(userInfo?: Partial<XtreamUserInfo> | null): boolean {
  if (!userInfo) return false;
  if (String(userInfo.status || '').toLowerCase() === 'expired') {
    return true;
  }
  if (userInfo.exp_date && userInfo.exp_date !== 'null') {
    const expSeconds = Number(userInfo.exp_date);
    if (Number.isFinite(expSeconds) && expSeconds > 0 && expSeconds * 1000 < Date.now()) {
      return true;
    }
  }
  return false;
}

export function classifyXtreamError(
  err: unknown,
  userInfo?: Partial<XtreamUserInfo> | null,
): AppError {
  if (userInfo) {
    if (Number(userInfo.auth) === 0) {
      return { code: 'UNAUTHORIZED', message: 'Invalid username or password' };
    }
    if (isSubscriptionExpired(userInfo)) {
      return { code: 'EXPIRED', message: 'Subscription expired' };
    }
  }

  if (err && typeof err === 'object') {
    const maybeCode = (err as { code?: string }).code;
    const maybeMsg = (err as { message?: string }).message || '';
    if (maybeCode === 'UNAUTHORIZED') return { code: 'UNAUTHORIZED', message: maybeMsg || 'Unauthorized' };
    if (maybeCode === 'EXPIRED') return { code: 'EXPIRED', message: maybeMsg || 'Expired' };
    if (maybeCode === 'TIMEOUT') return { code: 'TIMEOUT', message: maybeMsg || 'Timeout' };
    if (maybeCode === 'INVALID_JSON') return { code: 'INVALID_JSON', message: maybeMsg || 'Malformed JSON' };
    if (maybeCode === 'INVALID_URL') return { code: 'INVALID_URL', message: maybeMsg || 'Invalid URL' };
    if (maybeCode === 'UNREACHABLE') return { code: 'UNREACHABLE', message: maybeMsg || 'Unreachable' };
    if (/invalid.*url/i.test(maybeMsg) || /required/i.test(maybeMsg)) {
      return { code: 'INVALID_URL', message: maybeMsg };
    }
    if (/timeout|abort/i.test(maybeMsg)) {
      return { code: 'TIMEOUT', message: maybeMsg };
    }
    if (/json/i.test(maybeMsg)) {
      return { code: 'INVALID_JSON', message: maybeMsg };
    }
    if (/401|403|unauthorized|invalid username/i.test(maybeMsg)) {
      return { code: 'UNAUTHORIZED', message: maybeMsg };
    }
    if (maybeMsg) {
      return { code: 'UNREACHABLE', message: maybeMsg };
    }
  }

  return { code: 'UNKNOWN', message: String(err || 'Unknown error') };
}

/**
 * Strictly sorts VOD/Series items by numeric timestamp descending (`added` or `last_modified`)
 * so the newest releases on the user's Xtream server always appear first.
 */
export function sortRecentlyAdded<
  T extends { added?: string | number; last_modified?: string | number },
>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    const ta = Number(a.added ?? a.last_modified ?? 0) || 0;
    const tb = Number(b.added ?? b.last_modified ?? 0) || 0;
    return tb - ta;
  });
}

/**
 * Decodes Base64 strings returned by Xtream `get_short_epg` safely with full UTF-8 support.
 */
export function decodeBase64Utf8(value: string | undefined | null): string {
  if (!value) return '';
  try {
    const binary = atob(value);
    if (typeof TextDecoder !== 'undefined') {
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
    return decodeURIComponent(
      binary
        .split('')
        .map((c) => `%${(`00${c.charCodeAt(0).toString(16)}`).slice(-2)}`)
        .join(''),
    );
  } catch {
    return value;
  }
}

export function buildProxiedUrl(
  rawUrl: string,
  useProxy: boolean,
  proxyBaseUrl = '',
): string {
  if (!rawUrl) return '';
  if (!useProxy) return rawUrl;
  const cleanPrefix = proxyBaseUrl.trim().replace(/\/+$/, '');
  return `${cleanPrefix}/api/stream?url=${encodeURIComponent(rawUrl)}`;
}

export function isProtocolCompatible(streamUrl: string, pageProtocol?: string): boolean {
  const trimmed = (streamUrl || '').trim();
  if (!trimmed) return true;
  if (!pageProtocol || pageProtocol === 'http:') return true;
  if (pageProtocol === 'https:') {
    return /^https:\/\//i.test(trimmed);
  }
  return true;
}

export function resolveInitialStreamRoute(
  rawUrl: string,
  playbackMode: PlaybackMode,
  options?: { isNative?: boolean; pageProtocol?: string },
): StreamRoute {
  if (options?.isNative) return 'direct';
  if (playbackMode === 'direct') return 'direct';
  if (playbackMode === 'proxy') return 'proxy';
  return isProtocolCompatible(rawUrl, options?.pageProtocol) ? 'direct' : 'proxy';
}

export function shouldFallbackToProxy(
  currentRoute: StreamRoute,
  playbackMode: PlaybackMode,
  options?: { isNative?: boolean },
): boolean {
  if (options?.isNative) return false;
  return playbackMode === 'smart' && currentRoute === 'direct';
}

export function resolveStreamUrl(
  rawUrl: string,
  route: StreamRoute,
  proxyBaseUrl = '',
): string {
  if (!rawUrl) return '';
  return route === 'proxy' ? buildProxiedUrl(rawUrl, true, proxyBaseUrl) : rawUrl;
}

export function buildLiveStreamUrl(
  profile: UserProfile,
  streamId: number,
  ext: 'm3u8' | 'ts' = 'm3u8',
  directSource?: string,
): string {
  if (profile.type === 'm3u' || directSource) {
    return directSource || '';
  }
  const base = sanitizeServerUrl(profile.serverUrl || '');
  return `${base}/live/${encodeURIComponent(profile.username || '')}/${encodeURIComponent(profile.password || '')}/${streamId}.${ext}`;
}

export function buildVodStreamUrl(
  profile: UserProfile,
  streamId: number,
  containerExtension = 'mp4',
  directSource?: string,
): string {
  if (directSource) return directSource;
  const base = sanitizeServerUrl(profile.serverUrl || '');
  const ext = (containerExtension || 'mp4').replace(/^\./, '');
  return `${base}/movie/${encodeURIComponent(profile.username || '')}/${encodeURIComponent(profile.password || '')}/${streamId}.${ext}`;
}

export function buildSeriesEpisodeUrl(
  profile: UserProfile,
  episodeId: string,
  containerExtension = 'mp4',
): string {
  const base = sanitizeServerUrl(profile.serverUrl || '');
  const ext = (containerExtension || 'mp4').replace(/^\./, '');
  return `${base}/series/${encodeURIComponent(profile.username || '')}/${encodeURIComponent(profile.password || '')}/${episodeId}.${ext}`;
}

export function formatExpiryDate(
  expDate: string | number | null | undefined,
  lang: Language,
): string {
  if (!expDate || expDate === 'null' || expDate === '0') {
    return lang === 'ar' ? 'غير محدود' : 'Unlimited';
  }
  const num = Number(expDate);
  if (!Number.isFinite(num) || num <= 0) {
    return lang === 'ar' ? 'غير محدود' : 'Unlimited';
  }
  const date = new Date(num * 1000);
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

export function formatDurationSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '00:00';
  const secs = Math.floor(totalSeconds);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/**
 * Memory-safe item projections: immediately drop unused Xtream metadata fields
 * so large catalogs use a fraction of raw JSON RAM on LG webOS / Smart TVs.
 */
export function projectLiveStream(raw: Partial<LiveStream>): LiveStream {
  return {
    stream_id: Number(raw.stream_id || 0),
    name: String(raw.name || ''),
    category_id: String(raw.category_id ?? ''),
    ...(raw.stream_icon ? { stream_icon: String(raw.stream_icon) } : {}),
    ...(raw.direct_source ? { direct_source: String(raw.direct_source) } : {}),
  };
}

export function projectVodStream(raw: Partial<VodStream>): VodStream {
  return {
    stream_id: Number(raw.stream_id || 0),
    name: String(raw.name || ''),
    category_id: String(raw.category_id ?? ''),
    ...(raw.stream_icon ? { stream_icon: String(raw.stream_icon) } : {}),
    ...(raw.container_extension ? { container_extension: String(raw.container_extension) } : {}),
    ...(raw.rating !== undefined && raw.rating !== '' ? { rating: raw.rating } : {}),
    ...(raw.added !== undefined ? { added: String(raw.added) } : {}),
    ...(raw.direct_source ? { direct_source: String(raw.direct_source) } : {}),
  };
}

export function projectSeriesItem(raw: Partial<SeriesItem>): SeriesItem {
  return {
    series_id: Number(raw.series_id || 0),
    name: String(raw.name || ''),
    category_id: String(raw.category_id ?? ''),
    ...(raw.cover ? { cover: String(raw.cover) } : {}),
    ...(raw.rating !== undefined && raw.rating !== '' ? { rating: raw.rating } : {}),
    ...(raw.last_modified !== undefined ? { last_modified: String(raw.last_modified) } : {}),
    ...(raw.added !== undefined ? { added: String(raw.added) } : {}),
  };
}
