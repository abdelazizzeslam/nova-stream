/**
 * Utilities for sanitizing upstream IPTV URLs and rewriting HLS manifests
 * so every sub-playlist, media segment, and key URI routes through the proxy.
 */

export function sanitizeUpstreamUrl(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    throw new Error('Upstream URL is required');
  }
  const hasExplicitScheme =
    /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i.test(trimmed) ||
    /^(javascript|data|file|ftp|mailto):/i.test(trimmed);
  const withProtocol = hasExplicitScheme ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    throw new Error('Invalid upstream URL');
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
    throw new Error('Only http and https URLs are supported');
  }
  // Remove trailing slash on root paths unless query/path needs it
  return parsed.toString().replace(/\/+$/, '');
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
