import type { Lang } from './types';

const cache = new Map<string, string[]>();
let serverUrlOverride: string | null | undefined = undefined;

/** Returns the configured xlit suggestion server URL, or empty string if disabled. */
export function getServerUrl(): string {
  if (serverUrlOverride !== undefined) {
    return serverUrlOverride ?? '';
  }
  const envUrl = (import.meta.env?.VITE_XLIT_URL as string | undefined)?.trim();
  return envUrl ? envUrl.replace(/\/+$/, '') : '';
}

/** Check if the online suggestion feature is configured via server URL. */
export function isXlitConfigured(): boolean {
  return Boolean(getServerUrl());
}

/** Override server URL (used for testing). Pass undefined to revert to Vite env var. */
export function setServerUrlForTest(url: string | null | undefined): void {
  serverUrlOverride = url;
}

/** Clear the in-memory spelling suggestions cache (used for testing). */
export function clearXlitCache(): void {
  cache.clear();
}

/**
 * Suggest spelling candidates from the online transliteration server.
 * Returns up to 5 native-script candidates (best first).
 * Returns [] if feature is disabled, offline, or invalid word.
 * Never throws errors.
 */
export async function suggestSpellings(word: string, lang: Lang): Promise<string[]> {
  const server = getServerUrl();
  if (!server) return [];

  // Offline check
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return [];
  }

  // ASCII letters only, max 40 chars
  if (!/^[a-zA-Z]{1,40}$/.test(word)) {
    return [];
  }

  // Only valid transliteration target languages
  const validLangs: Lang[] = ['ml', 'ta', 'te', 'kn', 'hi', 'or'];
  if (!validLangs.includes(lang)) {
    return [];
  }

  const lowerWord = word.toLowerCase();
  const cacheKey = `${lang}:${lowerWord}`;
  if (cache.has(cacheKey)) {
    return cache.get(cacheKey)!;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 2000);

  try {
    const url = `${server}/suggest?lang=${encodeURIComponent(lang)}&word=${encodeURIComponent(lowerWord)}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!res.ok) return [];

    const json = await res.json();
    if (!Array.isArray(json)) return [];

    const candidates = json
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, 5);

    cache.set(cacheKey, candidates);
    return candidates;
  } catch {
    clearTimeout(timeoutId);
    if (typeof window !== 'undefined' && server.includes('localhost')) {
      fetch('/api/start-xlit-server', { method: 'POST' }).catch(() => {});
    }
    return [];
  }
}
