import { useContext, useEffect, useMemo, useState } from 'react';
import type { Lang, Script, Settings, Version } from '../lib/types';
import { LANG_LABEL, LANG_NATIVE, REVISION_DRAFTS } from '../lib/types';
import { Modal } from '../ui/Modal';
import { Ctx, useEditor } from './context';
import {
  checkCharacterConsistency, cueName, findAll, renameCharacter, replaceAll, wordCount, DEFAULT_CALIBRATION,
} from '../lib/screenplay';
import { deleteUserWord, deleteVersion, listUserWords, listVersions, saveVersion, setUserWord, storageEstimate, requestPersistence } from '../lib/db';
import { breakdownCSV, docBlob, download, printPDF, safeName, shareToWhatsApp, toFountain } from '../lib/exporters';
import { exportBackup } from '../lib/backup';
import { LANG_EXAMPLES } from '../lib/langExamples';
import { translateScript } from '../lib/translate';
import { scriptReader, getAvailableVoices } from '../lib/tts';

// ---------------- Find & replace ----------------

export function FindBar({ onClose }: { onClose: () => void }) {
  const { script, ops, requestFocus } = useEditor();
  const [q, setQ] = useState('');
  const [r, setR] = useState('');
  const [cs, setCs] = useState(false);
  const [i, setI] = useState(0);
  const [msg, setMsg] = useState('');
  const matches = useMemo(() => findAll(script, q, cs), [script, q, cs]);

  const go = (idx: number) => {
    if (!matches.length) return;
    const n = (idx + matches.length) % matches.length;
    setI(n);
    const m = matches[n];
    const id = m.blockId === 'heading' ? 'h-' + m.sceneId : m.blockId;
    requestFocus(id, m.index, m.index + m.length);
  };

  const replaceOne = () => {
    const m = matches[i];
    if (!m) return;
    const s = ops.get();
    const sc = s.scenes.find((x) => x.id === m.sceneId)!;
    if (m.blockId === 'heading') ops.setHeading(sc.id, sc.heading.slice(0, m.index) + r + sc.heading.slice(m.index + m.length));
    else {
      const b = sc.blocks.find((x) => x.id === m.blockId)!;
      ops.setBlockText(sc.id, b.id, b.text.slice(0, m.index) + r + b.text.slice(m.index + m.length));
    }
    setMsg('Replaced 1');
  };

  return (
    <div className="findbar" role="search">
      <input className="input" autoFocus placeholder="Find" value={q} onChange={(e) => { setQ(e.target.value); setI(0); setMsg(''); }} onKeyDown={(e) => { if (e.key === 'Enter') go(e.shiftKey ? i - 1 : i + 1); if (e.key === 'Escape') onClose(); }} aria-label="Find" />
      <span className="muted small count">{q ? (matches.length ? `${i + 1} of ${matches.length}` : 'No matches') : ''}</span>
      <button onClick={() => go(i - 1)} disabled={!matches.length} aria-label="Previous match">↑</button>
      <button onClick={() => go(i + 1)} disabled={!matches.length} aria-label="Next match">↓</button>
      <input className="input" placeholder="Replace with" value={r} onChange={(e) => setR(e.target.value)} aria-label="Replace with" />
      <button onClick={replaceOne} disabled={!matches.length}>Replace</button>
      <button onClick={() => { const res = replaceAll(ops.get(), q, r, cs); ops.replace(res.script); setMsg(`Replaced ${res.count}`); }} disabled={!matches.length}>All</button>
      <label className="small"><input type="checkbox" checked={cs} onChange={(e) => setCs(e.target.checked)} /> Aa</label>
      {msg && <span className="small ok">{msg}</span>}
      <button className="icon" onClick={onClose} aria-label="Close find">✕</button>
    </div>
  );
}

// ---------------- Characters ----------------

