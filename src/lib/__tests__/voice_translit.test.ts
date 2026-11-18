import { afterEach, describe, expect, test, vi } from 'vitest';
import { transliterate } from '../translit';
import { convertAll, convertBeforeBoundary, convertTrailing } from '../translitInput';
import { splitForSpeech } from '../tts';
import { WORLD_LANGS, worldLang, looksLike } from '../languages';
import { translateDetailed } from '../translate';
import { pickVoice } from '../speak';

describe('Manglish fixes', () => {
  test.each([
    ['ningal', 'നിങ്ങൾ'], ['engane', 'എങ്ങനെ'], ['kadal', 'കടൽ'], ['avide', 'അവിടെ'], ['ivide', 'ഇവിടെ'],
    ['ammayude', 'അമ്മയുടെ'], ['pidichu', 'പിടിച്ചു'], ['kochi', 'കൊച്ചി'], ['karachil', 'കരച്ചിൽ'],
    ['chandran', 'ചന്ദ്രൻ'], ['vishnu', 'വിഷ്ണു'], ['paranju', 'പറഞ്ഞു'], ['kuttikal', 'കുട്ടികൾ'],
    ['cinema', 'സിനിമ'], ['phone', 'ഫോൺ'], ['odi', 'ഓടി'],
  ])('%s → %s', (a, b) => expect(transliterate(a, 'ml')).toBe(b));
});

describe('Tanglish fixes', () => {
  test.each([
    ['enge', 'எங்கே'], ['po', 'போ'], ['naane', 'நானே'], ['vendaam', 'வேண்டாம்'], ['aachu', 'ஆச்சு'],
    ['sandai', 'சண்டை'], ['vandi', 'வண்டி'], ['vachu', 'வச்சு'], ['ok', 'ஓகே'],
  ])('%s → %s', (a, b) => expect(transliterate(a, 'ta')).toBe(b));
});

describe('input-driven conversion (works with Android/iOS soft keyboards)', () => {
  test('converts word before a typed space and moves caret', () => {
    const r = convertBeforeBoundary('njaan ', 6, 'ml')!;
    expect(r.value).toBe('ഞാൻ ');
    expect(r.caret).toBe('ഞാൻ '.length);
  });
  test('no conversion mid-word or without boundary', () => {
    expect(convertBeforeBoundary('njaa', 4, 'ml')).toBeNull();
  });
  test('works in the middle of text', () => {
    const v = 'x amma y';
    const r = convertBeforeBoundary('x amma  y', 7, 'ml')!;
    expect(r.value).toBe('x അമ്മ  y');
    expect(v).toBeTruthy();
  });
  test('paste converts every word, not just the last', () => {
    expect(convertAll('njaan vannu.', 'ml')).toBe('ഞാൻ വന്നു.');
    expect(convertAll('INT. veedu', 'ml', (w) => w === w.toUpperCase())).toBe('INT. വീട്');
  });
  test('trailing word flush', () => {
    expect(convertTrailing('நல்ல padam', 10, 'ta')!.value).toBe('நல்ல படம்');
  });
});

describe('speech helpers', () => {
  test('long text is chunked under the limit without losing words', () => {
    const t = 'ഇത് ഒരു വാക്യം ആണ്. '.repeat(40);
    const parts = splitForSpeech(t, 200);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 200)).toBe(true);
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(t.trim().replace(/\s+/g, ' '));
  });
  test('short text unchanged', () => expect(splitForSpeech('hello')).toEqual(['hello']));
  test('voice picking prefers exact locale then base language', () => {
    const v = (name: string, lang: string) => ({ name, lang }) as SpeechSynthesisVoice;
    const voices = [v('A', 'en-US'), v('B', 'ta-IN'), v('Google தமிழ்', 'ta-IN'), v('C', 'ml-IN')];
    expect(pickVoice(voices, 'ta-IN')?.name).toBe('Google தமிழ்');
    expect(pickVoice(voices, 'en-GB')?.name).toBe('A');
    expect(pickVoice(voices, 'bn-IN')).toBeNull();
  });
  test('language catalogue covers app langs plus more, unique codes', () => {
    const codes = WORLD_LANGS.map((l) => l.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of ['ml', 'ta', 'te', 'kn', 'hi', 'or', 'en', 'bn', 'mr', 'gu', 'pa', 'ur']) expect(codes).toContain(c);
    expect(worldLang('xx').code).toBe('en');
    expect(looksLike('നമസ്കാരം', 'ml')).toBe(true);
  });
});

describe('translation', () => {
  afterEach(() => vi.unstubAllGlobals());
  test('uses Google response and joins segments', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => [[['Hello ', 'x'], ['world', 'y']]] })));
    const r = await translateDetailed('ഹലോ ലോകം', 'ml', 'en');
    expect(r).toEqual({ text: 'Hello world', translated: true });
  });
  test('offline falls back to script conversion and says so', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const r = await translateDetailed('നമസ്തേ', 'ml', 'hi');
    expect(r.translated).toBe(false);
    expect(r.text).toBe('नमस्ते');
  });
  test('offline to a non-app language returns the original text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const r = await translateDetailed('bonjour tout', 'fr', 'de');
    expect(r).toEqual({ text: 'bonjour tout', translated: false });
  });
});
