import { useEffect, useState } from 'react';
import type { Lang } from '../lib/types';
import {
  ALL_SUPPORTED_LANGS,
  checkAllModels,
  deleteModel,
  downloadAllModels,
  downloadModel,
  downloadSelectedModels,
  getModelStates,
  getPreferredLanguages,
  setPreferredLanguages,
  subscribeModelStates,
  totalDownloadedMb,
  type LanguageModelInfo,
} from '../lib/mlkitModels';

/**
 * Offline Language Packs manager for the installed iPad / Android tablet app.
 * Uses official Google ML Kit RemoteModelManager via src/lib/mlkitModels.ts.
 */
export function HandwritingModels() {
  const [states, setStates] = useState<Record<Lang, LanguageModelInfo>>(() => getModelStates());
  const [selected, setSelected] = useState<Lang[]>(() => getPreferredLanguages());
  const [isOnline, setIsOnline] = useState<boolean>(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  useEffect(() => {
    const unsub = subscribeModelStates(setStates);
    checkAllModels();
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      unsub();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const toggleSelect = (l: Lang) => {
    const next = selected.includes(l) ? selected.filter((x) => x !== l) : [...selected, l];
    setSelected(next);
    setPreferredLanguages(next);
  };

  const renderStatus = (info: LanguageModelInfo) => {
    switch (info.status) {
      case 'ready':
        return <span style={{ color: '#4ade80' }}>● Ready for offline use</span>;
      case 'downloading':
        return <span style={{ color: '#fbbf24' }}>◌ Downloading…</span>;
      case 'checking':
        return <span className="muted">Checking…</span>;
      case 'offline_required':
        return <span style={{ color: '#f87171' }}>○ Internet connection required</span>;
      case 'error':
        return <span style={{ color: '#f87171' }}>⚠ Download failed{info.error ? ` — ${info.error}` : ''}</span>;
      default:
        return <span className="muted">Not downloaded</span>;
    }
  };

  const anyDownloading = ALL_SUPPORTED_LANGS.some((l) => states[l]?.status === 'downloading');
  const downloadedMb = totalDownloadedMb();

  return (
    <div className="hw-models">
      <h4>Offline Language Packs</h4>
      <p className="muted small">
        Download Google ML Kit handwriting models once (~20 MB per language). Once downloaded, handwriting recognition runs
        100% offline on this device. {downloadedMb > 0 && <b>({downloadedMb} MB stored on device)</b>}
      </p>
      {!isOnline && (
        <p className="muted small" style={{ color: '#fbbf24', marginBottom: 8 }}>
          Device is offline — already downloaded packs work normally. Connect to the internet to download new languages.
        </p>
      )}
      {ALL_SUPPORTED_LANGS.map((l) => {
        const info = states[l];
        const isChecked = selected.includes(l);
        return (
          <div key={l} className="row" style={{ gap: 8, alignItems: 'center', margin: '6px 0', flexWrap: 'wrap' }}>
            <input
              type="checkbox"
              checked={isChecked}
              onChange={() => toggleSelect(l)}
              aria-label={`Select ${info.englishName}`}
            />
            <span style={{ minWidth: 165 }}>
              <span lang={l}>{info.nativeName}</span>{' '}
              <span className="muted small">{info.englishName}</span>{' '}
              <span className="muted small">(~{info.estimatedSizeMb} MB)</span>
            </span>
            <span className="small" style={{ flex: 1, minWidth: 150 }}>
              {renderStatus(info)}
            </span>
            {info.status === 'ready' ? (
              <button type="button" className="link danger" onClick={() => deleteModel(l)}>
                Remove
              </button>
            ) : info.status === 'error' || info.status === 'offline_required' ? (
              <button
                type="button"
                onClick={() => downloadModel(l)}
                disabled={!isOnline}
                title={!isOnline ? 'Connect to internet to retry' : 'Retry download'}
              >
                Retry
              </button>
            ) : (
              <button
                type="button"
                onClick={() => downloadModel(l)}
                disabled={info.status === 'downloading' || info.status === 'checking' || !isOnline}
              >
                {info.status === 'downloading' ? 'Downloading…' : 'Download'}
              </button>
            )}
          </div>
        );
      })}
      <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="primary"
          disabled={anyDownloading || !isOnline || selected.length === 0}
          onClick={() => downloadSelectedModels(selected)}
        >
          Download selected ({selected.length})
        </button>
        <button
          type="button"
          className="gold"
          disabled={anyDownloading || !isOnline}
          onClick={() => downloadAllModels()}
        >
          Download all languages
        </button>
      </div>
    </div>
  );
}
