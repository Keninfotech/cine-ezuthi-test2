import { useEffect, useRef, useState } from 'react';
import { speechEnabled } from '../lib/platform';
import type { Lang, Stroke } from '../lib/types';
import { LANG_LABEL, LANG_NATIVE } from '../lib/types';
import { applyScratch, isScratchOut } from '../lib/ink';
import { ModelNotDownloadedError, pickRecognizer, RecognitionUnavailable } from '../lib/recognizer';
import { downloadModel } from '../lib/mlkitModels';
import { loadPendingInk, savePendingInk, clearPendingInk } from '../lib/db';
import { nextType } from '../lib/screenplay';
import { InkCanvas } from './InkCanvas';
import { insertAtActive, replaceRange, useEditor } from './context';

type Range = NonNullable<ReturnType<typeof insertAtActive>>;

interface Cands {
  primary: string[];
  english: string[];
  range: Range;
  chosen: string;
}

type SpeechCtor = new () => {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> & { length: number }; resultIndex: number }) => void;
  onend: () => void;
  onerror: (e: { error: string }) => void;
  start(): void;
  stop(): void;
};
const Speech: SpeechCtor | undefined =
  (window as unknown as { SpeechRecognition?: SpeechCtor }).SpeechRecognition ??
  (window as unknown as { webkitSpeechRecognition?: SpeechCtor }).webkitSpeechRecognition;

const SPEECH_LANG: Record<Lang, string> = { ml: 'ml-IN', ta: 'ta-IN', te: 'te-IN', kn: 'kn-IN', hi: 'hi-IN', or: 'or-IN', en: 'en-IN' };

