import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createProxyApp } from '../app.js';
import {
  SupabaseDeviceStore,
  type AppSettingsRecord,
  type DeviceRecord,
  type DeviceStore,
} from '../devices.js';

class InMemoryDeviceStore implements DeviceStore {
  settings: AppSettingsRecord = {
    id: 1,
    default_mode: 'open',
    trial_days: 7,
    support_contact: 'WhatsApp: +201000000000',
  };
  devices = new Map<string, DeviceRecord>();

  async getSettings(): Promise<AppSettingsRecord> {
    return { ...this.settings };
  }

  async updateSettings(patch: Partial<AppSettingsRecord>): Promise<AppSettingsRecord> {
    this.settings = {
      ...this.settings,
      ...patch,
      updated_at: new Date().toISOString(),
    };
    return { ...this.settings };
  }

  async getDevice(deviceId: string): Promise<DeviceRecord | null> {
    const found = this.devices.get(deviceId);
    return found ? { ...found } : null;
  }

  async insertDevice(record: DeviceRecord): Promise<DeviceRecord> {
    if (this.devices.has(record.device_id)) {
      const err = new Error('duplicate key') as Error & { code?: string };
      err.code = '23505';
      throw err;
    }
    this.devices.set(record.device_id, { ...record });
    return { ...record };
  }

  async updateDevice(
    deviceId: string,
    patch: Partial<DeviceRecord>,
  ): Promise<DeviceRecord | null> {
    const existing = this.devices.get(deviceId);
    if (!existing) return null;
    const updated = { ...existing, ...patch };
    this.devices.set(deviceId, updated);
    return { ...updated };
  }

  async deleteDevice(deviceId: string): Promise<boolean> {
    return this.devices.delete(deviceId);
  }

  async listDevices(): Promise<DeviceRecord[]> {
    return Array.from(this.devices.values()).map((d) => ({ ...d }));
  }
}

