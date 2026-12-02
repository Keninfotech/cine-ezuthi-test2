import { useEffect, useRef, useState } from 'react';
import type { Lang, Script } from './lib/types';
import { LANG_LABEL, LANG_NATIVE } from './lib/types';
import { deleteScript, listScripts, saveScript, persistent } from './lib/db';
import { emptyScript, sampleScript } from './lib/sample';
import { importBackup } from './lib/backup';
import { Modal } from './ui/Modal';
import { pageCount, DEFAULT_CALIBRATION } from './lib/screenplay';
import { LANG_EXAMPLES } from './lib/langExamples';
import { TranslateDialog } from './editor/Dialogs';
import { ScenoraaMark } from './ScenoraaMark';
import { isNativeApp } from './lib/platform';
import {
  ALL_SUPPORTED_LANGS,
  downloadSelectedModels,
  getPreferredLanguages,
  setPreferredLanguages,
  ESTIMATED_MODEL_SIZE_MB,
} from './lib/mlkitModels';

export function Library({
  onOpen,
  onSettings,
  isDark = true,
  onToggleDark,
}: {
  onOpen: (id: string) => void;
  onSettings: () => void;
  isDark?: boolean;
  onToggleDark?: () => void;
}) {
  const [internalDark, setInternalDark] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.getAttribute('data-theme') !== 'light';
    }
    return true;
  });

  const activeDark = onToggleDark !== undefined ? isDark : internalDark;

  const handleToggleDark = () => {
    if (onToggleDark) {
      onToggleDark();
    } else {
      const next = !internalDark;
      setInternalDark(next);
      if (typeof document !== 'undefined') {
        document.documentElement.setAttribute('data-theme', next ? 'dark' : 'light');
        try {
          localStorage.setItem('cine_dark_mode', String(next));
        } catch {}
      }
    }
  };

  const [scripts, setScripts] = useState<Script[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [lang, setLang] = useState<Lang>('ml');
  const [restore, setRestore] = useState<File | null>(null);
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [confirmDel, setConfirmDel] = useState<Script | null>(null);
  const [translateTarget, setTranslateTarget] = useState<Script | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = () => listScripts().then(setScripts);
  useEffect(() => {
    refresh();
  }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const s = emptyScript(title.trim() || 'Untitled', lang);
    await saveScript(s);
    onOpen(s.id);
  };

  const openSample = async () => {
    const s = sampleScript();
    await saveScript(s);
    onOpen(s.id);
  };

  return (
    <div className="library">
      <header className="lib-head">
        <div className="brand">
          <div className="brand-logo" aria-hidden="true">
            <ScenoraaMark size={30} />
          </div>
          <div className="brand-copy">
            <div className="brand-title-row">
              <h1 className="brand-name">Scenoraa</h1>
            </div>
            <p className="brand-tagline">Pen-first screenplay writing workspace for Indian regional cinema</p>
          </div>
        </div>
        <div className="lib-head-actions">
          <button
            className="icon lib-theme-btn"
            onClick={handleToggleDark}
            aria-label={activeDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={activeDark ? 'Switch to light mode' : 'Switch to dark mode'}
            data-testid="dark-mode-toggle"
          >
            {activeDark ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="5" />
                <line x1="12" y1="1" x2="12" y2="3" />
                <line x1="12" y1="21" x2="12" y2="23" />
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                <line x1="1" y1="12" x2="3" y2="12" />
                <line x1="21" y1="12" x2="23" y2="12" />
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
              </svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>
          <button className="icon lib-settings-btn" onClick={onSettings} aria-label="Settings" title="Settings & Calibration">⚙</button>
        </div>
      </header>

      <div className="lib-actions">
        <button className="primary big" onClick={() => setCreating(true)}>+ New script</button>
        <button className="secondary" onClick={openSample}>Open sample script</button>
        <button className="subtle" onClick={() => fileRef.current?.click()}>Restore backup…</button>
        <input ref={fileRef} type="file" accept=".cine,application/octet-stream" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) { setRestore(f); setErr(''); setPass(''); } e.target.value = ''; }} />
      </div>

      {scripts === null ? null : scripts.length === 0 ? (
        <div className="empty">
          <div className="empty-symbol" aria-hidden="true">✒</div>
          <p className="empty-title">No screenplays in library</p>
          <p className="muted">Create a new script in Malayalam, Tamil, Telugu, Kannada, Hindi, Odia, or English, or open the sample draft to explore.</p>
        </div>
      ) : (
        <div className="script-shelf">
          <div className="shelf-header">
            <span className="col-title">Screenplay</span>
            <span className="col-meta">Length</span>
            <span className="col-date">Last Edited</span>
            <span className="col-actions">Actions</span>
          </div>
          <ul className="script-list">
            {scripts.map((s) => {
              const pages = pageCount(s, DEFAULT_CALIBRATION).pages;
              return (
                <li key={s.id} className="script-card">
                  <button className="open" onClick={() => onOpen(s.id)}>
                    <div className="script-card-main">
                      <span className="st">{s.title || 'Untitled'}</span>
                      <span className="script-lang-pill">{LANG_NATIVE[s.language]}</span>
                    </div>
                    <div className="script-card-stats">
                      <span className="stat-scenes">{s.scenes.length} {s.scenes.length === 1 ? 'scene' : 'scenes'}</span>
                      <span className="stat-dot">·</span>
                      <span className="stat-pages">≈{pages.toFixed(1)} pg</span>
                    </div>
                    <div className="script-card-date">
                      {new Date(s.updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </div>
                    <span className="open-glyph" aria-hidden="true">→</span>
                  </button>
                  <div className="script-card-controls">
                    <button className="link" onClick={() => setTranslateTarget(s)} aria-label={'Translate ' + s.title} title="Translate screenplay">
                      🌐 Translate
                    </button>
                    <button className="link danger" onClick={() => setConfirmDel(s)} aria-label={'Delete ' + s.title} title="Delete screenplay">
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <p className="privacy">🔒 Private by design · Scripts and media are stored locally on this device.</p>
      {!persistent && <p className="privacy err">This browser is blocking storage here, so scripts live only until you close the page. Install or open the app normally to keep your work.</p>}

      {creating && (
        <Modal title="New script" onClose={() => setCreating(false)}>
          <form className="form" onSubmit={create}>
            <label>Title<input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={LANG_EXAMPLES[lang]?.scriptTitle ?? 'e.g. Untitled'} /></label>
            <div className="lbl">Writing language</div>
            <div className="seg big lang-grid">
              {(['ml', 'ta', 'te', 'kn', 'hi', 'or', 'en'] as Lang[]).map((l) => (
                <button type="button" key={l} className={l === lang ? 'on' : ''} onClick={() => setLang(l)} aria-pressed={l === lang}>{LANG_NATIVE[l]}</button>
              ))}
            </div>
            <p className="muted small">Same language in, same language out — nothing is translated. English words inside dialogue are fine.</p>
            <button className="primary" type="submit">Create</button>
          </form>
        </Modal>
      )}

      {restore && (
        <Modal title="Restore encrypted backup" onClose={() => setRestore(null)}>
          <form className="form" onSubmit={async (e) => {
            e.preventDefault();
            try {
              const s = await importBackup(restore, pass);
              setRestore(null);
              onOpen(s.id);
            } catch (x) { setErr((x as Error).message); }
          }}>
            <p className="small">{restore.name}</p>
            <label>Passphrase<input className="input" type="password" autoFocus value={pass} onChange={(e) => setPass(e.target.value)} /></label>
            {err && <p className="err small">{err}</p>}
            <p className="muted small">The script is restored as a new copy; nothing on this device is overwritten.</p>
            <button className="primary" type="submit">Restore</button>
          </form>
        </Modal>
      )}

      {confirmDel && (
        <Modal title="Delete script?" onClose={() => setConfirmDel(null)}>
          <p>“{confirmDel.title}”, its versions, voice memos and photos will be removed from this device. This can't be undone.</p>
          <div className="row">
            <button className="danger-btn" onClick={async () => { await deleteScript(confirmDel.id); setConfirmDel(null); refresh(); }}>Delete</button>
            <button onClick={() => setConfirmDel(null)}>Cancel</button>
          </div>
        </Modal>
      )}

      {translateTarget && (
        <TranslateDialog
          script={translateTarget}
          onClose={() => setTranslateTarget(null)}
          onApplyTranslatedScript={async (newScript, _asCopy) => {
            await saveScript(newScript);
            setTranslateTarget(null);
            refresh();
            onOpen(newScript.id);
          }}
        />
      )}
    </div>
  );
}

export function Welcome({ onDone, onSample }: { onDone: () => void; onSample: () => void }) {
  const [step, setStep] = useState(0);
  const [prefLangs, setPrefLangs] = useState<Lang[]>(() => getPreferredLanguages());
  const [dlBusy, setDlBusy] = useState(false);
  const [dlMsg, setDlMsg] = useState<string | null>(null);

  const togglePref = (l: Lang) => {
    const next = prefLangs.includes(l) ? prefLangs.filter((x) => x !== l) : [...prefLangs, l];
    setPrefLangs(next);
    setPreferredLanguages(next);
  };

  const downloadChosen = async () => {
    if (!prefLangs.length) return;
    setDlBusy(true);
    setDlMsg(null);
    const res = await downloadSelectedModels(prefLangs);
    const okCount = Object.values(res).filter(Boolean).length;
    setDlBusy(false);
    setDlMsg(
      okCount === prefLangs.length
        ? `✓ ${okCount} language pack${okCount > 1 ? 's' : ''} ready for offline use.`
        : `Downloaded ${okCount}/${prefLangs.length}. Check connection or retry in Settings → Offline Language Packs.`,
    );
  };

  const steps = [
    {
      t: 'Keep your pen.',
      b: (
        <>
          <p>Scenoraa turns handwriting in <b>Malayalam</b>, <b>Tamil</b>, <b>Telugu</b>, <b>Kannada</b>, <b>Hindi</b>, <b>Odia</b>, or <b>English</b> into typed text in the same language, then lays it out as a proper screenplay.</p>
          <p className="muted">No translation. Write in your native language, get a formatted screenplay.</p>
        </>
      ),
    },
    {
      t: 'Choose your writing languages',
      b: (
        <>
          <p className="muted small">
            Select the languages you write in.{isNativeApp() ? ' Download their offline packs (~20 MB each) so handwriting works anywhere without internet.' : ' You can switch languages anytime while writing.'}
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 6, margin: '8px 0' }}>
            {ALL_SUPPORTED_LANGS.map((l) => (
              <label key={l} className="check" style={{ padding: '4px 6px', border: '1px solid var(--line)', borderRadius: 6 }}>
                <input type="checkbox" checked={prefLangs.includes(l)} onChange={() => togglePref(l)} />
                <span>
                  <span lang={l}>{LANG_NATIVE[l]}</span> <span className="muted small">{LANG_LABEL[l]}</span>
                  {isNativeApp() && <span className="muted small"> (~{ESTIMATED_MODEL_SIZE_MB[l]} MB)</span>}
                </span>
              </label>
            ))}
          </div>
          {isNativeApp() && (
            <div className="row" style={{ gap: 8, marginTop: 8, alignItems: 'center' }}>
              <button type="button" className="gold" onClick={downloadChosen} disabled={dlBusy || prefLangs.length === 0}>
                {dlBusy ? 'Downloading packs…' : `Download selected (${prefLangs.length})`}
              </button>
              {dlMsg && <span className="small muted">{dlMsg}</span>}
            </div>
          )}
        </>
      ),
    },
    {
      t: 'Write, then fix in one tap',
      b: (
        <ul className="tips">
          <li>✍ Open the <b>handwriting pad</b> and write a phrase on the line. Pause — it becomes text.</li>
          <li>👆 Wrong word? Tap one of the <b>alternatives</b> above the pad. English suggestions are there too for mixed lines.</li>
          <li>〰 <b>Scribble over</b> ink to erase it.</li>
          <li>⌨ Or type Manglish/Tanglish: <code>njaan vannu</code> → ഞാൻ വന്നു.</li>
        </ul>
      ),
    },
    {
      t: 'Screenplay does itself',
      b: (
        <ul className="tips">
          <li><b>Enter</b> moves Character → Dialogue → Character, like Final Draft.</li>
          <li><b>Tab</b> or the toolbar changes the element. Type <code>INT.</code> on a new line to start a scene.</li>
          <li>Use <b>Cards</b> to rearrange scenes, <b>Scene notes</b> for voice memos, photos and sketches.</li>
          <li>Export to <b>PDF</b>, Word, Fountain, or share a scene on <b>WhatsApp</b>.</li>
        </ul>
      ),
    },
    {
      t: 'Your script stays yours',
      b: (
        <>
          <p>Everything is saved <b>on this device only</b>, automatically, with version history. Nothing is uploaded.</p>
          <p className="muted">Want a copy in the cloud? Export an <b>encrypted backup</b> — only your passphrase opens it.</p>
        </>
      ),
    },
  ];
  const s = steps[step];
  return (
    <Modal title="Welcome" onClose={onDone}>
      <div className="welcome">
        <div className="dots" aria-hidden>{steps.map((_, i) => <span key={i} className={i === step ? 'on' : ''} />)}</div>
        <h3>{s.t}</h3>
        {s.b}
        <div className="row">
          {step > 0 && <button onClick={() => setStep(step - 1)}>Back</button>}
          <span className="spacer" />
          {step < steps.length - 1 ? (
            <button className="primary" onClick={() => setStep(step + 1)}>Next</button>
          ) : (
            <>
              <button onClick={onDone}>Start writing</button>
              <button className="primary" onClick={onSample}>Open the sample</button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