export function HandwritingPad({ onClose }: { onClose: () => void }) {
  const ctx = useEditor();
  const { settings } = ctx;
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [lang, setLang] = useState<Lang>(ctx.lang);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cands, setCands] = useState<Cands | null>(null);
  const [consent, setConsent] = useState(false);
  const [missingModelLang, setMissingModelLang] = useState<Lang | null>(null);
  const [downloadingModel, setDownloadingModel] = useState(false);
  const [engine, setEngine] = useState<string>('');
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [listening, setListening] = useState(false);
  const [padHeight, setPadHeight] = useState<number>(settings.padHeight || 180);
  const [showQuickStart, setShowQuickStart] = useState<boolean>(() => {
    return typeof localStorage !== 'undefined' ? !localStorage.getItem('cine_quickstart_seen') : true;
  });

  const timer = useRef<number | undefined>(undefined);
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;
  const activeLangRef = useRef(lang);
  activeLangRef.current = lang;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const scriptIdRef = useRef(ctx.script.id);
  scriptIdRef.current = ctx.script.id;
  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);
  const inFlightRef = useRef(false);
  const pendingQueuedRef = useRef(false);
  const pendingOverrideRef = useRef<boolean | undefined>(undefined);
  const speech = useRef<InstanceType<SpeechCtor> | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const recognizeRef = useRef<(() => void) | null>(null);

  const pendingKey = `pending-ink:${ctx.script.id}:pad`;

  // Restore any unconverted strokes saved in IndexedDB across restarts/closures
  useEffect(() => {
    mountedRef.current = true;
    reqSeqRef.current++;
    let cancelled = false;
    loadPendingInk(pendingKey).then((saved) => {
      if (!cancelled && mountedRef.current && saved.length > 0 && strokesRef.current.length === 0) {
        strokesRef.current = saved;
        setStrokes(saved);
      }
    });
    return () => {
      cancelled = true;
      mountedRef.current = false;
      reqSeqRef.current++;
      clearTimeout(timer.current);
    };
  }, [pendingKey]);

  const updateStrokes = (next: Stroke[]) => {
    strokesRef.current = next;
    setStrokes(next);
    void savePendingInk(pendingKey, next);
  };

  // Listen to network status changes to process queued ink automatically
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      // use the latest recognize (the effect below registers once; a direct call would
      // capture the first render's language/settings)
      if (strokesRef.current.length > 0) recognizeRef.current?.();
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  /** make sure there is somewhere to write into */
  const ensureTarget = () => {
    if (ctx.active.current) return;
    const s = ctx.ops.get();
    const sc = s.scenes[s.scenes.length - 1];
    const b = sc.blocks[sc.blocks.length - 1];
    ctx.active.current = { sceneId: sc.id, fieldId: b.id, start: b.text.length, end: b.text.length };
  };

  const getPreContext = (): string => {
    const a = ctx.active.current;
    if (!a) return '';
    const sc = ctx.ops.get().scenes.find((x) => x.id === a.sceneId);
    if (!sc) return '';
    const text = a.fieldId === 'h-' + sc.id ? sc.heading : sc.blocks.find((b) => b.id === a.fieldId)?.text ?? '';
    return text.slice(Math.max(0, a.start - 40), a.start);
  };

  const recognize = async (allowOverride?: boolean) => {
    const ink = strokesRef.current;
    if (!ink.length) return;
    if (inFlightRef.current) {
      pendingQueuedRef.current = true;
      pendingOverrideRef.current = allowOverride;
      return;
    }
    const targetLang = activeLangRef.current;
    const targetScriptId = scriptIdRef.current;
    const targetFieldKey = ctx.active.current ? `${ctx.active.current.sceneId}:${ctx.active.current.fieldId}` : null;
    const reqId = ++reqSeqRef.current;
    const curSettings = settingsRef.current;
    const pref = curSettings.onlineRecognition;
    const allowOnline = allowOverride ?? pref === 'on';
    inFlightRef.current = true;
    setBusy(true);
    setError(null);
    setMissingModelLang(null);
    try {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const s of ink) {
        for (const p of s.points) {
          if (p[0] < minX) minX = p[0];
          if (p[0] > maxX) maxX = p[0];
          if (p[1] < minY) minY = p[1];
          if (p[1] > maxY) maxY = p[1];
        }
      }
      const MARGIN = 24;
      const normalized: Stroke[] = ink.map((s) => ({
        ...s,
        points: s.points.map(([x, y, t]) => [x - minX + MARGIN, y - minY + MARGIN, t] as [number, number, number]),
      }));
      const area = {
        width: Math.max(120, Math.round(maxX - minX + MARGIN * 2)),
        height: Math.max(80, Math.round(maxY - minY + MARGIN * 2)),
      };

      let rec;
      try {
        rec = await pickRecognizer(targetLang, allowOnline);
      } catch (e) {
        if (e instanceof RecognitionUnavailable && pref === 'ask') {
          setConsent(true);
          return;
        }
        throw e;
      }
      setEngine(rec.onDevice ? 'On-device' : 'Online · ink only');

      // If offline and using online recognizer, keep ink safely queued
      if (!rec.onDevice && typeof navigator !== 'undefined' && !navigator.onLine) {
        setError('Offline: ink saved. Will recognise automatically when reconnected.');
        return;
      }

      const preContext = getPreContext();
      const prim = await rec.recognize(normalized, targetLang, area, preContext);

      // Stale-result protection: abort if unmounted, superseded, language/script/target changed
      const currentFieldKey = ctx.active.current ? `${ctx.active.current.sceneId}:${ctx.active.current.fieldId}` : null;
      if (
        !mountedRef.current ||
        reqId !== reqSeqRef.current ||
        activeLangRef.current !== targetLang ||
        scriptIdRef.current !== targetScriptId ||
        (targetFieldKey !== null && currentFieldKey !== null && currentFieldKey !== targetFieldKey)
      ) {
        return;
      }

      const primary = prim.candidates;
      const top = primary[0];
      if (!top) {
        setError('Could not read that — try writing a little larger.');
        return;
      }
      ensureTarget();
      const range = insertAtActive(ctx, top, { smartSpace: true });
      // Never clear recognised strokes until insertAtActive() confirms successful insertion
      if (!range) {
        setError('Could not insert text into the active line — tap a line and retry.');
        return;
      }
      const convertedSet = new Set(ink);
      const remaining = strokesRef.current.filter((s) => !convertedSet.has(s));
      updateStrokes(remaining);
      setCands({ primary, english: [], range, chosen: top });
    } catch (e) {
      if (e instanceof ModelNotDownloadedError) {
        setMissingModelLang(e.lang);
        setError(e.message);
        return;
      }
      const msg = e instanceof Error ? e.message : String(e);
      if (/network|fetch|offline|failed to fetch/i.test(msg)) {
        setError('Network offline: ink queued safely. Will recognise when reconnected.');
      } else {
        setError(msg);
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
      if (pendingQueuedRef.current) {
        pendingQueuedRef.current = false;
        const nextOverride = pendingOverrideRef.current;
        pendingOverrideRef.current = undefined;
        if (strokesRef.current.length > 0) void recognize(nextOverride);
      }
    }
  };

  const handleQuickDownload = async (l: Lang) => {
    setDownloadingModel(true);
    const ok = await downloadModel(l);
    setDownloadingModel(false);
    if (ok) {
      setMissingModelLang(null);
      setError(null);
      void recognize();
    }
  };

  const schedule = () => {
    clearTimeout(timer.current);
    if (settings.autoCommitMs > 0) timer.current = window.setTimeout(() => recognize(), settings.autoCommitMs);
  };

  const pick = (c: string) => {
    if (!cands) return;
    const r = replaceRange(ctx, cands.range, c);
    if (r) setCands({ ...cands, range: r, chosen: c });
  };

  const discardLast = () => {
    if (!cands) return;
    replaceRange(ctx, { ...cands.range, leading: 0 }, '');
    setCands(null);
  };

  const key = (k: 'space' | 'enter' | 'backspace') => {
    ensureTarget();
    const a = ctx.active.current!;
    if (k === 'space') insertAtActive(ctx, ' ');
    else if (k === 'backspace') {
      if (a.start === a.end && a.start > 0) ctx.active.current = { ...a, start: a.start - 1 };
      insertAtActive(ctx, '');
    } else {
      const s = ctx.ops.get();
      const sc = s.scenes.find((x) => x.id === a.sceneId)!;
      if (a.fieldId === 'h-' + sc.id) {
        ctx.requestFocus(sc.blocks[0]?.id ?? '', 0);
        if (sc.blocks[0]) ctx.active.current = { sceneId: sc.id, fieldId: sc.blocks[0].id, start: 0, end: 0 };
      } else {
        const b = sc.blocks.find((x) => x.id === a.fieldId)!;
        const id = ctx.ops.splitBlock(sc.id, b.id, a.start, nextType(b.type));
        ctx.active.current = { sceneId: sc.id, fieldId: id, start: 0, end: 0 };
      }
    }
    setCands(null);
  };

  const toggleDictation = () => {
    if (!Speech) return;
    if (listening) {
      speech.current?.stop();
      return;
    }
    const r = new Speech();
    r.lang = SPEECH_LANG[lang];
    r.interimResults = false;
    r.continuous = true;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) {
          ensureTarget();
          insertAtActive(ctx, e.results[i][0].transcript.trim(), { smartSpace: true });
        }
      }
    };
    r.onend = () => setListening(false);
    r.onerror = (e) => {
      if (e.error === 'not-allowed') {
        setError('Microphone permission denied. Allow in Settings > Safari > Microphone.');
      } else if (e.error === 'service-not-allowed' || e.error === 'language-not-supported' || /iPad|iPhone/.test(navigator.userAgent)) {
        setError(`iOS Speech may not support ${LANG_LABEL[lang]}. Tip: Use the microphone key on the iOS onscreen keyboard.`);
      } else {
        setError('Dictation: ' + e.error);
      }
    };
    speech.current = r;
    r.start();
    setListening(true);
  };

  const cycleHeight = () => {
    const next = padHeight <= 180 ? 260 : padHeight <= 260 ? 340 : 180;
    setPadHeight(next);
    ctx.updateSettings({ ...settings, padHeight: next });
  };

  const dismissQuick = () => {
    setShowQuickStart(false);
    try { localStorage.setItem('cine_quickstart_seen', '1'); } catch {}
  };

  const langs: Lang[] = ctx.lang === 'en' ? ['en', 'ml', 'ta', 'te', 'kn', 'hi', 'or'] : [ctx.lang, 'en'];
  const isLeftHanded = settings.handPreference === 'left';

  recognizeRef.current = () => void recognize();
  return (
    <div className={'pad' + (isLeftHanded ? ' pad-lefty' : '')} role="region" aria-label="Handwriting pad">
      <div className="pad-bar">
        <div className="seg" role="group" aria-label="Recognition language">
          {langs.map((l) => (
            <button key={l} className={l === lang ? 'on' : ''} onClick={() => { reqSeqRef.current++; clearTimeout(timer.current); setLang(l); }} aria-pressed={l === lang}>
              {LANG_NATIVE[l]}
            </button>
          ))}
        </div>
        <div className="cands" aria-live="polite">
          {busy && <span className="muted">Reading…</span>}
          {!busy && error && (
            <span className="err">
              {error}{' '}
              {missingModelLang && isOnline ? (
                <button className="link" onClick={() => handleQuickDownload(missingModelLang)} disabled={downloadingModel}>
                  {downloadingModel ? 'Downloading…' : `Download ${LANG_LABEL[missingModelLang]}`}
                </button>
              ) : (
                strokes.length > 0 && <button className="link" onClick={() => recognize()}>Retry</button>
              )}
            </span>
          )}
          {!busy && !error && cands && (
            <>
              {[...cands.primary.slice(0, 5), ...cands.english.slice(0, 3)].map((c, i) => (
                <button key={i + c} className={'cand' + (c === cands.chosen ? ' on' : '') + (i >= Math.min(5, cands.primary.length) ? ' en' : '')} onClick={() => pick(c)}>
                  {c}
                </button>
              ))}
              <button className="cand x" onClick={discardLast} title="Remove what was just inserted" aria-label="Remove last word">✕</button>
            </>
          )}
          {!busy && !error && !cands && (
            <span className="muted pad-hint">
              Write on the line. Pause to convert. Scratch-out over ink to erase.
            </span>
          )}
        </div>
        <div className="pad-actions">
          <span className={'engine-pill ' + (isOnline ? 'online' : 'offline')} title="Recognition Engine Status">
            {engine || (isOnline ? '● Online' : '○ Offline')}
          </span>
          <button className="icon" onClick={cycleHeight} title={`Pad size (${padHeight}px)`} aria-label="Resize pad">
            ↕ {padHeight >= 300 ? 'Max' : padHeight >= 240 ? 'Med' : 'Std'}
          </button>
          {Speech && speechEnabled() && (
            <button className={'icon' + (listening ? ' rec' : '')} onClick={toggleDictation} title="Dictate dialogue" aria-label="Dictate">
              🎙
            </button>
          )}
          <button className="icon" onClick={() => { reqSeqRef.current++; clearTimeout(timer.current); updateStrokes(strokesRef.current.slice(0, -1)); }} title="Undo last stroke" aria-label="Undo stroke">↶</button>
          <button className="icon" onClick={() => { reqSeqRef.current++; clearTimeout(timer.current); updateStrokes([]); void clearPendingInk(pendingKey); setError(null); }} title="Clear canvas ink" aria-label="Clear ink">⌫ ink</button>
          <button className="icon" onClick={onClose} title="Hide pad" aria-label="Hide handwriting pad">▾</button>
        </div>
      </div>

      {showQuickStart && (
        <div className="pad-quickstart-banner" role="status">
          <span>✍️ <b>Apple Pencil:</b> Write anywhere on the pad. Pause to insert. Tap words above to replace. Scribble across to erase.</span>
          <button className="link" onClick={dismissQuick}>Got it ✕</button>
        </div>
      )}

      <div className={'pad-body' + (isLeftHanded ? ' lefty' : '')}>
        {isLeftHanded && (
          <div className="pad-keys">
            {settings.autoCommitMs === 0 && (
              <button className="primary" onClick={() => recognize()} disabled={!strokes.length || busy}>Convert</button>
            )}
            <button onClick={() => key('space')} aria-label="Space">␣</button>
            <button onClick={() => key('backspace')} aria-label="Delete character">⌫</button>
            <button onClick={() => key('enter')} aria-label="New line">⏎</button>
          </div>
        )}

        <div className="pad-area" ref={areaRef} style={{ height: padHeight }}>
          <InkCanvas
            className="pad-canvas"
            ariaLabel="Write here"
            strokes={strokes}
            penOnly={settings.penOnly}
            width={3.2}
            color="#1a1a2e"
            guides
            onStrokeStart={() => clearTimeout(timer.current)}
            onStroke={(s) => {
              const cur = strokesRef.current;
              if (isScratchOut(s, cur)) {
                reqSeqRef.current++;
                clearTimeout(timer.current);
                updateStrokes(applyScratch(s, cur));
                return;
              }
              const next = [...cur, s];
              updateStrokes(next);
              schedule();
            }}
          />
          {consent && (
            <div className="consent" role="dialog" aria-label="Allow online recognition">
              <p>
                <b>This browser has no built-in {LANG_NATIVE[lang]} handwriting engine.</b> Recognise online? Only the pen strokes
                are sent to Google's handwriting service — never your script. You can change this in Settings.
              </p>
              <div className="row">
                <button className="primary" onClick={() => { setConsent(false); ctx.updateSettings({ ...settings, onlineRecognition: 'on' }); recognize(true); }}>
                  Allow
                </button>
                <button onClick={() => { setConsent(false); recognize(true); }}>Just this once</button>
                <button onClick={() => { setConsent(false); ctx.updateSettings({ ...settings, onlineRecognition: 'off' }); setError('Online recognition is off. Turn it on in Settings.'); }}>
                  No
                </button>
              </div>
            </div>
          )}
        </div>

        {!isLeftHanded && (
          <div className="pad-keys">
            {settings.autoCommitMs === 0 && (
              <button className="primary" onClick={() => recognize()} disabled={!strokes.length || busy}>Convert</button>
            )}
            <button onClick={() => key('space')} aria-label="Space">␣</button>
            <button onClick={() => key('backspace')} aria-label="Delete character">⌫</button>
            <button onClick={() => key('enter')} aria-label="New line">⏎</button>
          </div>
        )}
      </div>
      {engine && <div className="engine">{engine}</div>}
    </div>
  );
}
