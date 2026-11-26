import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { speechEnabled } from '../lib/platform';

const SPEECH = speechEnabled();
import { useEditor } from './context';
import { transliterateWord, canTransliterate, isDictionaryWord } from '../lib/translit';
import { detectScript } from '../lib/screenplay';
import { suggestSpellings, isXlitConfigured } from '../lib/xlitServer';
import { setUserWord } from '../lib/db';
import { canApplySuggestion, applySuggestion } from '../lib/fieldSuggestion';
import { scriptReader } from '../lib/tts';
import { convertAll, convertBeforeBoundary } from '../lib/translitInput';

const BOUNDARY = /[\s.,!?;:)\]"'\-—]/;

interface ChipState {
  orig: string;
  conv: string;
  start: number;
  boundary: string;
  caret: number;
  candidates: string[];
}

interface Props {
  id: string;
  sceneId: string;
  value: string;
  className: string;
  placeholder?: string;
  onChange: (v: string) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>, el: HTMLTextAreaElement, accept: (viaEnter?: boolean) => boolean) => void;
  suggestions?: (prefix: string) => string[];
  /** replace whole value with suggestion (true) or only the current word */
  suggestWhole?: boolean;
  showLangTag?: boolean;
  ariaLabel: string;
  /** return true to leave the word being finished in English */
  translitSkip?: (before: string) => boolean;
  /** shrink-wrap the field to its text (parentheticals) */
  autoWidth?: boolean;
}

/** Screenplay words that stay in English even with Manglish/Tanglish typing on. */
const shouldSkip = (word: string, before: string, extra?: (b: string) => boolean) =>
  /^[A-Z]{2,}$/.test(word) || // INT, EXT, CUT, DAY… (ALL CAPS)
  /^(int|ext|i\/e)$/i.test(word) ||
  /\([^)]*$/.test(before) && /^[A-Za-z]{1,2}$/.test(word) || // (V.O.) (O.S.)
  !!extra?.(before);

/** Last automatic conversion, so Backspace right after it restores the Latin word. */
let lastConversion: { id: string; at: number; original: string; converted: string } | null = null;
/** A word the writer chose to keep in English — Enter must not convert it again. */
let keptEnglish: { id: string; at: number } | null = null;

