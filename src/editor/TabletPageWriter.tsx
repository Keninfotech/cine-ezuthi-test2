import { useEffect, useRef, useState, useCallback } from 'react';
import type { ElementType, Lang, Script, Stroke } from '../lib/types';
import type { ScriptOps } from './useScriptState';
import { ModelNotDownloadedError, pickRecognizer } from '../lib/recognizer';
import { downloadModel } from '../lib/mlkitModels';
import { loadPendingInk, savePendingInk, clearPendingInk } from '../lib/db';
import {
  isScratchOut,
  isScratchGesture,
  applyScratch,
  drawStrokes,
  stylusWidth,
  bbox,
  removeRanges,
  replaceInsertedRange,
  removeInsertedRange,
} from '../lib/ink';
import { wordBoxes, wordsUnder } from './textGeometry';
import { devlog } from '../lib/devlog';

/** 'convert': handwriting becomes formatted screenplay text on pause. 'raw': ink stays on the page as written. */
type InkMode = 'convert' | 'raw';
const MODE_KEY = 'cine_tablet_ink_mode';
const FINGER_KEY = 'cine_tablet_finger_draw';
const loadMode = (): InkMode => {
  try {
    return localStorage.getItem(MODE_KEY) === 'raw' ? 'raw' : 'convert';
  } catch {
    return 'convert';
  }
};

/** Low-latency 2D context: draws straight to the screen without waiting for the next frame. */
const ctx2d = (c: HTMLCanvasElement) =>
  (c.getContext('2d', { desynchronized: true }) ?? c.getContext('2d')) as CanvasRenderingContext2D | null;

interface Props {
  pageRef: React.RefObject<HTMLDivElement | null>;
  script: Script;
  lang: Lang;
  ops: ScriptOps;
  penOnly?: boolean;
  autoCommitMs?: number;
  onlineRecognition?: 'ask' | 'on' | 'off';
  onLanguageChange?: (l: Lang) => void;
  onExitTabletMode?: () => void;
}

interface FloatingCandidates {
  x: number;
  y: number;
  candidates: string[];
  chosen: string;
  sceneId: string;
  blockId?: string;
  isHeading?: boolean;
  blockType: ElementType;
  /** Exact [insertStart, insertEnd) range in the target block/heading so candidate picks/discards never overwrite existing text */
  insertStart: number;
  insertEnd: number;
  leadingSpace: number;
  createdNew: boolean;
}

const SCENE_START = /^(INT|EXT|I\/E|INT\.?\/EXT)[.\s]/i;

const LANG_LABELS: Record<Lang, string> = {
  kn: 'ಕನ್ನಡ',
  ml: 'മലയാളം',
  ta: 'தமிழ்',
  te: 'తెలుగు',
  hi: 'हिन्दी',
  or: 'ଓଡ଼ିଆ',
  en: 'English',
};

