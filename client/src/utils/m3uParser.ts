import type { LiveCategory, LiveStream } from '../types/iptv';

/**
 * Parses standard #EXTM3U / #EXTINF playlists into LiveCategory[] and LiveStream[].
 */
export function parseM3uPlaylist(content: string): {
  categories: LiveCategory[];
  streams: LiveStream[];
} {
  const lines = content.split(/\r?\n/);
  const categoryMap = new Map<string, LiveCategory>();
  const streams: LiveStream[] = [];

  let currentMeta: {
    name: string;
    logo?: string;
    group: string;
    epgId?: string;
  } | null = null;

  const ensureCategory = (groupName: string): string => {
    const clean = groupName.trim() || 'General';
    const existing = categoryMap.get(clean);
    if (existing) return existing.category_id;
    const id = `m3u-cat-${categoryMap.size + 1}`;
    categoryMap.set(clean, { category_id: id, category_name: clean, parent_id: 0 });
    return id;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      const logoMatch = /tvg-logo="([^"]*)"/i.exec(line);
      const groupMatch = /group-title="([^"]*)"/i.exec(line);
      const idMatch = /tvg-id="([^"]*)"/i.exec(line);
      const commaIdx = line.lastIndexOf(',');
      const name = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : `Channel ${streams.length + 1}`;

      currentMeta = {
        name: name || `Channel ${streams.length + 1}`,
        logo: logoMatch?.[1] || undefined,
        group: groupMatch?.[1] || 'General',
        epgId: idMatch?.[1] || undefined,
      };
    } else if (!line.startsWith('#')) {
      const meta = currentMeta ?? {
        name: `Channel ${streams.length + 1}`,
        group: 'General',
      };
      const catId = ensureCategory(meta.group);
      const id = streams.length + 1;
      streams.push({
        num: id,
        name: meta.name,
        stream_type: 'live',
        stream_id: id,
        stream_icon: meta.logo,
        epg_channel_id: meta.epgId,
        category_id: catId,
        direct_source: line,
      });
      currentMeta = null;
    }
  }

  return {
    categories: Array.from(categoryMap.values()),
    streams,
  };
}
