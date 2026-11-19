import 'fake-indexeddb/auto';
import { describe, expect, test, beforeEach, vi, afterEach } from 'vitest';

// Screenplay & Parsing
import {
  cycleType,
  nextType,
  parseHeading,
  eighths,
  pageCount,
  checkCharacterConsistency,
  renameCharacter,
  findAll,
  replaceAll,
  detectScript,
  generateShotList,
  convertTreatmentToScenes,
  breakdown,
  visualWidth,
  DEFAULT_CALIBRATION,
} from '../screenplay';

// Transliteration & Phonetics
import {
  transliterate,
} from '../translit';
import {
  convertBeforeBoundary,
  convertAll,
  convertTrailing,
} from '../translitInput';
import {
  indicToLatin,
  convertIndicToIndic,
  adaptTextForSpeech,
} from '../phonetic';

// Suggestions & Server Integration
import {
  suggestSpellings,
  setServerUrlForTest,
  clearXlitCache,
} from '../xlitServer';
import {
  canApplySuggestion,
  applySuggestion,
} from '../fieldSuggestion';

// Database & Persistence
import {
  saveScript,
  getScript,
  listScripts,
  deleteScript,
  loadSettings,
  saveSettings,
  getUserWord,
  setUserWord,
  listUserWords,
  deleteUserWord,
  putMedia,
  getMedia,
  listMedia,
  deleteMedia,
} from '../db';

// Security, Backups & Exporters
import {
  encryptJSON,
  decryptJSON,
} from '../backup';
import {
  toFountain,
  toPlainText,
  breakdownCSV,
  titlePageHTML,
} from '../exporters';

// Ink, Gestures & Handwriting Benchmark
import {
  isScratchOut,
  applyScratch,
} from '../ink';
import {
  calculateCER,
  calculateWER,
} from '../benchmark';

// Speech & Audio Chunking
import {
  splitForSpeech,
  TTS_LANG_CODES,
} from '../tts';
import { pickVoice } from '../speak';

import type { Script, Stroke, Lang, MediaItem } from '../types';

