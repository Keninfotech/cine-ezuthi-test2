import { useEffect, useState } from 'react';
import type { Lang } from '../lib/types';
import { LANG_LABEL, LANG_NATIVE } from '../lib/types';
import { MLKitDigitalInk, MLKIT_TAG } from '../native/mlkitInk';

const LANGS: Lang[] = ['ml', 'ta', 'te', 'kn', 'hi', 'or', 'en'];
type State = 'checking' | 'missing' | 'downloading' | 'ready' | 'error';

/**
 * Installed tablet app only: the ML Kit handwriting model for each language (~20 MB) is
 * downloaded once over the internet; after that handwriting is recognised fully offline.
 */
export function HandwritingModels() {
  const [state, setState] = useState<Record<Lang, State>>(() => Object.fromEntries(LANGS.map((l) => [l, 'checking'])) as Record<Lang, State>);
  const set = (l: Lang, st: State) => setState((cur) => ({ ...cur, [l]: st }));

  useEffect(() => {
    for (const l of LANGS) {
      MLKitDigitalInk.isModelDownloaded({ lang: MLKIT_TAG[l] })
        .then((r) => set(l, r.downloaded ? 'ready' : 'missing'))
        .catch(() => set(l, 'error'));
    }
  }, []);

  const download = async (l: Lang) => {
    set(l, 'downloading');
    try {
      const r = await MLKitDigitalInk.downloadModel({ lang: MLKIT_TAG[l] });
      set(l, r.downloaded ? 'ready' : 'error');
    } catch {
      set(l, 'error');
    }
  };

  const remove = async (l: Lang) => {
    await MLKitDigitalInk.deleteModel({ lang: MLKIT_TAG[l] }).catch(() => null);
    set(l, 'missing');
  };

  return (
    <div className="hw-models">
      <h4>Handwriting models (offline)</h4>
      <p className="muted small">
        Each language is downloaded once (about 20 MB, needs internet). After that, handwriting is read on this tablet with no
        internet at all.
      </p>
      {LANGS.map((l) => (
        <div key={l} className="row" style={{ gap: 8, alignItems: 'center', margin: '4px 0' }}>
          <span style={{ minWidth: 150 }}>
            <span lang={l}>{LANG_NATIVE[l]}</span> <span className="muted small">{LANG_LABEL[l]}</span>
          </span>
          <span className="muted small" style={{ flex: 1 }}>
            {state[l] === 'ready' ? '✓ Ready offline' : state[l] === 'downloading' ? 'Downloading…' : state[l] === 'checking' ? '…' : state[l] === 'error' ? 'Download failed — check the internet connection' : 'Not downloaded'}
          </span>
          {state[l] === 'ready' ? (
            <button type="button" className="link" onClick={() => remove(l)}>Remove</button>
          ) : (
            <button type="button" onClick={() => download(l)} disabled={state[l] === 'downloading' || state[l] === 'checking'}>Download</button>
          )}
        </div>
      ))}
      <button type="button" className="gold" style={{ marginTop: 6 }} onClick={() => LANGS.forEach((l) => state[l] !== 'ready' && download(l))}>
        Download all languages
      </button>
    </div>
  );
}
