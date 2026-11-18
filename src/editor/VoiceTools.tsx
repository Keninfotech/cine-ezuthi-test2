/**
 * Voice & translation tools that work in every writing stage:
 *  - DictationButton: speech-to-text into whatever field the writer is in
 *    (optionally translated into the script's language on the way in).
 *  - VoiceTranslateDialog: type / dictate / paste text in any language,
 *    translate it, hear it read aloud, and insert it into the script.
 */
import { useEffect, useState } from 'react';
import type { Lang } from '../lib/types';
import { Modal } from '../ui/Modal';
import { WORLD_LANGS, worldLang } from '../lib/languages';
import { dictation, sttSupported, isIOS } from '../lib/stt';
import { translateDetailed } from '../lib/translate';
import { speakPlain, stopPlain, ttsSupported } from '../lib/speak';
import { transliterate, canTransliterate } from '../lib/translit';

/* ---------- insert into whichever text box was last focused ---------- */

let lastEditable: HTMLTextAreaElement | HTMLInputElement | null = null;
let lastSel: [number, number] = [0, 0];

const isEditable = (el: EventTarget | null): el is HTMLTextAreaElement | HTMLInputElement =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLInputElement && /^(text|search|)$/.test(el.type));

if (typeof document !== 'undefined') {
  document.addEventListener('focusin', (e) => {
    if (isEditable(e.target) && !e.target.closest('.voice-tool')) lastEditable = e.target;
  });
  document.addEventListener('selectionchange', () => {
    const a = document.activeElement;
    if (a && a === lastEditable) lastSel = [lastEditable.selectionStart ?? 0, lastEditable.selectionEnd ?? 0];
  });
}

export const hasInsertTarget = () => !!lastEditable && document.contains(lastEditable);

/**
 * Insert text at the caret of the last focused field, going through the native
 * value setter + an "input" event so React's onChange (and autosave) run.
 */
export function insertIntoLastField(text: string): boolean {
  const el = lastEditable;
  if (!el || !document.contains(el)) return false;
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  const focused = document.activeElement === el;
  const start = focused ? el.selectionStart ?? el.value.length : Math.min(lastSel[0], el.value.length);
  const end = focused ? el.selectionEnd ?? start : Math.min(lastSel[1], el.value.length);
  const before = el.value.slice(0, start);
  const ins = (before && !/\s$/.test(before) && !/^[\s.,!?;:।)]/.test(text) ? ' ' : '') + text;
  const next = before + ins + el.value.slice(end);
  setter?.call(el, next);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  const caret = start + ins.length;
  requestAnimationFrame(() => {
    try {
      el.focus({ preventScroll: true });
      el.setSelectionRange(caret, caret);
    } catch {}
  });
  lastSel = [caret, caret];
  return true;
}

/** Selected text in the last field (or the whole field if nothing is selected). */
export function textFromLastField(): string {
  const el = lastEditable;
  if (!el || !document.contains(el)) return '';
  const [a, b] = lastSel;
  return a !== b ? el.value.slice(a, b) : el.value;
}

/* ---------- shared language picker ---------- */

function LangSelect({ value, onChange, auto, label }: { value: string; onChange: (v: string) => void; auto?: boolean; label: string }) {
  return (
    <select className="input" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {auto && <option value="auto">Detect language</option>}
      {WORLD_LANGS.map((l) => (
        <option key={l.code} value={l.code}>
          {l.label}
          {l.native !== l.label && l.native !== 'English' ? ` · ${l.native}` : ''}
        </option>
      ))}
    </select>
  );
}

/* ---------- dictation (speech → text) into the script ---------- */

