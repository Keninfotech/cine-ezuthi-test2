import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isNativeApp, speechEnabled } from '../lib/platform';
import type { ElementType, Lang, Script, Settings, WritingStage } from '../lib/types';
import { LANG_LABEL, LANG_NATIVE, REVISION_DRAFTS } from '../lib/types';
import { allCharacters, allLocations, checkCharacterConsistency, convertTreatmentToScenes, eighths, ELEMENT_LABEL, pageCount, wordCount } from '../lib/screenplay';
import { saveVersion, saveScript, persistent } from '../lib/db';
import { canTransliterate } from '../lib/translit';
import { scriptReader, type TTSState } from '../lib/tts';
import { useScriptState } from './useScriptState';
import { Ctx, type ActiveField, type EditorCtx } from './context';
import { SceneView } from './ScriptPage';
import { HandwritingPad } from './HandwritingPad';
import { ScenePanel } from './ScenePanel';
import { Board, Navigator } from './Scenes';
import { CharactersDialog, ConsistencyDialog, ExportDialog, FindBar, SettingsDialog, TitlePageDialog, VersionsDialog, VoiceHelpDialog, TranslateDialog, TTSDialog } from './Dialogs';
import { BenchmarkDialog } from './BenchmarkDialog';
import { DictationButton, VoiceTranslateDialog } from './VoiceTools';
import { WritingLadder } from './WritingLadder';
import { PinnedIdeaBar } from './PinnedIdeaBar';
import { TabletPageWriter } from './TabletPageWriter';
import { isTablet } from '../lib/device';
import { LANG_EXAMPLES } from '../lib/langExamples';

type DialogName = 'characters' | 'check' | 'versions' | 'export' | 'title' | 'settings' | 'benchmark' | 'translate' | 'tts' | 'voice' | null;

const TOOL_TYPES: ElementType[] = ['action', 'character', 'parenthetical', 'dialogue', 'transition'];
const ALL_LANGS: Lang[] = ['ml', 'ta', 'te', 'kn', 'hi', 'or', 'en'];
const isTouch = typeof window !== 'undefined' && matchMedia('(pointer: coarse)').matches;
const isTabDevice = typeof window !== 'undefined' && (isTablet() || isNativeApp());
/** dictation and read-aloud are left out of the installed tablet app */
const SPEECH = speechEnabled();