// Standard mock script generator with valid screenplay structure
function createTestScript(overrides?: Partial<Script>): Script {
  return {
    id: 'test-script-' + Math.random().toString(36).slice(2, 8),
    title: 'The Integrity Chronicles',
    language: 'ta',
    stage: 'screenplay',
    revisionColor: 'white',
    titlePage: {
      title: 'The Integrity Chronicles',
      writtenBy: 'Test Suite Lead',
      director: 'Visionary Director',
      logoUrl: '',
      basedOn: '',
      contact: 'test@cine-ezhuthu.local',
      draftDate: '2026-11-19',
    },
    scenes: [
      {
        id: 'scene-1',
        heading: 'INT. COFFEE SHOP - DAY',
        synopsis: 'Arun meets a mysterious contact.',
        blocks: [
          { id: 'b-1', type: 'action', text: 'ARUN sips hot filter coffee. Rain beats against the glass.' },
          { id: 'b-2', type: 'character', text: 'ARUN' },
          { id: 'b-3', type: 'parenthetical', text: '(whispering)' },
          { id: 'b-4', type: 'dialogue', text: 'இங்கே யாரும் வர மாட்டாங்க.' },
          { id: 'b-5', type: 'transition', text: 'CUT TO:' },
        ],
        memoIds: [],
        photoIds: [],
        ink: [],
      },
    ],
    characters: [
      { name: 'ARUN', description: 'Protagonist, investigator' },
    ],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('=== SCREENPLAY ENGINE INTEGRITY & BOUNDARY CASES ===', () => {
  test('cycleType traverses all valid element types in exact cyclic order', () => {
    // Action -> Character -> Dialogue -> Parenthetical -> Transition -> Action
    expect(cycleType('action')).toBe('character');
    expect(cycleType('character')).toBe('dialogue');
    expect(cycleType('dialogue')).toBe('parenthetical');
    expect(cycleType('parenthetical')).toBe('transition');
    expect(cycleType('transition')).toBe('action');

    // Reverse cycling with Tab backwards
    expect(cycleType('action', true)).toBe('transition');
    expect(cycleType('transition', true)).toBe('parenthetical');
  });

  test('nextType handles intelligent screenplay transitions on enter', () => {
    expect(nextType('character')).toBe('dialogue');
    expect(nextType('parenthetical')).toBe('dialogue');
    expect(nextType('dialogue')).toBe('character');
    expect(nextType('transition')).toBe('action');
    expect(nextType('action')).toBe('action');
  });

  test('parseHeading parses standard, non-standard, multilingual, and edge-case sluglines', () => {
    // Standard Day
    const h1 = parseHeading('INT. POLICE STATION - DAY');
    expect(h1.intExt).toBe('INT');
    expect(h1.location).toBe('POLICE STATION');
    expect(h1.time).toBe('DAY');
    expect(h1.timeNormalized).toBe('DAY');

    // Ext Night with complex location
    const h2 = parseHeading('EXT. OLD CHENNAI - HARBOUR ROAD - NIGHT');
    expect(h2.intExt).toBe('EXT');
    expect(h2.location).toBe('OLD CHENNAI - HARBOUR ROAD');
    expect(h2.timeNormalized).toBe('NIGHT');

    // INT./EXT. composite
    const h3 = parseHeading('INT./EXT. CAR - CONTINUOUS');
    expect(h3.intExt).toBe('INT./EXT');
    expect(h3.location).toBe('CAR');
    expect(h3.timeNormalized).toBe('CONTINUOUS');

    // Regional language slugline (Tamil உள்/வெளி)
    const h4 = parseHeading('உள். வீடு - இரவு');
    expect(h4.intExt).toBe('உள்');
    expect(h4.location).toBe('வீடு');
    expect(h4.timeNormalized).toBe('NIGHT');

    // Malformed slugline (no time)
    const h5 = parseHeading('INT. WAREHOUSE');
    expect(h5.intExt).toBe('INT');
    expect(h5.location).toBe('WAREHOUSE');
    expect(h5.time).toBe('');
  });

  test('eighths calculates standard cinema fractional page lengths accurately', () => {
    // Minimum boundary: 0 pages formats as 1/8 (standard production minimum)
    expect(eighths(0)).toBe('1/8');
    expect(eighths(0.125)).toBe('1/8');
    expect(eighths(0.5)).toBe('4/8');
    expect(eighths(0.875)).toBe('7/8');
    expect(eighths(1.0)).toBe('1');
    expect(eighths(1.375)).toBe('1 3/8');
    expect(eighths(8.0)).toBe('8');
    expect(eighths(8.375)).toBe('8 3/8');
  });

  test('pageCount calculates accurate pagination for empty, standard and massive scripts', () => {
    // Empty script
    const emptyScript = createTestScript({ scenes: [] });
    const emptyRes = pageCount(emptyScript, DEFAULT_CALIBRATION);
    expect(emptyRes.pages).toBe(0);
    expect(emptyRes.minutes).toBe(0);

    // Standard script
    const stdScript = createTestScript();
    const stdRes = pageCount(stdScript, DEFAULT_CALIBRATION);
    expect(stdRes.pages).toBeGreaterThan(0);
    expect(stdRes.perScene.length).toBe(1);

    // Massive 50-scene script
    const bigScenes = Array.from({ length: 50 }, (_, i) => ({
      id: `scene-${i}`,
      heading: `INT. ROOM ${i} - DAY`,
      synopsis: `Scene ${i} synopsis`,
      blocks: [
        { id: `b-${i}-1`, type: 'action' as const, text: 'A long sequence of descriptive actions occurring in this scene.' },
        { id: `b-${i}-2`, type: 'character' as const, text: 'CHARACTER' },
        { id: `b-${i}-3`, type: 'dialogue' as const, text: 'This is dialogue spanning multiple emotional beats.' },
      ],
      memoIds: [],
      photoIds: [],
      ink: [],
    }));
    const massiveScript = createTestScript({ scenes: bigScenes });
    const massiveRes = pageCount(massiveScript, DEFAULT_CALIBRATION);
    expect(massiveRes.pages).toBeGreaterThan(5);
    expect(massiveRes.perScene.length).toBe(50);
  });

  test('visualWidth accounts for Indian unicode characters vs ASCII monospace', () => {
    const ascii = 'Hello World';
    const tamil = 'வணக்கம் உலகம்';
    const malayalam = 'നമസ്കാരം ലോകമേ';

    expect(visualWidth(ascii, DEFAULT_CALIBRATION)).toBe(ascii.length);
    // Complex Indic graphemes return calibrated widths
    expect(visualWidth(tamil, DEFAULT_CALIBRATION)).toBeGreaterThan(0);
    expect(visualWidth(malayalam, DEFAULT_CALIBRATION)).toBeGreaterThan(0);
  });

  test('checkCharacterConsistency flags subtle spelling typos and near-matches', () => {
    const script = createTestScript({
      characters: [
        { name: 'KARTHIK', description: 'Hero' },
      ],
      scenes: [
        {
          id: 's1',
          heading: 'INT. OFFICE - DAY',
          synopsis: '',
          memoIds: [],
          photoIds: [],
          ink: [],
          blocks: [
            { id: 'b1', type: 'character', text: 'KARTHIK' },
            { id: 'b2', type: 'dialogue', text: 'Hello' },
            // Slight typo: "KARTIK" (distance 1)
            { id: 'b3', type: 'character', text: 'KARTIK' },
            { id: 'b4', type: 'dialogue', text: 'Yes?' },
          ],
        },
      ],
    });

    const issues = checkCharacterConsistency(script);
    expect(issues.length).toBeGreaterThanOrEqual(1);
    const hasMatch = issues.some((iss) =>
      iss.canonical === 'KARTHIK' && iss.variants.some((v) => v.name === 'KARTIK')
    );
    expect(hasMatch).toBe(true);
  });

  test('renameCharacter updates all cues across scenes cleanly', () => {
    const script = createTestScript();
    const updated = renameCharacter(script, 'ARUN', 'VIJAY');

    // Check scene blocks
    const characterBlocks = updated.scenes[0].blocks.filter((b) => b.type === 'character');
    expect(characterBlocks[0].text).toBe('VIJAY');
  });

  test('findAll and replaceAll handle case sensitivity and empty queries', () => {
    const script = createTestScript();

    // Find without case sensitivity: matches both heading (COFFEE SHOP) and b-1 (hot filter coffee)
    const matches = findAll(script, 'coffee', false);
    expect(matches.length).toBe(2);
    expect(matches.some((m) => m.blockId === 'heading')).toBe(true);
    expect(matches.some((m) => m.blockId === 'b-1')).toBe(true);

    // Find with case sensitivity
    const caseMatches = findAll(script, 'COFFEE', true);
    expect(caseMatches.length).toBe(1); // 'INT. COFFEE SHOP - DAY' in heading

    // Empty query returns nothing
    expect(findAll(script, '', false)).toEqual([]);

    // Replace All
    const { script: replaced, count } = replaceAll(script, 'coffee', 'chai', false);
    expect(count).toBeGreaterThanOrEqual(1);
    const actionBlock = replaced.scenes[0].blocks.find((b) => b.id === 'b-1')!;
    expect(actionBlock.text).toContain('hot filter chai');
  });

  test('generateShotList infers screenplay camera directions accurately', () => {
    const scene = {
      id: 's1',
      heading: 'EXT. TEMPLE - DAY',
      synopsis: '',
      memoIds: [],
      photoIds: [],
      ink: [],
      blocks: [
        { id: '2', type: 'action' as const, text: 'Devotees gather by the temple pond.' },
        { id: '4', type: 'character' as const, text: 'DEVOTEE' },
        { id: '5', type: 'dialogue' as const, text: 'The gates are opening.' },
      ],
    };

    const shots = generateShotList(scene);
    expect(shots.length).toBeGreaterThanOrEqual(1);
    // EXT scene creates Establishing Wide Shot (EWS)
    expect(shots[0].type).toBe('EWS');
    expect(shots[0].subject).toBe('TEMPLE');
  });

  test('convertTreatmentToScenes parses treatment scenes into screenplay scene objects', () => {
    const treatment = {
      id: 't-1',
      title: 'Action Treatment',
      language: 'ta' as Lang,
      logline: 'An exciting thriller.',
      synopsis: 'A cop goes rogue.',
      characters: ['ARUN', 'VIKRAM'],
      scenes: [
        {
          id: 'ts-1',
          slug: 'INT. HOSPITAL - NIGHT',
          location: 'HOSPITAL',
          time: 'NIGHT',
          characters: ['ARUN'],
          description: 'The corridor is dead silent. A solitary nurse walks past.',
        },
        {
          id: 'ts-2',
          slug: 'EXT. CITY ROAD - CONTINUOUS',
          location: 'CITY ROAD',
          time: 'CONTINUOUS',
          characters: ['VIKRAM'],
          description: 'Rain pours over speeding taxis.',
        },
      ],
    };

    const scenes = convertTreatmentToScenes(treatment);
    expect(scenes.length).toBe(2);
    expect(scenes[0].heading).toBe('INT. HOSPITAL - NIGHT');
    expect(scenes[0].synopsis).toBe('The corridor is dead silent. A solitary nurse walks past.');
    expect(scenes[1].heading).toBe('EXT. CITY ROAD - CONTINUOUS');
  });

  test('breakdown aggregates scene metadata, cast, locations, and time of day', () => {
    const script = createTestScript();
    const data = breakdown(script, DEFAULT_CALIBRATION);
    expect(data.length).toBe(1);
    expect(data[0].scene).toBe(1);
    expect(data[0].characters).toContain('ARUN');
    expect(data[0].intExt).toBe('INT');
    expect(data[0].time).toBe('DAY');
    expect(data[0].location).toBe('COFFEE SHOP');
  });
});

describe('=== TRANSLITERATION ENGINE INTEGRITY & MULTILINGUAL ACCURACY ===', () => {
  test('handles all 6 Indic languages accurately with compound consonants and vowels', () => {
    // Malayalam: Chillu consonants, Koottaksharam
    expect(transliterate('keralam', 'ml')).toBe('കേരളം');
    expect(transliterate('njan', 'ml')).toBe('ഞാൻ');
    expect(transliterate('pachakkallu', 'ml')).toBe('പച്ചക്കല്ലു');

    // Tamil: Chilled, Aytham, Grantha consonants
    expect(transliterate('vanakkam', 'ta')).toBe('வணக்கம்');
    expect(transliterate('dheena', 'ta')).toBe('தீனா');
    expect(transliterate('srividhya', 'ta')).toBe('ஸ்ரீவித்யா');
    expect(transliterate('cinema', 'ta')).toBe('சினிமா');

    // Telugu: Polu, Vattulu
    expect(transliterate('namaskaram', 'te')).toBe('నమస్కారం');
    expect(transliterate('chiranjeevi', 'te')).toBe('చిరంజీవి');

    // Kannada: Ottakshara
    expect(transliterate('namaskara', 'kn')).toBe('ನಮಸ್ಕಾರ');
    expect(transliterate('bengaluru', 'kn')).toBe('ಬೆಂಗಳೂರು');

    // Hindi: Nukta, Matras, Halant
    expect(transliterate('namaste', 'hi')).toBe('नमस्ते');
    expect(transliterate('dost', 'hi')).toBe('दोस्त');

    // Odia: Yuktakshara
    expect(transliterate('namaskar', 'or')).toBe('ନମସ୍କାର');
    expect(transliterate('odisha', 'or')).toBe('ଓଡ଼ିଶା');

    // English passthrough
    expect(transliterate('Screenplay Dialogue', 'en')).toBe('Screenplay Dialogue');
  });

  test('detectScript detects language of native and mixed scripts', () => {
    expect(detectScript('നമസ്കാരം')).toBe('ml');
    expect(detectScript('வணக்கம்')).toBe('ta');
    expect(detectScript('నమస్కారం')).toBe('te');
    expect(detectScript('ನಮಸ್ಕಾರ')).toBe('kn');
    expect(detectScript('नमस्ते')).toBe('hi');
    expect(detectScript('ନମସ୍କାର')).toBe('or');
    expect(detectScript('Hello World')).toBe('en');
    expect(detectScript('வணக்கம் Hello')).toBe('mixed');
  });

  test('convertBeforeBoundary only converts on boundary characters and handles caret math', () => {
    // Typed space after word
    const r1 = convertBeforeBoundary('amma ', 5, 'ta');
    expect(r1).not.toBeNull();
    expect(r1!.value).toBe('அம்மா ');
    expect(r1!.caret).toBe('அம்மா '.length);

    // Typed comma
    const r2 = convertBeforeBoundary('sari,', 5, 'ta');
    expect(r2).not.toBeNull();
    expect(r2!.value).toBe('சரி,');

    // No conversion if still typing inside word
    const r3 = convertBeforeBoundary('amm', 3, 'ta');
    expect(r3).toBeNull();

    // Respects shouldSkip callback (e.g. UPPERCASE camera directions)
    const r4 = convertBeforeBoundary('INT. veedu ', 11, 'ta', (w) => w === w.toUpperCase());
    expect(r4).not.toBeNull();
    expect(r4!.value).toBe('INT. வீடு ');
  });

  test('convertAll processes pasted blocks with mixed uppercase and punctuation', () => {
    const raw = 'ARUN: nalla padam da! INT. COFFEE SHOP.';
    const converted = convertAll(raw, 'ta', (w) => w === w.toUpperCase() && w.length > 1);
    expect(converted).toContain('ARUN:');
    expect(converted).toContain('நல்ல படம்');
    expect(converted).toContain('INT. COFFEE SHOP.');
  });

  test('convertTrailing flushes remaining word on blur or enter without trailing space', () => {
    const r = convertTrailing('padam', 5, 'ta');
    expect(r).not.toBeNull();
    expect(r!.value).toBe('படம்');
  });

  test('handles extreme inputs: 10,000+ characters, emojis, and special punctuation without throwing', () => {
    const hugeString = 'amma '.repeat(2000);
    expect(() => transliterate(hugeString, 'ta')).not.toThrow();

    const emojiString = '🚀 🔥 nalla padam! 🎬 ❤️';
    const res = transliterate(emojiString, 'ta');
    expect(res).toContain('🚀');
    expect(res).toContain('நல்ல படம்!');
    expect(res).toContain('🎬');
  });
});

describe('=== PERSONAL DICTIONARY & SUGGESTIONS INTEGRITY ===', () => {
  beforeEach(() => {
    clearXlitCache();
    setServerUrlForTest(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('canApplySuggestion and applySuggestion maintain atomic caret safety', () => {
    // "avan solli நல்ல aachu" -> "நல்ல" starts at index 11
    const textWithNative = 'avan solli நல்ல aachu';
    const start = 11;
    const conv = 'நல்ல';
    const cand = 'நல்லா';

    // Text matches at position
    expect(canApplySuggestion(textWithNative, start, conv)).toBe(true);

    // Text modified before applying suggestion -> must abort safely
    expect(canApplySuggestion('avan solli KEDUTHA aachu', start, conv)).toBe(false);

    // Applying suggestion replaces exactly that word and shifts caret
    const applied = applySuggestion(textWithNative, start, conv, cand, 15);
    expect(applied).not.toBeNull();
    expect(applied!.newText).toBe('avan solli நல்லா aachu');
    expect(applied!.newCaret).toBe(15 + (cand.length - conv.length));
  });

  test('suggestSpellings uses Google Cloud Input Tools API when no custom server is specified', async () => {
    const mockGoogleResponse = [
      'SUCCESS',
      [
        [
          'dheena',
          ['தீனா', 'தின', 'தீன'],
          [],
          { annotation: ['dheena'] },
        ],
      ],
    ];

    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => mockGoogleResponse,
    })));

    const cands = await suggestSpellings('dheena', 'ta');
    expect(cands).toEqual(['தீனா', 'தின', 'தீன']);

    // Second call must be served instantly from memory cache without new network fetch
    const fetchSpy = vi.mocked(fetch);
    fetchSpy.mockClear();
    const cachedCands = await suggestSpellings('dheena', 'ta');
    expect(cachedCands).toEqual(['தீனா', 'தின', 'தீன']);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test('suggestSpellings handles network failure and offline mode gracefully', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('Failed to fetch');
    }));

    // Must return empty array without unhandled rejections
    const cands = await suggestSpellings('randomword', 'ta');
    expect(cands).toEqual([]);
  });
});