export function DictationButton({ scriptLang, compact }: { scriptLang: Lang; compact?: boolean }) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState<string>(() => {
    try {
      return localStorage.getItem('cine_dict_lang') || scriptLang;
    } catch {
      return scriptLang;
    }
  });
  const [toScript, setToScript] = useState(true);
  const supported = sttSupported();

  useEffect(() => () => dictation.stop(), []);
  useEffect(() => {
    try {
      localStorage.setItem('cine_dict_lang', lang);
    } catch {}
  }, [lang]);

  const start = () => {
    setErr(null);
    if (!hasInsertTarget()) {
      setErr('Tap into a line of your script first, then press the mic.');
      return;
    }
    dictation.start(worldLang(lang).speech, {
      onInterim: setInterim,
      onStateChange: setListening,
      onError: (m) => setErr(m),
      onFinal: async (text) => {
        let out = text;
        const needTranslate = toScript && lang !== scriptLang && !(lang.startsWith('en') && scriptLang === 'en');
        if (needTranslate) {
          const r = await translateDetailed(text, lang, scriptLang);
          out = r.text;
          if (!r.translated) setErr('Offline — inserted without translation.');
        } else if (canTransliterate(scriptLang) && /[A-Za-z]/.test(out) && lang === scriptLang) {
          // some engines return romanised text for Indic speech — put it in the right script
          out = transliterate(out, scriptLang);
        }
        insertIntoLastField(out);
      },
    });
  };

  if (!supported) {
    return (
      <button className="voice-tool mic-btn" disabled title="Dictation needs Chrome, Edge or Safari (not available in this browser)" aria-label="Dictation not supported">
        🎙{compact ? '' : ' Dictate'}
      </button>
    );
  }

  return (
    <span className="voice-tool dict-wrap">
      <button
        type="button"
        className={'mic-btn' + (listening ? ' on' : '')}
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => (listening ? dictation.stop() : start())}
        aria-pressed={listening}
        title={listening ? 'Stop dictation' : `Dictate in ${worldLang(lang).label}`}
      >
        {listening ? '■' : '🎙'}
        {compact ? '' : listening ? ' Stop' : ' Dictate'}
      </button>
      <button type="button" className="mic-lang" onPointerDown={(e) => e.preventDefault()} onClick={() => setOpen((v) => !v)} aria-label="Dictation language" title="Dictation language">
        {worldLang(lang).code.toUpperCase()} ▾
      </button>
      {open && (
        <div className="dict-pop" role="dialog" aria-label="Dictation settings">
          <label>
            Speak in
            <LangSelect value={lang} onChange={setLang} label="Dictation language" />
          </label>
          {lang !== scriptLang && (
            <label className="row">
              <input type="checkbox" checked={toScript} onChange={(e) => setToScript(e.target.checked)} /> Translate into the script language
            </label>
          )}
          {isIOS() && <p className="muted small">On iPhone/iPad, dictation uses Siri. Turn on Settings → General → Keyboard → Enable Dictation.</p>}
          <button className="tb" onClick={() => setOpen(false)}>Done</button>
        </div>
      )}
      {(listening || interim) && <span className="dict-live" aria-live="polite">{interim || 'Listening…'}</span>}
      {err && (
        <span className="dict-err" role="alert" onClick={() => setErr(null)}>
          {err}
        </span>
      )}
    </span>
  );
}

/* ---------- universal voice + translate tool ---------- */

