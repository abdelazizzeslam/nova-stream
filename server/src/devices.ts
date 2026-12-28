import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export type DevicePlatform = 'LG webOS' | 'Android' | 'Web';
export type DeviceType = 'lg_tv' | 'android_tv' | 'mobile' | 'desktop';
export type DeviceStatus = 'active' | 'blocked' | 'pending';
export type DefaultMode = 'open' | 'trial' | 'locked';
export type KickReason = 'admin_kick' | 'exclusive_transfer';

export interface DeviceTelemetryMeta {
  device_type?: DeviceType;
  subscription_host?: string | null;
  subscription_user?: string | null;
  playlist_name?: string | null;
  is_playing?: boolean;
  kick_requested_at?: string | null;
  kick_reason?: KickReason | null;
  exclusive_lock_at?: string | null;
  exclusive_owner?: boolean;
}

export interface DeviceRecord {
  device_id: string;
  platform: DevicePlatform;
  device_type: DeviceType;
  app_version: string;
  playlist_label: string | null;
  subscription_host: string | null;
  subscription_user: string | null;
  playlist_name: string | null;
  is_playing: boolean;
  kick_requested_at: string | null;
  kick_reason: KickReason | null;
  exclusive_lock_at: string | null;
  exclusive_owner: boolean;
  status: DeviceStatus;
  expires_at: string | null;
  admin_note: string | null;
  last_seen: string;
  created_at: string;
}

export interface AppSettingsRecord {
  id?: number;
  default_mode: DefaultMode;
  trial_days: number;
  support_contact: string;
  updated_at?: string;
}

export interface DeviceStore {
  getSettings(): Promise<AppSettingsRecord>;
  updateSettings(patch: Partial<AppSettingsRecord>): Promise<AppSettingsRecord>;
  getDevice(deviceId: string): Promise<DeviceRecord | null>;
  insertDevice(record: DeviceRecord): Promise<DeviceRecord>;
  updateDevice(deviceId: string, patch: Partial<DeviceRecord>): Promise<DeviceRecord | null>;
  deleteDevice(deviceId: string): Promise<boolean>;
  listDevices(): Promise<DeviceRecord[]>;
}

const DEVICE_ID_RE = /^CNV-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const INVISIBLE_AND_CONTROL_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const FORBIDDEN_URL_RE = /(?:https?:\/\/|player_api\.php|get\.php|xmltv\.php)/i;
const ADMIN_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const META_MARKER = '\n__CINEVA_META__:';

export const DEFAULT_APP_SETTINGS: AppSettingsRecord = {
  id: 1,
  default_mode: 'open',
  trial_days: 7,
  support_contact: '',
};

export function normalizeDeviceId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(INVISIBLE_AND_CONTROL_RE, '').trim().toUpperCase();
  return DEVICE_ID_RE.test(cleaned) ? cleaned : null;
}

export function normalizePlatform(raw: unknown): DevicePlatform {
  if (typeof raw !== 'string') return 'Web';
  const v = raw.trim().toLowerCase();
  if (v === 'lg webos' || v === 'webos') return 'LG webOS';
  if (v === 'android') return 'Android';
  return 'Web';
}

export function inferDeviceTypeFromPlatform(platform: DevicePlatform): DeviceType {
  if (platform === 'LG webOS') return 'lg_tv';
  if (platform === 'Android') return 'mobile';
  return 'desktop';
}

export function normalizeDeviceType(raw: unknown, fallbackPlatform: DevicePlatform = 'Web'): DeviceType {
  if (typeof raw === 'string') {
    const v = raw.trim().toLowerCase();
    if (v === 'lg_tv' || v === 'lg webos' || v === 'webos') return 'lg_tv';
    if (v === 'android_tv' || v === 'android tv' || v === 'tv') return 'android_tv';
    if (v === 'mobile' || v === 'phone' || v === 'android' || v === 'ios') return 'mobile';
    if (v === 'desktop' || v === 'laptop' || v === 'pc' || v === 'web') return 'desktop';
  }
  return inferDeviceTypeFromPlatform(fallbackPlatform);
}

export function normalizeAppVersion(raw: unknown): string {
  if (typeof raw !== 'string') return '1.0.0';
  const cleaned = raw.replace(INVISIBLE_AND_CONTROL_RE, '').trim().slice(0, 24);
  return cleaned || '1.0.0';
}

export function sanitizePlaylistLabel(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(INVISIBLE_AND_CONTROL_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || FORBIDDEN_URL_RE.test(cleaned)) {
    return null;
  }
  return cleaned.slice(0, 60);
}

