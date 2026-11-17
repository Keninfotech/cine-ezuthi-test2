import type { Lang } from './types';
import { transliterateWord } from './translit';

export const SCRIPT_BASE: Record<string, number> = {
  hi: 0x0900,
  or: 0x0b00,
  ta: 0x0b80,
  te: 0x0c00,
  kn: 0x0c80,
  ml: 0x0d00,
};

const TAMIL_MAP: Record<number, number> = {
  0x16: 0x15, 0x17: 0x15, 0x18: 0x15, // kh, g, gh -> k
  0x1b: 0x1a, 0x1d: 0x1a,             // chh, jh -> ch
  0x20: 0x1f, 0x21: 0x1f, 0x22: 0x1f, // Th, D, Dh -> T
  0x25: 0x24, 0x26: 0x24, 0x27: 0x24, // th, d, dh -> th
  0x2b: 0x2a, 0x2c: 0x2a, 0x2d: 0x2a, // ph, b, bh -> p
  0x36: 0x38,                         // sha -> sa
};

const VOWEL_ROMAN: Record<number, string> = {
  0x01: 'm', // candrabindu
  0x02: 'm', // anusvara
  0x03: 'h', // visarga
  0x05: 'a',
  0x06: 'aa',
  0x07: 'i',
  0x08: 'ee',
  0x09: 'u',
  0x0a: 'oo',
  0x0b: 'ri',
  0x0e: 'e',
  0x0f: 'ee',
  0x10: 'ai',
  0x12: 'o',
  0x13: 'oo',
  0x14: 'au',
};

const MATRA_ROMAN: Record<number, string> = {
  0x3e: 'aa',
  0x3f: 'i',
  0x40: 'ee',
  0x41: 'u',
  0x42: 'oo',
  0x43: 'ri',
  0x46: 'e',
  0x47: 'ee',
  0x48: 'ai',
  0x4a: 'o',
  0x4b: 'oo',
  0x4c: 'au',
};

const CONS_ROMAN: Record<number, string> = {
  0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'ng',
  0x1a: 'ch', 0x1b: 'chh', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'ny',
  0x1f: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n',
  0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n', 0x29: 'n',
  0x2a: 'p', 0x2b: 'ph', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm',
  0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l',
  0x34: 'zh', 0x35: 'v', 0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h',
  0x5f: 'y', // Odia yya
  // Malayalam chillus
  0x7a: 'n', 0x7b: 'n', 0x7c: 'r', 0x7d: 'l', 0x7e: 'l', 0x7f: 'k',
};

export function normalizeChillus(text: string): string {
  return text
    .replaceAll('\u0d7a', '\u0d23\u0d4d')
    .replaceAll('\u0d7b', '\u0d28\u0d4d')
    .replaceAll('\u0d7c', '\u0d30\u0d4d')
    .replaceAll('\u0d7d', '\u0d32\u0d4d')
    .replaceAll('\u0d7e', '\u0d33\u0d4d')
    .replaceAll('\u0d7f', '\u0d15\u0d4d');
}

export function detectCharScript(code: number): Lang | null {
  if (code >= 0x0900 && code <= 0x097f) return 'hi';
  if (code >= 0x0b00 && code <= 0x0b7f) return 'or';
  if (code >= 0x0b80 && code <= 0x0bff) return 'ta';
  if (code >= 0x0c00 && code <= 0x0c7f) return 'te';
  if (code >= 0x0c80 && code <= 0x0cff) return 'kn';
  if (code >= 0x0d00 && code <= 0x0d7f) return 'ml';
  return null;
}

/**
 * Phonetically romanizes text in any supported Indic script into Latin letters.
 * Ideal for English speech synthesis voices reading Indic words.
 */
export function indicToLatin(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const code = ch.charCodeAt(0);
    const script = detectCharScript(code);
    if (!script) {
      out += ch;
      continue;
    }
    const offset = SCRIPT_BASE[script];
    const rel = code - offset;

    if (VOWEL_ROMAN[rel]) {
      out += VOWEL_ROMAN[rel];
    } else if (CONS_ROMAN[rel]) {
      // Chillus don't carry the inherent 'a' vowel
      if (rel >= 0x7a && rel <= 0x7f) {
        out += CONS_ROMAN[rel];
        continue;
      }
      let hasMatra = false;
      let hasVirama = false;
      if (i + 1 < text.length) {
        const nextCode = text.charCodeAt(i + 1);
        if (nextCode >= offset && nextCode <= offset + 0x7f) {
          const nextRel = nextCode - offset;
          if (nextRel === 0x4d) {
            hasVirama = true;
          } else if (MATRA_ROMAN[nextRel]) {
            hasMatra = true;
          }
        }
      }
      out += CONS_ROMAN[rel];
      if (!hasMatra && !hasVirama) {
        out += 'a';
      }
    } else if (MATRA_ROMAN[rel]) {
      out += MATRA_ROMAN[rel];
    } else if (rel === 0x4d) {
      // Virama suppresses inherent vowel
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Converts text from one Indic script to another via ISCII/Unicode isomorphic code points.
 */
export function convertIndicToIndic(text: string, toLang: Lang): string {
  if (!SCRIPT_BASE[toLang]) return text;
  const toBase = SCRIPT_BASE[toLang];
  const s = normalizeChillus(text);
  let res = '';

  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    const fromScript = detectCharScript(code);
    if (!fromScript || fromScript === toLang) {
      res += s[i];
      continue;
    }
    const fromBase = SCRIPT_BASE[fromScript];
    let rel = code - fromBase;
    if (fromScript === 'or' && code === 0x0b5f) rel = 0x2f;

    if (toLang === 'ta') {
      if (rel === 0x02) {
        res += 'ம்';
        continue;
      }
      if (TAMIL_MAP[rel] !== undefined) {
        rel = TAMIL_MAP[rel];
      }
    }

    res += String.fromCharCode(toBase + rel);
  }
  return res;
}

/**
 * Adapts written screenplay words for text-to-speech output in any target language.
 * - When target is the same language as the text, returns original text.
 * - When target is English, romanizes Indic script to Latin phonetics.
 * - When target is another Indic language, maps script isomorphic characters and transliterates Latin words.
 */
export function adaptTextForSpeech(text: string, targetLang: Lang, sourceLang?: Lang): string {
  if (!text || !text.trim()) return text;

  // If reading in English:
  if (targetLang === 'en') {
    return indicToLatin(text);
  }

  // If source and target are the same Indic language, keep text as is unless it contains Latin words
  if (sourceLang && sourceLang === targetLang) {
    return text;
  }

  // Convert any foreign Indic script characters to target Indic script
  let adapted = convertIndicToIndic(text, targetLang);

  // If the target is an Indic script and the text contains ASCII English words,
  // optionally transliterate isolated words so Indic TTS voice can read them
  if (/[a-zA-Z]{2,}/.test(adapted)) {
    adapted = adapted.replace(/\b[A-Za-z]+\b/g, (match) => {
      // Keep technical cue words in English
      if (/^(int|ext|cut|fade|v\.?o\.?|o\.?s\.?)$/i.test(match)) return match;
      try {
        return transliterateWord(match, targetLang);
      } catch {
        return match;
      }
    });
  }

  return adapted;
}
