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

export interface CategoriesOnlyCacheEntry {
  profileId: string;
  syncedAt: number;
  liveCategories: LiveCategory[];
  vodCategories: VodCategory[];
  seriesCategories: SeriesCategory[];
}

const cacheKey = (profileId: string) => `nova_catalog_v1_${profileId}`;
const categoriesCacheKey = (profileId: string) => `nova_cats_v1_${profileId}`;
const memoryCache = new Map<string, CatalogCacheEntry>();
const categoriesMemoryCache = new Map<string, CategoriesOnlyCacheEntry>();

export const CATALOG_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export function shouldAutoSyncCatalog(
  lastSyncedAt: number | null | undefined,
  hasCache: boolean,
  now = Date.now(),
): boolean {
  if (!hasCache || !lastSyncedAt || lastSyncedAt <= 0) return true;
  return now - lastSyncedAt >= CATALOG_CACHE_TTL_MS;
}

function hasIndexedDb(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

export async function saveCatalogCache(entry: CatalogCacheEntry): Promise<void> {
  const key = cacheKey(entry.profileId);
  memoryCache.set(key, entry);
  if (hasIndexedDb()) {
    try {
      await set(key, entry);
      return;
    } catch {
      // Fall back to small localStorage / memory cache
    }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const serialized = JSON.stringify(entry);
      if (serialized.length < 1_500_000) {
        localStorage.setItem(key, serialized);
      }
    }
  } catch {
    // Ignore storage quota/restricted mode errors gracefully
  }
}

export async function loadCatalogCache(profileId: string): Promise<CatalogCacheEntry | null> {
  const key = cacheKey(profileId);
  if (hasIndexedDb()) {
    try {
      const data = await get<CatalogCacheEntry>(key);
      if (data) {
        memoryCache.set(key, data);
        return data;
      }
    } catch {
      // Fall back to localStorage / memory
    }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as CatalogCacheEntry;
        memoryCache.set(key, parsed);
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return memoryCache.get(key) ?? null;
}

export function saveCategoriesCache(entry: CategoriesOnlyCacheEntry): void {
  const key = categoriesCacheKey(entry.profileId);
  categoriesMemoryCache.set(key, entry);
  try {
    if (typeof localStorage !== 'undefined') {
      const serialized = JSON.stringify(entry);
      if (serialized.length < 500_000) {
        localStorage.setItem(key, serialized);
      }
    }
  } catch {
    // Ignore storage quota/restricted mode errors gracefully
  }
}

export function loadCategoriesCache(profileId: string): CategoriesOnlyCacheEntry | null {
  const key = categoriesCacheKey(profileId);
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as CategoriesOnlyCacheEntry;
        categoriesMemoryCache.set(key, parsed);
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return categoriesMemoryCache.get(key) ?? null;
}

export async function clearProfileCache(profileId: string): Promise<void> {
  const key = cacheKey(profileId);
  const catsKey = categoriesCacheKey(profileId);
  memoryCache.delete(key);
  categoriesMemoryCache.delete(catsKey);
  if (hasIndexedDb()) {
    try {
      await del(key);
    } catch {
      // ignore
    }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
      localStorage.removeItem(catsKey);
    }
  } catch {
    // ignore
  }
}

export async function clearAllCatalogCache(): Promise<void> {
  memoryCache.clear();
  categoriesMemoryCache.clear();
  if (hasIndexedDb()) {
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
  try {
    if (typeof localStorage !== 'undefined') {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('nova_catalog_v1_') || k.startsWith('nova_cats_v1_'))) {
          localStorage.removeItem(k);
        }
      }
    }
  } catch {
    // ignore
  }
}
