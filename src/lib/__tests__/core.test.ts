import 'fake-indexeddb/auto';
import { describe, expect, test, vi } from 'vitest';
import { transliterate, transliterateWord, setUserDictionary, isDictionaryWord } from '../translit';
import { suggestSpellings, setServerUrlForTest, clearXlitCache } from '../xlitServer';
import { canApplySuggestion, applySuggestion } from '../fieldSuggestion';
import { translateText, translateScene, translateScript } from '../translate';
import {
  checkCharacterConsistency, cycleType, detectScript, eighths, findAll, nextType,
  pageCount, parseHeading, renameCharacter, replaceAll, breakdown, DEFAULT_CALIBRATION, visualWidth,
  generateShotList, convertTreatmentToScenes,
} from '../screenplay';
import { sampleScript } from '../sample';
import { toFountain, breakdownCSV, toPlainText, titlePageHTML } from '../exporters';
import { encryptJSON, decryptJSON, exportBackup, importBackup } from '../backup';
import {
  saveScript, putMedia, listMedia, getScript, loadSettings, saveSettings, DEFAULT_SETTINGS,
  getUserWord, setUserWord, listUserWords, deleteUserWord,
} from '../db';
import { isScratchOut, applyScratch } from '../ink';
import type { Stroke } from '../types';
import { calculateCER, calculateWER, BENCHMARK_SAMPLES, runBenchmark } from '../benchmark';
import type { Recognizer } from '../recognizer';
import { findMatchingVoice, getAvailableVoices, detectAvailableLangs, findBestVoiceForLang, TTS_LANG_CODES } from '../tts';
import { indicToLatin, convertIndicToIndic, adaptTextForSpeech } from '../phonetic';
import { TIME_OPTIONS } from '../../editor/ScriptPage';
import { LANG_EXAMPLES } from '../langExamples';
import type { Lang } from '../types';

describe('transliteration', () => {
  test.each([
    ['njaan vannallO', 'ഞാൻ വന്നല്ലോ'],
    ['amma', 'അമ്മ'],
    ['kEraLam', 'കേരളം'],
    ['malayalam', 'മലയാളം'],
    ['und', 'ഉണ്ട്'],
    ['avan', 'അവൻ'],
    ['ninte veettil', 'നിന്റെ വീട്ടിൽ'],
    ['manassilaayi', 'മനസ്സിലായി'],
  ])('Manglish %s → %s', (a, b) => expect(transliterate(a, 'ml')).toBe(b));
  test.each([
    ['nandri', 'நன்றி'],
    ['kaatru', 'காற்று'],
    ['naan', 'நான்'],
    ['thambi', 'தம்பி'],
    ['nalla padam', 'நல்ல படம்'],
    ['tamil', 'தமிழ்'],
    ['sangam', 'சங்கம்'],
    ['vandhu', 'வந்து'],
    ['andha', 'அந்த'],
    ['dheena', 'தீனா'],
    ['srividhya', 'ஸ்ரீவித்யா'],
  ])('Tanglish %s → %s', (a, b) => expect(transliterate(a, 'ta')).toBe(b));
  test.each([
    ['amma', 'అమ్మ'],
    ['nEnu', 'నేను'],
    ['telugu', 'తెలుగు'],
    ['manchi', 'మంచి'],
    ['andi', 'అంది'],
  ])('Tenglish %s → %s', (a, b) => expect(transliterate(a, 'te')).toBe(b));
  test.each([
    ['amma', 'ಅಮ್ಮ'],
    ['naanu', 'ನಾನು'],
    ['kannada', 'ಕನ್ನಡ'],
    ['mattu', 'ಮತ್ತು'],
    ['gottu', 'ಗೊತ್ತು'],
    ['mari', 'ಮರಿ'],
    ['mundina', 'ಮುಂದಿನ'],
    ['bangaara', 'ಬಂಗಾರ'],
    ['axi', 'ಅಕ್ಸಿ'],
    ['krishna', 'ಕೃಷ್ಣ'],
    ['Ramu', 'ರಾಮು'],
    ['manjula', 'ಮಂಜುಲ'],
  ])('Kanglish %s → %s', (a, b) => expect(transliterate(a, 'kn')).toBe(b));
  test.each([
    ['namaste', 'नमस्ते'],
    ['ghar', 'घर'],
    ['kya', 'क्या'],
    ['hindi', 'हिन्दी'],
    ['main', 'मैं'],
    ['hain', 'हैं'],
    ['achha', 'अच्छा'],
    ['nahi', 'नहीं'],
    ['hari', 'हरि'],
    ['kaam', 'काम'],
    ['rang', 'रंग'],
    ['andar', 'अंदर'],
    ['tha', 'था'],
    ['gaya', 'गया'],
    ['Taka', 'टाका'],
    ['Dinesh', 'दिनेश'],
  ])('Hinglish %s → %s', (a, b) => expect(transliterate(a, 'hi')).toBe(b));
  test.each([
    ['namaskaar', 'ନମସ୍କାର'],
    ['ghar', 'ଘର'],
    ['baapaa', 'ବାପା'],
    ['odia', 'ଓଡ଼ିଆ'],
    ['rang', 'ରଙ୍ଗ'],
    ['Daali', 'ଡାଲି'],
    ['Dharma', 'ଧର୍ମ'],
    ['vivaaha', 'ବିବାହ'],
    ['bhaagya', 'ଭାଗ୍ୟ'],
    ['sandhyaa', 'ସନ୍ଧ୍ୟା'],
    ['Dinesh', 'ଦିନେଶ'],
  ])('Odianglish %s → %s', (a, b) => expect(transliterate(a, 'or')).toBe(b));
  test('Odia ng', () => expect(transliterate('rang', 'or')).toBe('ରଙ୍ଗ'));
  test('leaves existing Indic text, digits and punctuation alone', () => {
    expect(transliterate('രാമു: 2 chaaya!', 'ml')).toBe('രാമു: 2 ചായ!');
  });
});

