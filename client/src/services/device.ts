import {
  DEFAULT_WEBOS_BACKEND_URL,
  getPlatformName,
  isDirectStandaloneApp,
  isLgTvBrowser,
  isWebOsApp,
} from '../utils/platform';

export const DEVICE_ID_STORAGE_KEY = 'cineva_device_id';
export const APP_VERSION = '1.1.0';

const DEVICE_ID_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const DEVICE_ID_RE = /^CNV-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/;
const INVISIBLE_AND_CONTROL_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const FORBIDDEN_URL_RE = /(?:https?:\/\/|player_api\.php|get\.php|xmltv\.php)/i;

let memoryDeviceIdFallback: string | null = null;

export type DevicePlatformLabel = 'LG webOS' | 'Android' | 'Web';
export type DeviceType = 'lg_tv' | 'android_tv' | 'mobile' | 'desktop';
export type DeviceLicenseStatus = 'active' | 'blocked' | 'pending';
export type DefaultActivationMode = 'open' | 'trial' | 'locked';
export type KickReason = 'admin_kick' | 'exclusive_transfer';
export type ExclusiveScope = 'same_subscription' | 'all_other_devices';

export interface HeartbeatResult {
  allowed: boolean;
  status: DeviceLicenseStatus;
  expires_at: string | null;
  support_contact: string;
  kicked: boolean;
  kick_reason?: KickReason | null;
  failedOpen: boolean;
}

export interface AdminDeviceRecord {
  device_id: string;
  platform: DevicePlatformLabel;
  device_type: DeviceType;
  app_version: string;
  playlist_label: string | null;
  subscription_host: string | null;
  subscription_user: string | null;
  playlist_name: string | null;
  is_playing: boolean;
  kick_requested_at: string | null;
  kick_reason?: KickReason | null;
  exclusive_lock_at?: string | null;
  exclusive_owner?: boolean;
  status: DeviceLicenseStatus;
  expires_at: string | null;
  admin_note: string | null;
  last_seen: string;
  created_at: string;
}

export interface ForceExclusiveResponse {
  ok: boolean;
  target_device_id: string;
  kicked_count: number;
  kicked_device_ids: string[];
  scope: ExclusiveScope;
  device: AdminDeviceRecord;
}

export interface AdminSettingsRecord {
  default_mode: DefaultActivationMode;
  trial_days: number;
  support_contact: string;
  updated_at?: string;
}

export interface AdminOverviewResponse {
  stats: {
    total: number;
    online_now: number;
    active: number;
    blocked_or_expired: number;
    tv_count: number;
    mobile_count: number;
    desktop_count: number;
    playing_now: number;
  };
  settings: AdminSettingsRecord;
  devices: AdminDeviceRecord[];
}

export interface SubscriptionInspectResponse {
  subscription: {
    authenticated: boolean;
    status: string;
    expired: boolean;
    exp_date: string | null;
    active_cons: number;
    max_connections: number | null;
    is_trial: boolean;
    created_at: string | null;
    normalized_host: string;
    username: string;
    resolved_server_url: string;
  };
  connected_summary: {
    total: number;
    online_now: number;
    tv_count: number;
    mobile_count: number;
    desktop_count: number;
  };
  connected_devices: AdminDeviceRecord[];
}

function randomChars(length: number): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += DEVICE_ID_ALPHABET[bytes[i] % DEVICE_ID_ALPHABET.length];
  }
  return out;
}

export function generateDeviceId(): string {
  return `CNV-${randomChars(4)}-${randomChars(4)}`;
}

export function getOrCreateDeviceId(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = (localStorage.getItem(DEVICE_ID_STORAGE_KEY) || '').trim().toUpperCase();
      if (DEVICE_ID_RE.test(stored)) {
        memoryDeviceIdFallback = stored;
        return stored;
      }
      const created = generateDeviceId();
      memoryDeviceIdFallback = created;
      try {
        localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
      } catch {
        // Ignore restricted storage on Smart TVs
      }
      return created;
    }
  } catch {
    // Ignore storage access errors
  }

  if (memoryDeviceIdFallback && DEVICE_ID_RE.test(memoryDeviceIdFallback)) {
    return memoryDeviceIdFallback;
  }
  const fallback = generateDeviceId();
  memoryDeviceIdFallback = fallback;
  return fallback;
}

export function sanitizePlaylistLabel(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw
    .replace(INVISIBLE_AND_CONTROL_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || FORBIDDEN_URL_RE.test(cleaned)) {
    return undefined;
  }
  return cleaned.slice(0, 60);
}

export function getDevicePlatformLabel(): DevicePlatformLabel {
  if (isWebOsApp()) return 'LG webOS';
  if (getPlatformName() === 'android') return 'Android';
  return 'Web';
}