export function Field(p: Props) {
  const ctx = useEditor();
  const el = useRef<HTMLTextAreaElement>(null);
  const [sugs, setSugs] = useState<string[]>([]);
  const [sel, setSel] = useState(0);
  const [focused, setFocused] = useState(false);
  const [chip, setChip] = useState<ChipState | null>(null);
  const reqCounter = useRef(0);
  const activeConvRef = useRef<{ id: string; orig: string; conv: string; start: number; boundary: string; caret: number; reqId: number } | null>(null);
  /** caret to restore right after React writes a changed value (before the next keystroke) */
  const pendingCaret = useRef<number | null>(null);
  /** true while a soft-keyboard IME is composing a word — never rewrite the value then */
  const composingRef = useRef(false);

  // auto-grow + caret restore
  useLayoutEffect(() => {
    const t = el.current!;
    t.style.height = '0px';
    t.style.height = t.scrollHeight + 'px';
    if (pendingCaret.current !== null && document.activeElement === t) {
      t.setSelectionRange(pendingCaret.current, pendingCaret.current);
      pendingCaret.current = null;
    }
  }, [p.value]);
  useEffect(() => {
    const t = el.current!;
    const ro = new ResizeObserver(() => {
      t.style.height = '0px';
      t.style.height = t.scrollHeight + 'px';
    });
    ro.observe(t.parentElement!);
    return () => ro.disconnect();
  }, []);

  // element type changed (e.g. Character → Action): drop stale suggestions
  useEffect(() => {
    if (document.activeElement === el.current) refreshSuggestions(p.value);
    else setSugs([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.className]);

  // programmatic focus requests
  useEffect(() => {
    const f = ctx.focusReq;
    if (!f || f.id !== p.id) return;
    const t = el.current!;
    if (document.activeElement !== t) t.focus({ preventScroll: true });
    t.setSelectionRange(f.start, f.end ?? f.start);
    const r = t.getBoundingClientRect();
    if (r.top < 80 || r.bottom > window.innerHeight - (ctx.penMode ? 300 : 60)) t.scrollIntoView({ block: 'center', behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.focusReq]);

  const track = () => {
    const t = el.current;
    if (!t) return; // field was removed (merged/split) before this ran
    ctx.setActive({ sceneId: p.sceneId, fieldId: p.id, start: t.selectionStart, end: t.selectionEnd });
  };

  const refreshSuggestions = (v: string) => {
    if (!p.suggestions) {
      setSugs([]);
      return;
    }
    const list = p.suggestions(v) ?? [];
    setSugs(list.slice(0, 6));
    setSel(0);
    navigated.current = false;
  };

  /** true once the writer arrows through the list — then Enter picks even on an empty line */
  const navigated = useRef(false);

  const accept = (viaEnter = true): boolean => {
    if (!sugs.length) return false;
    // Enter on an empty cue should do the screenplay thing (→ Action), not grab the first name
    if (viaEnter && !p.value.trim() && !navigated.current) return false;
    const choice = sugs[sel];
    pendingCaret.current = choice.length;
    p.onChange(choice);
    setSugs([]);
    requestAnimationFrame(track);
    return true;
  };

  const triggerOnlineSuggestion = (
    latinWord: string,
    conv: string,
    start: number,
    boundary: string,
    caret: number
  ) => {
    if (!ctx.settings?.onlineSuggestions) return;
    if (!isXlitConfigured()) return;
    if (!ctx.translit || !canTransliterate(ctx.lang) || ctx.lang === 'en') return;
    if (isDictionaryWord(latinWord, ctx.lang)) return;

    const reqId = ++reqCounter.current;
    activeConvRef.current = { id: p.id, orig: latinWord, conv, start, boundary, caret, reqId };

    suggestSpellings(latinWord, ctx.lang).then((results) => {
      if (!activeConvRef.current || activeConvRef.current.reqId !== reqId) return;
      if (document.activeElement !== el.current) return;
      if (!results || results.length === 0 || results[0] === conv) {
        setChip(null);
        return;
      }
      const currentVal = el.current ? el.current.value : p.value;
      if (!canApplySuggestion(currentVal, start, conv)) {
        setChip(null);
        return;
      }
      if (el.current && el.current.selectionStart !== caret) {
        setChip(null);
        return;
      }
      if (!lastConversion || lastConversion.id !== p.id || lastConversion.original !== latinWord) {
        setChip(null);
        return;
      }

      const candidates = [
        results[0],
        ...results.slice(1).filter((c) => c !== conv && c !== results[0]),
      ].slice(0, 3);

      setChip({
        orig: latinWord,
        conv,
        start,
        boundary,
        caret,
        candidates,
      });
    }).catch(() => {});
  };

  const acceptSuggestion = (cand: string) => {
    if (!chip) return;
    const currentVal = el.current ? el.current.value : p.value;
    const res = applySuggestion(currentVal, chip.start, chip.conv, cand, chip.caret);
    if (!res) {
      setChip(null);
      activeConvRef.current = null;
      return;
    }

    setUserWord(ctx.lang, chip.orig, cand).catch(() => {});

    p.onChange(res.newText);
    pendingCaret.current = res.newCaret;
    if (el.current) {
      el.current.value = res.newText;
      el.current.setSelectionRange(res.newCaret, res.newCaret);
    }

    lastConversion = {
      id: p.id,
      at: res.newCaret,
      original: chip.orig,
      converted: cand + chip.boundary,
    };

    setChip(null);
    activeConvRef.current = null;
    requestAnimationFrame(track);
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (chip) {
      setChip(null);
      activeConvRef.current = null;
    }
    let v = e.target.value;
    let caret = e.target.selectionStart;
    const lang = ctx.lang;
    // transliterate the word just finished when a boundary character is typed
    const composing = (e.nativeEvent as InputEvent).isComposing || composingRef.current;
    if (ctx.translit && canTransliterate(lang) && !composing && caret > 1 && v.length > p.value.length) {
      const typed = v[caret - 1];
      if (BOUNDARY.test(typed)) {
        const before = v.slice(0, caret - 1);
        const m = before.match(/[A-Za-z^]+$/);
        if (m && !shouldSkip(m[0], before, p.translitSkip)) {
          const conv = transliterateWord(m[0], lang);
          if (conv !== m[0]) {
            const s = before.length - m[0].length;
            v = v.slice(0, s) + conv + v.slice(caret - 1);
            caret = s + conv.length + 1;
            lastConversion = { id: p.id, at: caret, original: m[0], converted: conv + typed };
            pendingCaret.current = caret;
            triggerOnlineSuggestion(m[0], conv, s, typed, caret);
          }
        }
      }
    }
    p.onChange(v);
    refreshSuggestions(v);
    requestAnimationFrame(track);
  };

  /** Backspace straight after an auto-conversion restores what was typed (e.g. "please") */
  const tryUndoConversion = (): boolean => {
    const t = el.current;
    if (!t || !lastConversion || lastConversion.id !== p.id) return false;
    if (t.selectionStart !== t.selectionEnd || t.selectionStart !== lastConversion.at) return false;
    const lc = lastConversion;
    const s = lc.at - lc.converted.length;
    if (t.value.slice(s, lc.at) !== lc.converted) return false;
    const v = t.value.slice(0, s) + lc.original + t.value.slice(lc.at);
    pendingCaret.current = s + lc.original.length;
    keptEnglish = { id: p.id, at: s + lc.original.length };
    p.onChange(v);
    lastConversion = null;
    setChip(null);
    activeConvRef.current = null;
    return true;
  };
  const afterComposition = () => {
    const t = el.current;
    if (!t || document.activeElement !== t || !ctx.translit) return;
    const r = convertBeforeBoundary(t.value, t.selectionStart, ctx.lang, (w, before) => shouldSkip(w, before, p.translitSkip));
    if (!r) return;
    pendingCaret.current = r.caret;
    lastConversion = { id: p.id, at: r.caret, original: r.original, converted: r.converted + t.value[t.selectionStart - 1] };
    p.onChange(r.value);
  };
  const afterCompositionRef = useRef(afterComposition);
  afterCompositionRef.current = afterComposition;
  const undoRef = useRef(tryUndoConversion);
  undoRef.current = tryUndoConversion;

  // Soft keyboards (Android Gboard/SwiftKey, some iOS) send keydown "Unidentified",
  // so also listen to the standard beforeinput event for backspace.
  useEffect(() => {
    const t = el.current!;
    const onBefore = (ev: InputEvent) => {
      if (ev.inputType === 'deleteContentBackward' && !ev.isComposing && undoRef.current()) ev.preventDefault();
    };
    const onStart = () => (composingRef.current = true);
    const onEnd = () => {
      composingRef.current = false;
      // some keyboards (Samsung, iOS) commit "word " as one composition — convert it now
      requestAnimationFrame(() => afterCompositionRef.current());
    };
    t.addEventListener('beforeinput', onBefore);
    t.addEventListener('compositionstart', onStart);
    t.addEventListener('compositionend', onEnd);
    return () => {
      t.removeEventListener('beforeinput', onBefore);
      t.removeEventListener('compositionstart', onStart);
      t.removeEventListener('compositionend', onEnd);
    };
  }, []);

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!ctx.translit || !canTransliterate(ctx.lang)) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text || !/[A-Za-z]/.test(text)) return;
    const conv = convertAll(text, ctx.lang, (w) => w.length > 1 && w === w.toUpperCase());
    if (conv === text) return;
    e.preventDefault();
    const t = e.currentTarget;
    const a = t.selectionStart;
    const b = t.selectionEnd;
    const v = t.value.slice(0, a) + conv + t.value.slice(b);
    pendingCaret.current = a + conv.length;
    lastConversion = { id: p.id, at: a + conv.length, original: text, converted: conv };
    p.onChange(v);
    refreshSuggestions(v);
    requestAnimationFrame(track);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const t = el.current!;
    const imeKey = e.nativeEvent.isComposing || e.keyCode === 229 || e.key === 'Unidentified';
    if (chip) {
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === '1' || e.code === 'Digit1') {
          e.preventDefault();
          acceptSuggestion(chip.candidates[0]);
          return;
        }
        if ((e.key === '2' || e.code === 'Digit2') && chip.candidates[1]) {
          e.preventDefault();
          acceptSuggestion(chip.candidates[1]);
          return;
        }
        if ((e.key === '3' || e.code === 'Digit3') && chip.candidates[2]) {
          e.preventDefault();
          acceptSuggestion(chip.candidates[2]);
          return;
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setChip(null);
        activeConvRef.current = null;
        return;
      }
      if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' || e.key === 'PageUp' || e.key === 'PageDown') {
        setChip(null);
        activeConvRef.current = null;
      }
    }
    if (SPEECH && e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      const selStart = t.selectionStart;
      const selEnd = t.selectionEnd;
      const toSpeak = selStart !== selEnd ? t.value.slice(selStart, selEnd) : t.value;
      if (toSpeak.trim()) {
        scriptReader.speakText(toSpeak, ctx.ttsLang, ctx.script.language, undefined, p.id, p.sceneId);
      }
      return;
    }
    if (sugs.length && focused) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        navigated.current = true;
        setSel((s) => (s + 1) % sugs.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        navigated.current = true;
        setSel((s) => (s - 1 + sugs.length) % sugs.length);
        return;
      }
      if (e.key === 'Escape') {
        setSugs([]);
        return;
      }
      if (e.key === 'Tab' && !e.shiftKey) {
        e.preventDefault();
        accept(false);
        return;
      }
    }
    if (e.key === 'Backspace' && tryUndoConversion()) {
      e.preventDefault();
      return;
    }
    if (imeKey) {
      // soft keyboard: the value change (handleChange / beforeinput) does the work
      p.onKeyDown?.(e, t, accept);
      return;
    }
    if (e.key !== 'Backspace') lastConversion = null;
    // flush pending transliteration on Enter
    const kept = keptEnglish && keptEnglish.id === p.id && keptEnglish.at === t.selectionStart;
    if (e.key !== 'Enter' && e.key !== 'Backspace') keptEnglish = null;
    if (e.key === 'Enter' && ctx.translit && canTransliterate(ctx.lang) && !kept) {
      const caret = t.selectionStart;
      const before = t.value.slice(0, caret);
      const m = before.match(/[A-Za-z^]+$/);
      if (m && !shouldSkip(m[0], before, p.translitSkip)) {
        const conv = transliterateWord(m[0], ctx.lang);
        if (conv !== m[0]) {
          const s = caret - m[0].length;
          const v = t.value.slice(0, s) + conv + t.value.slice(caret);
          t.value = v;
          t.setSelectionRange(s + conv.length, s + conv.length);
          p.onChange(v);
          lastConversion = { id: p.id, at: s + conv.length, original: m[0], converted: conv };
          triggerOnlineSuggestion(m[0], conv, s, '', s + conv.length);
        }
      }
    }
    p.onKeyDown?.(e, t, accept);
  };

  const tag = p.showLangTag && p.value.trim() ? detectScript(p.value) : 'none';

  return (
    <div className={'field ' + p.className + (focused ? ' focused' : '') + (p.autoWidth ? ' autow' : '')} data-value={p.autoWidth ? (p.value || p.placeholder || '') + ' ' : undefined}>
      <textarea
        ref={el}
        data-field-id={p.id}
        aria-label={p.ariaLabel}
        rows={1}
        cols={p.autoWidth ? 1 : undefined}
        value={p.value}
        placeholder={p.placeholder}
        spellCheck={!ctx.translit}
        lang={ctx.lang}
        inputMode={ctx.penMode ? 'none' : 'text'}
        readOnly={ctx.notepad}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        data-writing-tools="false"
        onChange={handleChange}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onFocus={() => {
          setFocused(true);
          track();
          refreshSuggestions(p.value);
        }}
        onBlur={() => {
          setFocused(false);
          if (ctx.translit && canTransliterate(ctx.lang)) {
            const m = p.value.match(/[A-Za-z^]+$/);
            if (m && !shouldSkip(m[0], p.value, p.translitSkip)) {
              const conv = transliterateWord(m[0], ctx.lang);
              if (conv !== m[0]) {
                const s = p.value.length - m[0].length;
                const v = p.value.slice(0, s) + conv;
                p.onChange(v);
                lastConversion = { id: p.id, at: s + conv.length, original: m[0], converted: conv };
                triggerOnlineSuggestion(m[0], conv, s, '', s + conv.length);
              }
            }
          }
          setTimeout(() => setSugs([]), 150);
          setTimeout(() => {
            setChip(null);
            activeConvRef.current = null;
          }, 150);
        }}
        onSelect={() => {
          track();
          if (chip && el.current && el.current.selectionStart !== chip.caret) {
            setChip(null);
            activeConvRef.current = null;
          }
        }}
        onClick={() => {
          track();
          if (chip && el.current && el.current.selectionStart !== chip.caret) {
            setChip(null);
            activeConvRef.current = null;
          }
        }}
      />
      {tag !== 'none' && tag !== ctx.lang && (
        <span className={'lang-tag lang-' + tag} title="Detected script of this line">
          {tag === 'mixed' ? 'MIX' : tag.toUpperCase()}
        </span>
      )}
      {chip && (
        <div
          className="xlit-chip"
          role="region"
          aria-label="Online spelling suggestions"
          onPointerDown={(e) => e.preventDefault()}
        >
          <span className="xlit-chip-label" aria-hidden="true">
            ✨
          </span>
          {chip.candidates.map((cand, i) => (
            <button
              key={cand}
              type="button"
              className="xlit-chip-btn"
              role="button"
              aria-label={`Replace with ${cand} (Alt+${i + 1})`}
              onClick={() => acceptSuggestion(cand)}
            >
              <span>{cand}</span>
              <span className="xlit-key-hint" aria-hidden="true">
                Alt+{i + 1}
              </span>
            </button>
          ))}
          <button
            type="button"
            className="xlit-chip-close"
            aria-label="Dismiss suggestion"
            onClick={() => {
              setChip(null);
              activeConvRef.current = null;
            }}
          >
            ×
          </button>
        </div>
      )}
      {focused && sugs.length > 0 && (
        <ul className="suggest" role="listbox">
          {sugs.map((s, i) => (
            <li
              key={s}
              role="option"
              aria-selected={i === sel}
              className={i === sel ? 'sel' : ''}
              onPointerDown={(e) => {
                e.preventDefault();
                setSel(i);
                pendingCaret.current = s.length;
                p.onChange(s);
                setSugs([]);
                requestAnimationFrame(track);
              }}
            >
              {s}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