describe('screenplay rules', () => {
  test('enter/tab flow', () => {
    expect(nextType('character')).toBe('dialogue');
    expect(nextType('dialogue')).toBe('character');
    expect(cycleType('action')).toBe('character');
    expect(cycleType('action', true)).toBe('transition');
  });
  test('language tagging', () => {
    expect(detectScript('ഞാൻ')).toBe('ml');
    expect(detectScript('நான்')).toBe('ta');
    expect(detectScript('నేను')).toBe('te');
    expect(detectScript('ನಾನು')).toBe('kn');
    expect(detectScript('नमस्ते')).toBe('hi');
    expect(detectScript('ଓଡ଼ିଆ')).toBe('or');
    expect(detectScript('ഒരു ചായ, please')).toBe('mixed');
    expect(detectScript('123')).toBe('none');
  });
  test('headings in English, Malayalam, Tamil, Telugu, Kannada, Hindi, and Odia', () => {
    expect(parseHeading('INT. ചായക്കട - രാവിലെ')).toMatchObject({ intExt: 'INT', location: 'ചായക്കട', timeNormalized: 'MORNING' });
    expect(parseHeading('ext. bus stop — night')).toMatchObject({ intExt: 'EXT', location: 'bus stop', timeNormalized: 'NIGHT' });
    expect(parseHeading('வெளி. கோவில் - இரவு')).toMatchObject({ location: 'கோவில்', timeNormalized: 'NIGHT' });
    expect(parseHeading('INT. ఇల్లు - పగలు')).toMatchObject({ location: 'ఇల్లు', timeNormalized: 'DAY' });
    expect(parseHeading('INT. ಮನೆ - ದಿನ')).toMatchObject({ location: 'ಮನೆ', timeNormalized: 'DAY' });
    expect(parseHeading('INT. घर - दिन')).toMatchObject({ location: 'घर', timeNormalized: 'DAY' });
    expect(parseHeading('INT. ଘର - ଦିନ')).toMatchObject({ location: 'ଘର', timeNormalized: 'DAY' });
    expect(parseHeading('ବାହ୍ୟ. ବସ ଷ୍ଟାଣ୍ଡ - ରାତି')).toMatchObject({ intExt: 'ବାହ୍ୟ', location: 'ବସ ଷ୍ଟାଣ୍ଡ', timeNormalized: 'NIGHT' });
    expect(parseHeading('आंतरिक. घर - रात')).toMatchObject({ location: 'घर', timeNormalized: 'NIGHT' });
  });
  test('shot list generator', () => {
    const s = sampleScript();
    const shots = generateShotList(s.scenes[0]);
    expect(shots.length).toBeGreaterThanOrEqual(3);
    expect(shots[0].type).toMatch(/EWS|WS/);
    expect(shots[0].subject).toContain('ചായക്കട');
  });
  test('writing ladder and treatment conversion', () => {
    const s = sampleScript();
    expect(s.idea?.seed).toBeTruthy();
    expect(s.story?.prose).toBeTruthy();
    expect(s.synopsis?.beats).toHaveLength(3);
    expect(s.treatment?.scenes).toHaveLength(3);
    const converted = convertTreatmentToScenes(s.treatment!);
    expect(converted).toHaveLength(3);
    expect(converted[0].heading).toContain('ചായക്കട');
    expect(converted[0].blocks.length).toBeGreaterThan(0);
  });
  test('consistency checker finds രാമു / രാമൂ', () => {
    const issues = checkCharacterConsistency(sampleScript());
    expect(issues).toHaveLength(1);
    expect(issues[0].canonical).toBe('രാമു');
    expect(issues[0].variants.map((v) => v.name)).toContain('രാമൂ');
  });
  test('rename keeps extensions', () => {
    const s = renameCharacter(sampleScript(), 'രാമൂ', 'രാമു');
    expect(s.scenes[1].blocks[1].text).toBe('രാമു (O.S.)');
    expect(checkCharacterConsistency(s)).toHaveLength(0);
  });
  test('Indic text counts wider than Latin for page count', () => {
    expect(visualWidth('abcd', DEFAULT_CALIBRATION)).toBe(4);
    expect(visualWidth('കേരളം', DEFAULT_CALIBRATION)).toBeGreaterThan(3);
    const s = sampleScript();
    s.scenes[0].blocks[0].text = 'പുറത്ത് കനത്ത മഴ പെയ്യുന്നു. '.repeat(20);
    const ml = pageCount(s, DEFAULT_CALIBRATION).pages;
    const flat = pageCount(s, { en: 1, ml: 1, ta: 1, te: 1, kn: 1, hi: 1, or: 1 }).pages;
    expect(ml).toBeGreaterThan(flat);
  });
  test('eighths', () => {
    expect(eighths(0.01)).toBe('1/8');
    expect(eighths(1.375)).toBe('1 3/8');
    expect(eighths(2)).toBe('2');
  });
  test('find & replace', () => {
    const s = sampleScript();
    expect(findAll(s, 'ലക്ഷ്മി').length).toBeGreaterThan(2);
    const { script, count } = replaceAll(s, 'ചായ', 'കാപ്പി');
    expect(count).toBeGreaterThan(0);
    expect(findAll(script, 'ചായ')).toHaveLength(0);
  });
  test('breakdown', () => {
    const rows = breakdown(sampleScript(), DEFAULT_CALIBRATION);
    expect(rows[0]).toMatchObject({ scene: 1, intExt: 'INT', location: 'ചായക്കട', time: 'MORNING' });
    expect(rows[0].characters).toEqual(['രാമു', 'ലക്ഷ്മി']);
    expect(rows[1].time).toBe('NIGHT');
  });
});

