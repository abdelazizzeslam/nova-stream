/**
 * Normalizes Arabic and Latin text for forgiving instant search:
 * - Unifies Alef variants (أ / إ / آ / ٱ -> ا)
 * - Unifies Ta-Marbuta & Ha (ة -> ه)
 * - Unifies Alef Maksura & Ya (ى -> ي)
 * - Strips Arabic diacritics (tashkeel) and tatweel
 * - Collapses whitespace and lowercases Latin characters
 */
export function normalizeArabic(input: string | undefined | null): string {
  if (!input) return '';
  return input
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function fuzzyMatch(query: string, target: string | undefined | null): boolean {
  const cleanQuery = normalizeArabic(query);
  if (!cleanQuery) return true;
  const cleanTarget = normalizeArabic(target);
  if (!cleanTarget) return false;
  if (cleanTarget.includes(cleanQuery)) return true;

  const tokens = cleanQuery.split(' ').filter(Boolean);
  return tokens.every((tok) => cleanTarget.includes(tok));
}
