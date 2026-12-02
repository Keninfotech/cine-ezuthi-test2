/**
 * Handwriting recognition engines, tried in order:
 *
 *  1. Native ML Kit Digital Ink (installed iOS / Android tablet app):
 *     100% on-device offline recognition once the language model is downloaded.
 *  2. On-device Browser API: W3C Handwriting Recognition API (navigator.createHandwritingRecognizer),
 *     shipped in Chromium on ChromeOS/Android. Nothing leaves the device.
 *  3. Online fallback (explicit opt-in only): Google's handwriting service. Only ink coordinates
 *     are sent — never the script — and never used silently when offline recognition is preferred.
 */
import type { Lang, Stroke } from './types';
import { LANG_LABEL } from './types';
import { Capacitor } from '@capacitor/core';
import { isNativeApp } from './platform';
import { devlog } from './devlog';
import { MLKitDigitalInk, MLKIT_TAG, toInkStrokes } from '../native/mlkitInk';

export interface Recognition {
  candidates: string[];
  engine: string;
}

export interface Recognizer {
  name: string;
  onDevice: boolean;
  recognize(
    strokes: Stroke[],
    lang: Lang,
    area: { width: number; height: number },
    preContext?: string,
  ): Promise<Recognition>;
}

const BCP47: Record<Lang, string> = { ml: 'ml', ta: 'ta', te: 'te', kn: 'kn', hi: 'hi', or: 'or', en: 'en' };

export class RecognitionUnavailable extends Error {}

export class ModelNotDownloadedError extends RecognitionUnavailable {
  lang: Lang;
  constructor(lang: Lang, message?: string) {
    super(
      message ??
        `The offline ${LANG_LABEL[lang]} handwriting model is not downloaded on this device yet. Download it in Settings → Offline Language Packs.`,
    );
    this.lang = lang;
  }
}

// ---------- 1. W3C Handwriting Recognition API ----------

interface HWRecognizer {
  startDrawing(hints?: object): {
    addStroke(s: unknown): void;
    getPrediction(): Promise<{ text: string }[]>;
    clear(): void;
  };
  finish(): void;
}
type HWNavigator = Navigator & {
  createHandwritingRecognizer?: (c: { languages: string[] }) => Promise<HWRecognizer>;
  queryHandwritingRecognizer?: (c: { languages: string[] }) => Promise<unknown>;
};
declare const HandwritingStroke: { new (): { addPoint(p: { x: number; y: number; t: number }): void } };

export async function nativeSupport(lang: Lang): Promise<boolean> {
  const nav = navigator as HWNavigator;
  if (!nav.queryHandwritingRecognizer) return false;
  try {
    return !!(await nav.queryHandwritingRecognizer({ languages: [BCP47[lang]] }));
  } catch {
    return false;
  }
}

export const nativeRecognizer: Recognizer = {
  name: 'On-device (browser)',
  onDevice: true,
  async recognize(strokes, lang) {
    const nav = navigator as HWNavigator;
    const rec = await nav.createHandwritingRecognizer!({ languages: [BCP47[lang]] });
    const drawing = rec.startDrawing({ recognitionType: 'text', inputType: 'stylus', alternatives: 5 });
    for (const s of strokes) {
      const hs = new HandwritingStroke();
      const t0 = s.points[0]?.[2] ?? 0;
      for (const [x, y, t] of s.points) hs.addPoint({ x, y, t: t - t0 });
      drawing.addStroke(hs);
    }
    const preds = await drawing.getPrediction();
    rec.finish();
    return { candidates: preds.map((p) => p.text), engine: this.name };
  },
};

// ---------- 2. Google handwriting service (explicit opt-in only) ----------

const ENDPOINT = 'https://inputtools.google.com/request?ime=handwriting&app=mobilesearch&cs=1&oe=UTF-8';

export const onlineRecognizer: Recognizer = {
  name: 'Google handwriting (online)',
  onDevice: false,
  async recognize(strokes, lang, area) {
    const t0 = strokes[0]?.points[0]?.[2] ?? 0;
    const ink = strokes.map((s) => [
      s.points.map((p) => Math.round(p[0])),
      s.points.map((p) => Math.round(p[1])),
      s.points.map((p) => Math.round(p[2] - t0)),
    ]);
    const body = {
      options: 'enable_pre_space',
      requests: [{ writing_guide: { writing_area_width: Math.round(area.width), writing_area_height: Math.round(area.height) }, ink, language: BCP47[lang], max_num_results: 8, max_completions: 0 }],
    };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const xs = ink.flatMap((s) => s[0]), ys = ink.flatMap((s) => s[1]);
    devlog('recognize', {
      lang: BCP47[lang], area: body.requests[0].writing_guide, strokes: ink.length,
      points: ink.map((s) => s[0].length), bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      durationMs: Math.max(...ink.map((s) => s[2][s[2].length - 1] ?? 0)),
    });
    devlog('recognize-ink', { lang: BCP47[lang], area: body.requests[0].writing_guide, ink });
    try {
      const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
      if (!res.ok) throw new Error(`Recognition service returned ${res.status}`);
      const json = await res.json();
      if (json[0] !== 'SUCCESS') throw new Error('Recognition failed');
      const candidates = (json[1]?.[0]?.[1] ?? []) as string[];
      devlog('recognized', { candidates });
      return { candidates, engine: this.name };
    } catch (e) {
      devlog('recognize-error', { msg: (e as Error).message });
      throw e;
    } finally {
      clearTimeout(timer);
    }
  },
};

// ---------- 3. Native ML Kit Digital Ink (installed iOS / Android tablet app) ----------
/**
 * Google ML Kit Digital Ink through the app's own Capacitor plugin (src/native/mlkitInk.ts).
 * Fully on-device for Malayalam, Tamil, Telugu, Kannada, Hindi, Odia and English.
 * Never silently downloads models or falls back to cloud APIs without explicit user action.
 */
export const capacitorMlKitRecognizer: Recognizer = {
  name: 'ML Kit Digital Ink (on-device)',
  onDevice: true,
  async recognize(strokes, lang, area, preContext) {
    const tag = MLKIT_TAG[lang];
    const { downloaded } = await MLKitDigitalInk.isModelDownloaded({ lang: tag });
    if (!downloaded) {
      throw new ModelNotDownloadedError(lang);
    }
    const res = await MLKitDigitalInk.recognize({
      strokes: toInkStrokes(strokes),
      lang: tag,
      width: Math.max(1, Math.round(area.width)),
      height: Math.max(1, Math.round(area.height)),
      preContext: preContext ?? '',
    });
    // Normalize Unicode (NFC) so Indic vowel signs and conjuncts are canonical
    const candidates = (res.candidates ?? []).map((c) => c.normalize('NFC'));
    return { candidates, engine: this.name };
  },
};

/**
 * Pick the best available engine for a language.
 * Privacy-first: `allowOnline` defaults to false so strokes never leave the device unless
 * the user has explicitly opted in.
 */
export async function pickRecognizer(lang: Lang, allowOnline = false): Promise<Recognizer> {
  if (isNativeApp() && Capacitor.isPluginAvailable('MLKitDigitalInk')) return capacitorMlKitRecognizer;
  if (await nativeSupport(lang)) return nativeRecognizer;
  if (allowOnline) return onlineRecognizer;
  throw new RecognitionUnavailable(
    'This browser has no on-device handwriting recognizer for this language. Enable online recognition in Settings, or use the native tablet app (ML Kit, fully offline).',
  );
}