describe('exports', () => {
  test('fountain', () => {
    const f = toFountain(sampleScript());
    expect(f).toContain('Title: മഴക്കാലം');
    expect(f).toContain('INT. ചായക്കട - രാവിലെ #1#');
    expect(f).toContain('@ലക്ഷ്മി');
    expect(f).toContain('(ചിരിച്ചുകൊണ്ട്)');
    expect(f).toContain('> CUT TO:');
  });
  test('title page with director and logo', () => {
    const s = sampleScript();
    s.titlePage.director = 'Mani Ratnam';
    s.titlePage.logoUrl = 'data:image/png;base64,iVBORw0KGgo=';
    const html = titlePageHTML(s);
    expect(html).toContain('Directed by');
    expect(html).toContain('Mani Ratnam');
    expect(html).toContain('data:image/png;base64,iVBORw0KGgo=');
    expect(html).toContain('alt="Production Logo"');

    const f = toFountain(s);
    expect(f).toContain('Credit: Directed by\nAuthor: Mani Ratnam');
  });
  test('csv & whatsapp text', () => {
    expect(breakdownCSV(sampleScript(), DEFAULT_CALIBRATION).split('\r\n')).toHaveLength(4);
    const s = sampleScript();
    const t = toPlainText(s, [s.scenes[0].id]);
    expect(t).toContain('*1. INT. ചായക്കട - രാവിലെ*');
    expect(t).not.toContain('ബസ്');
  });
});

describe('encrypted backup', () => {
  test('round trip + wrong passphrase', async () => {
    const blob = await encryptJSON({ a: 'മഴ' }, 'secret');
    expect(await decryptJSON(blob, 'secret')).toEqual({ a: 'മഴ' });
    await expect(decryptJSON(blob, 'nope')).rejects.toThrow(/passphrase/);
  });
  test('script + media survive export/import', async () => {
    const s = sampleScript();
    await putMedia({ id: 'm1', scriptId: s.id, kind: 'memo', blob: new Blob(['audio'], { type: 'audio/webm' }), createdAt: 1, name: 'memo' });
    s.scenes[0].memoIds = ['m1'];
    await saveScript(s);
    const file = await exportBackup(s.id, 'pw');
    const restored = await importBackup(file, 'pw');
    expect(restored.id).not.toBe(s.id);
    expect((await getScript(restored.id))?.scenes[0].blocks[0].text).toBe(s.scenes[0].blocks[0].text);
    const media = await listMedia(restored.id);
    expect(media).toHaveLength(1);
    expect(restored.scenes[0].memoIds[0]).toBe(media[0].id);
    expect(await media[0].blob.text()).toBe('audio');
  });
});

