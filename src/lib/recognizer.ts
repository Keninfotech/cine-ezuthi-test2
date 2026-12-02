/**
 * Handwriting recognition engines, tried in order:
 *
 *  1. On-device: the W3C Handwriting Recognition API (navigator.createHandwritingRecognizer),
 *     shipped in Chromium on ChromeOS/Android. Nothing leaves the device.
 *  2. Online: Google's handwriting service (the same engine family as ML Kit Digital Ink,
 *     which the native iPad/Android build uses fully offline). Only the ink coordinates are sent —
 *     never the script — and only when the writer has switched it on.
 *
 * All engines speak the same interface, so the native ML Kit bridge can be dropped in later.
 */
import type { Lang, Stroke } from './types';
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
  recognize(strokes: Stroke[], lang: Lang, area: { width: number; height: number }): Promise<Recognition>;
}

const BCP47: Record<Lang, string> = { ml: 'ml', ta: 'ta', te: 'te', kn: 'kn', hi: 'hi', or: 'or', en: 'en' };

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

// ---------- 2. Google handwriting service ----------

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
    // the handwriting itself, so a wrong result can be drawn and compared on the laptop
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
 * Fully on-device for Malayalam, Tamil, Telugu, Kannada, Hindi, Odia and English. The first
 * use of a language downloads its model once; after that no network is needed.
 */
export const capacitorMlKitRecognizer: Recognizer = {
  name: 'ML Kit Digital Ink (on-device)',
  onDevice: true,
  async recognize(strokes, lang, area) {
    const tag = MLKIT_TAG[lang];
    const { downloaded } = await MLKitDigitalInk.isModelDownloaded({ lang: tag });
    if (!downloaded) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new RecognitionUnavailable(
          'The handwriting model for this language is not on this tablet yet. Connect to the internet once (Settings → Handwriting models) — after that it works offline.',
        );
      }
      await MLKitDigitalInk.downloadModel({ lang: tag });
    }
    const res = await MLKitDigitalInk.recognize({
      strokes: toInkStrokes(strokes),
      lang: tag,
      width: Math.round(area.width),
      height: Math.round(area.height),
    });
    return { candidates: res.candidates, engine: this.name };
  },
};

export class RecognitionUnavailable extends Error {}

/** Pick the best available engine for a language. The installed app always uses ML Kit. */
export async function pickRecognizer(lang: Lang, allowOnline = true): Promise<Recognizer> {
  if (isNativeApp() && Capacitor.isPluginAvailable('MLKitDigitalInk')) return capacitorMlKitRecognizer;
  if (await nativeSupport(lang)) return nativeRecognizer;
  if (allowOnline) return onlineRecognizer;
  throw new RecognitionUnavailable(
    'This browser has no on-device recognizer for this language. Turn on online recognition in Settings, or install the native app (ML Kit, fully offline).',
  );
}
