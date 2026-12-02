import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Lang, MediaItem, Script, Settings, Stroke, Version } from './types';
import { uid } from './types';
import { DEFAULT_CALIBRATION } from './screenplay';
import { setUserDictionary } from './translit';

export interface UserWordEntry {
  id: string; // `${lang}:${word.toLowerCase()}`
  lang: Lang;
  word: string; // lowercase
  native: string;
}

interface CineDB extends DBSchema {
  scripts: { key: string; value: Script };
  versions: { key: string; value: Version; indexes: { byScript: string } };
  media: { key: string; value: MediaItem; indexes: { byScript: string } };
  userWords: { key: string; value: UserWordEntry; indexes: { byLang: string } };
  kv: { key: string; value: unknown };
}

type StoreName = 'scripts' | 'versions' | 'media' | 'kv' | 'userWords';

/** The subset of IndexedDB the app uses — lets us fall back to memory where storage is blocked. */
interface Store {
  get(store: StoreName, key: string): Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  getAll(store: StoreName): Promise<any[]>; // eslint-disable-line @typescript-eslint/no-explicit-any
  put(store: StoreName, value: unknown, key?: string): Promise<unknown>;
  delete(store: StoreName, key: string): Promise<void>;
  getAllFromIndex(store: 'versions' | 'media' | 'userWords', index: 'byScript' | 'byLang', value: string): Promise<any[]>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

function memoryStore(): Store {
  const m: Record<StoreName, Map<string, unknown>> = {
    scripts: new Map(),
    versions: new Map(),
    media: new Map(),
    kv: new Map(),
    userWords: new Map(),
  };
  return {
    async get(s, k) { return m[s].get(k); },
    async getAll(s) { return [...m[s].values()]; },
    async put(s, v, k) { m[s].set(k ?? (v as { id: string }).id, v); return k; },
    async delete(s, k) { m[s].delete(k); },
    async getAllFromIndex(s, _i, val) {
      if (s === 'userWords') return [...m.userWords.values()].filter((v) => (v as UserWordEntry).lang === val);
      return [...m[s].values()].filter((v) => (v as { scriptId: string }).scriptId === val);
    },
  };
}

let dbp: Promise<Store> | null = null;
/** false when the browser refused IndexedDB (private mode, sandboxed preview) and we're in memory */
export let persistent = true;

export function db(): Promise<Store> {
  if (!dbp) {
    const real = openDB<CineDB>('cine-ezhuthu', 2, {
      upgrade(d, oldVersion) {
        if (oldVersion < 1) {
          d.createObjectStore('scripts', { keyPath: 'id' });
          d.createObjectStore('versions', { keyPath: 'id' }).createIndex('byScript', 'scriptId');
          d.createObjectStore('media', { keyPath: 'id' }).createIndex('byScript', 'scriptId');
          d.createObjectStore('kv');
        }
        if (oldVersion < 2) {
          if (!d.objectStoreNames.contains('userWords')) {
            d.createObjectStore('userWords', { keyPath: 'id' }).createIndex('byLang', 'lang');
          }
        }
      },
    }) as Promise<IDBPDatabase<CineDB>> as unknown as Promise<Store>;
    const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('IndexedDB timeout')), 4000));
    dbp = (async () => {
      try {
        if (typeof indexedDB === 'undefined') throw new Error('no IndexedDB');
        return await Promise.race([real, timeout]);
      } catch {
        persistent = false;
        return memoryStore();
      }
    })();
  }
  return dbp;
}

// ---------- scripts ----------

export async function listScripts(): Promise<Script[]> {
  const all = await (await db()).getAll('scripts');
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export const getScript = async (id: string) => (await db()).get('scripts', id);

export async function saveScript(s: Script) {
  await (await db()).put('scripts', s);
}

export async function deleteScript(id: string) {
  const d = await db();
  await d.delete('scripts', id);
  for (const v of await d.getAllFromIndex('versions', 'byScript', id)) await d.delete('versions', v.id);
  for (const m of await d.getAllFromIndex('media', 'byScript', id)) await d.delete('media', m.id);
}

// ---------- versions ----------

export async function listVersions(scriptId: string): Promise<Version[]> {
  const v = await (await db()).getAllFromIndex('versions', 'byScript', scriptId);
  return v.sort((a, b) => b.createdAt - a.createdAt);
}

const MAX_AUTO_VERSIONS = 30;

export async function saveVersion(script: Script, label: string, auto = false): Promise<Version> {
  const v: Version = { id: uid(), scriptId: script.id, label, createdAt: Date.now(), auto, snapshot: structuredClone(script) };
  const d = await db();
  await d.put('versions', v);
  if (auto) {
    const autos = (await listVersions(script.id)).filter((x) => x.auto);
    for (const old of autos.slice(MAX_AUTO_VERSIONS)) await d.delete('versions', old.id);
  }
  return v;
}

export async function deleteVersion(id: string) {
  await (await db()).delete('versions', id);
}

// ---------- media ----------

export async function putMedia(m: MediaItem) {
  await (await db()).put('media', m);
}
export const getMedia = async (id: string) => (await db()).get('media', id);
export async function deleteMedia(id: string) {
  await (await db()).delete('media', id);
}
export async function listMedia(scriptId: string) {
  return (await db()).getAllFromIndex('media', 'byScript', scriptId);
}

// ---------- settings ----------

export const DEFAULT_SETTINGS: Settings = {
  onlineRecognition: 'ask',
  transliterate: true,
  onlineSuggestions: true,
  autoCommitMs: 900,
  penOnly: false,
  calibration: DEFAULT_CALIBRATION,
  seenWelcome: false,
  handPreference: 'right',
  padHeight: 180,
  darkMode: true,
};

export async function loadSettings(): Promise<Settings> {
  const s = (await (await db()).get('kv', 'settings')) as Partial<Settings> | undefined;
  let savedDark = s?.darkMode;
  if (savedDark === undefined && typeof localStorage !== 'undefined') {
    const ls = localStorage.getItem('cine_dark_mode');
    if (ls !== null) savedDark = ls === 'true';
  }
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    darkMode: savedDark ?? DEFAULT_SETTINGS.darkMode,
    calibration: { ...DEFAULT_SETTINGS.calibration, ...s?.calibration },
  };
}