describe('ink', () => {
  const line = (x0: number, x1: number, y: number): Stroke => ({ color: '#000', width: 3, points: Array.from({ length: 20 }, (_, i) => [x0 + ((x1 - x0) * i) / 19, y, i]) });
  test('zig-zag over ink is a scratch-out and erases it', () => {
    const word = line(10, 100, 50);
    const other = line(300, 400, 50);
    const zig: Stroke = { color: '#000', width: 3, points: Array.from({ length: 30 }, (_, i) => [i % 2 ? 100 : 10, 48 + (i % 3), i]) };
    expect(isScratchOut(zig, [word, other])).toBe(true);
    expect(applyScratch(zig, [word, other])).toEqual([other]);
    expect(isScratchOut(line(10, 100, 80), [word])).toBe(false);
  });
});

describe('benchmark & handwriting evaluation', () => {
  test('calculateCER computes character error rate accurately', () => {
    expect(calculateCER('മഴ', 'മഴ')).toBe(0);
    expect(calculateCER('മഴു', 'മഴ')).toBeGreaterThan(0);
    expect(calculateCER('', 'മഴ')).toBe(1);
    expect(calculateCER('hello', 'hello')).toBe(0);
    expect(calculateCER('helo', 'hello')).toBeCloseTo(0.2, 1);
  });

  test('calculateWER computes word error rate accurately', () => {
    expect(calculateWER('ഞാൻ വന്നു', 'ഞാൻ വന്നു')).toBe(0);
    expect(calculateWER('ഞാൻ പോയി', 'ഞാൻ വന്നു')).toBe(0.5);
    expect(calculateWER('hello world', 'hello world')).toBe(0);
    expect(calculateWER('hello there world', 'hello world')).toBe(0.5);
  });

  test('BENCHMARK_SAMPLES has Malayalam, Tamil and Mixed samples', () => {
    expect(BENCHMARK_SAMPLES.length).toBeGreaterThanOrEqual(6);
    expect(BENCHMARK_SAMPLES.some((s) => s.language === 'ml' && !s.isMixed)).toBe(true);
    expect(BENCHMARK_SAMPLES.some((s) => s.language === 'ta' && !s.isMixed)).toBe(true);
    expect(BENCHMARK_SAMPLES.some((s) => s.isMixed)).toBe(true);
  });

  test('runBenchmark evaluates samples against recognizer interface', async () => {
    const mockRec: Recognizer = {
      name: 'Mock Test Engine',
      onDevice: true,
      async recognize(_strokes, _lang) {
        return { candidates: ['മഴ', 'മഴു'], engine: 'Mock Test Engine' };
      },
    };

    const results = await runBenchmark([BENCHMARK_SAMPLES[0]], mockRec);
    expect(results).toHaveLength(1);
    expect(results[0].sampleId).toBe('ml_sample_1');
    expect(results[0].recognizedText).toBe('മഴ');
    expect(results[0].cer).toBe(0);
    expect(results[0].wer).toBe(0);
    expect(results[0].latencyMs).toBeGreaterThanOrEqual(0);
    expect(results[0].success).toBe(true);
  });
});

describe('settings & dark mode', () => {
  test('DEFAULT_SETTINGS includes darkMode default as true', () => {
    expect(DEFAULT_SETTINGS.darkMode).toBe(true);
  });

  test('loadSettings and saveSettings preserve darkMode preference', async () => {
    const s = await loadSettings();
    expect(s.darkMode).toBe(true);

    await saveSettings({ ...s, darkMode: false });
    const updated = await loadSettings();
    expect(updated.darkMode).toBe(false);

    // Toggle back to true
    await saveSettings({ ...updated, darkMode: true });
    const toggledBack = await loadSettings();
    expect(toggledBack.darkMode).toBe(true);
  });
});