export function VoiceTranslateDialog({ scriptLang, onClose }: { scriptLang: Lang; onClose: () => void }) {
  const [src, setSrc] = useState(() => textFromLastField());
  const [from, setFrom] = useState<string>('auto');
  const [to, setTo] = useState<string>(scriptLang === 'en' ? 'ml' : 'en');
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');

  useEffect(
    () => () => {
      dictation.stop();
      stopPlain();
    },
    []
  );

  const doTranslate = async (text = src) => {
    if (!text.trim()) return;
    setBusy(true);
    setNote(null);
    const r = await translateDetailed(text, from, to);
    setOut(r.text);
    if (!r.translated) setNote('You appear to be offline — showed a script conversion instead of a translation.');
    setBusy(false);
  };

  const mic = () => {
    if (listening) return dictation.stop();
    const code = from === 'auto' ? scriptLang : from;
    dictation.start(worldLang(code).speech, {
      onInterim: setInterim,
      onStateChange: setListening,
      onError: setNote,
      onFinal: (t) => setSrc((s) => (s && !/\s$/.test(s) ? s + ' ' : s) + t),
    });
  };

  const speak = async (text: string, code: string) => {
    if (!text.trim()) return;
    const r = await speakPlain(text, worldLang(code === 'auto' ? scriptLang : code).speech);
    if (!r.hadVoice) {
      setNote(
        `No ${worldLang(code === 'auto' ? scriptLang : code).label} voice is installed on this device, so the browser used its default voice. ` +
          'Install one in your system settings (Android: Settings → Text-to-speech; iOS: Settings → Accessibility → Spoken Content → Voices; Windows: Settings → Time & language → Speech).'
      );
    }
  };

  return (
    <Modal title="Voice & Translate" onClose={onClose} wide>
      <div className="form voice-tool vt-dialog">
        <div className="vt-cols">
          <section>
            <div className="vt-head">
              <LangSelect value={from} onChange={setFrom} auto label="From language" />
              <button
                className="tb"
                onClick={() => {
                  if (from === 'auto') return;
                  setFrom(to);
                  setTo(from);
                  if (out) {
                    setSrc(out);
                    setOut(src);
                  }
                }}
                disabled={from === 'auto'}
                aria-label="Swap languages"
                title="Swap"
              >
                ⇄
              </button>
            </div>
            <textarea
              className="input vt-text"
              value={src + (interim ? (src ? ' ' : '') + interim : '')}
              onChange={(e) => setSrc(e.target.value)}
              placeholder="Type, paste or dictate text in any language…"
              rows={6}
            />
            <div className="vt-actions">
              {sttSupported() && (
                <button className={'tb mic-btn' + (listening ? ' on' : '')} onClick={mic} aria-pressed={listening}>
                  {listening ? '■ Stop' : '🎙 Dictate'}
                </button>
              )}
              {ttsSupported() && (
                <button className="tb" onClick={() => speak(src, from)} disabled={!src.trim()}>
                  🔊 Listen
                </button>
              )}
              <button className="tb" onClick={() => setSrc('')} disabled={!src}>Clear</button>
            </div>
          </section>
          <section>
            <div className="vt-head">
              <LangSelect value={to} onChange={setTo} label="To language" />
              <button className="tb primary" onClick={() => doTranslate()} disabled={busy || !src.trim()}>
                {busy ? 'Translating…' : 'Translate'}
              </button>
            </div>
            <textarea className="input vt-text" value={out} onChange={(e) => setOut(e.target.value)} placeholder="Translation" rows={6} />
            <div className="vt-actions">
              {ttsSupported() && (
                <button className="tb" onClick={() => speak(out, to)} disabled={!out.trim()}>
                  🔊 Listen
                </button>
              )}
              <button className="tb" onClick={() => navigator.clipboard?.writeText(out).catch(() => {})} disabled={!out}>
                Copy
              </button>
              <button
                className="tb primary"
                disabled={!out || !hasInsertTarget()}
                title={hasInsertTarget() ? 'Insert at the cursor in your script' : 'Tap into a line of your script first'}
                onClick={() => {
                  if (insertIntoLastField(out)) onClose();
                }}
              >
                Insert into script
              </button>
              <button className="tb" onClick={() => stopPlain()}>■ Stop voice</button>
            </div>
          </section>
        </div>
        {note && <p className="vt-note" role="status">{note}</p>}
        <p className="muted small">
          Translation is optional and uses Google Translate when online. Your script stays in its own language unless you insert a translation.
          Dictation works in Chrome/Edge (Windows, Mac, Android) and Safari (iPhone/iPad, Mac).
        </p>
      </div>
    </Modal>
  );
}