describe('Device Registration, Licensing & Admin API', () => {
  let failOpenServer: http.Server;
  let failOpenUrl = '';

  let managedStore: InMemoryDeviceStore;
  let managedServer: http.Server;
  let managedUrl = '';
  const ADMIN_SECRET = 'super-secret-admin-pass-2026';

  beforeAll(async () => {
    failOpenServer = await new Promise<http.Server>((resolve) => {
      const s = createProxyApp({ deviceStore: null, adminPassword: '' }).listen(
        0,
        '127.0.0.1',
        () => resolve(s),
      );
    });
    failOpenUrl = `http://127.0.0.1:${(failOpenServer.address() as AddressInfo).port}`;

    managedStore = new InMemoryDeviceStore();
    managedServer = await new Promise<http.Server>((resolve) => {
      const s = createProxyApp({
        deviceStore: managedStore,
        adminPassword: ADMIN_SECRET,
      }).listen(0, '127.0.0.1', () => resolve(s));
    });
    managedUrl = `http://127.0.0.1:${(managedServer.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await Promise.all([
      new Promise<void>((r) => failOpenServer?.close(() => r())),
      new Promise<void>((r) => managedServer?.close(() => r())),
    ]);
  });

  it('gracefully fails open on /api/device/heartbeat when Supabase env is missing', async () => {
    const res = await fetch(`${failOpenUrl}/api/device/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        device_id: 'CNV-AB23-CD45',
        platform: 'LG webOS',
        app_version: '1.0.0',
      }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { allowed: boolean; status: string };
    expect(data.allowed).toBe(true);
    expect(data.status).toBe('active');
  });

  it('handles open, trial, locked onboarding modes and preserves privacy & playlist_label', async () => {
    // 1. Open mode + privacy check (extra credential fields ignored, URL-like label stripped)
    const openRes = await fetch(`${managedUrl}/api/device/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        device_id: 'CNV-2233-4455',
        platform: 'LG webOS',
        app_version: '1.0.0',
        playlist_label: '  صالة المنزل   4K  ',
        serverUrl: 'http://secret-iptv.example.com:8080',
        username: 'secret_user',
        password: 'secret_password',
      }),
    });
    expect(openRes.status).toBe(200);
    const openData = (await openRes.json()) as { allowed: boolean; status: string; expires_at: string | null };
    expect(openData.allowed).toBe(true);
    expect(openData.status).toBe('active');
    expect(openData.expires_at).toBeNull();

    const storedOpen = managedStore.devices.get('CNV-2233-4455') as unknown as Record<string, unknown>;
    expect(storedOpen.playlist_label).toBe('صالة المنزل 4K');
    expect(storedOpen.serverUrl).toBeUndefined();
    expect(storedOpen.username).toBeUndefined();
    expect(storedOpen.password).toBeUndefined();

    // Subsequent empty playlist_label preserves existing label; URL label is ignored
    await fetch(`${managedUrl}/api/device/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        device_id: 'CNV-2233-4455',
        platform: 'LG webOS',
        app_version: '1.0.0',
        playlist_label: 'http://provider.tv:8080/get.php',
      }),
    });
    expect(managedStore.devices.get('CNV-2233-4455')?.playlist_label).toBe('صالة المنزل 4K');

    // 2. Trial mode -> active with expires_at ~ now + trial_days
    managedStore.settings.default_mode = 'trial';
    managedStore.settings.trial_days = 7;
    const trialRes = await fetch(`${managedUrl}/api/device/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        device_id: 'CNV-6677-8899',
        platform: 'Android',
        app_version: '1.0.0',
        playlist_label: 'A'.repeat(90),
      }),
    });
    const trialData = (await trialRes.json()) as { allowed: boolean; status: string; expires_at: string };
    expect(trialData.allowed).toBe(true);
    expect(trialData.status).toBe('active');
    expect(trialData.expires_at).toBeTruthy();
    expect(managedStore.devices.get('CNV-6677-8899')?.playlist_label?.length).toBe(60);

    // 3. Locked mode -> pending & allowed: false
    managedStore.settings.default_mode = 'locked';
    const lockedRes = await fetch(`${managedUrl}/api/device/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        device_id: 'CNV-99AA-BBCC',
        platform: 'Web',
        app_version: '1.0.0',
      }),
    });
    const lockedData = (await lockedRes.json()) as {
      allowed: boolean;
      status: string;
      support_contact: string;
    };
    expect(lockedData.allowed).toBe(false);
    expect(lockedData.status).toBe('pending');
    expect(lockedData.support_contact).toBe('WhatsApp: +201000000000');
  });

  it('authenticates admin via HMAC token and performs overview, patch, settings & delete', async () => {
    const badLogin = await fetch(`${managedUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong-password' }),
    });
    expect(badLogin.status).toBe(401);

    const loginRes = await fetch(`${managedUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: ADMIN_SECRET }),
    });
    expect(loginRes.status).toBe(200);
    const { token } = (await loginRes.json()) as { token: string };
    expect(token).toContain('.');

    // Overview before changes
    const overviewRes = await fetch(`${managedUrl}/api/admin/overview`, {
      headers: { 'x-admin-token': token },
    });
    expect(overviewRes.status).toBe(200);
    const overview = (await overviewRes.json()) as {
      stats: { total: number; online_now: number; active: number; blocked_or_expired: number };
      devices: DeviceRecord[];
    };
    expect(overview.stats.total).toBe(3);
    expect(overview.stats.online_now).toBe(3);
    expect(overview.stats.active).toBe(2);

    // Activate pending device & add admin note
    const patchRes = await fetch(`${managedUrl}/api/admin/devices/CNV-99AA-BBCC`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': token },
      body: JSON.stringify({ status: 'active', expires_at: null, admin_note: 'VIP Customer' }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { device: DeviceRecord };
    expect(patched.device.status).toBe('active');
    expect(patched.device.admin_note).toBe('VIP Customer');

    // Heartbeat confirms newly activated device is now allowed
    const hbAfterActivate = await fetch(`${managedUrl}/api/device/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_id: 'CNV-99AA-BBCC', platform: 'Web', app_version: '1.0.0' }),
    });
    const hbData = (await hbAfterActivate.json()) as { allowed: boolean };
    expect(hbData.allowed).toBe(true);

    // Block device -> heartbeat returns allowed: false
    await fetch(`${managedUrl}/api/admin/devices/CNV-99AA-BBCC`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': token },
      body: JSON.stringify({ status: 'blocked' }),
    });
    const hbBlocked = await fetch(`${managedUrl}/api/device/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_id: 'CNV-99AA-BBCC', platform: 'Web', app_version: '1.0.0' }),
    });
    expect(((await hbBlocked.json()) as { allowed: boolean }).allowed).toBe(false);

    // Update global settings
    const settingsRes = await fetch(`${managedUrl}/api/admin/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': token },
      body: JSON.stringify({
        default_mode: 'open',
        trial_days: 14,
        support_contact: '@cineva_support',
      }),
    });
    expect(settingsRes.status).toBe(200);
    expect(managedStore.settings.trial_days).toBe(14);
    expect(managedStore.settings.support_contact).toBe('@cineva_support');

    // Delete device
    const delRes = await fetch(`${managedUrl}/api/admin/devices/CNV-99AA-BBCC`, {
      method: 'DELETE',
      headers: { 'x-admin-token': token },
    });
    expect(delRes.status).toBe(200);
    expect(managedStore.devices.has('CNV-99AA-BBCC')).toBe(false);
  });

  it('sends sb_secret_ key in apikey header via SupabaseDeviceStore', async () => {
    let seenApiKey: string | undefined;
    const mockPostgrest = http.createServer((req, res) => {
      const hdr = req.headers['apikey'];
      seenApiKey = Array.isArray(hdr) ? hdr[0] : hdr;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 1, default_mode: 'open', trial_days: 7, support_contact: '' }));
    });
    await new Promise<void>((resolve) => mockPostgrest.listen(0, '127.0.0.1', resolve));
    const port = (mockPostgrest.address() as AddressInfo).port;

    try {
      const store = new SupabaseDeviceStore(
        `http://127.0.0.1:${port}`,
        'sb_secret_test_key_value_123',
      );
      const settings = await store.getSettings();
      expect(settings.default_mode).toBe('open');
      expect(seenApiKey).toBe('sb_secret_test_key_value_123');
    } finally {
      await new Promise<void>((r) => mockPostgrest.close(() => r()));
    }
  });
});