describe('TTS voice matching', () => {
  test('TTS_LANG_CODES maps all 7 supported languages', () => {
    expect(TTS_LANG_CODES.ml).toBe('ml-IN');
    expect(TTS_LANG_CODES.ta).toBe('ta-IN');
    expect(TTS_LANG_CODES.te).toBe('te-IN');
    expect(TTS_LANG_CODES.kn).toBe('kn-IN');
    expect(TTS_LANG_CODES.hi).toBe('hi-IN');
    expect(TTS_LANG_CODES.or).toBe('or-IN');
    expect(TTS_LANG_CODES.en).toBe('en-IN');
  });

  test('findMatchingVoice matches strictly by language prefix and ignores unrelated voices', () => {
    const mockVoices = [
      { name: 'Google हिन्दी', lang: 'hi-IN' } as SpeechSynthesisVoice,
      { name: 'Microsoft Swara - Tamil (India)', lang: 'ta-IN' } as SpeechSynthesisVoice,
      { name: 'Google മലയാളം', lang: 'ml-IN' } as SpeechSynthesisVoice,
      { name: 'Microsoft David - English (United States)', lang: 'en-US' } as SpeechSynthesisVoice,
      { name: 'Odia Voice', lang: 'or-IN' } as SpeechSynthesisVoice,
    ];

    // Hindi matches hi-IN
    expect(findMatchingVoice(mockVoices, 'hi')?.name).toBe('Google हिन्दी');
    // Tamil matches ta-IN
    expect(findMatchingVoice(mockVoices, 'ta')?.name).toBe('Microsoft Swara - Tamil (India)');
    // Malayalam matches ml-IN
    expect(findMatchingVoice(mockVoices, 'ml')?.name).toBe('Google മലയാളം');
    // English matches en-US
    expect(findMatchingVoice(mockVoices, 'en')?.name).toBe('Microsoft David - English (United States)');
    // Odia matches or-IN
    expect(findMatchingVoice(mockVoices, 'or')?.name).toBe('Odia Voice');

    // Kannada and Telugu are not in mockVoices; must return null without falling back to Hindi or Tamil
    expect(findMatchingVoice(mockVoices, 'kn')).toBeNull();
    expect(findMatchingVoice(mockVoices, 'te')).toBeNull();
  });

  test('findMatchingVoice handles underscore format and alternative Odia codes', () => {
    const voices = [
      { name: 'Hindi Underscore', lang: 'hi_IN' } as SpeechSynthesisVoice,
      { name: 'Oriya ISO 639-2', lang: 'ory-IN' } as SpeechSynthesisVoice,
    ];
    expect(findMatchingVoice(voices, 'hi')?.name).toBe('Hindi Underscore');
    expect(findMatchingVoice(voices, 'or')?.name).toBe('Oriya ISO 639-2');
  });

  test('getAvailableVoices and detectAvailableLangs identify all available languages', () => {
    const voices = [
      { name: 'Google हिन्दी', lang: 'hi-IN' } as SpeechSynthesisVoice,
      { name: 'Microsoft David', lang: 'en-US' } as SpeechSynthesisVoice,
      { name: 'Google മലയാളം', lang: 'ml-IN' } as SpeechSynthesisVoice,
    ];
    const available = detectAvailableLangs(voices);
    expect(available).toContain('hi');
    expect(available).toContain('en');
    expect(available).toContain('ml');
    expect(available).not.toContain('kn');
    expect(getAvailableVoices(voices, 'hi')).toHaveLength(1);
    expect(getAvailableVoices(voices, 'kn')).toHaveLength(0);
  });

  test('findBestVoiceForLang returns direct voice or intelligent phonetic fallback', () => {
    const mockVoices = [
      { name: 'Google हिन्दी', lang: 'hi-IN' } as SpeechSynthesisVoice,
      { name: 'Microsoft David', lang: 'en-US' } as SpeechSynthesisVoice,
    ];
    // Exact match for Hindi
    const hi = findBestVoiceForLang(mockVoices, 'hi');
    expect(hi?.voice.name).toBe('Google हिन्दी');
    expect(hi?.isFallback).toBe(false);

    // Fallback for Kannada (not installed) -> chooses Hindi voice
    const kn = findBestVoiceForLang(mockVoices, 'kn');
    expect(kn?.voice.name).toBe('Google हिन्दी');
    expect(kn?.actualLang).toBe('hi');
    expect(kn?.isFallback).toBe(true);

    // If only English is installed -> chooses English voice
    const enOnly = [{ name: 'Microsoft David', lang: 'en-US' } as SpeechSynthesisVoice];
    const knEn = findBestVoiceForLang(enOnly, 'kn');
    expect(knEn?.voice.name).toBe('Microsoft David');
    expect(knEn?.actualLang).toBe('en');
    expect(knEn?.isFallback).toBe(true);
  });
});

