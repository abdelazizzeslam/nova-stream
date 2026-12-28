import crypto from 'node:crypto';

export type PairingPayload =
  | {
      type: 'xtream';
      name?: string;
      serverUrl: string;
      username: string;
      password: string;
    }
  | {
      type: 'm3u';
      name?: string;
      m3uUrl: string;
    };

export interface PairingSession {
  code: string;
  status: 'pending' | 'completed';
  createdAt: number;
  expiresAt: number;
  payload?: PairingPayload;
}

const PAIRING_TTL_MS = 10 * 60 * 1000;
const sessions = new Map<string, PairingSession>();

const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [code, session] of sessions.entries()) {
    if (session.expiresAt <= now) {
      sessions.delete(code);
    }
  }
}, 60_000);
cleanupTimer.unref();

export function createPairingSession(): PairingSession {
  let code = '';
  for (let i = 0; i < 10; i++) {
    const candidate = String(crypto.randomInt(100000, 999999));
    if (!sessions.has(candidate)) {
      code = candidate;
      break;
    }
  }
  if (!code) {
    code = String(crypto.randomInt(100000, 999999));
  }
  const now = Date.now();
  const session: PairingSession = {
    code,
    status: 'pending',
    createdAt: now,
    expiresAt: now + PAIRING_TTL_MS,
  };
  sessions.set(code, session);
  return session;
}

export function getPairingStatus(code: string): {
  status: 'pending' | 'completed' | 'expired' | 'not_found';
  expiresAt?: number;
  payload?: PairingPayload;
} {
  const session = sessions.get(code);
  if (!session) {
    return { status: 'not_found' };
  }
  if (session.expiresAt <= Date.now()) {
    sessions.delete(code);
    return { status: 'expired' };
  }
  return {
    status: session.status,
    expiresAt: session.expiresAt,
    payload: session.payload,
  };
}

const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.replace(INVISIBLE_CHARS_RE, '').trim() : '';
}

function normalizeServerBase(raw: string): string | null {
  let cleaned = cleanText(raw)
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  for (let i = 0; i < 2; i++) {
    cleaned = cleaned
      .replace(/^(https?)\s*:\s*\/\s*\/?\s*/i, (_, p: string) => `${p.toLowerCase()}://`)
      .replace(/^(https?)\s*\/\s*\/\s*/i, (_, p: string) => `${p.toLowerCase()}://`)
      .replace(/^(?:https?:\/\/)+(?=(?:https?:\/\/))/i, '');
  }
  if (!cleaned) return null;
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
  const explicitPortMatch = /^https?:\/\/(?:\[[^\]]+\]|[^/:?#]+):(\d+)(?=[/?#]|$)/i.exec(withScheme);
  const explicitPort = explicitPortMatch ? explicitPortMatch[1] : '';
  try {
    const parsed = new URL(withScheme);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
      return null;
    }
    const cleanPath = parsed.pathname
      .replace(/\/(?:player_api|get|xmltv|panel_api)\.php$/i, '')
      .replace(/\/+$/, '');
    const hostWithPort =
      parsed.port || !explicitPort ? parsed.host : `${parsed.hostname}:${explicitPort}`;
    return `${parsed.protocol}//${hostWithPort}${cleanPath}`;
  } catch {
    return null;
  }
}

export function submitPairingSession(
  code: string,
  payload: PairingPayload,
): { ok: true } | { ok: false; reason: 'not_found' | 'expired' | 'invalid_payload' } {
  const cleanCode = cleanText(code);
  const session = sessions.get(cleanCode);
  if (!session) {
    return { ok: false, reason: 'not_found' };
  }
  if (session.expiresAt <= Date.now()) {
    sessions.delete(cleanCode);
    return { ok: false, reason: 'expired' };
  }
  if (!payload || typeof payload !== 'object') {
    return { ok: false, reason: 'invalid_payload' };
  }

  let normalizedPayload: PairingPayload;
  if (payload.type === 'xtream') {
    const serverUrl = normalizeServerBase(payload.serverUrl);
    const username = cleanText(payload.username);
    const password = cleanText(payload.password);
    const name = cleanText(payload.name);
    if (!serverUrl || !username || !password) {
      return { ok: false, reason: 'invalid_payload' };
    }
    normalizedPayload = {
      type: 'xtream',
      name: name || undefined,
      serverUrl,
      username,
      password,
    };
  } else if (payload.type === 'm3u') {
    const rawM3u = cleanText(payload.m3uUrl);
    const name = cleanText(payload.name);
    if (!rawM3u) {
      return { ok: false, reason: 'invalid_payload' };
    }
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i.test(rawM3u) ? rawM3u : `http://${rawM3u}`;
    try {
      const u = new URL(withScheme);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        return { ok: false, reason: 'invalid_payload' };
      }
      normalizedPayload = {
        type: 'm3u',
        name: name || undefined,
        m3uUrl: u.toString().replace(/\/+$/, ''),
      };
    } catch {
      return { ok: false, reason: 'invalid_payload' };
    }
  } else {
    return { ok: false, reason: 'invalid_payload' };
  }

  session.status = 'completed';
  session.payload = normalizedPayload;
  return { ok: true };
}

export function acknowledgePairingSession(code: string): boolean {
  return sessions.delete(code);
}