describe('=== DATABASE & INDEXEDDB PERSISTENCE INTEGRITY ===', () => {
  test('saves, retrieves, updates, and deletes script records idempotently', async () => {
    const script = createTestScript();

    // 1. Save
    await saveScript(script);

    // 2. Retrieve
    const fetched = await getScript(script.id);
    expect(fetched).not.toBeNull();
    expect(fetched!.title).toBe(script.title);
    expect(fetched!.scenes.length).toBe(1);

    // 3. List
    const all = await listScripts();
    expect(all.some((s) => s.id === script.id)).toBe(true);

    // 4. Update
    script.title = 'Updated Title';
    await saveScript(script);
    const updated = await getScript(script.id);
    expect(updated!.title).toBe('Updated Title');

    // 5. Delete
    await deleteScript(script.id);
    const deleted = await getScript(script.id);
    expect(deleted).toBeUndefined();
  });

  test('manages user personal dictionary words across languages', async () => {
    const lang: Lang = 'ta';
    await setUserWord(lang, 'rajini', 'ரஜினி');
    await setUserWord(lang, 'kamal', 'கமல்');

    // Retrieve single
    const word1 = await getUserWord(lang, 'rajini');
    expect(word1).toBe('ரஜினி');

    // List words
    const list = await listUserWords(lang);
    expect(list.length).toBeGreaterThanOrEqual(2);
    expect(list.some((w) => w.word === 'rajini' && w.native === 'ரஜினி')).toBe(true);

    // Delete word
    await deleteUserWord(lang, 'rajini');
    const wordAfterDelete = await getUserWord(lang, 'rajini');
    expect(wordAfterDelete).toBeUndefined();
  });

  test('loads and saves app settings with fallback defaults', async () => {
    const settings = await loadSettings();
    expect(settings).toBeDefined();
    expect(settings.transliterate).toBeDefined();

    const customSettings = {
      ...settings,
      padHeight: 250,
      handPreference: 'left' as const,
    };
    await saveSettings(customSettings);

    const reloaded = await loadSettings();
    expect(reloaded.padHeight).toBe(250);
    expect(reloaded.handPreference).toBe('left');
  });

  test('stores, retrieves, and deletes binary media blobs', async () => {
    const testBlob = new Blob(['sample audio / ink data'], { type: 'text/plain' });
    const mediaItem: MediaItem = {
      id: 'media-test-123',
      scriptId: 'script-xyz',
      kind: 'memo',
      name: 'voice memo 1',
      blob: testBlob,
      createdAt: Date.now(),
    };

    await putMedia(mediaItem);

    const retrieved = await getMedia(mediaItem.id);
    expect(retrieved).not.toBeUndefined();
    expect(retrieved!.blob.size).toBe(testBlob.size);

    const mediaList = await listMedia('script-xyz');
    expect(mediaList.some((m) => m.id === mediaItem.id)).toBe(true);

    await deleteMedia(mediaItem.id);
    const afterDelete = await getMedia(mediaItem.id);
    expect(afterDelete).toBeUndefined();
  });
});