describe('phonetic cross-language TTS speech adaptation', () => {
  test('indicToLatin accurately romanizes Indic scripts for English TTS', () => {
    expect(indicToLatin('ഞാൻ വന്നു')).toBe('nyaan vannu');
    expect(indicToLatin('ಕನ್ನಡ')).toBe('kannada');
    expect(indicToLatin('வணக்கம்')).toBe('vanakkam');
    expect(indicToLatin('నమస్కారం')).toBe('namaskaaram');
    expect(indicToLatin('नमस्ते')).toBe('namastee');
    expect(indicToLatin('ଧନ୍ୟବାଦ')).toBe('dhanyabaada');
  });

  test('convertIndicToIndic converts scripts isomorphically across Indian languages', () => {
    // Malayalam 'കನ್ನಡ' -> Kannada 'ಕನ್ನಡ', Hindi 'कन्नड', Telugu 'కన్నడ'
    expect(convertIndicToIndic('കನ್ನಡ', 'kn')).toBe('ಕನ್ನಡ');
    expect(convertIndicToIndic('കನ್ನಡ', 'hi')).toBe('कन्नड');
    expect(convertIndicToIndic('കನ್ನಡ', 'te')).toBe('కన్నడ');

    // Kannada 'ನಮಸ್ಕಾರ' -> Hindi 'नमस्कार'
    expect(convertIndicToIndic('ನಮಸ್ಕಾರ', 'hi')).toBe('नमस्कार');

    // Hindi 'नमस्ते' -> Malayalam 'നമസ്തേ', Telugu 'నమస్తే'
    expect(convertIndicToIndic('नमस्ते', 'ml')).toBe('നമസ്തേ');
    expect(convertIndicToIndic('नमस्ते', 'te')).toBe('నమస్తే');
  });

  test('adaptTextForSpeech handles same language, other Indic languages, and English', () => {
    // Same language: untouched
    expect(adaptTextForSpeech('നമസ്കാരം സാർ', 'ml', 'ml')).toBe('നമസ്കാരം സാർ');

    // Reading in English: romanized
    expect(adaptTextForSpeech('നമസ്കാരം സാർ', 'en', 'ml')).toContain('namaskaaram');

    // Reading Malayalam in Hindi: converted to Devanagari
    expect(adaptTextForSpeech('നമസ്കാരം', 'hi', 'ml')).toBe('नमस्कारं');

    // Reading Kannada in Telugu: converted to Telugu script
    expect(adaptTextForSpeech('ಕನ್ನಡ', 'te', 'kn')).toBe('కన్నడ');
  });
});

describe('heading suggestions TIME_OPTIONS', () => {
  const supportedLangs: Lang[] = ['ml', 'ta', 'te', 'kn', 'hi', 'or', 'en'];

  test('TIME_OPTIONS contains non-empty lists for all 7 supported languages', () => {
    for (const lang of supportedLangs) {
      expect(TIME_OPTIONS[lang]).toBeDefined();
      expect(Array.isArray(TIME_OPTIONS[lang])).toBe(true);
      expect(TIME_OPTIONS[lang].length).toBeGreaterThan(0);
    }
  });

  test('safe fallback for unknown languages returns empty list without throwing', () => {
    const unknownLang = 'fr' as Lang;
    const options = (TIME_OPTIONS as Record<string, string[]>)[unknownLang] ?? [];
    expect(options).toEqual([]);
    expect(() => options.filter((t) => t.length > 0)).not.toThrow();
  });
});

describe('LANG_EXAMPLES multi-language dictionary', () => {
  const supportedLangs: Lang[] = ['ml', 'ta', 'te', 'kn', 'hi', 'or', 'en'];

  test('LANG_EXAMPLES has complete and distinct entries for all 7 languages', () => {
    for (const lang of supportedLangs) {
      const ex = LANG_EXAMPLES[lang];
      expect(ex, `Missing examples for ${lang}`).toBeDefined();
      expect(ex.scriptTitle).toBeTruthy();
      expect(ex.seedSubtitle).toBeTruthy();
      expect(ex.seedExample).toBeTruthy();
      expect(ex.logline.protagonist).toBeTruthy();
      expect(ex.logline.incitingIncident).toBeTruthy();
      expect(ex.logline.goal).toBeTruthy();
      expect(ex.logline.conflict).toBeTruthy();
      expect(ex.storySubtitle).toBeTruthy();
      expect(ex.storyPlaceholder).toBeTruthy();
      expect(ex.keyMomentTitle).toBeTruthy();
      expect(ex.keyMomentNote).toBeTruthy();
      expect(ex.synopsisSubtitle).toBeTruthy();
      expect(ex.synopsisPlaceholder).toBeTruthy();
      expect(ex.beatSummary).toBeTruthy();
      expect(ex.treatmentSubtitle).toBeTruthy();
      expect(ex.treatmentSlug).toBeTruthy();
      expect(ex.treatmentDesc).toBeTruthy();
      expect(ex.treatmentLocation).toBeTruthy();
      expect(ex.treatmentTime).toBeTruthy();
      expect(ex.treatmentCharacters).toBeTruthy();
      expect(ex.actionPlaceholder).toBeTruthy();
      expect(ex.sceneHeadingPlaceholder).toBeTruthy();
      expect(ex.directorExample).toBeTruthy();
      expect(ex.writerExample).toBeTruthy();
    }
  });

  test('each language has unique script title and seed examples', () => {
    const titles = supportedLangs.map((l) => LANG_EXAMPLES[l].scriptTitle);
    const uniqueTitles = new Set(titles);
    expect(uniqueTitles.size).toBe(supportedLangs.length);

    const seeds = supportedLangs.map((l) => LANG_EXAMPLES[l].seedExample);
    const uniqueSeeds = new Set(seeds);
    expect(uniqueSeeds.size).toBe(supportedLangs.length);
  });
});