export function CharactersDialog({ onClose }: { onClose: () => void }) {
  const { script, ops } = useEditor();
  const [newName, setNewName] = useState('');
  const stats = useMemo(() => {
    const m = new Map<string, { lines: number; scenes: Set<number> }>();
    script.scenes.forEach((s, si) =>
      s.blocks.forEach((b) => {
        if (b.type !== 'character') return;
        const n = cueName(b.text);
        if (!n) return;
        const e = m.get(n) ?? { lines: 0, scenes: new Set() };
        e.lines++;
        e.scenes.add(si + 1);
        m.set(n, e);
      }),
    );
    return m;
  }, [script]);
  const known = new Set(script.characters.map((c) => c.name));
  const detected = [...stats.keys()].filter((n) => !known.has(n));

  const setChars = (characters: Script['characters']) => ops.update((s) => ({ ...s, characters }));

  return (
    <Modal title="Character database" onClose={onClose} wide>
      <p className="muted">Names here power auto-complete in character cues and the consistency checker.</p>
      <table className="tbl">
        <thead><tr><th>Name</th><th>Description</th><th>Speaks</th><th>Scenes</th><th /></tr></thead>
        <tbody>
          {script.characters.map((c, i) => (
            <tr key={i}>
              <td><input className="input" value={c.name} aria-label="Character name" onChange={(e) => setChars(script.characters.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} /></td>
              <td><input className="input" value={c.description} aria-label="Description" placeholder="Age, role, look…" onChange={(e) => setChars(script.characters.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} /></td>
              <td className="num">{stats.get(c.name)?.lines ?? 0}</td>
              <td className="small">{[...(stats.get(c.name)?.scenes ?? [])].join(', ') || '—'}</td>
              <td><button className="link danger" onClick={() => setChars(script.characters.filter((_, j) => j !== i))}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (newName.trim()) { setChars([...script.characters, { name: newName.trim(), description: '' }]); setNewName(''); } }}>
        <input className="input" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Add a character" aria-label="New character name" />
        <button className="primary" type="submit">Add</button>
      </form>
      {detected.length > 0 && (
        <>
          <h4>Found in the script, not in the database</h4>
          <div className="row wrap">
            {detected.map((n) => (
              <button key={n} className="chip-btn" onClick={() => setChars([...script.characters, { name: n, description: '' }])}>+ {n} <span className="muted">({stats.get(n)!.lines})</span></button>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

// ---------------- Consistency ----------------

export function ConsistencyDialog({ onClose }: { onClose: () => void }) {
  const { script, ops } = useEditor();
  const issues = useMemo(() => checkCharacterConsistency(script), [script]);
  const [choice, setChoice] = useState<Record<number, string>>({});
  const [ignored, setIgnored] = useState<Set<string>>(new Set());
  const visible = issues.filter((is) => !ignored.has(is.variants.map((v) => v.name).join('|')));

  const fix = (idx: number) => {
    const is = issues[idx];
    const target = choice[idx] ?? is.canonical;
    let s = ops.get();
    for (const v of is.variants) if (v.name !== target) s = renameCharacter(s, v.name, target);
    ops.replace(s);
  };

  return (
    <Modal title="Character name check" onClose={onClose}>
      <p className="muted">Handwriting recognition can spell a name slightly differently from scene to scene. These look like the same person.</p>
      {visible.length === 0 && <p className="ok">✓ All character names are consistent.</p>}
      {visible.map((is) => {
        const idx = issues.indexOf(is);
        const key = is.variants.map((v) => v.name).join('|');
        return (
          <div className="issue" key={key}>
            {is.variants.map((v) => (
              <label key={v.name} className="variant">
                <input type="radio" name={'c' + idx} checked={(choice[idx] ?? is.canonical) === v.name} onChange={() => setChoice({ ...choice, [idx]: v.name })} />
                <b>{v.name}</b> <span className="muted small">{v.count}× · scene {v.scenes.join(', ')}</span>
              </label>
            ))}
            <div className="row">
              <button className="primary" onClick={() => fix(idx)}>Use “{choice[idx] ?? is.canonical}” everywhere</button>
              <button onClick={() => setIgnored(new Set([...ignored, key]))}>They're different people</button>
            </div>
          </div>
        );
      })}
    </Modal>
  );
}

// ---------------- Versions ----------------

export function VersionsDialog({ onClose }: { onClose: () => void }) {
  const { script, ops } = useEditor();
  const [versions, setVersions] = useState<Version[]>([]);
  const [label, setLabel] = useState('');
  const refresh = () => listVersions(script.id).then(setVersions);
  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const restore = async (v: Version) => {
    await saveVersion(ops.get(), 'Before restoring “' + v.label + '”', true);
    ops.replace({ ...v.snapshot, id: script.id, updatedAt: Date.now() });
    onClose();
  };

  const summary = (s: Script) => `${s.scenes.length} scenes · ${wordCount(s)} words`;
  const diff = (s: Script) => {
    const before = new Map(s.scenes.map((x) => [x.id, JSON.stringify([x.heading, x.blocks])]));
    let changed = 0, added = 0;
    for (const x of script.scenes) {
      const b = before.get(x.id);
      if (b === undefined) added++;
      else if (b !== JSON.stringify([x.heading, x.blocks])) changed++;
    }
    const removed = s.scenes.filter((x) => !script.scenes.some((y) => y.id === x.id)).length;
    const parts = [changed && `${changed} changed`, added && `${added} added`, removed && `${removed} removed`].filter(Boolean);
    return parts.length ? 'Since then: ' + parts.join(', ') : 'Same as now';
  };

  return (
    <Modal title="Version history & Revision Tracking" onClose={onClose}>
      <div className="revision-select-section" style={{ marginBottom: 16 }}>
        <div className="lbl">Active Production Revision Draft (WGA Standard)</div>
        <p className="muted small">Sets the active revision colour badge across headings and exports.</p>
        <div className="revision-pills">
          {REVISION_DRAFTS.map((d) => (
            <button
              key={d.id}
              type="button"
              className={'revision-pill' + ((script.revisionColor ?? 'white') === d.id ? ' on' : '')}
              onClick={() => ops.update((s) => ({ ...s, revisionColor: d.id }), false)}
            >
              <span className="dot" style={{ backgroundColor: d.hex, border: d.id === 'white' ? '1px solid #ccc' : 'none' }} />
              <span>{d.name}</span>
            </button>
          ))}
        </div>
      </div>

      <form className="row" onSubmit={async (e) => { e.preventDefault(); await saveVersion(ops.get(), label.trim() || 'Draft ' + new Date().toLocaleDateString('en-IN')); setLabel(''); refresh(); }}>
        <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Name this draft, e.g. “Blue draft”" aria-label="Version name" />
        <button className="primary" type="submit">Save version</button>
      </form>
      <p className="muted small">A snapshot is also saved automatically every 10 minutes while you write (last 30 kept).</p>
      <ul className="versions">
        {versions.length === 0 && <li className="muted">No versions yet.</li>}
        {versions.map((v) => (
          <li key={v.id}>
            <div>
              <b>{v.label}</b> {v.auto && <span className="chip">auto</span>}
              <div className="muted small">{new Date(v.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · {summary(v.snapshot)}</div>
              <div className="small">{diff(v.snapshot)}</div>
            </div>
            <div className="row">
              <button onClick={() => restore(v)}>Restore</button>
              <button className="link danger" onClick={async () => { await deleteVersion(v.id); refresh(); }}>Delete</button>
            </div>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

// ---------------- Title page ----------------

export function TitlePageDialog({ onClose }: { onClose: () => void }) {
  const { script, ops } = useEditor();
  const tp = script.titlePage;
  const set = (k: keyof Script['titlePage'], v: string) =>
    ops.update((s) => ({ ...s, title: k === 'title' ? v : s.title, titlePage: { ...s.titlePage, [k]: v } }), false);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        set('logoUrl', reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <Modal title="Title page" onClose={onClose}>
      <div className="form">
        <label>Title<input className="input" value={tp.title} onChange={(e) => set('title', e.target.value)} /></label>
        <label>Written by<input className="input" value={tp.writtenBy} onChange={(e) => set('writtenBy', e.target.value)} placeholder={LANG_EXAMPLES[script.language]?.writerExample ?? 'Screenwriter name'} /></label>
        <label>Directed by<input className="input" value={tp.director ?? ''} onChange={(e) => set('director', e.target.value)} placeholder={LANG_EXAMPLES[script.language]?.directorExample ?? 'Director name'} /></label>
        
        <div>
          <div className="lbl" style={{ marginBottom: 6 }}>Studio / Production Logo</div>
          <div className="export-logo-row">
            {tp.logoUrl ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <img src={tp.logoUrl} alt="Logo preview" className="export-logo-thumb" />
                <button type="button" className="link danger" onClick={() => set('logoUrl', '')}>Remove logo</button>
              </div>
            ) : (
              <label style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', background: '#202332', border: '1px solid #303344', borderRadius: 6, fontSize: 13, color: '#F1F0EC' }}>
                📷 Upload Studio Logo…
                <input type="file" accept="image/*" hidden onChange={handleLogoUpload} />
              </label>
            )}
          </div>
          <p className="muted small" style={{ marginTop: 4 }}>Shown centered at the top of the title/cover page.</p>
        </div>

        <label>Based on<input className="input" value={tp.basedOn} onChange={(e) => set('basedOn', e.target.value)} placeholder="Optional" /></label>
        <label>Draft / date<input className="input" value={tp.draftDate} onChange={(e) => set('draftDate', e.target.value)} /></label>
        <label>Contact<textarea className="input" rows={3} value={tp.contact} onChange={(e) => set('contact', e.target.value)} placeholder="Phone, email, agent" /></label>
      </div>
    </Modal>
  );
}

// ---------------- Export ----------------

export function ExportDialog({ onClose, sceneId }: { onClose: () => void; sceneId: string | null }) {
  const { script, settings, ops } = useEditor();
  const [titlePage, setTitlePage] = useState(true);
  const [numbered, setNumbered] = useState(true);
  const [showCoverOptions, setShowCoverOptions] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const name = safeName(script.title);
  const sceneNo = sceneId ? script.scenes.findIndex((s) => s.id === sceneId) + 1 : 0;

  const updateTitlePage = (k: keyof Script['titlePage'], v: string) => {
    ops.update((s) => ({ ...s, title: k === 'title' ? v : s.title, titlePage: { ...s.titlePage, [k]: v } }), false);
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateTitlePage('logoUrl', reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <Modal title="Export & Share Screenplay" onClose={onClose} wide>
      <div className="export-grid">
        <section>
          <h4>Screenplay Formats</h4>
          <div className="row" style={{ marginTop: 4, marginBottom: 8, flexWrap: 'wrap' }}>
            <label className="small"><input type="checkbox" checked={titlePage} onChange={(e) => setTitlePage(e.target.checked)} /> Front / Title page</label>{' '}
            <label className="small"><input type="checkbox" checked={numbered} onChange={(e) => setNumbered(e.target.checked)} /> Scene numbers</label>
            {titlePage && (
              <button
                type="button"
                className="link small"
                style={{ marginLeft: 6 }}
                onClick={() => setShowCoverOptions((v) => !v)}
              >
                {showCoverOptions ? 'Hide cover options ▲' : 'Customize Director & Logo ▼'}
              </button>
            )}
          </div>

          {titlePage && showCoverOptions && (
            <div className="export-frontpage-card">
              <div style={{ fontSize: 12, fontWeight: 600, color: '#D5A64A' }}>Cover / Front Page Details</div>
              <label className="small">
                Director&apos;s name
                <input
                  className="input"
                  value={script.titlePage.director ?? ''}
                  onChange={(e) => updateTitlePage('director', e.target.value)}
                  placeholder={LANG_EXAMPLES[script.language]?.directorExample ?? 'e.g. Mani Ratnam'}
                />
              </label>
              <label className="small">
                Written by
                <input
                  className="input"
                  value={script.titlePage.writtenBy ?? ''}
                  onChange={(e) => updateTitlePage('writtenBy', e.target.value)}
                  placeholder={LANG_EXAMPLES[script.language]?.writerExample ?? 'Screenwriter name'}
                />
              </label>
              <div>
                <span className="small muted">Production / Studio Logo:</span>
                <div className="export-logo-row" style={{ marginTop: 4 }}>
                  {script.titlePage.logoUrl ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <img src={script.titlePage.logoUrl} alt="Logo" className="export-logo-thumb" />
                      <button type="button" className="link danger small" onClick={() => updateTitlePage('logoUrl', '')}>
                        Remove logo
                      </button>
                    </div>
                  ) : (
                    <label style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', background: '#202332', border: '1px solid #303344', borderRadius: 6, fontSize: 12, color: '#F1F0EC' }}>
                      📷 Add Studio Logo
                      <input type="file" accept="image/*" hidden onChange={handleLogoUpload} />
                    </label>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="stack" style={{ marginTop: 10 }}>
            <button className="primary" onClick={() => printPDF(script, { titlePage, numbered })}>
              PDF <span className="muted small">— opens print, choose “Save as PDF”</span>
            </button>
            <button onClick={() => setShowPreview((p) => !p)}>
              {showPreview ? '▲ Hide PDF Preview' : '👁 Preview Formatted PDF Screenplay'}
            </button>
            <button onClick={() => download(docBlob(script), name + '.doc')}>
              Word document (.doc)
            </button>
            <button onClick={() => download(new Blob([toFountain(script)], { type: 'text/plain;charset=utf-8' }), name + '.fountain')}>
              Fountain (.fountain) <span className="muted small">— Scrite, Final Draft, Highland</span>
            </button>
          </div>
        </section>
        <section>
          <h4>Share on WhatsApp</h4>
          <div className="stack">
            {sceneNo > 0 && <button onClick={() => shareToWhatsApp(script, [sceneId!])}>Share Scene {sceneNo}</button>}
            <button onClick={() => shareToWhatsApp(script)}>Share Whole Screenplay</button>
          </div>
          <h4>Production Breakdown</h4>
          <div className="stack">
            <button onClick={() => download(new Blob([breakdownCSV(script, settings.calibration)], { type: 'text/csv;charset=utf-8' }), name + '_breakdown.csv')}>
              Breakdown sheet (.csv) <span className="muted small">— cast, locations, pages</span>
            </button>
          </div>
        </section>

        {showPreview && (
          <section className="span2">
            <h4>PDF Screenplay Preview</h4>
            <div className="pdf-preview-wrap">
              <div className="pdf-preview-sheet" lang={script.language}>
                {titlePage && (
                  <div style={{ textAlign: 'center', marginBottom: 36, borderBottom: '1px solid #ccc', paddingBottom: 24 }}>
                    {script.titlePage.logoUrl && (
                      <div style={{ marginBottom: 16 }}>
                        <img src={script.titlePage.logoUrl} alt="Studio Logo" style={{ maxHeight: 60, maxWidth: 160, objectFit: 'contain' }} />
                      </div>
                    )}
                    <h2 style={{ textDecoration: 'underline', textTransform: 'uppercase', marginBottom: 12 }}>
                      {script.titlePage.title || script.title}
                    </h2>
                    {script.titlePage.writtenBy && <p>Written by<br /><b>{script.titlePage.writtenBy}</b></p>}
                    {script.titlePage.director && <p style={{ marginTop: 12 }}>Directed by<br /><b>{script.titlePage.director}</b></p>}
                    {script.titlePage.basedOn && <p style={{ fontSize: 11, fontStyle: 'italic', marginTop: 12 }}>Based on: {script.titlePage.basedOn}</p>}
                    {script.titlePage.draftDate && <p style={{ fontSize: 11, color: '#555', marginTop: 12 }}>{script.titlePage.draftDate}</p>}
                    {script.titlePage.contact && <p style={{ fontSize: 10, color: '#666', whiteSpace: 'pre-wrap', marginTop: 16 }}>{script.titlePage.contact}</p>}
                  </div>
                )}
                {script.scenes.map((s, i) => (
                  <div key={s.id} style={{ marginBottom: 16 }}>
                    <p className="heading">{numbered ? `${i + 1}. ` : ''}{s.heading || 'UNTITLED SCENE'}</p>
                    {s.blocks.filter((b) => b.text.trim()).map((b) => (
                      <p key={b.id} className={b.type}>
                        {b.type === 'parenthetical' && !b.text.startsWith('(') ? `(${b.text})` : b.text}
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <button className="primary" onClick={() => printPDF(script, { titlePage, numbered })}>
                Print / Save PDF Now
              </button>
              <button onClick={() => setShowPreview(false)}>Close Preview</button>
            </div>
          </section>
        )}

        <section className="span2">
          <h4>🔒 Encrypted Backup</h4>
          <p className="muted small">
            Screenplay confidential backup: Script, versions, voice memos and photos in one file, encrypted on this device (AES-256-GCM).
            Safely store in iCloud, Google Drive, or email to yourself. Nobody can open it without your passphrase.
          </p>
          <form className="row wrap" onSubmit={async (e) => {
            e.preventDefault();
            if (pass.length < 6) return setMsg('Use at least 6 characters.');
            if (pass !== pass2) return setMsg('Passphrases don’t match.');
            setBusy(true);
            try {
              download(await exportBackup(script.id, pass), name + '.cine');
              setMsg('Backup saved safely. Keep the passphrase secure — it cannot be recovered.');
              setPass(''); setPass2('');
            } catch (err) { setMsg((err as Error).message); } finally { setBusy(false); }
          }}>
            <input className="input" type="password" autoComplete="new-password" placeholder="Passphrase" value={pass} onChange={(e) => setPass(e.target.value)} aria-label="Passphrase" />
            <input className="input" type="password" autoComplete="new-password" placeholder="Repeat passphrase" value={pass2} onChange={(e) => setPass2(e.target.value)} aria-label="Repeat passphrase" />
            <button className="primary" type="submit" disabled={busy}>{busy ? 'Encrypting…' : 'Download Backup'}</button>
          </form>
          {msg && <p className="small ok">{msg}</p>}
        </section>
      </div>
    </Modal>
  );
}

// ---------------- Settings ----------------

export function SettingsDialog({
  settings,
  onChange,
  onClose,
  onReplayWelcome,
  onOpenBenchmark,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
  onReplayWelcome?: () => void;
  onOpenBenchmark?: () => void;
}) {
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [dictLang, setDictLang] = useState<Lang>('ml');
  const [userWords, setUserWords] = useState<{ word: string; native: string }[]>([]);
  const [newLatin, setNewLatin] = useState('');
  const [newNative, setNewNative] = useState('');
  const [serverStatus, setServerStatus] = useState<'idle' | 'starting' | 'connected' | 'disconnected'>('idle');

  const pingServer = async () => {
    try {
      const res = await fetch('http://127.0.0.1:8000/status', { signal: AbortSignal.timeout(1500) });
      if (res.ok) {
        setServerStatus('connected');
        return true;
      }
    } catch {}
    setServerStatus('disconnected');
    return false;
  };

  useEffect(() => {
    let ignore = false;
    if (settings.onlineSuggestions) {
      fetch('http://127.0.0.1:8000/status', { signal: AbortSignal.timeout(1500) })
        .then((r) => {
          if (!ignore) setServerStatus(r.ok ? 'connected' : 'disconnected');
        })
        .catch(() => {
          if (!ignore) setServerStatus('disconnected');
        });
    }
    return () => {
      ignore = true;
    };
  }, [settings.onlineSuggestions]);

  const refreshUserWords = (l: Lang) => {
    listUserWords(l).then(setUserWords);
  };

  useEffect(() => {
    refreshUserWords(dictLang);
  }, [dictLang]);

  const handleDeleteWord = async (word: string) => {
    await deleteUserWord(dictLang, word);
    refreshUserWords(dictLang);
  };

  const handleAddWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLatin.trim() || !newNative.trim()) return;
    await setUserWord(dictLang, newLatin.trim(), newNative.trim());
    setNewLatin('');
    setNewNative('');
    refreshUserWords(dictLang);
  };

  useEffect(() => {
    storageEstimate().then(setEst);
    navigator.storage?.persisted?.().then(setPersisted);
  }, []);
  const mb = (n: number) => (n / 1024 / 1024).toFixed(1) + ' MB';
  const cal = settings.calibration;

  return (
    <Modal title="Settings & Calibration" onClose={onClose}>
      <div className="form">
        <h4>Handwriting & Recognition</h4>
        <label className="check">
          <input type="checkbox" checked={settings.onlineRecognition === 'on'} onChange={(e) => onChange({ ...settings, onlineRecognition: e.target.checked ? 'on' : 'off' })} />
          <span><b>Online recognition fallback</b><br /><span className="muted small">Used when the browser has no on-device engine for the language. Sends pen strokes (never script text) to Google's handwriting service. Native build uses ML Kit fully offline.</span></span>
        </label>
        <label className="check">
          <input type="checkbox" checked={settings.penOnly} onChange={(e) => onChange({ ...settings, penOnly: e.target.checked })} />
          <span><b>Pen only (Apple Pencil palm rejection)</b><br /><span className="muted small">Ignore finger touches on drawing surfaces once a stylus is used.</span></span>
        </label>
        <label>Apple Pencil layout preference
          <select className="input" value={settings.handPreference ?? 'right'} onChange={(e) => onChange({ ...settings, handPreference: e.target.value as 'right' | 'left' })}>
            <option value="right">Right-handed writer (keys on right)</option>
            <option value="left">Left-handed writer (keys on left)</option>
          </select>
        </label>
        <label>Handwriting canvas height
          <select className="input" value={settings.padHeight ?? 180} onChange={(e) => onChange({ ...settings, padHeight: +e.target.value })}>
            <option value={180}>180px (Standard)</option>
            <option value={240}>240px (Comfortable)</option>
            <option value={320}>320px (Spacious ~35% screen)</option>
          </select>
        </label>
        <label>Convert handwriting after pausing for
          <select className="input" value={settings.autoCommitMs} onChange={(e) => onChange({ ...settings, autoCommitMs: +e.target.value })}>
            <option value={600}>0.6 s (fast writers)</option>
            <option value={900}>0.9 s (recommended)</option>
            <option value={1400}>1.4 s</option>
            <option value={2000}>2.0 s</option>
            <option value={0}>Never — manual convert only</option>
          </select>
        </label>

        {onOpenBenchmark && (
          <div style={{ marginTop: 4 }}>
            <button type="button" className="gold" onClick={onOpenBenchmark}>
              🔬 Open Recognition Benchmark & Calibration Lab
            </button>
          </div>
        )}

        <h4>Typing & Transliteration</h4>
        <label className="check">
          <input type="checkbox" checked={settings.transliterate} onChange={(e) => onChange({ ...settings, transliterate: e.target.checked })} />
          <span><b>Manglish / Tanglish typing</b><br /><span className="muted small">Type “njaan vannu” → ഞാൻ വന്നു, “nandri” → நன்றி. Press Backspace straight after a word to keep in English.</span></span>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.onlineSuggestions ?? false}
            onChange={async (e) => {
              const checked = e.target.checked;
              onChange({ ...settings, onlineSuggestions: checked });
              if (checked) {
                setServerStatus('starting');
                try {
                  await fetch('/api/start-xlit-server', { method: 'POST' });
                } catch {}
                setTimeout(pingServer, 800);
              } else {
                setServerStatus('idle');
              }
            }}
          />
          <span>
            <b>Online spelling suggestions</b>
            {settings.onlineSuggestions && (
              <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 'normal' }}>
                {serverStatus === 'connected' && <span style={{ color: '#4ade80' }}>● Connected to server (http://localhost:8000)</span>}
                {serverStatus === 'starting' && <span style={{ color: '#fbbf24' }}>◌ Starting server...</span>}
                {serverStatus === 'disconnected' && <span style={{ color: '#f87171' }}>○ Reconnecting...</span>}
              </span>
            )}
            <br />
            <span className="muted small">
              Suggest better spellings for names and words. Auto-starts and connects to the local Python server.
            </span>
          </span>
        </label>

        <h4>Personal Dictionary</h4>
        <p className="muted small">
          Accepted spelling corrections are saved here so they apply instantly and offline when typing.
        </p>
        <div className="row" style={{ marginTop: 4, marginBottom: 8 }}>
          <span className="small muted">Language:</span>
          <select
            className="input"
            style={{ width: 'auto', minWidth: 150 }}
            value={dictLang}
            onChange={(e) => setDictLang(e.target.value as Lang)}
          >
            {(['ml', 'ta', 'te', 'kn', 'hi', 'or'] as Lang[]).map((l) => (
              <option key={l} value={l}>
                {LANG_LABEL[l]} ({LANG_NATIVE[l]})
              </option>
            ))}
          </select>
        </div>

        {userWords.length === 0 ? (
          <p className="muted small" style={{ fontStyle: 'italic', marginBottom: 8 }}>
            No personal dictionary entries for {LANG_LABEL[dictLang]} yet.
          </p>
        ) : (
          <div
            className="personal-dict-list"
            style={{
              maxHeight: 160,
              overflowY: 'auto',
              border: '1px solid var(--line)',
              borderRadius: 6,
              padding: '6px 10px',
              marginBottom: 8,
            }}
          >
            {userWords.map((item) => (
              <div
                key={item.word}
                className="row"
                style={{
                  justifyContent: 'space-between',
                  padding: '4px 0',
                  borderBottom: '1px solid var(--line-subtle)',
                }}
              >
                <span>
                  <code>{item.word}</code> → <b>{item.native}</b>
                </span>
                <button
                  type="button"
                  className="link danger small"
                  onClick={() => handleDeleteWord(item.word)}
                  aria-label={`Delete ${item.word}`}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleAddWord} className="row" style={{ gap: 6, marginBottom: 12 }}>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="latin (e.g. dheena)"
            value={newLatin}
            onChange={(e) => setNewLatin(e.target.value)}
          />
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="native (e.g. தீனா)"
            value={newNative}
            onChange={(e) => setNewNative(e.target.value)}
          />
          <button
            type="submit"
            className="small"
            disabled={!newLatin.trim() || !newNative.trim()}
          >
            Add
          </button>
        </form>

        <h4>Appearance</h4>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.darkMode !== false}
            onChange={(e) => onChange({ ...settings, darkMode: e.target.checked })}
          />
          <span><b>Dark mode</b><br /><span className="muted small">Switch between dark midnight studio theme and light theme.</span></span>
        </label>

        <h4>Page Count Calibration (Script-Aware)</h4>
        <p className="muted small">1 page ≈ 1 minute is calibrated for Latin scripts. Malayalam, Tamil, Telugu, Kannada, Hindi, and Odia glyphs are wider, so each is weighted higher than a standard Courier character. Calibrate if your printed screenplay differs.</p>
        {(['ml', 'ta', 'te', 'kn', 'hi', 'or'] as const).map((l) => (
          <label key={l} className="slider">
            {LANG_LABEL[l]} width factor: ×{(cal[l] ?? DEFAULT_CALIBRATION[l]).toFixed(2)}
            <input type="range" min={1} max={2.2} step={0.05} value={cal[l] ?? DEFAULT_CALIBRATION[l]} onChange={(e) => onChange({ ...settings, calibration: { ...cal, [l]: +e.target.value } })} />
          </label>
        ))}
        <button className="link" onClick={() => onChange({ ...settings, calibration: DEFAULT_CALIBRATION })}>Reset calibration to defaults</button>

        <h4>Community & Recognition Model</h4>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.donateHandwriting ?? false}
            onChange={(e) => onChange({ ...settings, donateHandwriting: e.target.checked })}
          />
          <span>
            <b>Contribute anonymous pen strokes to Regional Script Corpus</b>
            <br />
            <span className="muted small">
              Opt-in to improve open-source handwriting recognition models for regional cinema. Only coordinates and timing are donated; screenplay text is never shared.
            </span>
          </span>
        </label>

        <h4>Storage & Privacy</h4>
        <p className="small">All scripts, versions, voice memos and photos are stored strictly on this device (IndexedDB). Zero external telemetry.</p>
        {est && <p className="muted small">Storage usage: {mb(est.usage)} of {mb(est.quota)} available.</p>}
        {persisted === false && (
          <button onClick={async () => setPersisted(await requestPersistence())}>Protect storage from automatic browser clean-up</button>
        )}
        {persisted && <p className="ok small">✓ Storage is protected from automatic clean-up.</p>}
        {onReplayWelcome && <button className="link" onClick={onReplayWelcome}>Show the welcome tour again</button>}
      </div>
    </Modal>
  );
}

export function VoiceHelpDialog({ lang, onClose }: { lang: Lang; onClose: () => void }) {
  const langName = LANG_LABEL[lang] ?? lang;
  return (
    <Modal title={`Install ${langName} Voice`} onClose={onClose}>
      <div className="form voice-help-dialog">
        <p>
          Your operating system currently does not have a native <b>{langName}</b> text-to-speech voice installed.
        </p>

        <h4>Automatic Phonetic Fallback</h4>
        <p className="muted small">
          Cine Ezhuthu automatically adapts your {langName} screenplay phonetically into Hindi or English voices so you can listen right now without installing anything!
        </p>

        <h4>To Install Native {langName} Voice on Windows 10 / 11:</h4>
        <ol className="small muted" style={{ paddingLeft: '20px', lineHeight: '1.6' }}>
          <li>Press <kbd style={{ padding: '2px 6px', background: 'rgba(255,255,255,0.1)', borderRadius: '3px' }}>Win + I</kbd> on your keyboard to open Windows <b>Settings</b>.</li>
          <li>Click <b>Time &amp; Language</b> → <b>Language &amp; Region</b> (or <b>Speech</b>).</li>
          <li>Click <b>Add a language</b>, type <b>{langName}</b>, and select it.</li>
          <li>Ensure the <b>Text-to-speech</b> option is checked, then click <b>Install</b>.</li>
          <li>Once installed, refresh this page and the native {langName} voice will be detected automatically!</li>
        </ol>

        <h4>On Mac / macOS:</h4>
        <ol className="small muted" style={{ paddingLeft: '20px', lineHeight: '1.6' }}>
          <li>Open <b>System Settings</b> → <b>Accessibility</b> → <b>Spoken Content</b>.</li>
          <li>Click <b>System Voice</b> → <b>Manage Voices...</b></li>
          <li>Find <b>{langName}</b> and click the download icon.</li>
        </ol>

        <div style={{ marginTop: '16px', display: 'flex', justifyContent: 'flex-end' }}>
          <button className="primary" onClick={onClose}>Got it</button>
        </div>
      </div>
    </Modal>
  );
}

export function TranslateDialog({
  script: explicitScript,
  onClose,
  onApplyTranslatedScript,
}: {
  script?: Script;
  onClose: () => void;
  onApplyTranslatedScript: (newScript: Script, asCopy: boolean) => void;
}) {
  const editorCtx = useContext(Ctx);
  const script = explicitScript ?? editorCtx?.script;
  const currentLang = script?.language ?? 'en';
  const otherLangs = (['en', 'hi', 'ta', 'te', 'kn', 'ml', 'or'] as Lang[]).filter((l) => l !== currentLang);
  const [targetLang, setTargetLang] = useState<Lang>(otherLangs[0] || 'en');
  const [asNewCopy, setAsNewCopy] = useState(true);
  const [translating, setTranslating] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);

  if (!script) return null;

  const totalElements = script.scenes.length + (script.story ? 1 : 0) + (script.synopsis ? 1 : 0);

  const handleStartTranslate = async () => {
    setTranslating(true);
    setError(null);
    setProgress({ done: 0, total: totalElements });

    try {
      const translated = await translateScript(script, targetLang, (done, total) => {
        setProgress({ done, total });
      });
      onApplyTranslatedScript(translated, asNewCopy);
      onClose();
    } catch (err) {
      setError('Translation error: ' + (err instanceof Error ? err.message : String(err)));
      setTranslating(false);
    }
  };

  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;

  return (
    <Modal title="Translate Screenplay" onClose={translating ? () => {} : onClose}>
      <div className="form translate-dialog">
        <p style={{ margin: '0 0 12px', lineHeight: 1.5 }}>
          Translate <b>{script.title || 'Untitled'}</b> from <b>{LANG_LABEL[currentLang]} ({LANG_NATIVE[currentLang]})</b> into your desired target language.
        </p>

        <label>
          <b>Target Language</b>
          <select
            className="input"
            value={targetLang}
            disabled={translating}
            onChange={(e) => setTargetLang(e.target.value as Lang)}
          >
            {otherLangs.map((l) => (
              <option key={l} value={l}>
                {LANG_LABEL[l]} ({LANG_NATIVE[l]})
              </option>
            ))}
          </select>
        </label>

        <div className="translate-summary-box" style={{
          margin: '12px 0',
          padding: '10px 12px',
          background: 'rgba(255,255,255,0.04)',
          borderRadius: '6px',
          border: '1px solid var(--line)',
          fontSize: '12px',
          color: 'var(--fg-secondary)'
        }}>
          <div style={{ fontWeight: 600, color: 'var(--fg)', marginBottom: '4px' }}>What will be translated:</div>
          <div>✓ Screenplay scenes ({script.scenes.length} scenes, actions, dialogues & headings)</div>
          {script.treatment?.scenes && script.treatment.scenes.length > 0 && (
            <div>✓ Treatment structure ({script.treatment.scenes.length} scene cards)</div>
          )}
          {script.synopsis?.prose && <div>✓ Synopsis beats & prose</div>}
          {script.story?.prose && <div>✓ Story prose & key moments</div>}
          {script.idea?.seed && <div>✓ Logline & Seed concept</div>}
          {script.characters && script.characters.length > 0 && <div>✓ Character list ({script.characters.length} characters)</div>}
        </div>

        <div className="check" style={{ marginTop: '8px' }}>
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={asNewCopy}
              disabled={translating}
              onChange={(e) => setAsNewCopy(e.target.checked)}
              style={{ marginTop: '3px' }}
            />
            <span>
              <b>Create a new translated script copy (Recommended)</b>
              <br />
              <span className="muted small">
                Keeps your original {LANG_LABEL[currentLang]} screenplay safe and adds a new {LANG_LABEL[targetLang]} screenplay copy to your library.
              </span>
            </span>
          </label>
        </div>

        {translating && (
          <div style={{ marginTop: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '6px' }}>
              <span>Translating into {LANG_LABEL[targetLang]}...</span>
              <span>{pct}% ({progress.done} / {progress.total})</span>
            </div>
            <div style={{ width: '100%', height: '6px', background: 'rgba(255,255,255,0.1)', borderRadius: '3px', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${pct}%`,
                  height: '100%',
                  background: 'var(--gold)',
                  transition: 'width 0.2s ease',
                }}
              />
            </div>
          </div>
        )}

        {error && <p className="error small" style={{ marginTop: '12px' }}>⚠️ {error}</p>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '20px' }}>
          <button type="button" onClick={onClose} disabled={translating}>Cancel</button>
          <button type="button" className="primary" onClick={handleStartTranslate} disabled={translating}>
            {translating ? 'Translating…' : `Translate to ${LANG_LABEL[targetLang]}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function TTSDialog({
  targetLang,
  onSelectLang,
  activeSceneId,
  onClose,
}: {
  targetLang: Lang;
  onSelectLang: (lang: Lang) => void;
  activeSceneId: string | null;
  onClose: () => void;
}) {
  const { script, ttsState } = useEditor();
  const allVoices = scriptReader.getAllVoices();
  const langVoices = getAvailableVoices(allVoices, targetLang);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState<string>(
    scriptReader.getPreferredVoiceURI() ?? (langVoices[0]?.voiceURI ?? '')
  );
  const [rate, setRateState] = useState<number>(scriptReader.getRate());
  const [autoTranslate, setAutoTranslate] = useState(true);

  const activeSceneIndex = activeSceneId
    ? script.scenes.findIndex((s) => s.id === activeSceneId)
    : 0;
  const currentScene = script.scenes[activeSceneIndex] ?? script.scenes[0];

  const handleTestVoice = () => {
    const v = allVoices.find((x) => x.voiceURI === selectedVoiceURI) ?? langVoices[0] ?? allVoices[0];
    if (!v) return;
    const testLines: Record<Lang, string> = {
      en: 'Scene one. EXT. STREET - DAY. Raju looks around in the crowd.',
      hi: 'पहला दृश्य। बाहरी स्थान। सड़क - दिन। राजू भीड़ में चारों ओर देखता है।',
      kn: 'ದೃಶ್ಯ ಒಂದು. ಹೊರಗೆ. ಬೀದಿ - ದಿನ. ರಾಜು ಜನಸಂದಣಿಯಲ್ಲಿ ಸುತ್ತಲೂ ನೋಡುತ್ತಾನೆ.',
      ta: 'காட்சி ஒன்று. வெளி. தெரு - பகல். ராஜு கூட்டத்தில் சுற்றிலும் பார்க்கிறான்.',
      te: 'సన్నివేశం ఒకటి. బయట. వీధి - పగలు. రాజు జనసందోహంలో చుట్టూ చూస్తాడు.',
      ml: 'രംഗം ഒന്ന്. പുറം. തെരുവ് - പകൽ. രാജു ആൾക്കൂട്ടത്തിൽ ചുറ്റും നോക്കുന്നു.',
      or: 'ଦୃଶ୍ୟ ଏକ. ବାହାର. ରାସ୍ତା - ଦିନ. ରାଜୁ ଭିଡ଼ରେ ଚାରିଆଡ଼େ ଦେଖୁଛି.',
    };
    scriptReader.testVoice(v, testLines[targetLang] ?? testLines.en);
  };

  const handlePlayScene = () => {
    if (selectedVoiceURI) scriptReader.setPreferredVoiceURI(selectedVoiceURI);
    scriptReader.setRate(rate);
    if (currentScene) {
      scriptReader.playScene(
        currentScene,
        targetLang,
        autoTranslate ? script.language : undefined
      );
    }
    onClose();
  };

  const handlePlayEntireScript = () => {
    if (selectedVoiceURI) scriptReader.setPreferredVoiceURI(selectedVoiceURI);
    scriptReader.setRate(rate);
    scriptReader.playScript(
      script,
      targetLang,
      autoTranslate ? script.language : undefined
    );
    onClose();
  };

  return (
    <Modal title="🔊 Read Aloud (Text to Speech)" onClose={onClose}>
      <div className="form tts-dialog">
        <p style={{ margin: '0 0 12px', lineHeight: 1.5 }}>
          Listen to your screenplay read aloud with character acting voices. Read in the original script language or translate aloud to another target language voice.
        </p>

        <label>
          <b>Target Reading Voice / Language</b>
          <select
            className="input"
            value={targetLang}
            onChange={(e) => {
              const next = e.target.value as Lang;
              onSelectLang(next);
              const nextVoices = getAvailableVoices(allVoices, next);
              if (nextVoices.length > 0) {
                setSelectedVoiceURI(nextVoices[0].voiceURI);
                scriptReader.setPreferredVoiceURI(nextVoices[0].voiceURI);
              }
            }}
          >
            {(['en', 'hi', 'kn', 'ta', 'te', 'ml', 'or'] as Lang[]).map((l) => {
              const hasVoice = ttsState.availableLangs.includes(l);
              const isNative = l === script.language;
              return (
                <option key={l} value={l}>
                  {LANG_LABEL[l]} ({LANG_NATIVE[l]}) {isNative ? '— Script Language' : '— Translated'}{hasVoice ? ' (✓ Installed Voice)' : ''}
                </option>
              );
            })}
          </select>
        </label>

        {langVoices.length > 0 ? (
          <label style={{ marginTop: '10px' }}>
            <b>System Voice on this Device</b>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <select
                className="input"
                style={{ flex: 1 }}
                value={selectedVoiceURI}
                onChange={(e) => {
                  setSelectedVoiceURI(e.target.value);
                  scriptReader.setPreferredVoiceURI(e.target.value);
                }}
              >
                {langVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
              <button type="button" onClick={handleTestVoice} title="Test this voice sample">
                🔊 Test
              </button>
            </div>
          </label>
        ) : (
          <div className="tts-notice small" style={{ marginTop: '8px', padding: '8px 10px', borderRadius: '4px' }}>
            ℹ️ No native {LANG_LABEL[targetLang]} voice installed on this device. Cine Ezhuthu will read using an intelligent phonetic voice fallback (e.g. Hindi/English).
          </div>
        )}

        {targetLang !== script.language && (
          <div className="check" style={{ marginTop: '12px' }}>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={autoTranslate}
                onChange={(e) => setAutoTranslate(e.target.checked)}
                style={{ marginTop: '3px' }}
              />
              <span>
                <b>Translate into {LANG_LABEL[targetLang]} before reading (Recommended)</b>
                <br />
                <span className="muted small">
                  Translates dialogue and actions from {LANG_LABEL[script.language]} into {LANG_LABEL[targetLang]} so the {LANG_LABEL[targetLang]} voice speaks natural {LANG_LABEL[targetLang]} words.
                </span>
              </span>
            </label>
          </div>
        )}

        <label style={{ marginTop: '12px' }}>
          <b>Speaking Speed ({rate}x)</b>
          <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
            {[0.8, 1.0, 1.2, 1.4].map((r) => (
              <button
                type="button"
                key={r}
                className={rate === r ? 'on' : ''}
                style={{ flex: 1, padding: '4px 0' }}
                onClick={() => {
                  setRateState(r);
                  scriptReader.setRate(r);
                }}
              >
                {r === 1.0 ? '1.0x Normal' : `${r}x`}
              </button>
            ))}
          </div>
        </label>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginTop: '22px' }}>
          <button
            type="button"
            className="danger-btn"
            disabled={!ttsState.playing}
            onClick={() => scriptReader.stop()}
          >
            ■ Stop
          </button>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" onClick={onClose}>Close</button>
            <button type="button" onClick={handlePlayEntireScript}>
              ▶ Entire Script
            </button>
            <button type="button" className="primary" onClick={handlePlayScene}>
              ▶ Read Scene {activeSceneIndex + 1}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