describe('=== BACKUP SECURITY & EXPORTER INTEGRITY ===', () => {
  test('encryptJSON and decryptJSON protect data with AES-GCM and reject bad passwords', async () => {
    const sensitiveData = {
      secretScript: 'Confidential Climax Scene',
      budget: 50000000,
    };
    const password = 'StrongPassword!#2026';

    const encryptedBlob = await encryptJSON(sensitiveData, password);
    expect(encryptedBlob).toBeInstanceOf(Blob);
    expect(encryptedBlob.size).toBeGreaterThan(32);

    // Decrypt with correct password
    const decrypted = await decryptJSON(encryptedBlob, password);
    expect(decrypted).toEqual(sensitiveData);

    // Decrypt with WRONG password must fail cleanly
    await expect(decryptJSON(encryptedBlob, 'WrongPassword123')).rejects.toThrow();
  });

  test('toFountain generates industry-standard Fountain syntax with scene headers and cues', () => {
    const script = createTestScript();
    const fountain = toFountain(script);

    expect(fountain).toContain('Title: The Integrity Chronicles');
    expect(fountain).toContain('Credit: Written by');
    expect(fountain).toContain('Author: Test Suite Lead');
    expect(fountain).toContain('INT. COFFEE SHOP - DAY');
    expect(fountain).toContain('ARUN');
    expect(fountain).toContain('(whispering)');
    expect(fountain).toContain('இங்கே யாரும் வர மாட்டாங்க.');
  });

  test('toPlainText generates clean human-readable script text with indentation', () => {
    const script = createTestScript();
    const plain = toPlainText(script);

    expect(plain).toContain('*1. INT. COFFEE SHOP - DAY*');
    expect(plain).toContain('*ARUN*');
    expect(plain).toContain('_(whispering)_');
    expect(plain).toContain('இங்கே யாரும் வர மாட்டாங்க.');
  });

  test('breakdownCSV produces valid RFC-4180 escaped CSV data', () => {
    const script = createTestScript();
    const csv = breakdownCSV(script, DEFAULT_CALIBRATION);

    expect(csv).toContain('Scene,INT/EXT,Location,Day/Night,Pages,Characters');
    expect(csv).toContain('INT');
    expect(csv).toContain('COFFEE SHOP');
    expect(csv).toContain('DAY');
    expect(csv).toContain('ARUN');
  });

  test('titlePageHTML renders safe, well-formed HTML without script injection', () => {
    const script = createTestScript({
      title: '<script>alert("hack")</script>TITLE',
      titlePage: {
        title: '<script>alert("hack")</script>TITLE',
        writtenBy: 'Screenwriter',
        director: '',
        logoUrl: '',
        basedOn: '',
        contact: '',
        draftDate: '',
      },
    });
    const html = titlePageHTML(script);
    expect(html).toContain('TITLE');
    expect(html).not.toContain('<script>alert');
  });
});

