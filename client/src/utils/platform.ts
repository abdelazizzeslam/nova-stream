import { Capacitor, CapacitorHttp } from '@capacitor/core';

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
  timeoutMs = 20_000,
): Promise<{ status: number; data: unknown; headers: Record<string, string> }> {
  const res = await CapacitorHttp.get({
    url,
    connectTimeout: timeoutMs,
    readTimeout: timeoutMs,
    headers: {
      'User-Agent': 'NOVA-STREAM/1.0 IPTV-Player',
      Accept: '*/*',
    },
  });
  return {
    status: res.status,
    data: res.data,
    headers: (res.headers || {}) as Record<string, string>,
  };
}