export function detectDeviceType(env?: {
  isWebOs?: boolean;
  platformName?: string;
  userAgent?: string;
}): DeviceType {
  const isWebOs = env?.isWebOs ?? isWebOsApp();
  if (isWebOs) return 'lg_tv';

  const platformName = (env?.platformName ?? getPlatformName()).toLowerCase();
  const ua =
    env?.userAgent !== undefined
      ? env.userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent || ''
        : '';

  if (isLgTvBrowser(ua)) return 'lg_tv';
  if (/android tv|googletv|bravia|aft[a-z0-9]|smart-tv|smarttv|tizen|hbbtv|shield|mibox/i.test(ua)) {
    return 'android_tv';
  }
  if (platformName === 'android' || platformName === 'ios') {
    return 'mobile';
  }
  if (/android|iphone|ipad|ipod|mobile/i.test(ua)) {
    return 'mobile';
  }
  return 'desktop';
}

export function extractSubscriptionHost(rawServerUrl?: string | null): string | null {
  if (typeof rawServerUrl !== 'string') return null;
  const cleaned = rawServerUrl.replace(INVISIBLE_AND_CONTROL_RE, '').trim();
  if (!cleaned) return null;
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i.test(cleaned) ? cleaned : `http://${cleaned}`;
  const explicitPortMatch = /^https?:\/\/(?:\[[^\]]+\]|[^/:?#]+):(\d+)(?=[/?#]|$)/i.exec(withScheme);
  const explicitPort = explicitPortMatch ? explicitPortMatch[1] : '';
  try {
    const parsed = new URL(withScheme);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    const port = parsed.port || explicitPort;
    const isDefault =
      (parsed.protocol === 'http:' && port === '80') ||
      (parsed.protocol === 'https:' && port === '443');
    return (port && !isDefault ? `${host}:${port}` : host).slice(0, 120);
  } catch {
    return null;
  }
}

export function resolveDeviceApiBase(
  pairingServerUrl?: string,
  customProxyBase?: string,
): string | null {
  const envBase = (
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_DEVICE_API_BASE || ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (envBase) return envBase;

  const configured = (pairingServerUrl || customProxyBase || '').trim().replace(/\/+$/, '');
  if (configured) return configured;

  if (isWebOsApp()) {
    return DEFAULT_WEBOS_BACKEND_URL;
  }

  if (!isDirectStandaloneApp()) {
    return '';
  }

  return null;
}

export async function sendDeviceHeartbeat(options: {
  deviceId: string;
  playlistLabel?: string;
  subscriptionHost?: string | null;
  subscriptionUser?: string | null;
  playlistName?: string | null;
  isPlaying?: boolean;
  clearSubscription?: boolean;
  apiBase: string | null;
  timeoutMs?: number;
}): Promise<HeartbeatResult> {
  const failOpenResult: HeartbeatResult = {
    allowed: true,
    status: 'active',
    expires_at: null,
    support_contact: '',
    kicked: false,
    failedOpen: true,
  };

  if (options.apiBase === null) {
    return failOpenResult;
  }

  const endpoint = `${options.apiBase.replace(/\/+$/, '')}/api/devices/heartbeat`;
  const cleanLabel = sanitizePlaylistLabel(options.playlistLabel);
  const cleanPlaylistName = sanitizePlaylistLabel(options.playlistName);
  const cleanSubHost = extractSubscriptionHost(options.subscriptionHost);
  const cleanSubUser =
    typeof options.subscriptionUser === 'string' && !FORBIDDEN_URL_RE.test(options.subscriptionUser)
      ? options.subscriptionUser.replace(INVISIBLE_AND_CONTROL_RE, '').trim().slice(0, 64) || null
      : null;

  const payload: {
    device_id: string;
    platform: DevicePlatformLabel;
    device_type: DeviceType;
    app_version: string;
    playlist_label?: string;
    playlist_name?: string | null;
    subscription_host?: string | null;
    subscription_user?: string | null;
    is_playing: boolean;
    clear_subscription?: boolean;
  } = {
    device_id: options.deviceId,
    platform: getDevicePlatformLabel(),
    device_type: detectDeviceType(),
    app_version: APP_VERSION,
    is_playing: Boolean(options.isPlaying),
  };
  if (cleanLabel) {
    payload.playlist_label = cleanLabel;
  }
  if (options.clearSubscription) {
    payload.clear_subscription = true;
    payload.subscription_host = null;
    payload.subscription_user = null;
    payload.playlist_name = null;
  } else {
    if (cleanSubHost) payload.subscription_host = cleanSubHost;
    if (cleanSubUser) payload.subscription_user = cleanSubUser;
    if (cleanPlaylistName) payload.playlist_name = cleanPlaylistName;
  }

  const timeoutMs = options.timeoutMs ?? 8000;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => {
          try {
            controller.abort();
          } catch {
            // ignore
          }
        }, timeoutMs)
      : null;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!res.ok) {
      return failOpenResult;
    }
    const data = (await res.json()) as Partial<HeartbeatResult> | null;
    if (!data || typeof data.allowed !== 'boolean') {
      return failOpenResult;
    }
    const status: DeviceLicenseStatus =
      data.status === 'blocked' || data.status === 'pending' ? data.status : 'active';
    const kickReason: KickReason | null =
      data.kick_reason === 'admin_kick' || data.kick_reason === 'exclusive_transfer'
        ? data.kick_reason
        : null;
    return {
      allowed: data.allowed,
      status,
      expires_at: typeof data.expires_at === 'string' ? data.expires_at : null,
      support_contact: typeof data.support_contact === 'string' ? data.support_contact : '',
      kicked: Boolean(data.kicked),
      kick_reason: kickReason,
      failedOpen: false,
    };
  } catch {
    return failOpenResult;
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }
}

