/**
 * Handwriting recognition engines, tried in order:
 *
 *  1. Native ML Kit Digital Ink (installed iOS / Android tablet app):
 *     100% on-device offline recognition once the language model is downloaded.
 *     Strictly offline — never falls back to cloud recognition on native platforms.
 *  2. On-device Browser API: W3C Handwriting Recognition API (navigator.createHandwritingRecognizer),
 *     shipped in Chromium on ChromeOS/Android. Nothing leaves the device.
 *
 * The undocumented Google Input Tools handwriting endpoint has been removed for production
 * privacy and commercial compliance.
 */
import type { Lang, Stroke } from './types';
import { LANG_LABEL } from './types';
import { Capacitor } from '@capacitor/core';
import { isNativeApp } from './platform';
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
    return { candidates: preds.map((p) => p.text.normalize('NFC')), engine: this.name };
  },
};

// ---------- 2. Native ML Kit Digital Ink (installed iOS / Android tablet app) ----------
/**
 * Google ML Kit Digital Ink through the app's own Capacitor plugin (src/native/mlkitInk.ts).
 * Fully on-device for Malayalam, Tamil, Telugu, Kannada, Hindi, Odia and English.
 * Strictly offline: never downloads models silently and never falls back to cloud APIs.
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
    const candidates = (res.candidates ?? []).map((c) => c.normalize('NFC'));
    return { candidates, engine: this.name };
  },
};

/**
 * Pick the best available on-device engine for a language.
 * Native Android/iOS always require ML Kit Digital Ink and never fall back to online services.
 */
export async function pickRecognizer(lang: Lang, _allowOnline = false): Promise<Recognizer> {
  if (isNativeApp()) {
    if (!Capacitor.isPluginAvailable('MLKitDigitalInk')) {
      throw new RecognitionUnavailable(
        'On-device ML Kit Digital Ink plugin is unavailable on this device. Please reinstall or update the application.',
      );
    }
    return capacitorMlKitRecognizer;
  }
  if (await nativeSupport(lang)) return nativeRecognizer;
  throw new RecognitionUnavailable(
    'This browser has no built-in offline handwriting recognizer for this language. Use the installed Android or iPad app for offline handwriting recognition, or type using Manglish/Tanglish.',
  );
}