export function TabletPageWriter({
  pageRef,
  script,
  lang,
  ops,
  autoCommitMs = 900,
  onlineRecognition = 'ask',
  onLanguageChange,
  onExitTabletMode,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [activeLang, setActiveLang] = useState<Lang>(lang);
  const [lockedType, setLockedType] = useState<ElementType | 'auto'>('auto');
  const [isConverting, setIsConverting] = useState(false);
  const [floatingCands, setFloatingCands] = useState<FloatingCandidates | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [missingModelLang, setMissingModelLang] = useState<Lang | null>(null);
  const [downloadingModel, setDownloadingModel] = useState(false);
  const [inkMode, setInkModeState] = useState<InkMode>(loadMode);
  /** no Apple Pencil: let one finger write (two fingers still scroll) */
  const [fingerDraw, setFingerDrawState] = useState(() => {
    try { return localStorage.getItem(FINGER_KEY) === '1'; } catch { return false; }
  });
  const fingerRef = useRef(fingerDraw);
  fingerRef.current = fingerDraw;
  const setFingerDraw = (v: boolean) => {
    setFingerDrawState(v);
    try { localStorage.setItem(FINGER_KEY, v ? '1' : '0'); } catch {}
  };
  const penSeen = useRef(false);
  const hintShown = useRef(false);
  const inkModeRef = useRef(inkMode);
  inkModeRef.current = inkMode;
  const setInkMode = (m: InkMode) => {
    setInkModeState(m);
    try { localStorage.setItem(MODE_KEY, m); } catch {}
  };
  /** scenes that received raw ink, newest last (for undo) */
  const rawHistory = useRef<string[]>([]);
  const scenesRef = useRef(script.scenes);
  scenesRef.current = script.scenes;

  const strokesRef = useRef<Stroke[]>([]);
  const liveStroke = useRef<Stroke | null>(null);
  const livePointer = useRef<{ id: number; type: string }>({ id: -1, type: '' });
  const commitTimer = useRef<number | null>(null);
  const lastInsertedType = useRef<ElementType | 'heading'>('action');
  const activeLangRef = useRef<Lang>(activeLang);
  activeLangRef.current = activeLang;
  const scriptIdRef = useRef(script.id);
  scriptIdRef.current = script.id;
  const autoCommitMsRef = useRef(autoCommitMs);
  autoCommitMsRef.current = autoCommitMs;
  const onlineRecRef = useRef(onlineRecognition);
  onlineRecRef.current = onlineRecognition;
  const lockedTypeRef = useRef(lockedType);
  lockedTypeRef.current = lockedType;
  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);
  const inFlightRef = useRef(false);
  const pendingConvertRef = useRef(false);

  const pendingKey = `pending-ink:${script.id}:page`;

  const persistPending = useCallback((strokes: Stroke[]) => {
    void savePendingInk(pendingKey, strokes);
  }, [pendingKey]);

  useEffect(() => {
    setActiveLang(lang);
  }, [lang]);

  /** Raw ink saved on each scene, drawn at the scene's current position on the page. */
  const drawPageInk = useCallback((ctx: CanvasRenderingContext2D) => {
    const pageEl = pageRef.current;
    if (!pageEl) return;
    for (const sc of scenesRef.current) {
      if (!sc.pageInk?.length) continue;
      const el = pageEl.querySelector<HTMLElement>(`.scene[data-scene-id="${sc.id}"]`);
      if (!el) continue;
      ctx.save();
      ctx.translate(0, el.offsetTop);
      drawStrokes(ctx, sc.pageInk, 1);
      ctx.restore();
    }
  }, [pageRef]);

  // Sync canvas dimensions to page scroll dimensions
  const syncCanvasSize = useCallback(() => {
    const pageEl = pageRef.current;
    const canvas = canvasRef.current;
    if (!pageEl || !canvas) return;

    const dpr = window.devicePixelRatio || 1;
    const w = pageEl.scrollWidth;
    const h = Math.max(pageEl.scrollHeight, pageEl.clientHeight);

    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }

    const ctx = ctx2d(canvas);
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    drawPageInk(ctx);
    drawStrokes(ctx, strokesRef.current, 1);
    if (liveStroke.current) drawStrokes(ctx, [liveStroke.current], 1);
  }, [pageRef, drawPageInk]);

  useEffect(() => {
    const pageEl = pageRef.current;
    if (!pageEl) return;
    const ro = new ResizeObserver(() => syncCanvasSize());
    ro.observe(pageEl);
    syncCanvasSize();
    return () => ro.disconnect();
  }, [pageRef, syncCanvasSize]);

  const redraw = useCallback(() => {
    const pageEl = pageRef.current;
    const canvas = canvasRef.current;
    if (!pageEl || !canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const ctx = ctx2d(canvas);
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, pageEl.scrollWidth, Math.max(pageEl.scrollHeight, pageEl.clientHeight));
    drawPageInk(ctx);
    drawStrokes(ctx, strokesRef.current, 1);
    if (liveStroke.current) drawStrokes(ctx, [liveStroke.current], 1);
  }, [pageRef, drawPageInk]);

  // raw ink lives in the script: repaint when scenes change (edits move scenes up and down)
  useEffect(() => {
    redraw();
  }, [script.scenes, redraw]);

  /** Scene element under a page y position (or the nearest one above it). */
  const sceneAt = useCallback((y: number): { id: string; top: number } | null => {
    const pageEl = pageRef.current;
    if (!pageEl) return null;
    let found: { id: string; top: number } | null = null;
    for (const el of Array.from(pageEl.querySelectorAll<HTMLElement>('.scene[data-scene-id]'))) {
      if (el.offsetTop <= y + 20 || !found) found = { id: el.getAttribute('data-scene-id')!, top: el.offsetTop };
      if (el.offsetTop > y) break;
    }
    return found;
  }, [pageRef]);

  /** Raw-ink mode: keep the handwriting on the scene it was written over. */
  const commitRaw = useCallback((s: Stroke) => {
    const ys = s.points.map((p) => p[1]);
    const target = sceneAt((Math.min(...ys) + Math.max(...ys)) / 2);
    if (!target) return;
    const scene = scenesRef.current.find((x) => x.id === target.id);
    if (!scene) return;
    const rel: Stroke = { ...s, points: s.points.map(([x, y, t]) => [x, y - target.top, t] as [number, number, number]) };
    const existing = scene.pageInk ?? [];
    if (isScratchOut(rel, existing)) {
      ops.updateScene(scene.id, { pageInk: applyScratch(rel, existing) }, true);
      return;
    }
    ops.updateScene(scene.id, { pageInk: [...existing, rel] }, true);
    rawHistory.current.push(scene.id);
  }, [ops, sceneAt]);

  /** Scribble over typed words deletes them (like iPad Scribble). Returns true when something was erased. */
  const eraseTypedWords = useCallback((s: Stroke): boolean => {
    const pageEl = pageRef.current;
    if (!pageEl || !isScratchGesture(s)) return false;
    const pr = pageEl.getBoundingClientRect();
    const b = bbox(s.points);
    const area = { left: b.x0 + pr.left, top: b.y0 + pr.top, right: b.x1 + pr.left, bottom: b.y1 + pr.top };
    let words = 0;
    for (const ta of Array.from(pageEl.querySelectorAll<HTMLTextAreaElement>('textarea[data-field-id]'))) {
      const tr = ta.getBoundingClientRect();
      if (tr.right < area.left || tr.left > area.right || tr.bottom < area.top || tr.top > area.bottom) continue;
      const ranges = wordsUnder(wordBoxes(ta), area);
      if (!ranges.length) continue;
      const fieldId = ta.getAttribute('data-field-id')!;
      const sceneId = ta.closest('.scene[data-scene-id]')?.getAttribute('data-scene-id');
      if (!sceneId) continue;
      const next = removeRanges(ta.value, ranges);
      if (fieldId === 'h-' + sceneId) {
        ops.setHeading(sceneId, next);
      } else if (next) {
        ops.setBlockText(sceneId, fieldId, next);
      } else {
        const sc = ops.get().scenes.find((x) => x.id === sceneId);
        if (sc && sc.blocks.length > 1) ops.deleteBlock(sceneId, fieldId);
        else ops.setBlockText(sceneId, fieldId, '');
      }
      words += ranges.length;
    }
    if (!words) return false;
    setFloatingCands(null);
    setStatusMsg(`Deleted ${words} word${words > 1 ? 's' : ''}`);
    setTimeout(() => setStatusMsg(null), 2500);
    devlog('scratch-delete', { words });
    return true;
  }, [ops, pageRef]);

  // Direct Screenplay Conversion logic
  const convertStrokesToScreenplay = useCallback(async (strokesToConvert: Stroke[]) => {
    if (!strokesToConvert.length) return;
    const pageEl = pageRef.current;
    if (!pageEl) return;

    if (inFlightRef.current) {
      pendingConvertRef.current = true;
      return;
    }

    const targetLang = activeLangRef.current;
    const targetScriptId = scriptIdRef.current;
    const reqId = ++reqSeqRef.current;
    inFlightRef.current = true;
    setIsConverting(true);
    setStatusMsg('Reading handwriting…');
    setMissingModelLang(null);

    try {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const s of strokesToConvert) {
        for (const p of s.points) {
          if (p[0] < minX) minX = p[0];
          if (p[0] > maxX) maxX = p[0];
          if (p[1] < minY) minY = p[1];
          if (p[1] > maxY) maxY = p[1];
        }
      }

      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;

      const sceneEls = Array.from(pageEl.querySelectorAll<HTMLElement>('.scene'));
      let targetSceneId = script.scenes[0]?.id || '';
      let targetBlockId: string | undefined;
      let insertIndex = -1;
      let wroteOverExisting = false;

      for (const sEl of sceneEls) {
        const sTop = sEl.offsetTop;
        const sBottom = sTop + sEl.offsetHeight;

        if (centerY >= sTop - 35 && centerY <= sBottom + 35) {
          targetSceneId = sEl.getAttribute('data-scene-id') || targetSceneId;
          const blocks = sEl.querySelectorAll<HTMLElement>('.block-row, .scene-head');

          for (let bi = 0; bi < blocks.length; bi++) {
            const bEl = blocks[bi];
            const bTop = bEl.offsetTop;
            const bBottom = bTop + bEl.offsetHeight;

            if (centerY >= bTop - 12 && centerY <= bBottom + 12) {
              wroteOverExisting = true;
              const fieldEl = bEl.querySelector<HTMLElement>('[data-field-id]');
              targetBlockId = fieldEl?.getAttribute('data-field-id') || undefined;
              insertIndex = bi;
              break;
            } else if (centerY < bTop) {
              insertIndex = Math.max(0, bi);
              break;
            }
          }
          if (insertIndex === -1) {
            insertIndex = blocks.length;
          }
          break;
        }
      }

      if (!targetSceneId && script.scenes.length) {
        targetSceneId = script.scenes[script.scenes.length - 1].id;
        insertIndex = script.scenes[script.scenes.length - 1].blocks.length;
      }

      const targetScene = scenesRef.current.find((s) => s.id === targetSceneId);
      const preContextText = targetBlockId && targetScene
        ? (targetScene.blocks.find((b) => b.id === targetBlockId)?.text ?? '').slice(-40)
        : '';

      // Send the word as if it were written in its own box: page coordinates outside the declared
      // writing area make the recogniser misjudge size and position.
      const MARGIN = 24;
      const local: Stroke[] = strokesToConvert.map((s) => ({
        ...s,
        points: s.points.map(([x, y, t]) => [x - minX + MARGIN, y - minY + MARGIN, t] as [number, number, number]),
      }));
      const rec = await pickRecognizer(targetLang, onlineRecRef.current === 'on');
      const res = await rec.recognize(local, targetLang, {
        width: Math.max(120, Math.round(maxX - minX + MARGIN * 2)),
        height: Math.max(80, Math.round(maxY - minY + MARGIN * 2)),
      }, preContextText);

      // Stale-result protection: if unmounted, language/script changed, or request superseded, keep strokes intact
      if (
        !mountedRef.current ||
        reqId !== reqSeqRef.current ||
        activeLangRef.current !== targetLang ||
        scriptIdRef.current !== targetScriptId
      ) {
        return;
      }

      const candidates = res.candidates;
      const topText = (candidates[0] || '').trim();

      if (!topText) {
        // Never clear strokes when no recognition result is returned
        setStatusMsg('Could not read — try writing slightly larger');
        setTimeout(() => setStatusMsg(null), 2500);
        return;
      }

      const pageRect = pageEl.getBoundingClientRect();
      const contentWidth = Math.max(300, pageRect.width - 160);
      const relX = Math.max(0, Math.min(1, (centerX - 96) / contentWidth));

      let detectedType: ElementType | 'heading' = 'action';

      if (lockedTypeRef.current !== 'auto') {
        detectedType = lockedTypeRef.current;
      } else {
        if (SCENE_START.test(topText) || /^INT[\s.]/i.test(topText) || /^EXT[\s.]/i.test(topText)) {
          detectedType = 'heading';
        } else if (/(\b(to|fade out|cut to|fade in|dissolve to)\.?$)|(^fade out)/i.test(topText) || relX > 0.68) {
          detectedType = 'transition';
        } else if (/^\(.*\)$/.test(topText) || (topText.startsWith('(') && topText.endsWith(')'))) {
          detectedType = 'parenthetical';
        } else if (relX >= 0.28 && relX <= 0.60 && topText.length < 32 && !/[.,?!]/.test(topText)) {
          detectedType = 'character';
        } else if (relX >= 0.14 && relX <= 0.65 && (lastInsertedType.current === 'character' || lastInsertedType.current === 'parenthetical')) {
          detectedType = 'dialogue';
        } else {
          detectedType = 'action';
        }
      }

      let formattedText = topText;
      if (detectedType === 'heading' || detectedType === 'character' || detectedType === 'transition') {
        formattedText = topText.toUpperCase();
      } else if (detectedType === 'parenthetical') {
        if (!formattedText.startsWith('(')) formattedText = '(' + formattedText;
        if (!formattedText.endsWith(')')) formattedText = formattedText + ')';
      }

      let insertStart = 0;
      let insertEnd = formattedText.length;
      let leadingSpace = 0;
      let createdNew = false;

      if (detectedType === 'heading') {
        if (targetScene && (!targetScene.heading.trim() || wroteOverExisting)) {
          const prevHeading = targetScene.heading;
          if (wroteOverExisting && prevHeading.trim()) {
            leadingSpace = 1;
            insertStart = prevHeading.length + 1;
            const nextHeading = prevHeading + ' ' + formattedText;
            insertEnd = nextHeading.length;
            ops.setHeading(targetSceneId, nextHeading);
          } else {
            createdNew = !prevHeading.trim();
            ops.setHeading(targetSceneId, formattedText);
          }
        } else {
          // Use the exact scene ID returned by ops.addScene() instead of assuming last scene
          const newSceneId = ops.addScene(targetSceneId, formattedText);
          targetSceneId = newSceneId;
          createdNew = true;
        }
        lastInsertedType.current = 'heading';
      } else {
        if (wroteOverExisting && targetBlockId && targetScene) {
          const existingBlock = targetScene.blocks.find((b) => b.id === targetBlockId);
          if (existingBlock && existingBlock.text.trim()) {
            leadingSpace = 1;
            insertStart = existingBlock.text.length + 1;
            const nextText = existingBlock.text + ' ' + formattedText;
            insertEnd = nextText.length;
            ops.setBlockText(targetSceneId, targetBlockId, nextText);
          } else if (existingBlock) {
            ops.setBlockType(targetSceneId, targetBlockId, detectedType);
            ops.setBlockText(targetSceneId, targetBlockId, formattedText);
          }
        } else if (targetScene) {
          const blockIdx = insertIndex >= 0 ? Math.min(insertIndex, targetScene.blocks.length) : targetScene.blocks.length;
          const newId = ops.insertBlock(targetSceneId, blockIdx, detectedType, formattedText);
          targetBlockId = newId;
          createdNew = true;
        }
        lastInsertedType.current = detectedType;
      }

      // Only remove the strokes that were actually recognized; preserve newly drawn strokes
      const convertedSet = new Set(strokesToConvert);
      strokesRef.current = strokesRef.current.filter((s) => !convertedSet.has(s));
      persistPending(strokesRef.current);
      redraw();

      setFloatingCands({
        x: Math.max(20, Math.min(pageRect.width - 320, minX)),
        y: Math.max(10, minY - 48),
        candidates,
        chosen: topText,
        sceneId: targetSceneId,
        blockId: targetBlockId,
        isHeading: detectedType === 'heading',
        blockType: detectedType === 'heading' ? 'action' : detectedType,
        insertStart,
        insertEnd,
        leadingSpace,
        createdNew,
      });

      devlog('inserted', { as: detectedType, text: formattedText, wroteOverExisting });
      setStatusMsg(`✓ Converted directly as ${detectedType.toUpperCase()}`);
      setTimeout(() => setStatusMsg(null), 3000);
    } catch (err) {
      if (err instanceof ModelNotDownloadedError) {
        setMissingModelLang(err.lang);
        setStatusMsg(`Offline model missing for ${LANG_LABELS[err.lang]}`);
      } else {
        devlog('convert-error', { msg: (err as Error).message });
        setStatusMsg((err as Error).message || 'Recognition error');
        setTimeout(() => setStatusMsg(null), 3500);
      }
    } finally {
      inFlightRef.current = false;
      setIsConverting(false);
      if (pendingConvertRef.current) {
        pendingConvertRef.current = false;
        if (strokesRef.current.length > 0) void convertStrokesToScreenplay([...strokesRef.current]);
      }
    }
  }, [lockedType, onlineRecognition, ops, pageRef, redraw, script.scenes]);

  const handleQuickDownload = async (l: Lang) => {
    setDownloadingModel(true);
    const ok = await downloadModel(l);
    setDownloadingModel(false);
    if (ok) {
      setMissingModelLang(null);
      setStatusMsg(`✓ ${LANG_LABELS[l]} ready offline`);
      setTimeout(() => setStatusMsg(null), 2500);
      if (strokesRef.current.length > 0) void convertStrokesToScreenplay([...strokesRef.current]);
    } else {
      setStatusMsg(`Could not download ${LANG_LABELS[l]} model`);
    }
  };

  const scheduleCommit = useCallback(() => {
    if (commitTimer.current) clearTimeout(commitTimer.current);
    const delay = autoCommitMsRef.current;
    if (delay <= 0) return;
    commitTimer.current = window.setTimeout(() => {
      if (strokesRef.current.length > 0) {
        convertStrokesToScreenplay([...strokesRef.current]);
      }
    }, delay);
  }, [convertStrokesToScreenplay]);

  // Restore unconverted strokes from IndexedDB and invalidate active requests on unmount/script change
  useEffect(() => {
    mountedRef.current = true;
    reqSeqRef.current++;
    let cancelled = false;
    loadPendingInk(pendingKey).then((saved) => {
      if (!cancelled && mountedRef.current && saved.length > 0 && strokesRef.current.length === 0) {
        strokesRef.current = saved;
        redraw();
      }
    });
    return () => {
      cancelled = true;
      mountedRef.current = false;
      reqSeqRef.current++;
      if (commitTimer.current) clearTimeout(commitTimer.current);
    };
  }, [pendingKey, redraw]);

  // Attach pointer events to page element so Apple Pencil writes anywhere on page,
  // while finger touches scroll and mouse clicks pass through cleanly.
  useEffect(() => {
    const pageEl = pageRef.current;
    if (!pageEl) return;

    // toolbar, candidate chips and other controls stay tappable with the pen
    const onControl = (t: EventTarget | null) =>
      t instanceof Element && !!t.closest('.tablet-floating-toolbar, .tablet-floating-candidates, button, select, a, input');

    // iPad Safari: a Pencil touch would otherwise scroll the page (cancelling the stroke) or start
    // Scribble. Fingers are untouched, so they still scroll.
    const onTouch = (e: TouchEvent) => {
      if (onControl(e.target)) return;
      // finger writing: one finger draws, so stop it scrolling; two fingers scroll as usual
      if (fingerRef.current && e.type === 'touchmove' && e.touches.length === 1) {
        e.preventDefault();
        return;
      }
      for (const t of Array.from(e.changedTouches)) {
        if ((t as Touch & { touchType?: string }).touchType === 'stylus') {
          e.preventDefault();
          return;
        }
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (onControl(e.target)) return;
      if (e.pointerType === 'pen') penSeen.current = true;
      if (e.pointerType === 'touch') {
        if (liveStroke.current) {
          // a second finger means "scroll": drop the stroke the first finger started.
          // A palm landing while the Pencil writes is simply ignored.
          if (livePointer.current.type === 'touch') {
            liveStroke.current = null;
            redraw();
          }
          return;
        }
        if (!fingerRef.current) {
          if (!penSeen.current && !hintShown.current) {
            hintShown.current = true;
            setStatusMsg('No Apple Pencil? Tap ✋ Finger to write with your finger');
            setTimeout(() => setStatusMsg(null), 5000);
          }
          return;
        }
      } else if (e.pointerType !== 'pen') {
        return; // mouse clicks pass through to the text
      }

      e.preventDefault();
      try { pageEl.setPointerCapture(e.pointerId); } catch {}

      if (commitTimer.current) clearTimeout(commitTimer.current);
      const r = pageEl.getBoundingClientRect();
      const pt: [number, number, number] = [e.clientX - r.left, e.clientY - r.top, Math.round(e.timeStamp)];
      const width = stylusWidth(e, 2.4);
      liveStroke.current = { color: '#14151D', width, points: [pt], widths: [width] };
      livePointer.current = { id: e.pointerId, type: e.pointerType };
      redraw();
    };

    const onPointerMove = (e: PointerEvent) => {
      const live = liveStroke.current;
      if (!live || e.pointerId !== livePointer.current.id) return; // palm / other fingers
      const r = pageEl.getBoundingClientRect();
      const co = e.getCoalescedEvents?.();
      const evs = co && co.length ? co : [e];
      const canvas = canvasRef.current;
      const ctx = canvas ? ctx2d(canvas) : null;
      for (const ev of evs) {
        const prev = live.points[live.points.length - 1];
        const prevW = live.widths?.[live.widths.length - 1] ?? live.width;
        const pt: [number, number, number] = [ev.clientX - r.left, ev.clientY - r.top, Math.round(ev.timeStamp)];
        const w = stylusWidth(ev, 2.4);
        live.points.push(pt);
        live.widths?.push(w);
        // draw only the new segment: no full-page repaint while the pen is moving
        if (ctx) {
          ctx.lineCap = 'round';
          ctx.strokeStyle = live.color;
          ctx.lineWidth = (prevW + w) / 2;
          ctx.beginPath();
          ctx.moveTo(prev[0], prev[1]);
          ctx.lineTo(pt[0], pt[1]);
          ctx.stroke();
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!liveStroke.current || e.pointerId !== livePointer.current.id) return;
      try { pageEl.releasePointerCapture(e.pointerId); } catch {}
      const s = liveStroke.current;
      liveStroke.current = null;
      devlog('page-stroke', { via: e.type, points: s.points.length, mode: inkModeRef.current, pending: strokesRef.current.length });

      if (inkModeRef.current === 'raw') {
        commitRaw(s);
        redraw();
        return;
      }

      const cur = strokesRef.current;
      if (isScratchOut(s, cur)) {
        reqSeqRef.current++;
        if (commitTimer.current) clearTimeout(commitTimer.current);
        strokesRef.current = applyScratch(s, cur);
        persistPending(strokesRef.current);
        redraw();
        if (strokesRef.current.length > 0) scheduleCommit();
        return;
      }
      // scribble over words that are already typed: delete them instead of reading the scribble as writing
      if (eraseTypedWords(s)) {
        reqSeqRef.current++;
        redraw();
        if (strokesRef.current.length > 0) scheduleCommit();
        return;
      }

      strokesRef.current = [...cur, s];
      persistPending(strokesRef.current);
      redraw();
      scheduleCommit();
    };

    pageEl.addEventListener('touchstart', onTouch, { passive: false });
    pageEl.addEventListener('touchmove', onTouch, { passive: false });
    pageEl.addEventListener('pointerdown', onPointerDown);
    pageEl.addEventListener('pointermove', onPointerMove);
    pageEl.addEventListener('pointerup', onPointerUp);
    pageEl.addEventListener('pointercancel', onPointerUp);

    return () => {
      pageEl.removeEventListener('touchstart', onTouch);
      pageEl.removeEventListener('touchmove', onTouch);
      pageEl.removeEventListener('pointerdown', onPointerDown);
      pageEl.removeEventListener('pointermove', onPointerMove);
      pageEl.removeEventListener('pointerup', onPointerUp);
      pageEl.removeEventListener('pointercancel', onPointerUp);
    };
  }, [pageRef, redraw, scheduleCommit, commitRaw, eraseTypedWords]);

  const pickCandidate = (cand: string) => {
    if (!floatingCands) return;
    const { sceneId, blockId, isHeading, insertStart, insertEnd } = floatingCands;
    const currentScript = ops.get();
    const scene = currentScript.scenes.find((s) => s.id === sceneId);
    if (!scene) return;

    if (isHeading) {
      const next = replaceInsertedRange(scene.heading, insertStart, insertEnd, cand.toUpperCase());
      ops.setHeading(sceneId, next.text);
      setFloatingCands({ ...floatingCands, chosen: cand, insertStart: next.newStart, insertEnd: next.newEnd });
    } else if (blockId) {
      const block = scene.blocks.find((b) => b.id === blockId);
      if (block) {
        let text = cand;
        if (block.type === 'character' || block.type === 'transition') text = text.toUpperCase();
        if (block.type === 'parenthetical' && !text.startsWith('(')) text = '(' + text + ')';
        const next = replaceInsertedRange(block.text, insertStart, insertEnd, text);
        ops.setBlockText(sceneId, blockId, next.text);
        setFloatingCands({ ...floatingCands, chosen: cand, insertStart: next.newStart, insertEnd: next.newEnd });
      }
    }
  };

  const removeLastConverted = () => {
    if (!floatingCands) return;
    const { sceneId, blockId, isHeading, insertStart, insertEnd, leadingSpace, createdNew } = floatingCands;
    const currentScript = ops.get();
    const scene = currentScript.scenes.find((s) => s.id === sceneId);
    if (scene) {
      if (isHeading) {
        if (createdNew) {
          ops.setHeading(sceneId, '');
        } else {
          ops.setHeading(sceneId, removeInsertedRange(scene.heading, insertStart, insertEnd, leadingSpace));
        }
      } else if (blockId) {
        if (createdNew) {
          ops.deleteBlock(sceneId, blockId);
        } else {
          const block = scene.blocks.find((b) => b.id === blockId);
          if (block) {
            const nextText = removeInsertedRange(block.text, insertStart, insertEnd, leadingSpace);
            if (!nextText && scene.blocks.length > 1) ops.deleteBlock(sceneId, blockId);
            else ops.setBlockText(sceneId, blockId, nextText);
          }
        }
      }
    }
    setFloatingCands(null);
  };

  const undoLastStroke = () => {
    reqSeqRef.current++;
    if (inkModeRef.current === 'raw' && !strokesRef.current.length) {
      const sceneId = rawHistory.current.pop();
      const scene = sceneId ? scenesRef.current.find((x) => x.id === sceneId) : undefined;
      if (scene?.pageInk?.length) ops.updateScene(scene.id, { pageInk: scene.pageInk.slice(0, -1) }, true);
      return;
    }
    if (commitTimer.current) clearTimeout(commitTimer.current);
    strokesRef.current = strokesRef.current.slice(0, -1);
    persistPending(strokesRef.current);
    redraw();
    if (strokesRef.current.length > 0) scheduleCommit();
  };

  const clearCurrentInk = () => {
    reqSeqRef.current++;
    if (commitTimer.current) clearTimeout(commitTimer.current);
    strokesRef.current = [];
    void clearPendingInk(pendingKey);
    redraw();
    setFloatingCands(null);
  };

  const langs: Lang[] = ['kn', 'ml', 'ta', 'te', 'hi', 'or', 'en'];

  return (
    <div className="tablet-page-writer-container" style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
      {/* Full-Page Writing Canvas (transparent to touch/mouse clicks) */}
      <canvas
        ref={canvasRef}
        className="tablet-fullpage-canvas"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 6,
        }}
      />

      {/* Floating Apple Pencil Toolbar */}
      <div
        className="tablet-floating-toolbar"
        style={{
          position: 'sticky',
          top: 8,
          zIndex: 20,
          margin: '0 auto',
          width: 'fit-content',
          maxWidth: 'calc(100% - 16px)',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          alignItems: 'center',
          gap: 6,
          padding: '6px 12px',
          background: 'rgba(20, 21, 29, 0.94)',
          backdropFilter: 'blur(12px)',
          border: '1px solid #303344',
          borderRadius: 24,
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.5)',
          color: '#F1F0EC',
          fontSize: 13,
          pointerEvents: 'auto',
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#D5A64A', fontWeight: 600 }}>
          <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: '#4CAF50' }} />
          ✍️ Pencil
        </span>

        <span style={{ color: '#495066' }}>|</span>

        <div className="ink-mode-toggle" role="group" aria-label="What happens to handwriting" style={{ display: 'flex', gap: 3 }}>
          {([['convert', 'Ink → Text'], ['raw', 'Keep ink']] as [InkMode, string][]).map(([m, label]) => (
            <button
              key={m}
              type="button"
              aria-pressed={inkMode === m}
              onClick={() => {
                if (m === 'raw' && strokesRef.current.length) convertStrokesToScreenplay([...strokesRef.current]);
                setInkMode(m);
              }}
              title={m === 'convert' ? 'Handwriting becomes formatted screenplay text when you pause' : 'Handwriting stays on the page as ink (draft / storyboard)'}
              style={{
                background: inkMode === m ? '#496FAF' : 'transparent',
                color: inkMode === m ? '#fff' : '#A2A8B8',
                border: '1px solid #303344',
                borderRadius: 12,
                padding: '2px 8px',
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          aria-pressed={fingerDraw}
          onClick={() => setFingerDraw(!fingerDraw)}
          title={fingerDraw ? 'One finger writes, two fingers scroll' : 'Write with your finger (no Apple Pencil)'}
          style={{
            background: fingerDraw ? '#496FAF' : 'transparent',
            color: fingerDraw ? '#fff' : '#A2A8B8',
            border: '1px solid #303344',
            borderRadius: 12,
            padding: '2px 8px',
            fontSize: 12,
            cursor: 'pointer',
          }}
        >
          ✋ Finger
        </button>

        <span style={{ color: '#495066' }}>|</span>

        <div style={{ display: 'flex', gap: 3 }}>
          {langs.map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => {
                reqSeqRef.current++;
                if (commitTimer.current) clearTimeout(commitTimer.current);
                setActiveLang(l);
                onLanguageChange?.(l);
              }}
              style={{
                background: l === activeLang ? '#D5A64A' : 'transparent',
                color: l === activeLang ? '#14151D' : '#A2A8B8',
                border: 'none',
                borderRadius: 12,
                padding: '2px 8px',
                fontWeight: l === activeLang ? 700 : 400,
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              {LANG_LABELS[l]}
            </button>
          ))}
        </div>

        <span style={{ color: '#495066' }}>|</span>

        <select
          value={lockedType}
          onChange={(e) => setLockedType(e.target.value as ElementType | 'auto')}
          style={{
            background: '#202332',
            color: '#F1F0EC',
            border: '1px solid #303344',
            borderRadius: 8,
            padding: '2px 6px',
            fontSize: 12,
            outline: 'none',
            cursor: 'pointer',
          }}
          title="Format element type"
        >
          <option value="auto">⚡ Auto Format</option>
          <option value="action">Action</option>
          <option value="character">Character</option>
          <option value="dialogue">Dialogue</option>
          <option value="parenthetical">Parenthetical</option>
          <option value="transition">Transition</option>
        </select>

        {isConverting && <span style={{ color: '#D5A64A', fontSize: 12 }}>Reading…</span>}
        {statusMsg && !isConverting && <span style={{ color: '#82AAFF', fontSize: 12 }}>{statusMsg}</span>}
        {missingModelLang && !isConverting && (
          <button
            type="button"
            onClick={() => handleQuickDownload(missingModelLang)}
            disabled={downloadingModel}
            style={{
              background: '#D5A64A',
              color: '#14151D',
              border: 'none',
              borderRadius: 10,
              padding: '2px 8px',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {downloadingModel ? 'Downloading…' : `Download ${LANG_LABELS[missingModelLang]}`}
          </button>
        )}
        {autoCommitMs === 0 && strokesRef.current.length > 0 && !isConverting && (
          <button
            type="button"
            onClick={() => convertStrokesToScreenplay([...strokesRef.current])}
            style={{
              background: '#496FAF',
              color: '#fff',
              border: 'none',
              borderRadius: 10,
              padding: '2px 8px',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Convert
          </button>
        )}

        <button
          type="button"
          onClick={undoLastStroke}
          style={{
            background: '#202332',
            color: '#A2A8B8',
            border: '1px solid #303344',
            borderRadius: 6,
            padding: '2px 8px',
            cursor: 'pointer',
            fontSize: 12,
          }}
          title="Undo last stroke"
        >
          ↶
        </button>

        <button
          type="button"
          onClick={clearCurrentInk}
          style={{
            background: '#202332',
            color: '#A2A8B8',
            border: '1px solid #303344',
            borderRadius: 6,
            padding: '2px 8px',
            cursor: 'pointer',
            fontSize: 12,
          }}
          title="Clear ink"
        >
          ⌫
        </button>

        {onExitTabletMode && (
          <button
            type="button"
            onClick={onExitTabletMode}
            style={{
              background: '#202332',
              color: '#A2A8B8',
              border: '1px solid #303344',
              borderRadius: 6,
              padding: '2px 8px',
              cursor: 'pointer',
              fontSize: 12,
            }}
            title="Switch to Keyboard mode"
          >
            ⌨️ Type
          </button>
        )}
      </div>

      {floatingCands && (
        <div
          className="tablet-floating-candidates"
          style={{
            position: 'absolute',
            left: floatingCands.x,
            top: floatingCands.y,
            zIndex: 30,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: '4px 8px',
            background: '#191B26',
            border: '1px solid #D5A64A',
            borderRadius: 8,
            boxShadow: '0 6px 16px rgba(0, 0, 0, 0.4)',
            pointerEvents: 'auto',
          }}
        >
          <span style={{ fontSize: 11, color: '#D5A64A', fontWeight: 600, marginRight: 2 }}>
            {floatingCands.blockType.toUpperCase()}:
          </span>
          {floatingCands.candidates.slice(0, 5).map((cand) => (
            <button
              key={cand}
              type="button"
              onClick={() => pickCandidate(cand)}
              style={{
                background: cand === floatingCands.chosen ? 'rgba(213, 166, 74, 0.25)' : '#202332',
                color: cand === floatingCands.chosen ? '#D5A64A' : '#F1F0EC',
                border: cand === floatingCands.chosen ? '1px solid #D5A64A' : '1px solid #303344',
                borderRadius: 4,
                padding: '2px 6px',
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              {cand}
            </button>
          ))}
          <button
            type="button"
            onClick={removeLastConverted}
            style={{
              background: 'transparent',
              color: '#D85A65',
              border: 'none',
              cursor: 'pointer',
              fontSize: 13,
              padding: '0 4px',
              marginLeft: 4,
            }}
            title="Remove inserted text"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
