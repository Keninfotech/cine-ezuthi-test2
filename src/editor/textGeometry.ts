/**
 * Where each word of a textarea is drawn on screen. A textarea gives no per-character geometry, so the
 * text is laid out again in an invisible copy with the same font, width and padding, one span per word.
 */
export interface WordBox {
  start: number;
  end: number;
  rect: { left: number; top: number; right: number; bottom: number };
}

const COPY = [
  'boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderStyle',
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'letterSpacing', 'wordSpacing',
  'lineHeight', 'textTransform', 'textAlign', 'textIndent', 'tabSize', 'direction',
] as const;

export function wordBoxes(ta: HTMLTextAreaElement): WordBox[] {
  const text = ta.value;
  if (!text.trim()) return [];
  const cs = getComputedStyle(ta);
  const r = ta.getBoundingClientRect();
  const copy = document.createElement('div');
  for (const p of COPY) (copy.style as unknown as Record<string, string>)[p] = cs[p as keyof CSSStyleDeclaration] as string;
  Object.assign(copy.style, {
    position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, visibility: 'hidden', pointerEvents: 'none',
    whiteSpace: 'pre-wrap', overflowWrap: 'break-word', wordBreak: cs.wordBreak, height: 'auto', margin: '0',
  });
  const spans: { start: number; end: number; el: HTMLSpanElement }[] = [];
  for (const m of text.matchAll(/\S+|\s+/g)) {
    const start = m.index ?? 0;
    if (/\S/.test(m[0])) {
      const el = document.createElement('span');
      el.textContent = m[0];
      copy.appendChild(el);
      spans.push({ start, end: start + m[0].length, el });
    } else {
      copy.appendChild(document.createTextNode(m[0]));
    }
  }
  document.body.appendChild(copy);
  const out = spans.map(({ start, end, el }) => {
    const b = el.getBoundingClientRect();
    return {
      start,
      end,
      rect: { left: b.left - ta.scrollLeft, top: b.top - ta.scrollTop, right: b.right - ta.scrollLeft, bottom: b.bottom - ta.scrollTop },
    };
  });
  copy.remove();
  return out;
}

/** Words a scribble covers: most of the word's width under it and a real vertical overlap. */
export function wordsUnder(
  boxes: WordBox[],
  s: { left: number; top: number; right: number; bottom: number },
): [number, number][] {
  return boxes
    .filter(({ rect: w }) => {
      const ox = Math.min(w.right, s.right) - Math.max(w.left, s.left);
      const oy = Math.min(w.bottom, s.bottom) - Math.max(w.top, s.top);
      return ox > (w.right - w.left) * 0.4 && oy > (w.bottom - w.top) * 0.3;
    })
    .map((w) => [w.start, w.end] as [number, number]);
}
