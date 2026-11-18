/**
 * Platform-neutral "convert the word you just finished" logic.
 *
 * Works from the value + caret after an input event instead of from keydown,
 * because on Android (Gboard, SwiftKey) and some iOS keyboards keydown reports
 * key "Unidentified" / keyCode 229, so space/enter detection by key is unreliable.
 */
import type { Lang } from './types';
import { canTransliterate, transliterateWord } from './translit';

export const BOUNDARY = /[\s.,!?;:)\]"'\-—]/;

export interface Converted {
  value: string;
  caret: number;
  original: string;
  converted: string;
  start: number;
}

/**
 * If the character just before `caret` is a word boundary and the run of latin
 * letters before it can be transliterated, return the new value and caret.
 */
export function convertBeforeBoundary(
  value: string,
  caret: number,
  lang: Lang,
  skip?: (word: string, before: string) => boolean
): Converted | null {
  if (!canTransliterate(lang) || caret < 2) return null;
  const typed = value[caret - 1];
  if (!BOUNDARY.test(typed)) return null;
  const before = value.slice(0, caret - 1);
  const m = before.match(/[A-Za-z^]+$/);
  if (!m || skip?.(m[0], before)) return null;
  const conv = transliterateWord(m[0], lang);
  if (conv === m[0]) return null;
  const start = before.length - m[0].length;
  return {
    value: value.slice(0, start) + conv + value.slice(caret - 1),
    caret: start + conv.length + 1,
    original: m[0],
    converted: conv,
    start,
  };
}

/** Convert every latin word in pasted / dictated text (keeps Indic text and punctuation). */
export function convertAll(text: string, lang: Lang, skip?: (word: string) => boolean): string {
  if (!canTransliterate(lang)) return text;
  return text.replace(/[A-Za-z^]+/g, (w) => (skip?.(w) ? w : transliterateWord(w, lang)));
}

/** Convert the trailing latin word (used on blur / enter). */
export function convertTrailing(value: string, caret: number, lang: Lang): Converted | null {
  if (!canTransliterate(lang)) return null;
  const before = value.slice(0, caret);
  const m = before.match(/[A-Za-z^]+$/);
  if (!m) return null;
  const conv = transliterateWord(m[0], lang);
  if (conv === m[0]) return null;
  const start = caret - m[0].length;
  return { value: value.slice(0, start) + conv + value.slice(caret), caret: start + conv.length, original: m[0], converted: conv, start };
}
