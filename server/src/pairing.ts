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

export function submitPairingSession(
  code: string,
  payload: PairingPayload,
): { ok: true } | { ok: false; reason: 'not_found' | 'expired' | 'invalid_payload' } {
  const session = sessions.get(code);
  if (!session) {
    return { ok: false, reason: 'not_found' };
  }
  if (session.expiresAt <= Date.now()) {
    sessions.delete(code);
    return { ok: false, reason: 'expired' };
  }
  if (payload.type === 'xtream') {
    if (!payload.serverUrl?.trim() || !payload.username?.trim() || !payload.password?.trim()) {
      return { ok: false, reason: 'invalid_payload' };
    }
  } else if (payload.type === 'm3u') {
    if (!payload.m3uUrl?.trim()) {
      return { ok: false, reason: 'invalid_payload' };
    }
  } else {
    return { ok: false, reason: 'invalid_payload' };
  }

  session.status = 'completed';
  session.payload = payload;
  return { ok: true };
}

export function acknowledgePairingSession(code: string): boolean {
  return sessions.delete(code);
}
