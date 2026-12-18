/**
 * Small bounded LRU cache for per-category stream arrays on memory-constrained Smart TVs.
 * Keeps at most `maxEntries` (default 3) recently viewed categories in JS heap and evicts older ones.
 */
export class CategoryLruCache<T> {
  private readonly map = new Map<string, T>();
  private readonly maxEntries: number;

  constructor(maxEntries = 3) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  get size(): number {
    return this.map.size;
  }

  get(key: string): T | undefined {
    if (!this.map.has(key)) return undefined;
    const val = this.map.get(key)!;
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, val);
    return val;
  }

  set(key: string, value: T): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    }
    this.map.set(key, value);
    while (this.map.size > this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
      } else {
        break;
      }
    }
  }

  clearPrefix(prefix: string): void {
    for (const k of Array.from(this.map.keys())) {
      if (k.startsWith(prefix)) {
        this.map.delete(k);
      }
    }
  }

  clear(): void {
    this.map.clear();
  }
}

export const categoryItemLru = new CategoryLruCache<unknown[]>(3);
