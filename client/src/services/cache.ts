import { del, get, keys, set } from 'idb-keyval';
import type {
  LiveCategory,
  LiveStream,
  SeriesCategory,
  SeriesItem,
  VodCategory,
  VodStream,
} from '../types/iptv';

export interface CatalogCacheEntry {
  profileId: string;
  syncedAt: number;
  liveCategories: LiveCategory[];
  liveStreams: LiveStream[];
  vodCategories: VodCategory[];
  vodStreams: VodStream[];
  seriesCategories: SeriesCategory[];
  series: SeriesItem[];
}

const cacheKey = (profileId: string) => `nova_catalog_v1_${profileId}`;

export async function saveCatalogCache(entry: CatalogCacheEntry): Promise<void> {
  try {
    await set(cacheKey(entry.profileId), entry);
  } catch {
    // Ignore IndexedDB quota/private mode errors gracefully
  }
}

export async function loadCatalogCache(profileId: string): Promise<CatalogCacheEntry | null> {
  try {
    const data = await get<CatalogCacheEntry>(cacheKey(profileId));
    return data ?? null;
  } catch {
    return null;
  }
}

export async function clearProfileCache(profileId: string): Promise<void> {
  try {
    await del(cacheKey(profileId));
  } catch {
    // ignore
  }
}

export async function clearAllCatalogCache(): Promise<void> {
  try {
    const allKeys = await keys();
    await Promise.all(
      allKeys
        .filter((k) => typeof k === 'string' && k.startsWith('nova_catalog_v1_'))
        .map((k) => del(k)),
    );
  } catch {
    // ignore
  }
}
