import type {
  AppError,
  Language,
  LiveStream,
  PlaybackMode,
  SeriesItem,
  StreamRoute,
  UserProfile,
  VodStream,
  XtreamServerInfo,
  XtreamUserInfo,
} from '../types/iptv';

export const XTREAM_USER_AGENTS = [
  'IPTVSmartersPro',
  'Dalvik/2.1.0 (Linux; U; Android 11; TV Build/RTM1)',
  'VLC/3.0.20 LibVLC/3.0.20',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
] as const;

const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const EXPLICIT_PORT_RE = /^https?:\/\/(?:\[[^\]]+\]|[^/:?#]+):(\d+)(?=[/?#]|$)/i;

function extractExplicitPort(urlStr: string): string {
  const match = EXPLICIT_PORT_RE.exec(urlStr);
  return match ? match[1] : '';
}

export function cleanCredential(value: string): string {
  return (value ?? '').replace(INVISIBLE_CHARS_RE, '').trim();
}

export function normalizeDigits(value: string): string {
  return (value ?? '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function parseHttpUrl(raw: string): { parsed: URL; explicitPort: string } {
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
  let withScheme: string;
  if (hasExplicitScheme) {
    withScheme = cleaned;
  } else {
    const barePortMatch = /^(?:\[[^\]]+\]|[^/:?#]+):(\d+)(?=[/?#]|$)/.exec(cleaned);
    const defaultScheme = barePortMatch && barePortMatch[1] === '443' ? 'https://' : 'http://';
    withScheme = `${defaultScheme}${cleaned}`;
  }
  const explicitPort = extractExplicitPort(withScheme);

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Invalid server URL');
  }

  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
    throw new Error('Unsupported URL protocol');
  }
  return { parsed, explicitPort };
}

/**
 * Smart Xtream Server URL Sanitizer:
 * - Strips invisible bidi/zero-width chars & normalizes Arabic-Indic digits
 * - Trims whitespace and fixes http// typos
 * - Preserves explicit https:// and explicit ports (:80, :443, :8080, etc.)
 * - Prepends https:// for bare :443 hosts, otherwise http:// when protocol is missing
 * - Strips trailing slashes and accidental /player_api.php, /get.php, /xmltv.php suffixes
 */
export function sanitizeServerUrl(raw: string): string {
  const { parsed, explicitPort } = parseHttpUrl(raw);
  const cleanPath = parsed.pathname
    .replace(/\/(?:player_api|get|xmltv|panel_api)\.php$/i, '')
    .replace(/\/+$/, '');
  const hostWithPort =
    parsed.port || !explicitPort ? parsed.host : `${parsed.hostname}:${explicitPort}`;
  return `${parsed.protocol}//${hostWithPort}${cleanPath}`;
}

export const normalizeServerUrl = sanitizeServerUrl;

export function buildXtreamCandidateBases(serverUrl: string): string[] {
  const sanitized = sanitizeServerUrl(serverUrl);
  const explicitPort = extractExplicitPort(sanitized);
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

export function isXtreamAuthSuccess(userInfo?: Partial<XtreamUserInfo> | null): boolean {
  return Boolean(
    userInfo &&
      (userInfo.auth === 1 || userInfo.auth === '1' || userInfo.auth === true),
  );
}

export function isXtreamAuthFailed(userInfo?: Partial<XtreamUserInfo> | null): boolean {
  return Boolean(
    userInfo &&
      typeof userInfo === 'object' &&
      !isXtreamAuthSuccess(userInfo) &&
      (userInfo.auth === 0 || userInfo.auth === '0' || userInfo.auth === false),
  );
}

function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === '127.0.0.1' || lower === 'localhost' || lower === '::1' || lower === '[::1]';
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (isLoopbackHostname(lower) || lower === '0.0.0.0' || lower.startsWith('127.')) {
    return true;
  }
  if (lower.startsWith('10.') || lower.startsWith('192.168.')) {
    return true;
  }
  const m172 = /^172\.(\d{1,3})\./.exec(lower);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function sanitizeServerInfoHost(rawUrl?: string): string {
  const cleaned = cleanCredential(rawUrl || '');
  if (!cleaned) return '';
  try {
    const parsed = new URL(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i.test(cleaned) ? cleaned : `http://${cleaned}`);
    return parsed.hostname || '';
  } catch {
    return '';
  }
}

function validNumericPort(raw?: string | number): string {
  const s = String(raw ?? '').trim();
  if (!/^\d+$/.test(s)) return '';
  const n = Number(s);
  return n > 0 && n <= 65535 ? String(n) : '';
}

export function resolveSessionServerUrl(
  connectedBaseUrl: string,
  serverInfo?: XtreamServerInfo,
): string {
  const sanitized = sanitizeServerUrl(connectedBaseUrl);
  const parsed = new URL(sanitized);
  const connectedPort = parsed.port || extractExplicitPort(sanitized);
  const cleanPath = parsed.pathname.replace(/\/+$/, '');

  if (isLoopbackHostname(parsed.hostname)) {
    return sanitized;
  }
  if (!serverInfo || typeof serverInfo !== 'object') {
    return sanitized;
  }

  const infoProto = String(serverInfo.server_protocol || '').trim().toLowerCase();
  let protocol = parsed.protocol;
  if (infoProto === 'https') {
    protocol = 'https:';
  } else if (infoProto === 'http') {
    // NEVER downgrade a working HTTPS session to HTTP
    protocol = parsed.protocol === 'https:' ? 'https:' : 'http:';
  }

  const infoHost = sanitizeServerInfoHost(serverInfo.url);
  const hostname = infoHost && !isPrivateOrLocalHostname(infoHost) ? infoHost : parsed.hostname;

  const infoPort = validNumericPort(serverInfo.port);
  const infoHttpsPort = validNumericPort(serverInfo.https_port);
  let port = '';
  if (protocol === 'https:') {
    if (infoHttpsPort && infoHttpsPort !== '80') {
      port = infoHttpsPort;
    } else if (infoProto === 'https' && infoPort && infoPort !== '80') {
      port = infoPort;
    } else if (connectedPort && connectedPort !== '80') {
      port = connectedPort;
    }
    if (port === '443') port = '';
  } else {
    if (infoPort && infoPort !== '443') {
      port = infoPort;
    } else if (connectedPort && connectedPort !== '443') {
      port = connectedPort;
    }
    if (port === '80') port = '';
  }

  const formattedHost = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname;
  return `${protocol}//${formattedHost}${port ? `:${port}` : ''}${cleanPath}`;
}

export function sanitizeM3uUrl(raw: string): string {
  const { parsed } = parseHttpUrl(raw);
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
    if (isXtreamAuthFailed(userInfo)) {
      return { code: 'INVALID_CREDENTIALS', message: 'Invalid username or password' };
    }
    if (isSubscriptionExpired(userInfo)) {
      return { code: 'EXPIRED', message: 'Subscription expired' };
    }
  }

  if (err && typeof err === 'object') {
    const maybeCode = (err as { code?: string }).code;
    const maybeMsg = (err as { message?: string }).message || '';
    const upstreamStatus = (err as { upstreamStatus?: number }).upstreamStatus;
    if (maybeCode === 'INVALID_CREDENTIALS') {
      return { code: 'INVALID_CREDENTIALS', message: maybeMsg || 'Invalid username or password' };
    }
    if (maybeCode === 'PROVIDER_BLOCKED') {
      return {
        code: 'PROVIDER_BLOCKED',
        message: maybeMsg || 'Provider blocked connection',
        ...(upstreamStatus !== undefined ? { upstreamStatus } : {}),
      };
    }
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
    if (/\b(403|451)\b|cloudflare|provider_blocked|econnrefused|econnreset|socket hang up/i.test(maybeMsg)) {
      return {
        code: 'PROVIDER_BLOCKED',
        message: maybeMsg,
        ...(upstreamStatus !== undefined ? { upstreamStatus } : {}),
      };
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
