import type { Lang } from './types';

const cache = new Map<string, string[]>();
let serverUrlOverride: string | null | undefined = undefined;

/** Google Input Tools Transliteration language codes (ITC) */
export const GOOGLE_ITC_MAP: Record<Lang, string> = {
  ml: 'ml-t-i0-und',
  ta: 'ta-t-i0-und',
  te: 'te-t-i0-und',
  kn: 'kn-t-i0-und',
  hi: 'hi-t-i0-und',
  or: 'or-t-i0-und',
  en: 'en-t-i0-und',
};

/** Returns the configured custom xlit suggestion server URL, or empty string if disabled. */
export function getServerUrl(): string {
  if (serverUrlOverride !== undefined) {
    return serverUrlOverride ?? '';
  }
  const envUrl = (import.meta.env?.VITE_XLIT_URL as string | undefined)?.trim();
  if (envUrl && (envUrl.includes('localhost:8000') || envUrl.includes('127.0.0.1:8000'))) {
    return '';
  }
  return envUrl ? envUrl.replace(/\/+$/, '') : '';
}

/**
 * Check if the online suggestion feature is configured or available.
 * If serverUrlOverride was explicitly set to empty string (e.g. in test), returns false.
 * Otherwise returns true because the cloud transliteration model is built-in.
 */
export function isXlitConfigured(): boolean {
  if (serverUrlOverride === '') return false;
  return true;
}

/** Override server URL (used for testing). Pass undefined to revert to default cloud model behavior. */
export function setServerUrlForTest(url: string | null | undefined): void {
  serverUrlOverride = url;
}

/** Clear the in-memory spelling suggestions cache (used for testing). */
export function clearXlitCache(): void {
  cache.clear();
}

/**
 * Suggest spelling candidates from the transliteration model.
 * Calls Google's online transliteration model directly, or a custom server if configured.
 * Returns up to 5 native-script candidates (best first).
 * Returns [] if feature is disabled, offline, or invalid word.
 * Never throws errors.
 */
export async function suggestSpellings(word: string, lang: Lang): Promise<string[]> {
  // If explicitly disabled via test override
  if (serverUrlOverride === '') return [];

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

  const customServer = getServerUrl();

  try {
    let candidates: string[] = [];

    if (customServer) {
      // Custom server (e.g. for vitest test or self-hosted endpoint)
      const url = `${customServer}/suggest?lang=${encodeURIComponent(lang)}&word=${encodeURIComponent(lowerWord)}`;
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!res.ok) return [];
      const json = await res.json();
      if (!Array.isArray(json)) return [];
      candidates = json
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .slice(0, 5);
    } else {
      // Cloud transliteration model: Google Input Tools API
      const itc = GOOGLE_ITC_MAP[lang];
      if (!itc) return [];
      const url = `https://inputtools.google.com/request?text=${encodeURIComponent(lowerWord)}&itc=${itc}&num=5&cp=0&cs=1&ie=utf-8&oe=utf-8&app=demopage`;
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!res.ok) return [];
      const json = await res.json();
      if (
        Array.isArray(json) &&
        json[0] === 'SUCCESS' &&
        Array.isArray(json[1]) &&
        Array.isArray(json[1][0]) &&
        Array.isArray(json[1][0][1])
      ) {
        candidates = json[1][0][1]
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .slice(0, 5);
      }
    }

    cache.set(cacheKey, candidates);
    return candidates;
  } catch {
    clearTimeout(timeoutId);
    return [];
  }
}
