import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  ALL_SUPPORTED_LANGS,
  checkModel,
  deleteModel,
  downloadModel,
  downloadSelectedModels,
  getModelStates,
  getPreferredLanguages,
  setPreferredLanguages,
} from '../mlkitModels';
import {
  capacitorMlKitRecognizer,
  ModelNotDownloadedError,
  pickRecognizer,
  RecognitionUnavailable,
} from '../recognizer';
import { summarizeBenchmark, type BenchmarkResult } from '../benchmark';
import { savePendingInk, loadPendingInk, clearPendingInk } from '../db';
import { replaceInsertedRange, removeInsertedRange } from '../ink';
import { fullHTMLDocument } from '../exporters';
import { emptyScript } from '../sample';
import { MLKitDigitalInk } from '../../native/mlkitInk';
import * as platform from '../platform';

vi.mock('../../native/mlkitInk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../native/mlkitInk')>();
  return {
    ...actual,
    MLKitDigitalInk: {
      recognize: vi.fn(),
      isModelDownloaded: vi.fn(),
      downloadModel: vi.fn(),
      deleteModel: vi.fn(),
      getAvailableStorageMb: vi.fn(),
      printHtml: vi.fn(),
    },
  };
});

describe('ML Kit Digital Ink model manager & privacy controls', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    });
    vi.stubGlobal('navigator', { onLine: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test('supports all 7 required languages with native names and size metadata', () => {
    expect(ALL_SUPPORTED_LANGS).toEqual(['ml', 'ta', 'te', 'kn', 'hi', 'or', 'en']);
    const states = getModelStates();
    for (const lang of ALL_SUPPORTED_LANGS) {
      expect(states[lang].englishName.length).toBeGreaterThan(0);
      expect(states[lang].nativeName.length).toBeGreaterThan(0);
      expect(states[lang].estimatedSizeMb).toBeGreaterThan(10);
    }
  });

  test('persists preferred writing languages in localStorage', () => {
    setPreferredLanguages(['ta', 'ml', 'en']);
    expect(getPreferredLanguages()).toEqual(['ta', 'ml', 'en']);
  });

  test('prevents duplicate concurrent downloads for the same language', async () => {
    vi.spyOn(platform, 'isNativeApp').mockReturnValue(true);
    let resolveDownload!: (v: { downloaded: boolean }) => void;
    const dlSpy = vi.spyOn(MLKitDigitalInk, 'downloadModel').mockImplementation(
      () => new Promise((res) => { resolveDownload = res; }),
    );

    const p1 = downloadModel('ml');
    const p2 = downloadModel('ml');
    await vi.waitFor(() => expect(dlSpy).toHaveBeenCalledTimes(1));

    resolveDownload({ downloaded: true });
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(true);
    expect(r2).toBe(true);
    expect(getModelStates().ml.status).toBe('ready');
  });

  test('blocks downloads cleanly when offline and reports offline_required', async () => {
    vi.spyOn(platform, 'isNativeApp').mockReturnValue(true);
    vi.stubGlobal('navigator', { onLine: false });

    const ok = await downloadModel('ta');
    expect(ok).toBe(false);
    expect(getModelStates().ta.status).toBe('offline_required');
  });

  test('checkModel, downloadSelectedModels, and deleteModel update state accurately', async () => {
    vi.spyOn(platform, 'isNativeApp').mockReturnValue(true);
    vi.stubGlobal('navigator', { onLine: true });
    vi.spyOn(MLKitDigitalInk, 'isModelDownloaded').mockResolvedValue({ downloaded: false });
    vi.spyOn(MLKitDigitalInk, 'downloadModel').mockResolvedValue({ downloaded: true });
    vi.spyOn(MLKitDigitalInk, 'deleteModel').mockResolvedValue({ deleted: true });

    const before = await checkModel('te');
    expect(before).toBe(false);
    expect(getModelStates().te.status).toBe('missing');

    const batch = await downloadSelectedModels(['te', 'kn']);
    expect(batch.te).toBe(true);
    expect(batch.kn).toBe(true);
    expect(getModelStates().te.status).toBe('ready');

    const deleted = await deleteModel('te');
    expect(deleted).toBe(true);
    expect(getModelStates().te.status).toBe('missing');
  });

  test('capacitorMlKitRecognizer throws ModelNotDownloadedError when model is missing (never silent download)', async () => {
    vi.spyOn(MLKitDigitalInk, 'isModelDownloaded').mockResolvedValue({ downloaded: false });
    const dlSpy = vi.spyOn(MLKitDigitalInk, 'downloadModel');

    await expect(
      capacitorMlKitRecognizer.recognize(
        [{ color: '#000', width: 2, points: [[10, 10, 0], [20, 20, 10]] }],
        'ml',
        { width: 300, height: 150 },
      ),
    ).rejects.toBeInstanceOf(ModelNotDownloadedError);

    expect(dlSpy).not.toHaveBeenCalled();
  });

  test('capacitorMlKitRecognizer passes preContext, normalized dimensions, and NFC-normalizes output', async () => {
    vi.spyOn(MLKitDigitalInk, 'isModelDownloaded').mockResolvedValue({ downloaded: true });
    const recSpy = vi.spyOn(MLKitDigitalInk, 'recognize').mockResolvedValue({
      candidates: ['മഴ', 'മരം'],
    });

    const res = await capacitorMlKitRecognizer.recognize(
      [{ color: '#000', width: 2, points: [[10, 20, 100], [30, 40, 120]] }],
      'ml',
      { width: 320.4, height: 140.8 },
      'ഇന്ന് ',
    );

    expect(recSpy).toHaveBeenCalledWith({
      strokes: [[{ x: 10, y: 20, t: 0 }, { x: 30, y: 40, t: 20 }]],
      lang: 'ml',
      width: 320,
      height: 141,
      preContext: 'ഇന്ന് ',
    });
    expect(res.candidates).toEqual(['മഴ', 'മരം']);
  });

  test('pickRecognizer defaults to allowOnline=false so browser never silently uses cloud recognition', async () => {
    vi.spyOn(platform, 'isNativeApp').mockReturnValue(false);
    await expect(pickRecognizer('ml')).rejects.toBeInstanceOf(RecognitionUnavailable);
  });

  test('summarizeBenchmark computes CER, WER, median, P95, cold-start, warm latency, and candidate accuracy', () => {
    const sampleResults: BenchmarkResult[] = [
      {
        sampleId: '1',
        sampleName: 'S1',
        language: 'ml',
        isMixed: false,
        groundTruth: 'മഴ',
        recognizedText: 'മഴ',
        topCandidates: ['മഴ', 'മരം'],
        cer: 0,
        wer: 0,
        latencyMs: 120,
        engine: 'ML Kit',
        success: true,
      },
      {
        sampleId: '2',
        sampleName: 'S2',
        language: 'ta',
        isMixed: false,
        groundTruth: 'நன்றி',
        recognizedText: 'நன்று',
        topCandidates: ['நன்று', 'நன்றி'],
        cer: 0.2,
        wer: 1,
        latencyMs: 40,
        engine: 'ML Kit',
        success: true,
      },
      {
        sampleId: '3',
        sampleName: 'S3',
        language: 'hi',
        isMixed: false,
        groundTruth: 'नमस्ते',
        recognizedText: 'नमस्ते',
        topCandidates: ['नमस्ते'],
        cer: 0,
        wer: 0,
        latencyMs: 60,
        engine: 'ML Kit',
        success: true,
      },
    ];

    const s = summarizeBenchmark(sampleResults);
    expect(s.totalSamples).toBe(3);
    expect(s.successCount).toBe(3);
    expect(s.failureRate).toBe(0);
    expect(s.coldStartLatencyMs).toBe(120);
    expect(s.warmAverageLatencyMs).toBe(50);
    expect(s.medianLatencyMs).toBe(60);
    expect(s.p95LatencyMs).toBe(120);
    expect(s.candidateAccuracy).toBe(1);
  });

  test('regression: pending handwriting ink persists in IndexedDB across restarts and clears cleanly', async () => {
    const key = 'pending-ink:script-1:page';
    const strokes = [{ color: '#14151D', width: 2.4, points: [[10, 20, 100], [30, 40, 120]] as [number, number, number][] }];
    await savePendingInk(key, strokes);
    const restored = await loadPendingInk(key);
    expect(restored).toEqual(strokes);
    await clearPendingInk(key);
    expect(await loadPendingInk(key)).toEqual([]);
  });

  test('regression: candidate replacement and discard modify ONLY newly recognized text, never existing block text', () => {
    const existing = 'അവൻ മെല്ലെ നടന്നു';
    const appended = existing + ' വേഗം';
    const start = existing.length + 1;
    const end = appended.length;

    const replaced = replaceInsertedRange(appended, start, end, 'പതുക്കെ');
    expect(replaced.text).toBe('അവൻ മെല്ലെ നടന്നു പതുക്കെ');

    const discarded = removeInsertedRange(replaced.text, replaced.newStart, replaced.newEnd, 1);
    expect(discarded).toBe(existing);
  });

  test('regression: inFlightDownloads cleans up after early offline return so retry works immediately', async () => {
    vi.spyOn(platform, 'isNativeApp').mockReturnValue(true);
    vi.stubGlobal('navigator', { onLine: false });
    expect(await downloadModel('hi')).toBe(false);
    expect(getModelStates().hi.status).toBe('offline_required');

    vi.stubGlobal('navigator', { onLine: true });
    vi.mocked(MLKitDigitalInk.getAvailableStorageMb).mockResolvedValue({ availableMb: 500 });
    vi.mocked(MLKitDigitalInk.downloadModel).mockResolvedValue({ downloaded: true });
    const ok = await downloadModel('hi');
    expect(getModelStates().hi.error).toBeUndefined();
    expect(ok).toBe(true);
    expect(getModelStates().hi.status).toBe('ready');
  });

  test('regression: insufficient native storage blocks download cleanly without corrupting state', async () => {
    vi.spyOn(platform, 'isNativeApp').mockReturnValue(true);
    vi.stubGlobal('navigator', { onLine: true });
    vi.spyOn(MLKitDigitalInk, 'getAvailableStorageMb').mockResolvedValue({ availableMb: 10 });
    const dlSpy = vi.spyOn(MLKitDigitalInk, 'downloadModel');
    expect(await downloadModel('or')).toBe(false);
    expect(getModelStates().or.status).toBe('error');
    expect(getModelStates().or.error).toContain('Insufficient device storage');
    expect(dlSpy).not.toHaveBeenCalled();
  });

  test('regression: native app without ML Kit plugin throws RecognitionUnavailable and never falls back online', async () => {
    vi.spyOn(platform, 'isNativeApp').mockReturnValue(true);
    await expect(pickRecognizer('ta', true)).rejects.toBeInstanceOf(RecognitionUnavailable);
  });

  test('regression: mixed-language script and offline HTML/PDF export include Indic Noto font stack', () => {
    const s = emptyScript('മഴക്കാലം', 'ml');
    s.scenes[0].blocks[0].text = 'ഒരു ചായ please · தமிழ் · తెలుగు · ಕನ್ನಡ · हिन्दी · ଓଡ଼ିଆ';
    const html = fullHTMLDocument(s);
    expect(html).toContain('Noto Sans Malayalam');
    expect(html).toContain('Noto Sans Tamil');
    expect(html).toContain('Noto Sans Telugu');
    expect(html).toContain('Noto Sans Kannada');
    expect(html).toContain('Noto Sans Devanagari');
    expect(html).toContain('Noto Sans Oriya');
    expect(html).toContain('ഒരു ചായ please');
  });
});