describe('xlitServer (online spelling suggestions)', () => {
  test('returns [] when server URL is unset or empty', async () => {
    setServerUrlForTest('');
    expect(await suggestSpellings('dheena', 'ta')).toEqual([]);
    setServerUrlForTest(undefined);
  });

  test('returns [] when offline', async () => {
    setServerUrlForTest('https://xlit.example.com');
    const origOnLine = navigator.onLine;
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    expect(await suggestSpellings('dheena', 'ta')).toEqual([]);
    Object.defineProperty(navigator, 'onLine', { value: origOnLine, configurable: true });
    setServerUrlForTest(undefined);
  });

  test('returns [] on invalid input words (non-ascii, too long, unsupported lang)', async () => {
    setServerUrlForTest('https://xlit.example.com');
    expect(await suggestSpellings('word123', 'ta')).toEqual([]);
    expect(await suggestSpellings('தீனா', 'ta')).toEqual([]);
    expect(await suggestSpellings('a'.repeat(45), 'ta')).toEqual([]);
    expect(await suggestSpellings('hello', 'en')).toEqual([]);
    setServerUrlForTest(undefined);
  });

  test('calls fetch with query params and returns suggestions, caching repeated queries', async () => {
    clearXlitCache();
    setServerUrlForTest('https://xlit.example.com');
    let fetchCalls = 0;
    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      fetchCalls++;
      expect(url).toBe('https://xlit.example.com/suggest?lang=ta&word=dheena');
      return {
        ok: true,
        json: async () => ['தீனா', 'தின'],
      };
    });
    vi.stubGlobal('fetch', mockFetch);

    const first = await suggestSpellings('dheena', 'ta');
    expect(first).toEqual(['தீனா', 'தின']);
    expect(fetchCalls).toBe(1);

    // Cache hit: fetch should NOT be called again
    const cached = await suggestSpellings('Dheena', 'ta');
    expect(cached).toEqual(['தீனா', 'தின']);
    expect(fetchCalls).toBe(1);

    vi.unstubAllGlobals();
    setServerUrlForTest(undefined);
  });

  test('returns [] on non-200 responses', async () => {
    clearXlitCache();
    setServerUrlForTest('https://xlit.example.com');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));
    expect(await suggestSpellings('servererror', 'ta')).toEqual([]);
    vi.unstubAllGlobals();
    setServerUrlForTest(undefined);
  });

  test('returns [] on fetch abort or timeout without throwing', async () => {
    clearXlitCache();
    setServerUrlForTest('https://xlit.example.com');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('The operation was aborted.', 'AbortError'))
    );
    expect(await suggestSpellings('abortedword', 'ta')).toEqual([]);
    vi.unstubAllGlobals();
    setServerUrlForTest(undefined);
  });

  test('calls Google Input Tools cloud model when no custom server URL is configured', async () => {
    clearXlitCache();
    setServerUrlForTest(undefined);
    let calledUrl = '';
    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      calledUrl = url;
      return {
        ok: true,
        json: async () => [
          'SUCCESS',
          [
            [
              'namaskara',
              ['ನಮಸ್ಕಾರ', 'ನಮಸ್ಕರ', 'ನಮಸ್ಕಾರಾ'],
              [],
              {},
            ],
          ],
        ],
      };
    });
    vi.stubGlobal('fetch', mockFetch);

    const candidates = await suggestSpellings('namaskara', 'kn');
    expect(candidates).toEqual(['ನಮಸ್ಕಾರ', 'ನಮಸ್ಕರ', 'ನಮಸ್ಕಾರಾ']);
    expect(calledUrl).toContain('https://inputtools.google.com/request?text=namaskara&itc=kn-t-i0-und');

    vi.unstubAllGlobals();
  });
});

describe('personal dictionary (IndexedDB)', () => {
  test('setUserWord, getUserWord, listUserWords, and deleteUserWord persist through fake-indexeddb', async () => {
    await setUserWord('ta', 'kamal', 'கமல்');
    expect(await getUserWord('ta', 'kamal')).toBe('கமல்');
    expect(await getUserWord('ta', 'KAMAL')).toBe('கமல்');

    const list = await listUserWords('ta');
    expect(list.some((entry) => entry.word === 'kamal' && entry.native === 'கமல்')).toBe(true);

    await deleteUserWord('ta', 'kamal');
    expect(await getUserWord('ta', 'kamal')).toBeUndefined();
    const listAfter = await listUserWords('ta');
    expect(listAfter.some((entry) => entry.word === 'kamal')).toBe(false);
  });
});

