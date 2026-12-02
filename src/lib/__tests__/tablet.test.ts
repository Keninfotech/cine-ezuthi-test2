import { describe, expect, test } from 'vitest';
import { toInkStrokes, MLKIT_TAG } from '../../native/mlkitInk';
import { stylusWidth } from '../ink';
import { isNativeApp, speechEnabled } from '../platform';
import { pickRecognizer, RecognitionUnavailable } from '../recognizer';

describe('tablet app helpers', () => {
  test('strokes are sent to ML Kit with times relative to the first point', () => {
    const out = toInkStrokes([
      { color: '#000', width: 2, points: [[10, 20, 1000], [12, 22, 1016]] },
      { color: '#000', width: 2, points: [] },
      { color: '#000', width: 2, points: [[30, 40, 1100]] },
    ]);
    expect(out).toEqual([
      [{ x: 10, y: 20, t: 0 }, { x: 12, y: 22, t: 16 }],
      [{ x: 30, y: 40, t: 100 }],
    ]);
  });

  test('every writing language has an ML Kit tag', () => {
    expect(Object.keys(MLKIT_TAG).sort()).toEqual(['en', 'hi', 'kn', 'ml', 'or', 'ta', 'te']);
    expect(MLKIT_TAG.en).toBe('en-US');
  });

  test('stylus width grows with pressure and tilt, fingers and mice stay constant', () => {
    expect(stylusWidth({ pointerType: 'touch', pressure: 1 }, 3)).toBe(3);
    const light = stylusWidth({ pointerType: 'pen', pressure: 0.1 }, 3);
    const hard = stylusWidth({ pointerType: 'pen', pressure: 1 }, 3);
    const tilted = stylusWidth({ pointerType: 'pen', pressure: 1, tiltX: 60, tiltY: 0 }, 3);
    expect(hard).toBeGreaterThan(light);
    expect(tilted).toBeGreaterThan(hard);
  });

  test('in a browser without W3C handwriting API, pickRecognizer rejects offline-first instead of silent cloud fallback', async () => {
    expect(isNativeApp()).toBe(false);
    expect(speechEnabled()).toBe(true);
    await expect(pickRecognizer('ml')).rejects.toBeInstanceOf(RecognitionUnavailable);
  });
});

describe('scribble to erase typed words', () => {
  const stroke = (pts: [number, number][]) => ({ color: '#000', width: 2, points: pts.map(([x, y], i) => [x, y, i * 10] as [number, number, number]) });

  test('a left-right zig-zag is a scribble, a normal letter is not', async () => {
    const { isScratchGesture } = await import('../ink');
    const zig: [number, number][] = [];
    for (let i = 0; i < 6; i++) for (let j = 0; j <= 10; j++) zig.push([i % 2 ? 100 - j * 10 : j * 10, 20 + i * 2]);
    expect(isScratchGesture(stroke(zig))).toBe(true);
    const o: [number, number][] = Array.from({ length: 30 }, (_, i) => [20 + 15 * Math.cos(i / 4.7), 20 + 20 * Math.sin(i / 4.7)]);
    expect(isScratchGesture(stroke(o))).toBe(false);
  });

  test('removing a word keeps single spaces between the rest', async () => {
    const { removeRanges } = await import('../ink');
    expect(removeRanges('one two three', [[4, 7]])).toBe('one three');
    expect(removeRanges('one two three', [[8, 13]])).toBe('one two');
    expect(removeRanges('one two three', [[0, 3], [8, 13]])).toBe('two');
    expect(removeRanges('அம்மா வீடு', [[0, 5]])).toBe('வீடு');
    expect(removeRanges('solo', [[0, 4]])).toBe('');
  });
});
