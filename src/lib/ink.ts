import type { Stroke } from './types';

export interface BBox { x0: number; y0: number; x1: number; y1: number }

export function bbox(points: [number, number, number][]): BBox {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

const overlaps = (a: BBox, b: BBox) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;

/**
 * Scratch-out gesture: a fast back-and-forth zig-zag drawn over existing ink.
 * Counts horizontal direction reversals; a flat shape with ≥ 4 reversals is a scratch.
 */
export function isScratchOut(stroke: Stroke, existing: Stroke[]): boolean {
  if (existing.length === 0 || !isScratchGesture(stroke)) return false;
  const b = bbox(stroke.points);
  return existing.some((s) => overlaps(bbox(s.points), b));
}

/** The zig-zag shape alone (no ink needed under it): used to erase typed words by scribbling over them. */
export function isScratchGesture(stroke: Stroke): boolean {
  const pts = stroke.points;
  if (pts.length < 8) return false;
  const b = bbox(pts);
  const w = b.x1 - b.x0, h = b.y1 - b.y0;
  if (w < 20) return false;
  let reversals = 0, dir = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0];
    if (Math.abs(dx) < 2) continue;
    const d = Math.sign(dx);
    if (dir && d !== dir) reversals++;
    dir = d;
  }
  const pathLen = pts.slice(1).reduce((acc, p, i) => acc + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
  return reversals >= 4 && h < w * 1.2 && pathLen > w * 3;
}

/**
 * Remove character ranges [start, end) from a text, together with one space next to each removed word,
 * so "one two three" minus "two" is "one three".
 */
export function removeRanges(text: string, ranges: [number, number][]): string {
  const sorted = [...ranges].sort((a, b) => b[0] - a[0]);
  let out = text;
  for (let [s, e] of sorted) {
    if (out[e] === ' ') e++;
    else if (s > 0 && out[s - 1] === ' ') s--;
    out = out.slice(0, s) + out.slice(e);
  }
  return out.replace(/ {2,}/g, ' ').trim();
}

/**
 * Replace only the exact [start, end) range of a newly recognized insertion inside an existing
 * paragraph/block, leaving surrounding text untouched.
 */
export function replaceInsertedRange(
  currentText: string,
  start: number,
  end: number,
  replacement: string,
): { text: string; newStart: number; newEnd: number } {
  const safeStart = Math.max(0, Math.min(start, currentText.length));
  const safeEnd = Math.max(safeStart, Math.min(end, currentText.length));
  const text = currentText.slice(0, safeStart) + replacement + currentText.slice(safeEnd);
  return { text, newStart: safeStart, newEnd: safeStart + replacement.length };
}

/**
 * Remove only the exact [start, end) range (plus any leading separator space) of a newly
 * recognized insertion inside an existing block, leaving the rest of the block intact.
 */
export function removeInsertedRange(
  currentText: string,
  start: number,
  end: number,
  leadingSpace = 0,
): string {
  const safeStart = Math.max(0, Math.min(start - leadingSpace, currentText.length));
  const safeEnd = Math.max(safeStart, Math.min(end, currentText.length));
  return (currentText.slice(0, safeStart) + currentText.slice(safeEnd)).replace(/ {2,}/g, ' ').trim();
}

/** Remove strokes the scratch covers. */
export function applyScratch(scratch: Stroke, strokes: Stroke[]): Stroke[] {
  const b = bbox(scratch.points);
  return strokes.filter((s) => !overlaps(bbox(s.points), b));
}

export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], scale = 1) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    if (!s.points.length) continue;
    if (s.widths && s.widths.length === s.points.length && s.points.length > 1) {
      drawVariable(ctx, s, scale);
      continue;
    }
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width * scale;
    ctx.beginPath();
    const [x0, y0] = s.points[0];
    ctx.moveTo(x0 * scale, y0 * scale);
    if (s.points.length === 1) ctx.lineTo(x0 * scale + 0.1, y0 * scale);
    for (let i = 1; i < s.points.length - 1; i++) {
      const [x, y] = s.points[i];
      const [nx, ny] = s.points[i + 1];
      ctx.quadraticCurveTo(x * scale, y * scale, ((x + nx) / 2) * scale, ((y + ny) / 2) * scale);
    }
    if (s.points.length > 1) {
      const [lx, ly] = s.points[s.points.length - 1];
      ctx.lineTo(lx * scale, ly * scale);
    }
    ctx.stroke();
  }
}

/** Pressure-sensitive stroke: each segment drawn at the width recorded for its points. */
function drawVariable(ctx: CanvasRenderingContext2D, s: Stroke, scale: number) {
  ctx.strokeStyle = s.color;
  const w = s.widths!;
  for (let i = 1; i < s.points.length; i++) {
    const [x0, y0] = s.points[i - 1];
    const [x1, y1] = s.points[i];
    ctx.lineWidth = ((w[i - 1] + w[i]) / 2) * scale;
    ctx.beginPath();
    ctx.moveTo(x0 * scale, y0 * scale);
    ctx.lineTo(x1 * scale, y1 * scale);
    ctx.stroke();
  }
}

/**
 * Stylus width for a pointer event: heavier with pressure, broader when the pencil is tilted
 * (shading with the side of an Apple Pencil / S Pen).
 */
export function stylusWidth(e: { pressure?: number; tiltX?: number; tiltY?: number; pointerType?: string }, base: number): number {
  if (e.pointerType !== 'pen') return base;
  const p = e.pressure && e.pressure > 0 ? e.pressure : 0.5;
  const tilt = Math.min(1, Math.hypot(e.tiltX ?? 0, e.tiltY ?? 0) / 70);
  return base * (0.55 + p * 0.9) * (1 + tilt * 0.8);
}
