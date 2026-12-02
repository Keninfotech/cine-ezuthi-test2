/**
 * Centralized on-device ML Kit Digital Ink language model manager.
 *
 * Handles availability checks, single/batch downloads, deletion, duplicate-download
 * prevention, concurrent-operation sequencing, native storage checks, and reactive UI subscriptions.
 */
import type { Lang } from './types';
import { LANG_LABEL, LANG_NATIVE } from './types';
import { MLKitDigitalInk, MLKIT_TAG } from '../native/mlkitInk';
import { isNativeApp } from './platform';

export type ModelStatus = 'checking' | 'missing' | 'downloading' | 'ready' | 'error' | 'offline_required';

export interface LanguageModelInfo {
  lang: Lang;
  tag: string;
  englishName: string;
  nativeName: string;
  estimatedSizeMb: number;
  status: ModelStatus;
  error?: string;
}

export const ALL_SUPPORTED_LANGS: Lang[] = ['ml', 'ta', 'te', 'kn', 'hi', 'or', 'en'];

/** Approximate ML Kit Digital Ink v2 model sizes (compressed download + unpacked footprint). */
export const ESTIMATED_MODEL_SIZE_MB: Record<Lang, number> = {
  ml: 21,
  ta: 20,
  te: 20,
  kn: 20,
  hi: 22,
  or: 19,
  en: 20,
};

const PREF_LANGS_KEY = 'cine_preferred_langs';

type Listener = (states: Record<Lang, LanguageModelInfo>) => void;

const listeners = new Set<Listener>();
const inFlightDownloads = new Map<Lang, Promise<boolean>>();
const opSeq: Record<Lang, number> = { ml: 0, ta: 0, te: 0, kn: 0, hi: 0, or: 0, en: 0 };

const initialStates = (): Record<Lang, LanguageModelInfo> =>
  Object.fromEntries(
    ALL_SUPPORTED_LANGS.map((lang) => [
      lang,
      {
        lang,
        tag: MLKIT_TAG[lang],
        englishName: LANG_LABEL[lang],
        nativeName: LANG_NATIVE[lang],
        estimatedSizeMb: ESTIMATED_MODEL_SIZE_MB[lang],
        status: 'checking' as ModelStatus,
      },
    ]),
  ) as Record<Lang, LanguageModelInfo>;

let modelStates: Record<Lang, LanguageModelInfo> = initialStates();

function notify() {
  const snapshot = { ...modelStates };
  for (const fn of listeners) fn(snapshot);
}

function updateState(lang: Lang, patch: Partial<LanguageModelInfo>) {
  modelStates = {
    ...modelStates,
    [lang]: { ...modelStates[lang], ...patch },
  };
  notify();
}

export function subscribeModelStates(fn: Listener): () => void {
  listeners.add(fn);
  fn({ ...modelStates });
  return () => listeners.delete(fn);
}

export function getModelStates(): Record<Lang, LanguageModelInfo> {
  return { ...modelStates };
}

export function getPreferredLanguages(): Lang[] {
  try {
    if (typeof localStorage === 'undefined') return ['ml', 'en'];
    const raw = localStorage.getItem(PREF_LANGS_KEY);
    if (!raw) return ['ml', 'en'];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const valid = parsed.filter((l): l is Lang => ALL_SUPPORTED_LANGS.includes(l));
      return valid.length ? valid : ['ml', 'en'];
    }
  } catch {}
  return ['ml', 'en'];
}

export function setPreferredLanguages(langs: Lang[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const unique = [...new Set(langs)].filter((l) => ALL_SUPPORTED_LANGS.includes(l));
    localStorage.setItem(PREF_LANGS_KEY, JSON.stringify(unique));
  } catch {}
}

/** Check whether a language model is currently downloaded on the device. */
export async function checkModel(lang: Lang): Promise<boolean> {
  // Never overwrite an active download with a stale check
  if (inFlightDownloads.has(lang)) return false;

  const seq = ++opSeq[lang];
  if (!isNativeApp()) {
    updateState(lang, { status: 'missing', error: undefined });
    return false;
  }
  updateState(lang, { status: 'checking', error: undefined });
  try {
    const { downloaded } = await MLKitDigitalInk.isModelDownloaded({ lang: MLKIT_TAG[lang] });
    if (opSeq[lang] !== seq || inFlightDownloads.has(lang)) return downloaded;
    updateState(lang, { status: downloaded ? 'ready' : 'missing', error: undefined });
    return downloaded;
  } catch (e) {
    if (opSeq[lang] !== seq || inFlightDownloads.has(lang)) return false;
    const msg = e instanceof Error ? e.message : 'Unable to check model status';
    updateState(lang, { status: 'error', error: msg });
    return false;
  }
}