export async function saveSettings(s: Settings) {
  if (typeof localStorage !== 'undefined' && s.darkMode !== undefined) {
    try {
      localStorage.setItem('cine_dark_mode', String(s.darkMode));
    } catch {}
  }
  await (await db()).put('kv', s, 'settings');
}

// ---------- storage usage ----------

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  if (!navigator.storage?.estimate) return null;
  const e = await navigator.storage.estimate();
  return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
}

export async function requestPersistence() {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

// ---------- personal dictionary ----------

export const userWordsCache = new Map<Lang, Map<string, string>>();

/** Load all user dictionary entries from IndexedDB into memory and register them with translit. */
export async function initUserWords(): Promise<void> {
  try {
    const d = await db();
    const all = (await d.getAll('userWords')) as UserWordEntry[];
    userWordsCache.clear();
    for (const entry of all) {
      let map = userWordsCache.get(entry.lang);
      if (!map) {
        map = new Map();
        userWordsCache.set(entry.lang, map);
      }
      map.set(entry.word.toLowerCase(), entry.native);
    }
    for (const [lang, map] of userWordsCache.entries()) {
      setUserDictionary(lang, map);
    }
  } catch {
    // storage unavailable or blocked
  }
}

/** Get a personal dictionary entry for a language. */
export async function getUserWord(lang: Lang, word: string): Promise<string | undefined> {
  const lower = word.toLowerCase();
  const cached = userWordsCache.get(lang)?.get(lower);
  if (cached !== undefined) return cached;
  const d = await db();
  const entry = (await d.get('userWords', `${lang}:${lower}`)) as UserWordEntry | undefined;
  if (entry) {
    let map = userWordsCache.get(lang);
    if (!map) {
      map = new Map();
      userWordsCache.set(lang, map);
    }
    map.set(lower, entry.native);
    setUserDictionary(lang, map);
    return entry.native;
  }
  return undefined;
}

/** Set or update a personal dictionary entry in IndexedDB and memory. */
export async function setUserWord(lang: Lang, word: string, native: string): Promise<void> {
  const lower = word.toLowerCase();
  const entry: UserWordEntry = {
    id: `${lang}:${lower}`,
    lang,
    word: lower,
    native,
  };
  const d = await db();
  await d.put('userWords', entry);
  let map = userWordsCache.get(lang);
  if (!map) {
    map = new Map();
    userWordsCache.set(lang, map);
  }
  map.set(lower, native);
  setUserDictionary(lang, map);
}

/** Delete a personal dictionary entry from IndexedDB and memory. */
export async function deleteUserWord(lang: Lang, word: string): Promise<void> {
  const lower = word.toLowerCase();
  const d = await db();
  await d.delete('userWords', `${lang}:${lower}`);
  const map = userWordsCache.get(lang);
  if (map) {
    map.delete(lower);
    setUserDictionary(lang, map);
  }
}

/** List all personal dictionary entries for a language. */
export async function listUserWords(lang: Lang): Promise<{ word: string; native: string }[]> {
  const d = await db();
  const all = (await d.getAllFromIndex('userWords', 'byLang', lang)) as UserWordEntry[];
  return all.map((e) => ({ word: e.word, native: e.native })).sort((a, b) => a.word.localeCompare(b.word));
}

// ---------- pending / unconverted handwriting ink ----------

export async function savePendingInk(key: string, strokes: Stroke[]): Promise<void> {
  try {
    const d = await db();
    if (!strokes.length) {
      await d.delete('kv', key);
    } else {
      await d.put('kv', strokes, key);
    }
  } catch {}
}

export async function loadPendingInk(key: string): Promise<Stroke[]> {
  try {
    const d = await db();
    const res = await d.get('kv', key);
    return Array.isArray(res) ? (res as Stroke[]) : [];
  } catch {
    return [];
  }
}

export async function clearPendingInk(key: string): Promise<void> {
  try {
    const d = await db();
    await d.delete('kv', key);
  } catch {}
}
