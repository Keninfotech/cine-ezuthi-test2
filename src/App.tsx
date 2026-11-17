import { useEffect, useState } from 'react';
import type { Script, Settings } from './lib/types';
import { getScript, loadSettings, saveScript, saveSettings, requestPersistence, initUserWords } from './lib/db';
import { Library, Welcome } from './Library';
import { Editor } from './editor/Editor';
import { SettingsDialog } from './editor/Dialogs';
import { sampleScript } from './lib/sample';

const route = () => {
  const m = location.hash.match(/^#\/script\/(\w+)/);
  return m ? m[1] : null;
};

const isIOS = typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const isStandalone = typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);

export default function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [scriptId, setScriptId] = useState<string | null>(route());
  const [script, setScript] = useState<Script | null>(null);
  const [missing, setMissing] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showInstallBanner, setShowInstallBanner] = useState<boolean>(() => {
    return isIOS && !isStandalone && (typeof sessionStorage !== 'undefined' ? !sessionStorage.getItem('cine_ios_banner_dismissed') : true);
  });

  useEffect(() => {
    try {
      const ls = localStorage.getItem('cine_dark_mode');
      if (ls !== null) {
        document.documentElement.setAttribute('data-theme', ls === 'false' ? 'light' : 'dark');
      }
    } catch {}

    loadSettings().then(setSettings);
    initUserWords().catch(() => null);
    // Request persistent storage on launch so Safari doesn't evict IndexedDB
    requestPersistence().catch(() => null);

    const onHash = () => setScriptId(route());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (settings) {
      const isDark = settings.darkMode !== false;
      document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', isDark ? '#14151D' : '#F6F5F2');
      }
    }
  }, [settings]);

  useEffect(() => {
    setScript(null);
    setMissing(false);
    if (scriptId) getScript(scriptId).then((s) => (s ? setScript(s) : setMissing(true)));
  }, [scriptId]);

  const updateSettings = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };

  const open = (id: string) => {
    location.hash = '#/script/' + id;
  };

  if (!settings) return null;

  const welcome = !settings.seenWelcome && (
    <Welcome
      onDone={() => updateSettings({ ...settings, seenWelcome: true })}
      onSample={async () => {
        updateSettings({ ...settings, seenWelcome: true });
        const s = sampleScript();
        await saveScript(s);
        open(s.id);
      }}
    />
  );

    const installBanner = showInstallBanner && (
    <aside className="ios-install-banner" role="banner">
      <div className="banner-text">
        📱 <b>Add to Home Screen:</b> For full-screen writing and persistent storage on iPad, tap the Share button (⎋) in Safari and select <b>Add to Home Screen</b>.
      </div>
      <button
        className="link banner-close"
        onClick={() => {
          setShowInstallBanner(false);
          try { sessionStorage.setItem('cine_ios_banner_dismissed', '1'); } catch {}
        }}
        aria-label="Dismiss banner"
      >
        ✕
      </button>
    </aside>
  );

  if (scriptId) {
    if (missing)
      return (
        <div className="library">
          {installBanner}
          <p>That script isn't on this device.</p>
          <button onClick={() => (location.hash = '')}>Back to library</button>
        </div>
      );
    if (!script) return null;
    return (
      <>
        {installBanner}
        <Editor key={script.id} initial={script} settings={settings} onSettings={updateSettings} onBack={() => (location.hash = '')} />
        {welcome}
      </>
    );
  }

  return (
    <>
      {installBanner}
      <Library
        onOpen={open}
        onSettings={() => setShowSettings(true)}
        isDark={settings.darkMode !== false}
        onToggleDark={() => updateSettings({ ...settings, darkMode: settings.darkMode === false })}
      />
      {showSettings && (
        <SettingsDialog
          settings={settings}
          onChange={updateSettings}
          onClose={() => setShowSettings(false)}
          onReplayWelcome={() => { setShowSettings(false); updateSettings({ ...settings, seenWelcome: false }); }}
        />
      )}
      {welcome}
    </>
  );
}
