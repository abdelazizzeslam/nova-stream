import { Capacitor, CapacitorHttp } from '@capacitor/core';

interface WebOsWindowLike {
  webOSSystem?: {
    platformBack?: () => void;
    close?: () => void;
  };
  PalmSystem?: unknown;
  location?: { protocol?: string };
}

export function isNativePlatform(): boolean {
  try {
    return typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isWebOsApp(winObj?: WebOsWindowLike): boolean {
  try {
    const target =
      winObj !== undefined
        ? winObj
        : typeof window !== 'undefined'
          ? (window as unknown as WebOsWindowLike)
          : undefined;
    if (!target) return false;
    return Boolean(
      target.webOSSystem || target.PalmSystem || target.location?.protocol === 'file:',
    );
  } catch {
    return false;
  }
}

export function isLgTvBrowser(userAgent?: string): boolean {
  try {
    const ua =
      userAgent !== undefined
        ? userAgent
        : typeof navigator !== 'undefined'
          ? navigator.userAgent || ''
          : '';
    if (!ua) return false;
    if (/web0s|webos|netcast|lg\s*browser|webappmanager/i.test(ua)) return true;
    if (/\blge\b/i.test(ua)) return true;
    if (/\blg[\s_-]?(?:smart|tv|netcast|webos|oled|uhd|nano)\b/i.test(ua)) return true;
    if (/smart-?tv|hbbtv/i.test(ua) && /\blg(?:e|\b)/i.test(ua)) return true;
    return false;
  } catch {
    return false;
  }
}

export function isLgTvDevice(winObj?: WebOsWindowLike, userAgent?: string): boolean {
  return isWebOsApp(winObj) || isLgTvBrowser(userAgent);
}

export function isAndroidDevice(userAgent?: string): boolean {
  if (isLgTvDevice(undefined, userAgent)) return false;
  if (userAgent === undefined && getPlatformName() === 'android') return true;
  try {
    const ua =
      userAgent !== undefined
        ? userAgent
        : typeof navigator !== 'undefined'
          ? navigator.userAgent || ''
          : '';
    return /\bandroid\b/i.test(ua);
  } catch {
    return false;
  }
}

export function isTvMode(winObj?: WebOsWindowLike, userAgent?: string): boolean {
  if (isLgTvDevice(winObj, userAgent)) return true;
  try {
    const ua =
      userAgent !== undefined
        ? userAgent
        : typeof navigator !== 'undefined'
          ? navigator.userAgent || ''
          : '';
    return /web0s|webos|netcast|lg\s*browser|\blge\b|webappmanager|smart-tv|smarttv|tizen|android tv|googletv|bravia|aft|hbbtv/i.test(
      ua,
    );
  } catch {
    return false;
  }
}

export function applyTvModeClass(): void {
  try {
    if (typeof document === 'undefined') return;
    if (isTvMode()) {
      document.documentElement.classList.add('tv-mode');
    } else {
      document.documentElement.classList.remove('tv-mode');
    }
  } catch {
    // ignore DOM errors
  }
}

export const DEFAULT_WEBOS_BACKEND_URL = 'https://nova-stream-lxlf.onrender.com';

export function getDefaultBackendUrl(winObj?: WebOsWindowLike): string {
  try {
    const envUrl = (
      (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_BACKEND_URL || ''
    )
      .trim()
      .replace(/\/+$/, '');
    if (envUrl) return envUrl;
  } catch {
    // ignore
  }
  return isWebOsApp(winObj) ? DEFAULT_WEBOS_BACKEND_URL : '';
}

export function resolveEffectiveProxyBase(
  customProxyBase?: string,
  winObj?: WebOsWindowLike,
): string {
  const custom = (customProxyBase || '').trim().replace(/\/+$/, '');
  if (custom) return custom;
  return getDefaultBackendUrl(winObj);
}

export function isDirectStandaloneApp(): boolean {
  return isNativePlatform();
}

export function isLowMemoryTvMode(winObj?: WebOsWindowLike): boolean {
  return isWebOsApp(winObj);
}

export function getPlatformName(): string {
  if (isWebOsApp()) return 'webos';
  try {
    return typeof Capacitor?.getPlatform === 'function' ? Capacitor.getPlatform() : 'web';
  } catch {
    return 'web';
  }
}

export function exitWebOsApp(): void {
  try {
    const win =
      typeof window !== 'undefined'
        ? (window as unknown as WebOsWindowLike & { close?: () => void })
        : undefined;
    if (win?.webOSSystem?.platformBack) {
      win.webOSSystem.platformBack();
      return;
    }
    if (win?.webOSSystem?.close) {
      win.webOSSystem.close();
      return;
    }
    if (typeof window !== 'undefined' && typeof window.close === 'function') {
      window.close();
    }
  } catch {
    // ignore close errors on desktop browsers
  }
}

const MAX_NATIVE_REDIRECTS = 8;
const NATIVE_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function getHeaderCaseInsensitive(headers: Record<string, string>, name: string): string {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower && typeof v === 'string') {
      return v;
    }
  }
  return '';
}

export async function nativeHttpGet(
  url: string,
  timeoutMs = 25_000,
  userAgent = 'IPTVSmartersPro',
): Promise<{ status: number; data: unknown; headers: Record<string, string> }> {
  let currentUrl = url;
  for (let hop = 0; hop <= MAX_NATIVE_REDIRECTS; hop++) {
    const res = await CapacitorHttp.get({
      url: currentUrl,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
      disableRedirects: true,
      headers: {
        'User-Agent': userAgent,
        Accept: 'application/json, text/plain, */*',
      },
    });
    const headers = (res.headers || {}) as Record<string, string>;
    if (!NATIVE_REDIRECT_STATUSES.has(res.status)) {
      return {
        status: res.status,
        data: res.data,
        headers,
      };
    }

    const location = getHeaderCaseInsensitive(headers, 'location').trim();
    if (!location) {
      return {
        status: res.status,
        data: res.data,
        headers,
      };
    }
    if (hop >= MAX_NATIVE_REDIRECTS) {
      throw new Error(`Too many redirects (exceeded ${MAX_NATIVE_REDIRECTS})`);
    }
    let nextParsed: URL;
    try {
      nextParsed = new URL(location, currentUrl);
    } catch {
      throw new Error('Invalid redirect URL');
    }
    if ((nextParsed.protocol !== 'http:' && nextParsed.protocol !== 'https:') || !nextParsed.hostname) {
      throw new Error('Unsupported redirect protocol');
    }
    currentUrl = nextParsed.toString();
  }
  throw new Error(`Too many redirects (exceeded ${MAX_NATIVE_REDIRECTS})`);
}

export async function directHttpGet(
  url: string,
  timeoutMs = 25_000,
  userAgent?: string,
): Promise<{ status: number; data: unknown; headers: Record<string, string> }> {
  if (isNativePlatform()) {
    return nativeHttpGet(url, timeoutMs, userAgent || 'IPTVSmartersPro');
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? window.setTimeout(() => {
        try {
          controller.abort();
        } catch {
          // ignore
        }
      }, timeoutMs)
    : null;

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json, text/plain, */*' },
      redirect: 'follow',
      signal: controller?.signal,
    });
    const text = await res.text();
    const headers: Record<string, string> = {};
    res.headers.forEach((value, key) => {
      headers[key] = value;
    });
    return { status: res.status, data: text, headers };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Request timed out after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
  }
}
