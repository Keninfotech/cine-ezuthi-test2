import { describe, expect, test } from 'vitest';
import { toInkStrokes, MLKIT_TAG } from '../../native/mlkitInk';
import { stylusWidth } from '../ink';
import { isNativeApp, speechEnabled } from '../platform';
import { pickRecognizer, capacitorMlKitRecognizer } from '../recognizer';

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

  test('in a browser the web engines are used and speech stays available', async () => {
    expect(isNativeApp()).toBe(false);
    expect(speechEnabled()).toBe(true);
    const rec = await pickRecognizer('ml', true);
    expect(rec).not.toBe(capacitorMlKitRecognizer);
  });
});