describe('=== INK GESTURES & HANDWRITING BENCHMARK INTEGRITY ===', () => {
  test('isScratchOut detects zigzag strike-through gestures on canvas', () => {
    // Existing base strokes that represent handwritten words on canvas
    const baseStroke: Stroke = {
      points: [
        [50, 50, 0],
        [120, 50, 50],
      ],
      color: '#000',
      width: 2,
    };

    // A horizontal zigzag gesture directly overlapping the base stroke
    const points: [number, number, number][] = [];
    let t = 100;
    for (let i = 0; i < 12; i++) {
      const x = 50 + (i % 2 === 0 ? 0 : 70);
      const y = 48 + (i % 2 === 0 ? -4 : 4);
      points.push([x, y, t]);
      t += 20;
    }
    const scratchStroke: Stroke = { points, color: '#f00', width: 3 };

    const detected = isScratchOut(scratchStroke, [baseStroke]);
    expect(detected).toBe(true);

    // Regular straight vertical stroke (NOT a scratch)
    const regularStroke: Stroke = {
      points: [
        [10, 10, 0],
        [12, 25, 20],
        [15, 45, 40],
        [18, 70, 60],
      ],
      color: '#000',
      width: 2,
    };
    expect(isScratchOut(regularStroke, [baseStroke])).toBe(false);

    // Applying scratch removes struck-out strokes
    const remaining = applyScratch(scratchStroke, [baseStroke]);
    expect(remaining.length).toBe(0);
  });

  test('calculateCER and calculateWER compute accurate error rates with Levenshtein metrics', () => {
    // Identical strings -> 0% error
    expect(calculateCER('வணக்கம்', 'வணக்கம்')).toBe(0);
    expect(calculateWER('nalla padam', 'nalla padam')).toBe(0);

    // Completely disjoint strings -> 100% error
    expect(calculateCER('abc', 'xyz')).toBe(1);
    expect(calculateWER('hello world', 'goodbye friend')).toBe(1);

    // Single character substitution: hypothesis 'bat', groundTruth 'cat'
    const cer = calculateCER('bat', 'cat');
    expect(cer).toBeCloseTo(1 / 3, 2);

    // Word additions / deletions: hypothesis 'one three', groundTruth 'one two three'
    const wer = calculateWER('one three', 'one two three');
    expect(wer).toBeCloseTo(1 / 3, 2);

    // Empty references
    expect(calculateCER('', '')).toBe(0);
    expect(calculateWER('', '')).toBe(0);
  });
});