export function normalizeSubscriptionHost(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.replace(INVISIBLE_AND_CONTROL_RE, '').trim();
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
    const isDefaultPort =
      (parsed.protocol === 'http:' && port === '80') ||
      (parsed.protocol === 'https:' && port === '443');
    const result = port && !isDefaultPort ? `${host}:${port}` : host;
    return result.slice(0, 120);
  } catch {
    return null;
  }
}

export function normalizeSubscriptionUser(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(INVISIBLE_AND_CONTROL_RE, '').trim();
  if (!cleaned || FORBIDDEN_URL_RE.test(cleaned)) {
    return null;
  }
  return cleaned.slice(0, 64);
}

export function hostMatchesSubscription(
  deviceHost: string | null | undefined,
  targetHost: string | null | undefined,
): boolean {
  const a = normalizeSubscriptionHost(deviceHost);
  const b = normalizeSubscriptionHost(targetHost);
  if (!a || !b) return false;
  if (a === b) return true;
  const [aHost, aPort = ''] = a.split(':');
  const [bHost, bPort = ''] = b.split(':');
  if (aHost !== bHost) return false;
  const isDefault = (p: string) => p === '' || p === '80' || p === '443';
  return isDefault(aPort) && isDefault(bPort);
}

export function packAdminNoteWithMeta(
  humanNote: string | null | undefined,
  meta: DeviceTelemetryMeta,
): string | null {
  const cleanNote =
    typeof humanNote === 'string'
      ? humanNote.replace(/\r/g, '').trim().slice(0, 300)
      : '';
  const compactMeta: Record<string, unknown> = {};
  if (meta.device_type) compactMeta.dt = meta.device_type;
  if (meta.subscription_host) compactMeta.sh = meta.subscription_host;
  if (meta.subscription_user) compactMeta.su = meta.subscription_user;
  if (meta.playlist_name) compactMeta.pn = meta.playlist_name;
  if (meta.is_playing) compactMeta.ip = true;
  if (meta.kick_requested_at) compactMeta.kr = meta.kick_requested_at;
  if (meta.kick_reason === 'admin_kick' || meta.kick_reason === 'exclusive_transfer') {
    compactMeta.krs = meta.kick_reason;
  }
  if (meta.exclusive_lock_at) compactMeta.ela = meta.exclusive_lock_at;
  if (meta.exclusive_owner) compactMeta.eo = true;

  if (Object.keys(compactMeta).length === 0) {
    return cleanNote || null;
  }
  return `${cleanNote}${META_MARKER}${JSON.stringify(compactMeta)}`;
}

export function unpackAdminNoteWithMeta(rawNote: unknown): {
  admin_note: string | null;
  meta: DeviceTelemetryMeta;
} {
  if (typeof rawNote !== 'string' || !rawNote) {
    return { admin_note: null, meta: {} };
  }
  const idx = rawNote.lastIndexOf(META_MARKER);
  if (idx === -1) {
    return { admin_note: rawNote.trim() || null, meta: {} };
  }
  const notePart = rawNote.slice(0, idx).trim();
  const jsonPart = rawNote.slice(idx + META_MARKER.length).trim();
  try {
    const parsed = JSON.parse(jsonPart) as Record<string, unknown>;
    const meta: DeviceTelemetryMeta = {};
    if (typeof parsed.dt === 'string') {
      meta.device_type = normalizeDeviceType(parsed.dt);
    }
    if (typeof parsed.sh === 'string') {
      meta.subscription_host = normalizeSubscriptionHost(parsed.sh);
    }
    if (typeof parsed.su === 'string') {
      meta.subscription_user = normalizeSubscriptionUser(parsed.su);
    }
    if (typeof parsed.pn === 'string') {
      meta.playlist_name = sanitizePlaylistLabel(parsed.pn);
    }
    if (typeof parsed.ip === 'boolean') {
      meta.is_playing = parsed.ip;
    }
    if (typeof parsed.kr === 'string' && parsed.kr.trim()) {
      meta.kick_requested_at = parsed.kr.trim();
    }
    if (parsed.krs === 'admin_kick' || parsed.krs === 'exclusive_transfer') {
      meta.kick_reason = parsed.krs;
    }
    if (typeof parsed.ela === 'string' && parsed.ela.trim()) {
      meta.exclusive_lock_at = parsed.ela.trim();
    }
    if (typeof parsed.eo === 'boolean') {
      meta.exclusive_owner = parsed.eo;
    }
    return {
      admin_note: notePart || null,
      meta,
    };
  } catch {
    return { admin_note: notePart || rawNote.trim() || null, meta: {} };
  }
}