describe('translit hook with user dictionary', () => {
  test('user dictionary entry wins over COMMON_WORDS and rules; with none set, behavior is unchanged', () => {
    // Normal COMMON_WORDS behavior
    expect(transliterateWord('amma', 'ta')).toBe('அம்மா');

    // Override with user dictionary
    setUserDictionary('ta', new Map([['amma', 'அம்மா_custom']]));
    expect(isDictionaryWord('amma', 'ta')).toBe(true);
    expect(transliterateWord('amma', 'ta')).toBe('அம்மா_custom');

    // Word not in COMMON_WORDS
    setUserDictionary('ta', new Map([['customhero', 'கஸ்டம்']]));
    expect(transliterateWord('customhero', 'ta')).toBe('கஸ்டம்');

    // Reset user dictionary -> original behavior restored
    setUserDictionary('ta', null);
    expect(transliterateWord('amma', 'ta')).toBe('அம்மா');
  });
});

describe('Field suggestion replacement logic', () => {
  test('canApplySuggestion checks boundaries and slice match', () => {
    const text = 'hello தீன world';
    expect(canApplySuggestion(text, 6, 'தீன')).toBe(true);
    expect(canApplySuggestion(text, 6, 'wrong')).toBe(false);
    expect(canApplySuggestion(text, -1, 'தீன')).toBe(false);
    expect(canApplySuggestion(text, 100, 'தீன')).toBe(false);
  });

  test('applySuggestion replaces word and adjusts caret offset correctly', () => {
    const text = 'hello தீன world';
    // 'தீன' is 2 characters, 'தீனா' is 3 characters (+1 length diff)
    const res = applySuggestion(text, 6, 'தீன', 'தீனா', 9);
    expect(res).not.toBeNull();
    expect(res?.newText).toBe('hello தீனா world');
    expect(res?.newCaret).toBe(10);

    // Invalid position or text returns null
    expect(applySuggestion(text, 6, 'mismatch', 'தீனா', 9)).toBeNull();
  });
});

describe('translate module', () => {
  test('translateText returns original string if text is empty or fromLang === toLang', async () => {
    expect(await translateText('', 'kn', 'en')).toBe('');
    expect(await translateText('   ', 'kn', 'en')).toBe('   ');
    expect(await translateText('ನಮಸ್ಕಾರ', 'kn', 'kn')).toBe('ನಮಸ್ಕಾರ');
  });

  test('translateText handles mocked API response and caching', async () => {
    const originalFetch = globalThis.fetch;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [[['Hello', 'ನಮಸ್ಕಾರ', null, null, 1]]],
    } as Response);
    globalThis.fetch = fetchMock;

    try {
      const translated = await translateText('ನಮಸ್ಕಾರ', 'kn', 'en');
      expect(translated).toBe('Hello');

      // Second call should hit in-memory cache without calling fetch again
      const cached = await translateText('ನಮಸ್ಕಾರ', 'kn', 'en');
      expect(cached).toBe('Hello');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('translateScene translates heading, synopsis and block texts', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      const q = new URL(url).searchParams.get('q') || '';
      return {
        ok: true,
        json: async () => [[[q + ' (en)', q]]],
      } as Response;
    });

    try {
      const scene = {
        id: 'sc-1',
        heading: 'INT. ROOM - DAY',
        synopsis: 'A hero enters',
        blocks: [
          { id: 'b1', type: 'action' as const, text: 'Raju walks in' },
          { id: 'b2', type: 'dialogue' as const, text: 'Hello world' },
        ],
        memoIds: [],
        photoIds: [],
        ink: [],
      };

      const result = await translateScene(scene, 'kn', 'en');
      expect(result.heading).toBe('INT. ROOM - DAY (en)');
      expect(result.synopsis).toBe('A hero enters (en)');
      expect(result.blocks[0].text).toBe('Raju walks in (en)');
      expect(result.blocks[1].text).toBe('Hello world (en)');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('translateScript clones and translates all fields to target language', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      const q = new URL(url).searchParams.get('q') || '';
      return {
        ok: true,
        json: async () => [[['Trans: ' + q, q]]],
      } as Response;
    });

    try {
      const script = sampleScript();
      const translated = await translateScript(script, 'en');

      expect(translated.id).not.toBe(script.id);
      expect(translated.language).toBe('en');
      expect(translated.title).toContain('(English)');
      expect(translated.scenes.length).toBe(script.scenes.length);
      expect(translated.scenes[0].heading).toContain('Trans:');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