export function Editor({ initial, settings, onSettings, onBack }: { initial: Script; settings: Settings; onSettings: (s: Settings) => void; onBack: () => void }) {
  const { script, ops, saveState, focusReq, requestFocus, undo, redo, canUndo, canRedo } = useScriptState(initial);
  const active = useRef<ActiveField | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const [activeIds, setActiveIds] = useState<{ sceneId: string; fieldId: string } | null>(null);
  const [stage, setStage] = useState<WritingStage>(script.stage ?? 'screenplay');
  const [view, setView] = useState<'write' | 'board'>('write');
  const [pagePenMode, setPagePenMode] = useState(isTabDevice);
  const [padOpen, setPadOpen] = useState(!isTabDevice && isTouch);
  const [panelOpen, setPanelOpen] = useState(!isTouch && window.innerWidth > 1180);
  // the installed tablet app opens straight onto a clean full-page notepad
  const [navOpen, setNavOpen] = useState(!isNativeApp() && window.innerWidth > 900);
  const [findOpen, setFindOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogName>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [translit, setTranslit] = useState(settings.transliterate);
  const [savedFlash, setSavedFlash] = useState('');

  // Support iOS visualViewport when virtual keyboard opens
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const update = () => {
      document.documentElement.style.setProperty('--vv-height', `${vv.height}px`);
      document.documentElement.style.setProperty('--vv-offset-top', `${vv.offsetTop}px`);
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);

  // Read-Aloud with character voices state
  const [ttsState, setTtsState] = useState<TTSState>({
    playing: false,
    paused: false,
    currentSceneId: null,
    currentBlockId: null,
    currentSpeaker: '',
    currentText: null,
    currentOriginalText: null,
    currentLang: null,
    fallbackLang: null,
    notice: null,
    error: null,
    availableLangs: [],
    rate: 1.0,
  });

  const defaultTtsLang = useMemo(() => {
    if (ttsState.availableLangs.includes(script.language)) return script.language;
    if (ttsState.availableLangs.includes('en')) return 'en';
    if (ttsState.availableLangs.includes('hi')) return 'hi';
    if (ttsState.availableLangs.length > 0) return ttsState.availableLangs[0];
    return script.language;
  }, [script.language, ttsState.availableLangs]);

  const [ttsLangOverride, setTtsLangOverride] = useState<{ id: string; lang: Lang } | null>(null);
  const ttsLang = ttsLangOverride && ttsLangOverride.id === script.id ? ttsLangOverride.lang : defaultTtsLang;
  const setTtsLang = (next: Lang) => setTtsLangOverride({ id: script.id, lang: next });
  const [voiceHelpLang, setVoiceHelpLang] = useState<Lang | null>(null);

  useEffect(() => {
    if (!SPEECH) return;
    return scriptReader.subscribe(setTtsState);
  }, []);

  useEffect(() => setTranslit(settings.transliterate), [settings.transliterate]);

  const setActive = useCallback((a: ActiveField) => {
    active.current = a;
    setActiveIds((prev) => (prev?.fieldId === a.fieldId && prev.sceneId === a.sceneId ? prev : { sceneId: a.sceneId, fieldId: a.fieldId }));
  }, []);

  const characters = useMemo(() => allCharacters(script), [script]);
  const locations = useMemo(() => allLocations(script), [script]);
  const pc = useMemo(() => pageCount(script, settings.calibration), [script, settings.calibration]);
  const pagesPerScene = useMemo(() => pc.perScene.map(eighths), [pc]);
  const issues = useMemo(() => checkCharacterConsistency(script).length, [script]);
  const words = useMemo(() => wordCount(script), [script]);

  const revDraft = useMemo(
    () => REVISION_DRAFTS.find((d) => d.id === (script.revisionColor ?? 'white')) ?? REVISION_DRAFTS[0],
    [script.revisionColor],
  );

  const ctx: EditorCtx = {
    script, settings, updateSettings: onSettings, ops, focusReq, requestFocus, active, setActive,
    penMode: padOpen || (isTabDevice && pagePenMode), notepad: isTabDevice && pagePenMode, translit, lang: script.language, characters, locations,
    ttsLang, setTtsLang, ttsState,
  };

  const activeSceneId = activeIds?.sceneId ?? script.scenes[0]?.id ?? null;
  const activeSceneIdx = script.scenes.findIndex((s) => s.id === activeSceneId);
  const activeScene = activeSceneIdx >= 0 ? script.scenes[activeSceneIdx] : null;
  const activeBlock = activeScene?.blocks.find((b) => b.id === activeIds?.fieldId) ?? null;
  const onHeading = !!activeIds && activeIds.fieldId === 'h-' + activeIds.sceneId;

  const handleToggleRead = () => {
    if (ttsState.playing) {
      if (ttsState.paused) scriptReader.resume();
      else scriptReader.pause();
      return;
    }

    if (stage === 'screenplay') {
      const targetScene = activeScene ?? script.scenes[0];
      if (targetScene) scriptReader.playScene(targetScene, ttsLang, script.language);
    } else if (stage === 'story' && script.story?.prose) {
      scriptReader.playText(script.story.prose, ttsLang, script.language, 'Story');
    } else if (stage === 'synopsis' && script.synopsis?.prose) {
      scriptReader.playText(script.synopsis.prose, ttsLang, script.language, 'Synopsis');
    } else if (stage === 'idea' && script.idea?.seed) {
      scriptReader.playText(script.idea.seed, ttsLang, script.language, 'Idea');
    } else if (stage === 'treatment' && script.treatment?.scenes.length) {
      const text = script.treatment.scenes.map((s) => `${s.slug}\n${s.description}`).join('\n\n');
      scriptReader.playText(text, ttsLang, script.language, 'Treatment');
    } else {
      const targetScene = activeScene ?? script.scenes[0];
      if (targetScene) scriptReader.playScene(targetScene, ttsLang, script.language);
    }
  };

  const jump = (sceneId: string) => {
    setView('write');
    requestAnimationFrame(() => {
      document.getElementById('scene-' + sceneId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const sc = ops.get().scenes.find((s) => s.id === sceneId);
      if (sc) {
        setActive({ sceneId, fieldId: 'h-' + sceneId, start: sc.heading.length, end: sc.heading.length });
        if (!isTouch) requestFocus('h-' + sceneId, sc.heading.length);
      }
    });
  };

  const setType = (t: ElementType | 'heading') => {
    const a = active.current;
    if (!a) return;
    const sc = ops.get().scenes.find((s) => s.id === a.sceneId);
    if (!sc) return;
    if (t === 'heading') {
      ops.addScene(sc.id, '');
      return;
    }
    if (a.fieldId === 'h-' + sc.id) {
      const id = ops.insertBlock(sc.id, 0, t);
      setActive({ sceneId: sc.id, fieldId: id, start: 0, end: 0 });
      return;
    }
    ops.setBlockType(sc.id, a.fieldId, t);
    requestFocus(a.fieldId, a.start, a.end);
  };

  const handleSelectStage = (nextStage: WritingStage) => {
    setStage(nextStage);
    ops.update((s) => ({ ...s, stage: nextStage }), false);
  };

  const handleConvertToScreenplay = () => {
    if (!script.treatment?.scenes.length) return;
    const newScenes = convertTreatmentToScenes(script.treatment);
    ops.update((s) => ({ ...s, scenes: newScenes, stage: 'screenplay' }), true);
    setStage('screenplay');
    setSavedFlash('Treatment converted to Screenplay!');
    setTimeout(() => setSavedFlash(''), 2500);
  };

  // global shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !(e.target as HTMLElement).closest('.modal, .findbar')) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (k === 'y') {
        e.preventDefault();
        redo();
      } else if (k === 'f') {
        e.preventDefault();
        setFindOpen(true);
      } else if (k === 's') {
        e.preventDefault();
        saveVersion(ops.get(), 'Saved ' + new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })).then(() => {
          setSavedFlash('Version saved');
          setTimeout(() => setSavedFlash(''), 1800);
        });
      } else if (k === 'e' && e.shiftKey) {
        e.preventDefault();
        setPadOpen((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, ops]);

  const keep = (e: React.PointerEvent) => e.preventDefault();

  return (
    <Ctx.Provider value={ctx}>
      <div className={'editor' + (isTabDevice && pagePenMode && stage === 'screenplay' && view === 'write' ? ' notepad-mode' : '') + (padOpen ? ' pad-open' : '') + (navOpen && stage === 'screenplay' ? ' nav-open' : '') + (panelOpen && view === 'write' && stage === 'screenplay' ? ' panel-open' : '')}>
        <header className="topbar">
          {/* Group 1: Project Identity & Navigation */}
          <div className="topbar-group topbar-project">
            <button className="icon topbar-btn" onClick={onBack} aria-label="Back to library" title="Library">‹</button>
            {stage === 'screenplay' && (
              <button className="icon topbar-btn" onClick={() => setNavOpen((v) => !v)} aria-label="Toggle scene list" title="Scenes">☰</button>
            )}
            <button className="title-btn" onClick={() => setDialog('title')} title="Edit title page">
              <span className="t">{script.title || 'Untitled'}</span>
              <div className="title-sub">
                <span className="lang">{LANG_NATIVE[script.language]}</span>
                {revDraft && (
                  <span className="revision-tag" style={{ borderLeftColor: revDraft.hex }} title={`WGA Revision: ${revDraft.name}`}>
                    {revDraft.label}
                  </span>
                )}
              </div>
            </button>
          </div>

          <div className="topbar-divider" />

          {/* Group 2: The Writing Ladder Stages (Proposal Slides 11 & 12) */}
          <nav className="stage-ladder-nav" role="tablist" aria-label="The Writing Ladder">
            <button role="tab" aria-selected={stage === 'idea'} className={stage === 'idea' ? 'on' : ''} onClick={() => handleSelectStage('idea')} title={`Stage 1: Idea (${LANG_EXAMPLES[script.language]?.seedSubtitle ?? 'The Seed'})`}>Idea</button>
            <button role="tab" aria-selected={stage === 'story'} className={stage === 'story' ? 'on' : ''} onClick={() => handleSelectStage('story')} title={`Stage 2: Story (${LANG_EXAMPLES[script.language]?.storySubtitle ?? 'Prose'})`}>Story</button>
            <button role="tab" aria-selected={stage === 'synopsis'} className={stage === 'synopsis' ? 'on' : ''} onClick={() => handleSelectStage('synopsis')} title={`Stage 3: Synopsis (${LANG_EXAMPLES[script.language]?.synopsisSubtitle ?? 'Major Beats'})`}>Synopsis</button>
            <button role="tab" aria-selected={stage === 'treatment'} className={stage === 'treatment' ? 'on' : ''} onClick={() => handleSelectStage('treatment')} title={`Stage 4: Treatment (${LANG_EXAMPLES[script.language]?.treatmentSubtitle ?? 'Scene Structure'})`}>Treatment</button>
            <button role="tab" aria-selected={stage === 'screenplay'} className={stage === 'screenplay' ? 'on' : ''} onClick={() => handleSelectStage('screenplay')} title="Stage 5: Screenplay (Strict Format)">Screenplay</button>
          </nav>

          <div className="spacer" />

          {/* Group 3: Secondary Writing Controls */}
          <div className="topbar-group topbar-writing-controls">
            {stage === 'screenplay' && (
              <div className="seg view-toggle" role="tablist">
                <button role="tab" aria-selected={view === 'write'} className={view === 'write' ? 'on' : ''} onClick={() => setView('write')}>Script</button>
                <button role="tab" aria-selected={view === 'board'} className={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>Cards</button>
              </div>
            )}

            {SPEECH && (
            <div className="button-pair tts-group">
              <button
                className={'tb topbar-btn read-btn' + (ttsState.playing ? ' on' : '')}
                onClick={handleToggleRead}
                title={`Read aloud in ${LANG_LABEL[ttsLang]} voice (Translates ${LANG_LABEL[script.language]} → ${LANG_LABEL[ttsLang]})`}
              >
                {ttsState.playing ? (ttsState.paused ? '▶ Resume' : '⏸ Pause') : `🔊 Read (${LANG_LABEL[ttsLang]})`}
              </button>
              <select
                className="topbar-select tts-lang-select"
                value={ttsLang}
                onChange={(e) => {
                  const next = e.target.value as Lang;
                  setTtsLang(next);
                  scriptReader.clearError();
                  if (ttsState.playing) {
                    scriptReader.stop();
                    setTimeout(() => {
                      if (stage === 'screenplay') {
                        const targetScene = activeScene ?? script.scenes[0];
                        if (targetScene) scriptReader.playScene(targetScene, next, script.language);
                      }
                    }, 60);
                  }
                }}
                title="Select target voice / language for read aloud"
                aria-label="Read aloud language"
              >
                {ALL_LANGS.map((l) => {
                  const isNative = l === script.language;
                  const hasVoice = ttsState.availableLangs.includes(l);
                  return (
                    <option key={l} value={l}>
                      {LANG_LABEL[l]} {isNative ? '(Original)' : '(Translate)'}{hasVoice ? ' ✓' : ''}
                    </option>
                  );
                })}
              </select>
              <button
                className="icon small topbar-btn tts-settings-btn"
                onClick={() => setDialog('tts')}
                title="Read Aloud Voice & Speech Studio"
                aria-label="Read Aloud settings"
              >
                ⚙
              </button>
              {ttsState.playing && (
                <button className="icon small topbar-btn danger" onClick={() => scriptReader.stop()} title="Stop Read Aloud">
                  ■
                </button>
              )}
            </div>
            )}

            <div className="button-pair">
              <button className="icon topbar-btn" onClick={undo} disabled={!canUndo} aria-label="Undo" title="Undo (⌘Z)">↶</button>
              <button className="icon topbar-btn" onClick={redo} disabled={!canRedo} aria-label="Redo" title="Redo (⇧⌘Z)">↷</button>
            </div>

            {stage === 'screenplay' && (
              <button className="icon topbar-btn" onClick={() => setFindOpen((v) => !v)} aria-label="Find and replace" title="Find & replace (⌘F)">⌕</button>
            )}
          </div>

          <div className="topbar-divider desktop-only" />

          {/* Group 4: Utility Actions & Responsive "More" Menu */}
          <div className="topbar-group topbar-utilities">
            <button
              className="tb topbar-btn translate-topbar-btn"
              onClick={() => setDialog('translate')}
              title="Translate screenplay to another language"
            >
              🌐 Translate
            </button>
            <button className="tb topbar-btn primary" onClick={() => setDialog('export')}>Export</button>
            <button
              className={'icon topbar-btn more-btn' + (moreOpen ? ' on' : '')}
              onClick={() => setMoreOpen((v) => !v)}
              aria-label="More options"
              title="More options & tools"
              aria-expanded={moreOpen}
            >
              •••
              {issues > 0 && <span className="badge mini">{issues}</span>}
            </button>
            <div className="topbar-desktop-tools">
              <button className="tb topbar-btn" onClick={() => setDialog('characters')}>Characters</button>
              {stage === 'screenplay' && (
                <button className="tb topbar-btn" onClick={() => setDialog('check')}>Check{issues > 0 && <span className="badge">{issues}</span>}</button>
              )}
              <button className="tb topbar-btn" onClick={() => setDialog('versions')}>Versions</button>
              <button className="tb topbar-btn subtle-gold" onClick={() => setDialog('benchmark')} title="Handwriting recognition benchmark & calibration">🔬 HWR Lab</button>
              <button className="icon topbar-btn" onClick={() => setDialog('settings')} aria-label="Settings" title="Settings">⚙</button>
            </div>
          </div>
        </header>

        {SPEECH && (ttsState.notice || ttsState.error) && (
          <div className={'tts-banner' + (ttsState.error ? ' tts-error' : ' tts-notice')} role="alert">
            <span className="tts-banner-text">
              {ttsState.error ? `⚠️ ${ttsState.error}` : `ℹ️ ${ttsState.notice}`}
            </span>
            <div className="tts-banner-actions">
              {ttsState.fallbackLang && (
                <>
                  {ttsState.fallbackLang !== 'hi' && ttsState.availableLangs.includes('hi') && (
                    <button
                      className="tb topbar-btn tts-banner-btn"
                      onClick={() => {
                        setTtsLang('hi');
                        if (ttsState.playing) {
                          scriptReader.stop();
                          const targetScene = activeScene ?? script.scenes[0];
                          if (targetScene) scriptReader.playScene(targetScene, 'hi', script.language);
                        }
                      }}
                    >
                      Read in Hindi
                    </button>
                  )}
                  {ttsState.fallbackLang !== 'en' && ttsState.availableLangs.includes('en') && (
                    <button
                      className="tb topbar-btn tts-banner-btn"
                      onClick={() => {
                        setTtsLang('en');
                        if (ttsState.playing) {
                          scriptReader.stop();
                          const targetScene = activeScene ?? script.scenes[0];
                          if (targetScene) scriptReader.playScene(targetScene, 'en', script.language);
                        }
                      }}
                    >
                      Read in English
                    </button>
                  )}
                </>
              )}
              <button
                className="tb topbar-btn tts-banner-btn primary"
                onClick={() => setDialog('translate')}
                title="Translate screenplay into English, Hindi or other languages"
              >
                🌐 Translate Script
              </button>
              <button
                className="tb topbar-btn tts-banner-btn info-btn"
                onClick={() => setVoiceHelpLang(ttsLang)}
                title="Instructions to install native regional voices"
              >
                Install {LANG_LABEL[ttsLang]} voice ↗
              </button>
              <button
                className="tts-error-dismiss"
                onClick={() => {
                  scriptReader.clearError();
                  scriptReader.clearNotice();
                }}
                aria-label="Dismiss banner"
                title="Dismiss"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Responsive "More" Dropdown Menu */}
        {moreOpen && (
          <div className="topbar-more-backdrop" onClick={() => setMoreOpen(false)}>
            <div className="topbar-more-menu" role="menu" onClick={(e) => e.stopPropagation()}>
              <div className="menu-group-header">Screenplay Tools</div>
              <button className="menu-item" onClick={() => { setMoreOpen(false); setDialog('characters'); }}>
                <span>👥 Characters</span>
              </button>
              {stage === 'screenplay' && (
                <button className="menu-item" onClick={() => { setMoreOpen(false); setDialog('check'); }}>
                  <span>✓ Check Consistency</span>
                  {issues > 0 && <span className="badge">{issues}</span>}
                </button>
              )}
              <button className="menu-item" onClick={() => { setMoreOpen(false); setDialog('versions'); }}>
                <span>🕒 Version History</span>
              </button>
              {stage === 'screenplay' && (
                <button className="menu-item" onClick={() => { setMoreOpen(false); setFindOpen(true); }}>
                  <span>⌕ Find & Replace</span>
                </button>
              )}
              {stage === 'screenplay' && (
                <button className="menu-item" onClick={() => { setMoreOpen(false); setView((v) => (v === 'write' ? 'board' : 'write')); }}>
                  <span>🗂 Switch to {view === 'write' ? 'Cards Board' : 'Script View'}</span>
                </button>
              )}
              {SPEECH && (<>
              <button className="menu-item" onClick={() => {
                setMoreOpen(false);
                handleToggleRead();
              }}>
                <span>🔊 {ttsState.playing ? (ttsState.paused ? 'Resume Read Aloud' : 'Pause Read Aloud') : `Read Aloud (${LANG_LABEL[ttsLang]})`}</span>
              </button>
              <button className="menu-item" onClick={() => { setMoreOpen(false); setDialog('tts'); }}>
                <span>🎙️ Read Aloud Voice Studio</span>
              </button>
              <button className="menu-item" onClick={() => { setMoreOpen(false); setDialog('voice'); }}>
                🎙 Voice &amp; Translate tool
              </button>
              </>)}
              <button className="menu-item" onClick={() => { setMoreOpen(false); setDialog('translate'); }}>
                <span>🌐 Translate Script</span>
              </button>
              <button className="menu-item" onClick={() => { setMoreOpen(false); setDialog('benchmark'); }}>
                <span>🔬 Handwriting Lab</span>
              </button>
              <div className="menu-divider" />
              <div className="menu-group-header">The Writing Ladder</div>
              <div className="menu-ladder-pills">
                {(['idea', 'story', 'synopsis', 'treatment', 'screenplay'] as WritingStage[]).map((s) => (
                  <button
                    key={s}
                    className={'menu-ladder-pill' + (stage === s ? ' on' : '')}
                    onClick={() => { setMoreOpen(false); handleSelectStage(s); }}
                  >
                    {s.toUpperCase()}
                  </button>
                ))}
              </div>
              <div className="menu-divider" />
              <button className="menu-item" onClick={() => { setMoreOpen(false); setDialog('title'); }}>
                <span>📄 Title Page</span>
              </button>
              <button className="menu-item" onClick={() => { setMoreOpen(false); setDialog('settings'); }}>
                <span>⚙ Settings & Calibration</span>
              </button>
            </div>
          </div>
        )}

        {/* Pinned Idea Bar (Pinned across all stages) */}
        {stage !== 'idea' && (
          <PinnedIdeaBar idea={script.idea} onOpenIdeaStage={() => handleSelectStage('idea')} />
        )}

        {stage === 'screenplay' && view === 'write' && (
          <div className="elbar" role="toolbar" aria-label="Screenplay element">
            <button onPointerDown={keep} onClick={() => setType('heading')} title="New scene">+ Scene</button>
            {TOOL_TYPES.map((t, i) => (
              <button key={t} onPointerDown={keep} className={!onHeading && activeBlock?.type === t ? 'on' : ''} onClick={() => setType(t)} title={`${ELEMENT_LABEL[t]} (⌘${i + 1})`}>
                {ELEMENT_LABEL[t]}
              </button>
            ))}
            {onHeading && <span className="muted small">Scene heading</span>}
            <div className="spacer" />
            {canTransliterate(script.language) && (
              <button onPointerDown={keep} className={'translit' + (translit ? ' on' : '')} onClick={() => setTranslit((v) => !v)} title="Phonetic typing" aria-pressed={translit}>
                {script.language === 'ml' ? 'അ' : script.language === 'ta' ? 'அ' : script.language === 'te' ? 'అ' : script.language === 'kn' ? 'ಅ' : script.language === 'hi' ? 'अ' : script.language === 'or' ? 'ଅ' : 'A'} ← a
              </button>
            )}
            {isTabDevice && (
              <button
                onPointerDown={keep}
                className={'page-pen-toggle' + (pagePenMode ? ' on' : '')}
                onClick={() => setPagePenMode((v) => !v)}
                aria-pressed={pagePenMode}
                title="Full-Page Apple Pencil Writing Mode"
              >
                ✍️ {pagePenMode ? 'Page Writing ON' : 'Page Writing'}
              </button>
            )}
            <button
              onPointerDown={keep}
              className={'pen-toggle' + (padOpen ? ' on' : '')}
              onClick={() => setPadOpen((v) => !v)}
              aria-pressed={padOpen}
              title="Handwriting pad (⇧⌘E)"
            >
              ✍ Write by hand
            </button>
            {SPEECH && <DictationButton scriptLang={script.language} />}
            {SPEECH && <button onPointerDown={keep} onClick={() => setDialog('voice')} title="Voice & Translate: dictate, translate and listen in any language">🌐 Voice &amp; Translate</button>}
            <button onPointerDown={keep} className={panelOpen ? 'on' : ''} onClick={() => setPanelOpen((v) => !v)} aria-pressed={panelOpen}>Scene notes</button>
          </div>
        )}

        {findOpen && stage === 'screenplay' && <FindBar onClose={() => setFindOpen(false)} />}

        {/* Writing Ladder stages 1-4 */}
        {stage !== 'screenplay' ? (
          <main className="main ladder-main">
            {SPEECH && (
              <div className="ladder-voicebar voice-tool" role="toolbar" aria-label="Voice tools">
                <DictationButton scriptLang={script.language} />
                <button className="tb" onClick={() => setDialog('voice')} title="Dictate, translate and listen in any language">🌐 Voice &amp; Translate</button>
              </div>
            )}
            <WritingLadder
              stage={stage}
              script={script}
              translit={translit}
              onUpdate={ops.update}
              onSelectStage={handleSelectStage}
              onConvertToScreenplay={handleConvertToScreenplay}
            />
          </main>
        ) : (
          <div className="workspace">
            {navOpen && <Navigator activeSceneId={activeSceneId} pages={pagesPerScene} onJump={(s) => jump(s.id)} />}
            {navOpen && <div className="drawer-overlay nav-overlay" onClick={() => setNavOpen(false)} aria-hidden="true" />}
            <main className="main">
              {view === 'write' ? (
                <div className="page" ref={pageRef} lang={script.language} style={{ position: 'relative' }}>
                  {isTabDevice && pagePenMode && (
                    <TabletPageWriter
                      pageRef={pageRef}
                      script={script}
                      lang={script.language}
                      ops={ops}
                      penOnly={settings.penOnly}
                      autoCommitMs={settings.autoCommitMs}
                      onlineRecognition={settings.onlineRecognition}
                      onExitTabletMode={() => setPagePenMode(false)}
                    />
                  )}
                  {script.scenes.map((s, i) => (
                    <SceneView key={s.id} scene={s} number={i + 1} pages={pagesPerScene[i]} />
                  ))}
                </div>
              ) : (
                <Board pages={pagesPerScene} onOpen={(s) => jump(s.id)} />
              )}
            </main>
            {panelOpen && view === 'write' && activeScene && (
              <>
                <div className="drawer-overlay panel-overlay" onClick={() => setPanelOpen(false)} aria-hidden="true" />
                <ScenePanel scene={activeScene} number={activeSceneIdx + 1} pages={pagesPerScene[activeSceneIdx]} onClose={() => setPanelOpen(false)} />
              </>
            )}
          </div>
        )}

        {padOpen && <HandwritingPad onClose={() => setPadOpen(false)} />}

        {/* Live speech teleprompter */}
        {SPEECH && ttsState.playing && ttsState.currentText && (
          <div className="tts-floating-teleprompter" role="status" aria-live="polite">
            <div className="tts-tele-speaker">
              <span className="tts-tele-dot" />
              <span className="tts-tele-speaker-name">{ttsState.currentSpeaker || 'Narrator'}</span>
              <span className="tts-tele-lang-pill">
                Speaking in {LANG_LABEL[ttsState.currentLang ?? ttsLang]} voice
              </span>
            </div>
            <div className="tts-tele-text">"{ttsState.currentText}"</div>
            {ttsState.currentOriginalText && ttsState.currentOriginalText !== ttsState.currentText && (
              <div className="tts-tele-orig">
                Original ({LANG_LABEL[script.language]}): {ttsState.currentOriginalText}
              </div>
            )}
            <div className="tts-tele-controls">
              <button
                className="tb topbar-btn tts-tele-btn"
                onClick={() => (ttsState.paused ? scriptReader.resume() : scriptReader.pause())}
                title={ttsState.paused ? 'Resume' : 'Pause'}
              >
                {ttsState.paused ? '▶ Resume' : '⏸ Pause'}
              </button>
              <button
                className="tb topbar-btn tts-tele-btn danger"
                onClick={() => scriptReader.stop()}
                title="Stop Read Aloud"
              >
                ■ Stop
              </button>
            </div>
          </div>
        )}

        <footer className="status">
          <span className="status-stage-label">Stage: <b>{stage.toUpperCase()}</b></span>
          {stage === 'screenplay' ? (
            <>
              <span>{script.scenes.length} scenes</span>
              <span title="Estimated with script-aware calibration">≈ {pc.pages.toFixed(1)} pages · ~{Math.max(1, pc.minutes)} min</span>
              <span>{words.toLocaleString('en-IN')} words</span>
            </>
          ) : (
            <span>
              {stage === 'idea'
                ? (script.idea?.genre || 'Seed stage')
                : stage === 'story'
                ? `${(script.story?.prose || '').split(/\s+/).filter(Boolean).length} story words`
                : stage === 'synopsis'
                ? `${(script.synopsis?.prose || '').split(/\s+/).filter(Boolean).length} synopsis words`
                : `${script.treatment?.scenes.length ?? 0} treatment scene cards`}
            </span>
          )}
          <span className="spacer" />
          {persistent ? (
            <span className={'save ' + saveState}>{savedFlash || (saveState === 'saved' ? '✓ Saved on this device' : saveState === 'saving' ? 'Saving…' : '⚠ Not saved')}</span>
          ) : (
            <span className="save error" title="This browser blocked storage here. Export or back up before closing.">⚠ Preview mode — not stored after closing</span>
          )}
        </footer>

        {dialog === 'characters' && <CharactersDialog onClose={() => setDialog(null)} />}
        {dialog === 'check' && <ConsistencyDialog onClose={() => setDialog(null)} />}
        {dialog === 'versions' && <VersionsDialog onClose={() => setDialog(null)} />}
        {dialog === 'export' && <ExportDialog onClose={() => setDialog(null)} sceneId={activeSceneId} />}
        {dialog === 'title' && <TitlePageDialog onClose={() => setDialog(null)} />}
        {dialog === 'settings' && (
          <SettingsDialog
            settings={settings}
            onChange={onSettings}
            onClose={() => setDialog(null)}
            onOpenBenchmark={() => setDialog('benchmark')}
          />
        )}
        {dialog === 'benchmark' && <BenchmarkDialog onClose={() => setDialog(null)} />}
        {SPEECH && dialog === 'tts' && (
          <TTSDialog
            targetLang={ttsLang}
            onSelectLang={setTtsLang}
            activeSceneId={activeSceneId}
            onClose={() => setDialog(null)}
          />
        )}
        {dialog === 'translate' && (
          <TranslateDialog
            onClose={() => setDialog(null)}
            onApplyTranslatedScript={async (newScript, asCopy) => {
              if (asCopy) {
                await saveScript(newScript);
                location.hash = '#/script/' + newScript.id;
              } else {
                ops.update(() => newScript, true);
                setSavedFlash(`Script translated to ${LANG_LABEL[newScript.language]}!`);
                setTimeout(() => setSavedFlash(''), 3000);
              }
            }}
          />
        )}
        {SPEECH && dialog === 'voice' && <VoiceTranslateDialog scriptLang={script.language} onClose={() => setDialog(null)} />}
        {voiceHelpLang && <VoiceHelpDialog lang={voiceHelpLang} onClose={() => setVoiceHelpLang(null)} />}
      </div>
    </Ctx.Provider>
  );
}