export function computeDeviceAccess(
  device: Pick<DeviceRecord, 'status' | 'expires_at'>,
  now = new Date(),
): boolean {
  if (device.status !== 'active') return false;
  if (!device.expires_at) return true;
  const expMs = new Date(device.expires_at).getTime();
  if (!Number.isFinite(expMs)) return false;
  return expMs > now.getTime();
}

function sha256Buffer(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function verifyAdminPassword(input: string, secret: string): boolean {
  if (!secret || typeof input !== 'string' || !input) return false;
  return timingSafeEqual(sha256Buffer(input), sha256Buffer(secret));
}

function signHmac(payloadB64: string, secret: string): string {
  return createHmac('sha256', secret).update(payloadB64, 'utf8').digest('base64url');
}

export function signAdminToken(
  secret: string,
  nowMs = Date.now(),
): { token: string; expires_at: string } {
  const exp = nowMs + ADMIN_TOKEN_TTL_MS;
  const payload = {
    iat: nowMs,
    exp,
    jti: randomBytes(12).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signHmac(payloadB64, secret);
  return {
    token: `${payloadB64}.${signature}`,
    expires_at: new Date(exp).toISOString(),
  };
}

export function verifyAdminToken(
  token: string | undefined,
  secret: string,
  nowMs = Date.now(),
): boolean {
  if (!secret || typeof token !== 'string') return false;
  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1) return false;

  const payloadB64 = trimmed.slice(0, dotIdx);
  const sigB64 = trimmed.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64 || sigB64.includes('.')) return false;

  const expectedSig = signHmac(payloadB64, secret);
  const actualBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (actualBuf.length !== expectedBuf.length) return false;
  if (!timingSafeEqual(actualBuf, expectedBuf)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      exp?: unknown;
    };
    return typeof parsed.exp === 'number' && Number.isFinite(parsed.exp) && parsed.exp > nowMs;
  } catch {
    return false;
  }
}

function coerceSettingsRow(row: Partial<AppSettingsRecord> | null | undefined): AppSettingsRecord {
  const mode: DefaultMode =
    row?.default_mode === 'trial' || row?.default_mode === 'locked' ? row.default_mode : 'open';
  const rawDays = Number(row?.trial_days);
  const trialDays =
    Number.isFinite(rawDays) && rawDays >= 1 ? Math.min(3650, Math.round(rawDays)) : 7;
  return {
    ...(typeof row?.id === 'number' ? { id: row.id } : {}),
    default_mode: mode,
    trial_days: trialDays,
    support_contact: typeof row?.support_contact === 'string' ? row.support_contact : '',
    ...(typeof row?.updated_at === 'string' ? { updated_at: row.updated_at } : {}),
  };
}

function coerceDeviceRow(row: Record<string, unknown>): DeviceRecord {
  const status: DeviceStatus =
    row.status === 'blocked' || row.status === 'pending' ? row.status : 'active';
  const platform = normalizePlatform(row.platform);
  const unpacked = unpackAdminNoteWithMeta(row.admin_note);
  const meta = unpacked.meta;

  const device_type =
    typeof row.device_type === 'string' && row.device_type.trim()
      ? normalizeDeviceType(row.device_type, platform)
      : meta.device_type
        ? normalizeDeviceType(meta.device_type, platform)
        : inferDeviceTypeFromPlatform(platform);

  const subscription_host =
    typeof row.subscription_host === 'string'
      ? normalizeSubscriptionHost(row.subscription_host)
      : (meta.subscription_host ?? null);

  const subscription_user =
    typeof row.subscription_user === 'string'
      ? normalizeSubscriptionUser(row.subscription_user)
      : (meta.subscription_user ?? null);

  const playlist_name =
    typeof row.playlist_name === 'string'
      ? sanitizePlaylistLabel(row.playlist_name)
      : (meta.playlist_name ?? null);

  const is_playing =
    typeof row.is_playing === 'boolean' ? row.is_playing : Boolean(meta.is_playing);

  const kick_requested_at =
    typeof row.kick_requested_at === 'string' && row.kick_requested_at.trim()
      ? row.kick_requested_at.trim()
      : (meta.kick_requested_at ?? null);

  const kick_reason: KickReason | null =
    row.kick_reason === 'admin_kick' || row.kick_reason === 'exclusive_transfer'
      ? row.kick_reason
      : (meta.kick_reason ?? null);

  const exclusive_lock_at =
    typeof row.exclusive_lock_at === 'string' && row.exclusive_lock_at.trim()
      ? row.exclusive_lock_at.trim()
      : (meta.exclusive_lock_at ?? null);

  const exclusive_owner =
    typeof row.exclusive_owner === 'boolean' ? row.exclusive_owner : Boolean(meta.exclusive_owner);

  return {
    device_id: String(row.device_id ?? ''),
    platform,
    device_type,
    app_version: normalizeAppVersion(row.app_version),
    playlist_label: typeof row.playlist_label === 'string' ? row.playlist_label : null,
    subscription_host,
    subscription_user,
    playlist_name,
    is_playing,
    kick_requested_at,
    kick_reason,
    exclusive_lock_at,
    exclusive_owner,
    status,
    expires_at: typeof row.expires_at === 'string' ? row.expires_at : null,
    admin_note: unpacked.admin_note,
    last_seen:
      typeof row.last_seen === 'string' ? row.last_seen : new Date().toISOString(),
    created_at:
      typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
  };
}

