/**
 * Every language the voice (speech-to-text, text-to-speech) and translation tools
 * can work with. The writing/transliteration languages are the 7 in `Lang`; these
 * extra ones are available for dictation, read-aloud and translation.
 */
import type { Lang } from './types';

export interface WorldLang {
  /** Google Translate code */
  code: string;
  /** BCP-47 tag for SpeechRecognition / speechSynthesis */
  speech: string;
  label: string;
  native: string;
}

export const WORLD_LANGS: WorldLang[] = [
  { code: 'ml', speech: 'ml-IN', label: 'Malayalam', native: 'മലയാളം' },
  { code: 'ta', speech: 'ta-IN', label: 'Tamil', native: 'தமிழ்' },
  { code: 'te', speech: 'te-IN', label: 'Telugu', native: 'తెలుగు' },
  { code: 'kn', speech: 'kn-IN', label: 'Kannada', native: 'ಕನ್ನಡ' },
  { code: 'hi', speech: 'hi-IN', label: 'Hindi', native: 'हिन्दी' },
  { code: 'or', speech: 'or-IN', label: 'Odia', native: 'ଓଡ଼ିଆ' },
  { code: 'en', speech: 'en-IN', label: 'English (India)', native: 'English' },
  { code: 'bn', speech: 'bn-IN', label: 'Bengali', native: 'বাংলা' },
  { code: 'mr', speech: 'mr-IN', label: 'Marathi', native: 'मराठी' },
  { code: 'gu', speech: 'gu-IN', label: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'pa', speech: 'pa-IN', label: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'ur', speech: 'ur-IN', label: 'Urdu', native: 'اردو' },
  { code: 'as', speech: 'as-IN', label: 'Assamese', native: 'অসমীয়া' },
  { code: 'ne', speech: 'ne-NP', label: 'Nepali', native: 'नेपाली' },
  { code: 'si', speech: 'si-LK', label: 'Sinhala', native: 'සිංහල' },
  { code: 'sa', speech: 'sa-IN', label: 'Sanskrit', native: 'संस्कृतम्' },
  { code: 'gom', speech: 'kok-IN', label: 'Konkani', native: 'कोंकणी' },
  { code: 'mai', speech: 'mai-IN', label: 'Maithili', native: 'मैथिली' },
  { code: 'en-GB', speech: 'en-GB', label: 'English (UK)', native: 'English' },
  { code: 'en-US', speech: 'en-US', label: 'English (US)', native: 'English' },
  { code: 'ar', speech: 'ar-SA', label: 'Arabic', native: 'العربية' },
  { code: 'fr', speech: 'fr-FR', label: 'French', native: 'Français' },
  { code: 'es', speech: 'es-ES', label: 'Spanish', native: 'Español' },
  { code: 'de', speech: 'de-DE', label: 'German', native: 'Deutsch' },
  { code: 'it', speech: 'it-IT', label: 'Italian', native: 'Italiano' },
  { code: 'pt', speech: 'pt-BR', label: 'Portuguese', native: 'Português' },
  { code: 'ru', speech: 'ru-RU', label: 'Russian', native: 'Русский' },
  { code: 'zh-CN', speech: 'zh-CN', label: 'Chinese (Simplified)', native: '中文' },
  { code: 'ja', speech: 'ja-JP', label: 'Japanese', native: '日本語' },
  { code: 'ko', speech: 'ko-KR', label: 'Korean', native: '한국어' },
  { code: 'id', speech: 'id-ID', label: 'Indonesian', native: 'Bahasa Indonesia' },
  { code: 'ms', speech: 'ms-MY', label: 'Malay', native: 'Bahasa Melayu' },
  { code: 'th', speech: 'th-TH', label: 'Thai', native: 'ไทย' },
  { code: 'vi', speech: 'vi-VN', label: 'Vietnamese', native: 'Tiếng Việt' },
  { code: 'tr', speech: 'tr-TR', label: 'Turkish', native: 'Türkçe' },
  { code: 'nl', speech: 'nl-NL', label: 'Dutch', native: 'Nederlands' },
  { code: 'sw', speech: 'sw-KE', label: 'Swahili', native: 'Kiswahili' },
];

export const worldLang = (code: string): WorldLang =>
  WORLD_LANGS.find((l) => l.code === code) ?? WORLD_LANGS.find((l) => l.code === 'en')!;

/** Is this one of the app's writing languages (has transliteration, fonts, exports)? */
export const isWritingLang = (code: string): code is Lang => ['ml', 'ta', 'te', 'kn', 'hi', 'or', 'en'].includes(code);

/** Google Translate base code ("en-GB" → "en"). */
export const translateCode = (code: string) => (code.startsWith('en') ? 'en' : code);

/** Unicode-script check: does this text already look like it is in `code`'s script? */
export function looksLike(text: string, code: string): boolean {
  const ranges: Record<string, RegExp> = {
    ml: /[ഀ-ൿ]/, ta: /[஀-௿]/, te: /[ఀ-౿]/, kn: /[ಀ-೿]/,
    hi: /[ऀ-ॿ]/, mr: /[ऀ-ॿ]/, ne: /[ऀ-ॿ]/, sa: /[ऀ-ॿ]/,
    or: /[଀-୿]/, bn: /[ঀ-৿]/, as: /[ঀ-৿]/, gu: /[઀-૿]/,
    pa: /[਀-੿]/, ur: /[؀-ۿ]/, ar: /[؀-ۿ]/, si: /[඀-෿]/,
  };
  return ranges[code]?.test(text) ?? false;
}
