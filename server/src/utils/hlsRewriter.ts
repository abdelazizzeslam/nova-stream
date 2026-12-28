/**
 * Utilities for sanitizing upstream IPTV URLs and rewriting HLS manifests
 * so every sub-playlist, media segment, and key URI routes through the proxy.
 */

const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const EXPLICIT_PORT_RE = /^https?:\/\/(?:\[[^\]]+\]|[^/:?#]+):(\d+)(?=[/?#]|$)/i;

export function sanitizeUpstreamUrl(raw: string): string {
  let trimmed = (raw ?? '')
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .trim();
  for (let i = 0; i < 2; i++) {
    trimmed = trimmed
      .replace(/^(https?)\s*:\s*\/\s*\/?\s*/i, (_, p: string) => `${p.toLowerCase()}://`)
      .replace(/^(https?)\s*\/\s*\/\s*/i, (_, p: string) => `${p.toLowerCase()}://`)
      .replace(/^(?:https?:\/\/)+(?=(?:https?:\/\/))/i, '');
  }
  if (!trimmed) {
    throw new Error('Upstream URL is required');
  }
  const hasExplicitScheme =
    /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i.test(trimmed) ||
    /^(javascript|data|file|ftp|mailto):/i.test(trimmed);
  let withProtocol: string;
  if (hasExplicitScheme) {
    withProtocol = trimmed;
  } else {
    const barePortMatch = /^(?:\[[^\]]+\]|[^/:?#]+):(\d+)(?=[/?#]|$)/.exec(trimmed);
    const defaultScheme = barePortMatch && barePortMatch[1] === '443' ? 'https://' : 'http://';
    withProtocol = `${defaultScheme}${trimmed}`;
  }
  const explicitPortMatch = EXPLICIT_PORT_RE.exec(withProtocol);
  const explicitPort = explicitPortMatch ? explicitPortMatch[1] : '';

  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    throw new Error('Invalid upstream URL');
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
    throw new Error('Only http and https URLs are supported');
  }
  const hostWithPort =
    parsed.port || !explicitPort ? parsed.host : `${parsed.hostname}:${explicitPort}`;
  const pathPart = parsed.pathname === '/' && !parsed.search && !parsed.hash ? '' : parsed.pathname;
  return `${parsed.protocol}//${hostWithPort}${pathPart}${parsed.search}${parsed.hash}`.replace(
    /\/+$/,
    '',
  );
}

const URI_ATTR_REGEX = /URI="([^"]+)"/g;

/**
 * Rewrites an HLS (.m3u8) manifest so relative and absolute segment/key/playlist URLs
 * resolve against `baseUrl` and route through `proxyPrefix`.
 */
export function rewriteHlsManifest(
  manifestText: string,
  baseUrl: string,
  proxyPrefix = '/api/stream?url=',
): string {
  const lines = manifestText.split(/\r?\n/);
  const wrapUrl = (rawTarget: string): string => {
    const resolved = new URL(rawTarget.trim(), baseUrl).toString();
    return `${proxyPrefix}${encodeURIComponent(resolved)}`;
  };

  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        if (trimmed.includes('URI="')) {
          return line.replace(URI_ATTR_REGEX, (_match, uriValue: string) => {
            try {
              return `URI="${wrapUrl(uriValue)}"`;
            } catch {
              return `URI="${uriValue}"`;
            }
          });
        }
        return line;
      }
      try {
        return wrapUrl(trimmed);
      } catch {
        return line;
      }
    })
    .join('\n');
}