export class SupabaseDeviceStore implements DeviceStore {
  private readonly client: SupabaseClient;

  constructor(supabaseUrl: string, supabaseServiceRoleKey: string) {
    this.client = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  async getSettings(): Promise<AppSettingsRecord> {
    const { data, error } = await this.client
      .from('app_settings')
      .select('*')
      .limit(1)
      .maybeSingle();
    if (error) {
      throw new Error(`Supabase getSettings failed: ${error.message}`);
    }
    return coerceSettingsRow(data as Partial<AppSettingsRecord> | null);
  }

  async updateSettings(patch: Partial<AppSettingsRecord>): Promise<AppSettingsRecord> {
    const { data: existing, error: fetchErr } = await this.client
      .from('app_settings')
      .select('*')
      .limit(1)
      .maybeSingle();
    if (fetchErr) {
      throw new Error(`Supabase updateSettings lookup failed: ${fetchErr.message}`);
    }

    const base = coerceSettingsRow(existing as Partial<AppSettingsRecord> | null);
    const merged: AppSettingsRecord = {
      default_mode: patch.default_mode ?? base.default_mode,
      trial_days: patch.trial_days ?? base.trial_days,
      support_contact:
        patch.support_contact !== undefined ? patch.support_contact : base.support_contact,
      updated_at: new Date().toISOString(),
    };

    if (existing && (existing as { id?: number }).id !== undefined) {
      const existingId = (existing as { id: number }).id;
      const { data, error } = await this.client
        .from('app_settings')
        .update(merged)
        .eq('id', existingId)
        .select('*')
        .single();
      if (error) {
        throw new Error(`Supabase updateSettings failed: ${error.message}`);
      }
      return coerceSettingsRow(data as Partial<AppSettingsRecord>);
    }

    const firstInsert = await this.client
      .from('app_settings')
      .insert({ id: 1, ...merged })
      .select('*')
      .single();
    if (!firstInsert.error && firstInsert.data) {
      return coerceSettingsRow(firstInsert.data as Partial<AppSettingsRecord>);
    }

    const fallbackInsert = await this.client
      .from('app_settings')
      .insert(merged)
      .select('*')
      .single();
    if (fallbackInsert.error) {
      throw new Error(`Supabase updateSettings insert failed: ${fallbackInsert.error.message}`);
    }
    return coerceSettingsRow(fallbackInsert.data as Partial<AppSettingsRecord>);
  }

  async getDevice(deviceId: string): Promise<DeviceRecord | null> {
    const { data, error } = await this.client
      .from('devices')
      .select('*')
      .eq('device_id', deviceId)
      .maybeSingle();
    if (error) {
      throw new Error(`Supabase getDevice failed: ${error.message}`);
    }
    return data ? coerceDeviceRow(data as Record<string, unknown>) : null;
  }

  async insertDevice(record: DeviceRecord): Promise<DeviceRecord> {
    const packedNote = packAdminNoteWithMeta(record.admin_note, {
      device_type: record.device_type,
      subscription_host: record.subscription_host,
      subscription_user: record.subscription_user,
      playlist_name: record.playlist_name,
      is_playing: record.is_playing,
      kick_requested_at: record.kick_requested_at,
      kick_reason: record.kick_reason,
      exclusive_lock_at: record.exclusive_lock_at,
      exclusive_owner: record.exclusive_owner,
    });
    // Zero-migration persistence: only write the original 9 Supabase columns
    const dbRow = {
      device_id: record.device_id,
      platform: record.platform,
      app_version: record.app_version,
      playlist_label: record.playlist_label,
      status: record.status,
      expires_at: record.expires_at,
      admin_note: packedNote,
      last_seen: record.last_seen,
      created_at: record.created_at,
    };
    const { data, error } = await this.client
      .from('devices')
      .insert(dbRow)
      .select('*')
      .single();
    if (error) {
      const err = new Error(`Supabase insertDevice failed: ${error.message}`) as Error & {
        code?: string;
      };
      err.code = error.code;
      throw err;
    }
    return coerceDeviceRow(data as Record<string, unknown>);
  }

  async updateDevice(
    deviceId: string,
    patch: Partial<DeviceRecord>,
  ): Promise<DeviceRecord | null> {
    const touchesMeta =
      'admin_note' in patch ||
      'device_type' in patch ||
      'subscription_host' in patch ||
      'subscription_user' in patch ||
      'playlist_name' in patch ||
      'is_playing' in patch ||
      'kick_requested_at' in patch ||
      'kick_reason' in patch ||
      'exclusive_lock_at' in patch ||
      'exclusive_owner' in patch;

    const dbPatch: Record<string, unknown> = {};
    if ('platform' in patch && patch.platform !== undefined) dbPatch.platform = patch.platform;
    if ('app_version' in patch && patch.app_version !== undefined) dbPatch.app_version = patch.app_version;
    if ('playlist_label' in patch) dbPatch.playlist_label = patch.playlist_label;
    if ('status' in patch && patch.status !== undefined) dbPatch.status = patch.status;
    if ('expires_at' in patch) dbPatch.expires_at = patch.expires_at;
    if ('last_seen' in patch && patch.last_seen !== undefined) dbPatch.last_seen = patch.last_seen;

    if (touchesMeta) {
      const current = await this.getDevice(deviceId);
      if (!current) return null;
      const mergedNote = 'admin_note' in patch ? patch.admin_note : current.admin_note;
      const mergedMeta: DeviceTelemetryMeta = {
        device_type: 'device_type' in patch ? patch.device_type : current.device_type,
        subscription_host:
          'subscription_host' in patch ? patch.subscription_host : current.subscription_host,
        subscription_user:
          'subscription_user' in patch ? patch.subscription_user : current.subscription_user,
        playlist_name: 'playlist_name' in patch ? patch.playlist_name : current.playlist_name,
        is_playing: 'is_playing' in patch ? patch.is_playing : current.is_playing,
        kick_requested_at:
          'kick_requested_at' in patch ? patch.kick_requested_at : current.kick_requested_at,
        kick_reason: 'kick_reason' in patch ? patch.kick_reason : current.kick_reason,
        exclusive_lock_at:
          'exclusive_lock_at' in patch ? patch.exclusive_lock_at : current.exclusive_lock_at,
        exclusive_owner:
          'exclusive_owner' in patch ? patch.exclusive_owner : current.exclusive_owner,
      };
      dbPatch.admin_note = packAdminNoteWithMeta(mergedNote, mergedMeta);
    }

    const { data, error } = await this.client
      .from('devices')
      .update(dbPatch)
      .eq('device_id', deviceId)
      .select('*')
      .maybeSingle();
    if (error) {
      throw new Error(`Supabase updateDevice failed: ${error.message}`);
    }
    return data ? coerceDeviceRow(data as Record<string, unknown>) : null;
  }

  async deleteDevice(deviceId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from('devices')
      .delete()
      .eq('device_id', deviceId)
      .select('device_id');
    if (error) {
      throw new Error(`Supabase deleteDevice failed: ${error.message}`);
    }
    return Array.isArray(data) && data.length > 0;
  }

  async listDevices(): Promise<DeviceRecord[]> {
    const { data, error } = await this.client
      .from('devices')
      .select('*')
      .order('last_seen', { ascending: false });
    if (error) {
      throw new Error(`Supabase listDevices failed: ${error.message}`);
    }
    return Array.isArray(data)
      ? data.map((row) => coerceDeviceRow(row as Record<string, unknown>))
      : [];
  }
}

export function createSupabaseDeviceStoreFromEnv(
  env: Record<string, string | undefined> = process.env,
): DeviceStore | null {
  const url = (env.SUPABASE_URL || '').trim();
  const key = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) {
    return null;
  }
  return new SupabaseDeviceStore(url, key);
}