describe('=== SPEECH SYNTHESIS, PHONETICS & AUDIO CHUNKING INTEGRITY ===', () => {
  test('splitForSpeech divides long multilingual dialogue cleanly at sentence boundaries', () => {
    const longText = 'ഇത് ആദ്യത്തെ രംഗം ആണ്. അദ്ദേഹം മെല്ലെ നടന്നു. എന്താണ് കാര്യം? ഒന്നുമില്ല!';
    const chunks = splitForSpeech(longText, 50);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= 50)).toBe(true);
    // Preserves all content
    expect(chunks.join(' ').replace(/\s+/g, ' ')).toBe(longText.replace(/\s+/g, ' '));
  });

  test('splitForSpeech handles strings with no punctuation by splitting on words', () => {
    const words = 'word1 word2 word3 word4 word5 word6 word7 word8 word9 word10';
    const chunks = splitForSpeech(words, 30);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= 30)).toBe(true);
  });

  test('TTS_LANG_CODES covers all supported regional cinema languages', () => {
    expect(TTS_LANG_CODES.ml).toBe('ml-IN');
    expect(TTS_LANG_CODES.ta).toBe('ta-IN');
    expect(TTS_LANG_CODES.te).toBe('te-IN');
    expect(TTS_LANG_CODES.kn).toBe('kn-IN');
    expect(TTS_LANG_CODES.hi).toBe('hi-IN');
    expect(TTS_LANG_CODES.or).toBe('or-IN');
    expect(TTS_LANG_CODES.en).toBe('en-IN');
  });

  test('pickVoice prioritizes exact locale over generic fallback', () => {
    const mockVoices = [
      { name: 'Generic Tamil', lang: 'ta' },
      { name: 'Google தமிழ் India', lang: 'ta-IN' },
      { name: 'English UK', lang: 'en-GB' },
    ] as SpeechSynthesisVoice[];

    const chosen = pickVoice(mockVoices, 'ta-IN');
    expect(chosen).not.toBeNull();
    expect(chosen!.name).toBe('Google தமிழ் India');
  });

  test('indicToLatin and convertIndicToIndic convert between regional Indian scripts accurately', () => {
    // Tamil to Latin
    const latinFromTamil = indicToLatin('வணக்கம்');
    expect(latinFromTamil.length).toBeGreaterThan(0);
    expect(latinFromTamil.toLowerCase()).toContain('vanakkam');

    // Malayalam to Tamil script transliteration
    const tamilFromMalayalam = convertIndicToIndic('നമസ്കാരം', 'ta');
    expect(tamilFromMalayalam.length).toBeGreaterThan(0);
    expect(detectScript(tamilFromMalayalam)).toBe('ta');
  });

  test('adaptTextForSpeech formats Indic dialogue phonetically when requested in English', () => {
    const indicText = 'നമസ്കാരം';
    const adapted = adaptTextForSpeech(indicText, 'en');
    expect(adapted.length).toBeGreaterThan(0);
    expect(detectScript(adapted)).toBe('en');
  });
});
