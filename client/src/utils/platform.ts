import { Capacitor, CapacitorHttp } from '@capacitor/core';

const NATIVE_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export function isNativePlatform(): boolean {
  try {
    return typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getPlatformName(): string {
  try {
    return typeof Capacitor?.getPlatform === 'function' ? Capacitor.getPlatform() : 'web';
  } catch {
    return 'web';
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
