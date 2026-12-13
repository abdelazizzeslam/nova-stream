import os from 'node:os';

/**
 * Discovers private LAN IPv4 addresses so Smart TVs can display a QR code
 * reachable from a phone on the same Wi-Fi network.
 */
export function getLanIpv4Addresses(): string[] {
  const interfaces = os.networkInterfaces();
  const candidates: string[] = [];

  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        candidates.push(info.address);
      }
    }
  }

  const scoreIp = (ip: string): number => {
    if (ip.startsWith('192.168.')) return 0;
    if (ip.startsWith('10.')) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
    return 3;
  };

  return [...new Set(candidates)].sort((a, b) => scoreIp(a) - scoreIp(b));
}