function adminEndpoint(path: string, apiBase = ''): string {
  const cleanBase = apiBase.trim().replace(/\/+$/, '');
  return `${cleanBase}${path}`;
}

export async function adminLogin(
  password: string,
  apiBase = '',
): Promise<{ token: string; expires_at: string }> {
  const res = await fetch(adminEndpoint('/api/admin/login', apiBase), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    expires_at?: string;
    error?: string;
    code?: string;
  };
  if (!res.ok || !data.token) {
    throw new Error(data.code || data.error || `HTTP ${res.status}`);
  }
  return { token: data.token, expires_at: data.expires_at || '' };
}

export async function fetchAdminOverview(
  token: string,
  apiBase = '',
): Promise<AdminOverviewResponse> {
  const res = await fetch(adminEndpoint('/api/admin/overview', apiBase), {
    headers: { 'x-admin-token': token },
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AdminOverviewResponse> & {
    error?: string;
    code?: string;
  };
  if (!res.ok) {
    throw new Error(data.code || data.error || `HTTP ${res.status}`);
  }
  return data as AdminOverviewResponse;
}

export async function patchAdminDevice(
  token: string,
  deviceId: string,
  patch: {
    status?: DeviceLicenseStatus;
    admin_note?: string | null;
    expires_at?: string | null;
  },
  apiBase = '',
): Promise<AdminDeviceRecord> {
  const res = await fetch(
    adminEndpoint(`/api/admin/devices/${encodeURIComponent(deviceId)}`, apiBase),
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': token,
      },
      body: JSON.stringify(patch),
    },
  );
  const data = (await res.json().catch(() => ({}))) as {
    device?: AdminDeviceRecord;
    error?: string;
    code?: string;
  };
  if (!res.ok || !data.device) {
    throw new Error(data.code || data.error || `HTTP ${res.status}`);
  }
  return data.device;
}

export async function deleteAdminDevice(
  token: string,
  deviceId: string,
  apiBase = '',
): Promise<void> {
  const res = await fetch(
    adminEndpoint(`/api/admin/devices/${encodeURIComponent(deviceId)}`, apiBase),
    {
      method: 'DELETE',
      headers: { 'x-admin-token': token },
    },
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    throw new Error(data.code || data.error || `HTTP ${res.status}`);
  }
}

export async function kickAdminDevice(
  token: string,
  deviceId: string,
  apiBase = '',
): Promise<AdminDeviceRecord> {
  const res = await fetch(
    adminEndpoint(`/api/admin/devices/${encodeURIComponent(deviceId)}/kick`, apiBase),
    {
      method: 'POST',
      headers: { 'x-admin-token': token },
    },
  );
  const data = (await res.json().catch(() => ({}))) as {
    device?: AdminDeviceRecord;
    error?: string;
    code?: string;
  };
  if (!res.ok || !data.device) {
    throw new Error(data.code || data.error || `HTTP ${res.status}`);
  }
  return data.device;
}

export async function forceExclusiveAdminDevice(
  token: string,
  deviceId: string,
  scope: ExclusiveScope,
  apiBase = '',
): Promise<ForceExclusiveResponse> {
  const res = await fetch(
    adminEndpoint(`/api/admin/devices/${encodeURIComponent(deviceId)}/exclusive`, apiBase),
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': token,
      },
      body: JSON.stringify({ scope }),
    },
  );
  const data = (await res.json().catch(() => ({}))) as Partial<ForceExclusiveResponse> & {
    error?: string;
    code?: string;
  };
  if (!res.ok || !data.ok || !data.device) {
    throw new Error(data.code || data.error || `HTTP ${res.status}`);
  }
  return data as ForceExclusiveResponse;
}

export async function inspectAdminSubscription(
  token: string,
  payload: { serverUrl: string; username: string; password: string },
  apiBase = '',
): Promise<SubscriptionInspectResponse> {
  const res = await fetch(adminEndpoint('/api/admin/inspect-subscription', apiBase), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-token': token,
    },
    body: JSON.stringify(payload),
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Partial<SubscriptionInspectResponse> & {
    error?: string;
    code?: string;
    detail?: string;
  };
  if (!res.ok) {
    throw new Error(data.code || data.detail || data.error || `HTTP ${res.status}`);
  }
  return data as SubscriptionInspectResponse;
}

export async function patchAdminSettings(
  token: string,
  patch: Partial<AdminSettingsRecord>,
  apiBase = '',
): Promise<AdminSettingsRecord> {
  const res = await fetch(adminEndpoint('/api/admin/settings', apiBase), {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-token': token,
    },
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as {
    settings?: AdminSettingsRecord;
    error?: string;
    code?: string;
  };
  if (!res.ok || !data.settings) {
    throw new Error(data.code || data.error || `HTTP ${res.status}`);
  }
  return data.settings;
}
