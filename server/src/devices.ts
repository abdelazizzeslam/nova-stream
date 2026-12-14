import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export type DevicePlatform = 'LG webOS' | 'Android' | 'Web';
export type DeviceStatus = 'active' | 'blocked' | 'pending';
export type DefaultMode = 'open' | 'trial' | 'locked';

export interface DeviceRecord {
  device_id: string;
  platform: DevicePlatform;
  app_version: string;
  playlist_label: string | null;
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
  return {
    device_id: String(row.device_id ?? ''),
    platform: normalizePlatform(row.platform),
    app_version: normalizeAppVersion(row.app_version),
    playlist_label: typeof row.playlist_label === 'string' ? row.playlist_label : null,
    status,
    expires_at: typeof row.expires_at === 'string' ? row.expires_at : null,
    admin_note: typeof row.admin_note === 'string' ? row.admin_note : null,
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
    const { data, error } = await this.client
      .from('devices')
      .insert(record)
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
    const { data, error } = await this.client
      .from('devices')
      .update(patch)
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
