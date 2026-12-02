/**
 * JavaScript side of the native "MLKitDigitalInk" Capacitor plugin.
 *
 * Native code: android/app/src/main/java/com/scenoraa/app/MLKitDigitalInkPlugin.java
 *              ios/App/App/MLKitDigitalInkPlugin.swift
 *
 * Google ML Kit Digital Ink recognises handwriting fully on the device. Each language needs its
 * model (~20 MB) downloaded once; after that recognition works with no network at all.
 */
import { registerPlugin } from '@capacitor/core';
import type { Lang, Stroke } from '../lib/types';

export interface InkPoint { x: number; y: number; t: number }

export interface MLKitDigitalInkPlugin {
  /** Recognise strokes. `lang` is an ML Kit language tag (see MLKIT_TAG). */
  recognize(opts: { strokes: InkPoint[][]; lang: string; width: number; height: number; preContext?: string }): Promise<{ candidates: string[] }>;
  isModelDownloaded(opts: { lang: string }): Promise<{ downloaded: boolean }>;
  downloadModel(opts: { lang: string }): Promise<{ downloaded: boolean }>;
  deleteModel(opts: { lang: string }): Promise<{ deleted: boolean }>;
  getAvailableStorageMb(): Promise<{ availableMb: number }>;
  /** Native print sheet for an HTML document (Save as PDF / AirPrint). */
  printHtml(opts: { html: string; name: string }): Promise<{ done: boolean }>;
}

export const MLKitDigitalInk = registerPlugin<MLKitDigitalInkPlugin>('MLKitDigitalInk');

/** App language → ML Kit Digital Ink language tag. */
export const MLKIT_TAG: Record<Lang, string> = {
  ml: 'ml',
  ta: 'ta',
  te: 'te',
  kn: 'kn',
  hi: 'hi',
  or: 'or',
  en: 'en-US',
};

/** App strokes ([x, y, t] tuples) → plugin strokes, times relative to the first point. */
export function toInkStrokes(strokes: Stroke[]): InkPoint[][] {
  const t0 = strokes[0]?.points[0]?.[2] ?? 0;
  return strokes
    .filter((s) => s.points.length)
    .map((s) => s.points.map(([x, y, t]) => ({ x, y, t: Math.max(0, Math.round(t - t0)) })));
}
