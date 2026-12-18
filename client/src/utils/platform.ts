import { Capacitor, CapacitorHttp } from '@capacitor/core';

const NATIVE_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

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

export function isTvMode(winObj?: WebOsWindowLike): boolean {
  if (isWebOsApp(winObj)) return true;
  try {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    return /web0s|webos|smart-tv|smarttv|tizen|android tv|googletv|bravia|aft|hbbtv/i.test(ua);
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

export async function nativeHttpGet(
  url: string,
  timeoutMs = 25_000,
): Promise<{ status: number; data: unknown; headers: Record<string, string> }> {
  const res = await CapacitorHttp.get({
    url,
    connectTimeout: timeoutMs,
    readTimeout: timeoutMs,
    headers: {
      'User-Agent': NATIVE_USER_AGENT,
      Accept: '*/*',
    },
  });
  return {
    status: res.status,
    data: res.data,
    headers: (res.headers || {}) as Record<string, string>,
  };
}

export async function directHttpGet(
  url: string,
  timeoutMs = 25_000,
): Promise<{ status: number; data: unknown; headers: Record<string, string> }> {
  if (isNativePlatform()) {
    return nativeHttpGet(url, timeoutMs);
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
      headers: { Accept: '*/*' },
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