/** Refresh model availability for all supported languages (e.g. on app start). */
export async function checkAllModels(): Promise<Record<Lang, LanguageModelInfo>> {
  await Promise.allSettled(ALL_SUPPORTED_LANGS.map((l) => checkModel(l)));
  return getModelStates();
}

/** Check if native device storage has enough space for the model (+ 15 MB safety margin). */
async function hasEnoughStorage(neededMb: number): Promise<boolean> {
  try {
    if (isNativeApp() && typeof MLKitDigitalInk.getAvailableStorageMb === 'function') {
      const res = await MLKitDigitalInk.getAvailableStorageMb();
      if (res && typeof res.availableMb === 'number') {
        return res.availableMb >= neededMb + 15;
      }
    }
  } catch {}
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (est.quota && est.usage !== undefined) {
        const freeMb = (est.quota - est.usage) / (1024 * 1024);
        if (freeMb < neededMb + 15) return false;
      }
    }
  } catch {}
  return true;
}

/**
 * Download a single language model on-device via official ML Kit RemoteModelManager.
 * Always cleans up inFlightDownloads in finally (even on early returns).
 */
export async function downloadModel(lang: Lang): Promise<boolean> {
  const existing = inFlightDownloads.get(lang);
  if (existing) return existing;

  const seq = ++opSeq[lang];

  if (!isNativeApp()) {
    updateState(lang, {
      status: 'error',
      error: 'Offline ML Kit models are only available in the installed iPad or Android tablet app.',
    });
    return false;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    updateState(lang, {
      status: 'offline_required',
      error: 'Internet connection required for initial model download.',
    });
    return false;
  }

  const task = (async () => {
    await Promise.resolve();
    try {
      const spaceOk = await hasEnoughStorage(ESTIMATED_MODEL_SIZE_MB[lang]);
      if (!spaceOk) {
        updateState(lang, {
          status: 'error',
          error: `Insufficient device storage (~${ESTIMATED_MODEL_SIZE_MB[lang]} MB required).`,
        });
        return false;
      }

      if (opSeq[lang] !== seq) return false;
      updateState(lang, { status: 'downloading', error: undefined });

      const res = await MLKitDigitalInk.downloadModel({ lang: MLKIT_TAG[lang] });
      if (opSeq[lang] !== seq) return false;

      if (res.downloaded) {
        updateState(lang, { status: 'ready', error: undefined });
        return true;
      }
      updateState(lang, { status: 'error', error: 'Model download did not complete.' });
      return false;
    } catch (e) {
      if (opSeq[lang] !== seq) return false;
      const rawMsg = e instanceof Error ? e.message : String(e);
      const isStorage = /space|storage|disk|enospec|full/i.test(rawMsg);
      const isNetwork = /network|offline|timeout|connect|internet|resolve/i.test(rawMsg);
      updateState(lang, {
        status: isNetwork ? 'offline_required' : 'error',
        error: isStorage
          ? 'Insufficient device storage to save this language model.'
          : isNetwork
            ? 'Internet connection required to download this model.'
            : rawMsg || 'Download failed.',
      });
      return false;
    } finally {
      inFlightDownloads.delete(lang);
    }
  })();

  inFlightDownloads.set(lang, task);
  return task;
}

/** Download a specific list of languages sequentially without duplicate downloads. */
export async function downloadSelectedModels(langs: Lang[]): Promise<Record<Lang, boolean>> {
  const results: Partial<Record<Lang, boolean>> = {};
  for (const l of langs) {
    if (modelStates[l]?.status === 'ready') {
      results[l] = true;
      continue;
    }
    results[l] = await downloadModel(l);
  }
  return results as Record<Lang, boolean>;
}

/** Download all 7 supported languages (only when explicitly triggered by the user). */
export async function downloadAllModels(): Promise<Record<Lang, boolean>> {
  return downloadSelectedModels(ALL_SUPPORTED_LANGS);
}

/** Delete a downloaded language model from the device to free storage. */
export async function deleteModel(lang: Lang): Promise<boolean> {
  // Wait for any in-flight download to settle or invalidate its sequence
  const pending = inFlightDownloads.get(lang);
  ++opSeq[lang];
  if (pending) {
    await pending.catch(() => false);
  }
  if (!isNativeApp()) {
    updateState(lang, { status: 'missing', error: undefined });
    return true;
  }
  try {
    await MLKitDigitalInk.deleteModel({ lang: MLKIT_TAG[lang] });
    updateState(lang, { status: 'missing', error: undefined });
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Could not delete model';
    updateState(lang, { status: 'error', error: msg });
    return false;
  }
}

/** Total estimated storage in MB for all downloaded ("ready") models. */
export function totalDownloadedMb(): number {
  return ALL_SUPPORTED_LANGS.reduce(
    (sum, l) => sum + (modelStates[l]?.status === 'ready' ? modelStates[l].estimatedSizeMb : 0),
    0,
  );
}
