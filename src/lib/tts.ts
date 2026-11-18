import type { Lang, Scene } from './types';
import { LANG_LABEL } from './types';
import { cueName } from './screenplay';
import { adaptTextForSpeech } from './phonetic';
import { translateText, translateScene } from './translate';

export interface TTSState {
  playing: boolean;
  paused: boolean;
  currentSceneId: string | null;
  currentBlockId: string | null;
  currentSpeaker: string;
  currentText: string | null;
  currentOriginalText: string | null;
  currentLang: Lang | null;
  fallbackLang: Lang | null;
  notice: string | null;
  error: string | null;
  availableLangs: Lang[];
  rate: number;
}

export type TTSListener = (state: TTSState) => void;

/**
 * Split long text into sentence-sized pieces. Chrome (desktop) silently stops an
 * utterance after ~15 s, and Android/iOS voices choke on very long strings.
 */
export function splitForSpeech(text: string, max = 200): string[] {
  const t = text.trim();
  if (t.length <= max) return t ? [t] : [];
  const parts = t.match(/[^.!?।॥\n]+[.!?।॥]*\s*/g) ?? [t];
  const out: string[] = [];
  let cur = '';
  const push = (x: string) => {
    if (x.trim()) out.push(x.trim());
  };
  for (const p of parts) {
    if ((cur + p).length <= max) {
      cur += p;
      continue;
    }
    push(cur);
    cur = '';
    if (p.length <= max) {
      cur = p;
      continue;
    }
    // a single very long sentence: break on commas / spaces
    let rest = p;
    while (rest.length > max) {
      let cut = rest.lastIndexOf(',', max);
      if (cut < max / 2) cut = rest.lastIndexOf(' ', max);
      if (cut < 1) cut = max;
      push(rest.slice(0, cut + 1));
      rest = rest.slice(cut + 1);
    }
    cur = rest;
  }
  push(cur);
  return out;
}

const IS_ANDROID = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

interface VoiceProfile {
  pitch: number;
  rate: number;
  voice: SpeechSynthesisVoice | null;
}

export const TTS_LANG_CODES: Record<Lang, string> = {
  ml: 'ml-IN',
  ta: 'ta-IN',
  te: 'te-IN',
  kn: 'kn-IN',
  hi: 'hi-IN',
  or: 'or-IN',
  en: 'en-IN',
};

const LANG_NAME_KEYWORDS: Record<Lang, string[]> = {
  ml: ['malayalam', 'മലയാളം'],
  ta: ['tamil', 'தமிழ்'],
  te: ['telugu', 'తెలుగు'],
  kn: ['kannada', 'ಕನ್ನಡ'],
  hi: ['hindi', 'हिन्दी'],
  or: ['odia', 'oriya', 'ଓଡ଼ିଆ'],
  en: ['english'],
};

const LANG_CODE_ALIASES: Record<Lang, string[]> = {
  ml: ['ml', 'mal'],
  ta: ['ta', 'tam'],
  te: ['te', 'tel'],
  kn: ['kn', 'kan'],
  hi: ['hi', 'hin'],
  or: ['or', 'ory', 'odi'],
  en: ['en'],
};

const ALL_LANGS: Lang[] = ['ml', 'ta', 'te', 'kn', 'hi', 'or', 'en'];

/**
 * Filter voices matching a given language code or name keywords.
 */
export function getAvailableVoices(voices: SpeechSynthesisVoice[], lang: Lang): SpeechSynthesisVoice[] {
  const targetCode = TTS_LANG_CODES[lang]?.toLowerCase();
  const aliases = LANG_CODE_ALIASES[lang] || [lang];
  const nameKeywords = LANG_NAME_KEYWORDS[lang] || [];

  return voices.filter((v) => {
    const code = (v.lang || '').toLowerCase().replace('_', '-');
    const name = (v.name || '').toLowerCase();
    if (targetCode && code === targetCode) return true;
    for (const alias of aliases) {
      if (code === alias || code.startsWith(alias + '-')) return true;
    }
    for (const kw of nameKeywords) {
      if (name.includes(kw)) return true;
    }
    return false;
  });
}

/**
 * Match voices strictly by language prefix (ml, ta, te, kn, hi, or, en).
 * Prefers exact locale match (e.g. en-IN, hi-IN) then falls back to prefix.
 */
export function findMatchingVoice(voices: SpeechSynthesisVoice[], lang: Lang): SpeechSynthesisVoice | null {
  const matching = getAvailableVoices(voices, lang);
  if (matching.length === 0) return null;

  // Prefer exact targetCode (e.g. en-IN over en-US, hi-IN, etc.)
  const targetCode = TTS_LANG_CODES[lang]?.toLowerCase();
  if (targetCode) {
    const exact = matching.find((v) => (v.lang || '').toLowerCase().replace('_', '-') === targetCode);
    if (exact) return exact;
  }
  return matching[0];
}

export interface BestVoiceMatch {
  voice: SpeechSynthesisVoice;
  actualLang: Lang;
  isFallback: boolean;
}

/**
 * Finds the native voice if installed, or an intelligent fallback voice
 * (e.g. Hindi or English) with phonetic adaptation so playback never breaks.
 */
export function findBestVoiceForLang(
  voices: SpeechSynthesisVoice[],
  lang: Lang
): BestVoiceMatch | null {
  const direct = findMatchingVoice(voices, lang);
  if (direct) {
    return { voice: direct, actualLang: lang, isFallback: false };
  }

  // Fallbacks:
  // For Indic scripts, Hindi voice is closest phonetically (same vowel/stop inventory)
  // Then English, then any other available Indic language
  const candidates: Lang[] = lang === 'en'
    ? ['en', 'hi']
    : ['hi', 'en', 'te', 'ta', 'ml', 'kn', 'or'];

  for (const c of candidates) {
    if (c === lang) continue;
    const v = findMatchingVoice(voices, c);
    if (v) {
      return { voice: v, actualLang: c, isFallback: true };
    }
  }

  if (voices.length > 0) {
    return { voice: voices[0], actualLang: 'en', isFallback: true };
  }

  return null;
}

export function detectAvailableLangs(voices: SpeechSynthesisVoice[]): Lang[] {
  return ALL_LANGS.filter((l) => findMatchingVoice(voices, l) !== null);
}

class ScriptReader {
  private queue: {
    sceneId: string;
    blockId: string;
    speaker: string;
    text: string;
    originalText?: string;
    translatedText?: string;
    lang: Lang;
  }[] = [];
  private index = 0;
  private listeners = new Set<TTSListener>();
  private characterProfiles = new Map<string, VoiceProfile>();
  private synth: SpeechSynthesis | null = typeof window !== 'undefined' ? window.speechSynthesis : null;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private startTimeout: ReturnType<typeof setTimeout> | null = null;
  private userRate = 1.0;
  private preferredVoiceURI: string | null = null;
  private state: TTSState = {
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
  };

  constructor() {
    if (this.synth) {
      this.state.availableLangs = detectAvailableLangs(this.synth.getVoices());
      const onVoices = () => {
        if (!this.synth) return;
        const available = detectAvailableLangs(this.synth.getVoices());
        this.state.availableLangs = available;
        this.characterProfiles.clear();
        this.notify();
      };
      if (this.synth.addEventListener) {
        this.synth.addEventListener('voiceschanged', onVoices);
      } else {
        this.synth.onvoiceschanged = onVoices;
      }
      // iOS Safari only lets speech start from a user gesture. Speak a silent
      // utterance on the first tap so later (async, after-translation) speech works.
      if (typeof document !== 'undefined') {
        const unlock = () => {
          try {
            const u = new SpeechSynthesisUtterance(' ');
            u.volume = 0;
            this.synth?.speak(u);
          } catch {}
        };
        document.addEventListener('pointerdown', unlock, { once: true, capture: true });
        document.addEventListener('keydown', unlock, { once: true, capture: true });
      }
    }
  }

  subscribe(listener: TTSListener): () => void {
    this.listeners.add(listener);
    listener({ ...this.state });
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    for (const l of this.listeners) l({ ...this.state });
  }

  setRate(r: number) {
    this.userRate = Math.max(0.5, Math.min(2.0, r));
    this.state.rate = this.userRate;
    this.notify();
  }

  getRate(): number {
    return this.userRate;
  }

  setPreferredVoiceURI(uri: string | null) {
    this.preferredVoiceURI = uri;
    this.characterProfiles.clear();
  }

  getPreferredVoiceURI(): string | null {
    return this.preferredVoiceURI;
  }

  async getLoadedVoices(): Promise<SpeechSynthesisVoice[]> {
    if (!this.synth) return [];
    const v = this.synth.getVoices();
    if (v.length > 0) return v;
    return new Promise((resolve) => {
      const done = () => {
        resolve(this.synth?.getVoices() ?? []);
      };
      if (this.synth?.addEventListener) {
        this.synth.addEventListener('voiceschanged', done, { once: true });
      } else if (this.synth) {
        this.synth.onvoiceschanged = done;
      }
      setTimeout(done, 1000);
    });
  }

  getAllVoices(): SpeechSynthesisVoice[] {
    return this.synth?.getVoices() ?? [];
  }

  testVoice(voice: SpeechSynthesisVoice, text: string) {
    if (!this.synth) return;
    try {
      this.synth.cancel();
    } catch {}
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = this.userRate;
    this.synth.speak(u);
  }

  clearError() {
    if (this.state.error) {
      this.state.error = null;
      this.notify();
    }
  }

  clearNotice() {
    if (this.state.notice) {
      this.state.notice = null;
      this.notify();
    }
  }

  getAvailableLangs(): Lang[] {
    const voices = this.synth?.getVoices() ?? [];
    return detectAvailableLangs(voices);
  }

  isVoiceAvailable(lang: Lang): boolean {
    const voices = this.synth?.getVoices() ?? [];
    return findMatchingVoice(voices, lang) !== null;
  }

  private getVoiceProfile(speaker: string, lang: Lang): VoiceProfile {
    const key = `${speaker}::${lang}`;
    if (this.characterProfiles.has(key)) {
      return this.characterProfiles.get(key)!;
    }

    const voices = this.synth?.getVoices() ?? [];
    const matching = getAvailableVoices(voices, lang);
    let langVoice: SpeechSynthesisVoice | null = null;
    if (matching.length > 0) {
      langVoice = matching[0];
    } else {
      const best = findBestVoiceForLang(voices, lang);
      langVoice = best?.voice ?? (voices.length > 0 ? voices[0] : null);
    }

    // Deterministically assign pitch and rate based on speaker name hash
    let hash = 0;
    for (let i = 0; i < speaker.length; i++) {
      hash = (hash << 5) - hash + speaker.charCodeAt(i);
      hash |= 0;
    }
    const abs = Math.abs(hash);

    // If multiple voices are installed for this language, distribute across characters
    const selectedVoice = matching.length > 1 ? matching[abs % matching.length] : langVoice;

    let pitch = 1.0;
    let rate = 1.0;

    if (speaker === 'Action / Heading') {
      pitch = 0.95;
      rate = 0.95;
    } else {
      // range 0.85 to 1.15 for distinct character acting voices
      pitch = 0.85 + (abs % 7) * 0.05;
      rate = 0.95 + ((abs >> 3) % 4) * 0.05;
    }

    const profile: VoiceProfile = { pitch, rate, voice: selectedVoice };
    this.characterProfiles.set(key, profile);
    return profile;
  }

  /**
   * Reads an entire screenplay scene aloud in the target language (same language or other languages).
   * Automatically translates text from source language into target language, adapting speech voices.
   */
  async playScene(scene: Scene, targetLang: Lang, sourceLang?: Lang) {
    if (this.startTimeout) {
      clearTimeout(this.startTimeout);
      this.startTimeout = null;
    }
    this.currentUtterance = null;

    if (!this.synth) {
      this.stop('Text-to-speech is not supported in this browser.');
      return;
    }

    const voices = await this.getLoadedVoices();
    const best = findBestVoiceForLang(voices, targetLang);
    if (!best) {
      const langName = LANG_LABEL[targetLang] ?? targetLang;
      this.stop(`No voice found on this device to read ${langName}.`);
      return;
    }

    const effectiveLang = best.actualLang;
    if (best.isFallback) {
      const fromName = LANG_LABEL[targetLang] ?? targetLang;
      const toName = LANG_LABEL[effectiveLang] ?? effectiveLang;
      this.state.fallbackLang = effectiveLang;
      this.state.notice = `No native ${fromName} voice on this device. Reading via ${toName} voice.`;
    } else {
      this.state.fallbackLang = null;
      this.state.notice = null;
    }

    let sceneToPlay = scene;
    if (sourceLang && targetLang !== sourceLang) {
      const fromName = LANG_LABEL[sourceLang] ?? sourceLang;
      const toName = LANG_LABEL[targetLang] ?? targetLang;
      this.state.playing = true;
      this.state.paused = false;
      this.state.currentLang = effectiveLang;
      this.state.notice = `Translating scene from ${fromName} to ${toName}...`;
      this.notify();

      try {
        sceneToPlay = await translateScene(scene, sourceLang, targetLang);
      } catch {
        // Fallback gracefully to original scene
      }

      if (!this.state.playing) return;

      if (best.isFallback) {
        this.state.notice = `Translated to ${toName}. Reading via ${LANG_LABEL[effectiveLang]} voice.`;
      } else {
        this.state.notice = null;
      }
    }

    // Build speech queue with translated and phonetically adapted text for effectiveLang
    this.queue = [];
    const prepareText = (txt: string) => {
      if (effectiveLang === targetLang) return txt;
      return adaptTextForSpeech(txt, effectiveLang, targetLang);
    };

    if (sceneToPlay.heading.trim()) {
      this.queue.push({
        sceneId: sceneToPlay.id,
        blockId: 'h-' + sceneToPlay.id,
        speaker: 'Action / Heading',
        text: prepareText(sceneToPlay.heading),
        originalText: scene.heading,
        translatedText: sceneToPlay.heading,
        lang: effectiveLang,
      });
    }

    let lastChar = '';
    for (let bi = 0; bi < sceneToPlay.blocks.length; bi++) {
      const b = sceneToPlay.blocks[bi];
      const origBlock = scene.blocks[bi];
      if (b.type === 'character') {
        lastChar = cueName(b.text);
      } else if (b.type === 'dialogue' && b.text.trim()) {
        this.queue.push({
          sceneId: sceneToPlay.id,
          blockId: b.id,
          speaker: lastChar || 'Speaker',
          text: prepareText(b.text),
          originalText: origBlock?.text || b.text,
          translatedText: b.text,
          lang: effectiveLang,
        });
      } else if (b.type === 'action' && b.text.trim()) {
        this.queue.push({
          sceneId: sceneToPlay.id,
          blockId: b.id,
          speaker: 'Action / Heading',
          text: prepareText(b.text),
          originalText: origBlock?.text || b.text,
          translatedText: b.text,
          lang: effectiveLang,
        });
        lastChar = '';
      }
    }

    if (!this.queue.length) {
      this.stop();
      return;
    }

    const needsCancel = Boolean(this.synth.speaking || this.synth.pending);
    if (needsCancel) {
      this.synth.cancel();
    }

    this.index = 0;
    this.state.playing = true;
    this.state.paused = false;
    this.state.currentLang = effectiveLang;
    this.state.error = null;
    this.notify();

    const delay = needsCancel ? 60 : 10;
    this.startTimeout = setTimeout(() => {
      this.startTimeout = null;
      if (!this.state.playing) return;
      this.speakCurrent();
    }, delay);
  }

  /**
   * Reads an entire screenplay aloud across all scenes in the target language.
   */
  async playScript(script: { id: string; scenes: Scene[]; language: Lang }, targetLang: Lang, sourceLang?: Lang) {
    if (!script.scenes.length) return;

    if (this.startTimeout) {
      clearTimeout(this.startTimeout);
      this.startTimeout = null;
    }
    this.currentUtterance = null;

    if (!this.synth) {
      this.stop('Text-to-speech is not supported in this browser.');
      return;
    }

    const voices = await this.getLoadedVoices();
    const best = findBestVoiceForLang(voices, targetLang);
    if (!best) {
      const langName = LANG_LABEL[targetLang] ?? targetLang;
      this.stop(`No voice found on this device to read ${langName}.`);
      return;
    }

    const effectiveLang = best.actualLang;
    if (best.isFallback) {
      const fromName = LANG_LABEL[targetLang] ?? targetLang;
      const toName = LANG_LABEL[effectiveLang] ?? effectiveLang;
      this.state.fallbackLang = effectiveLang;
      this.state.notice = `No native ${fromName} voice on this device. Reading via ${toName} voice.`;
    } else {
      this.state.fallbackLang = null;
      this.state.notice = null;
    }

    this.state.playing = true;
    this.state.paused = false;
    this.state.currentLang = effectiveLang;
    this.state.notice = `Translating screenplay into ${LANG_LABEL[targetLang]}...`;
    this.notify();

    const prepareText = (txt: string) => {
      if (effectiveLang === targetLang) return txt;
      return adaptTextForSpeech(txt, effectiveLang, targetLang);
    };

    this.queue = [];
    for (const sc of script.scenes) {
      let sceneToPlay = sc;
      if (sourceLang && targetLang !== sourceLang) {
        try {
          sceneToPlay = await translateScene(sc, sourceLang, targetLang);
        } catch {}
      }

      if (!this.state.playing) return;

      if (sceneToPlay.heading.trim()) {
        this.queue.push({
          sceneId: sceneToPlay.id,
          blockId: 'h-' + sceneToPlay.id,
          speaker: 'Action / Heading',
          text: prepareText(sceneToPlay.heading),
          originalText: sc.heading,
          translatedText: sceneToPlay.heading,
          lang: effectiveLang,
        });
      }

      let lastChar = '';
      for (let bi = 0; bi < sceneToPlay.blocks.length; bi++) {
        const b = sceneToPlay.blocks[bi];
        const origBlock = sc.blocks[bi];
        if (b.type === 'character') {
          lastChar = cueName(b.text);
        } else if (b.type === 'dialogue' && b.text.trim()) {
          this.queue.push({
            sceneId: sceneToPlay.id,
            blockId: b.id,
            speaker: lastChar || 'Speaker',
            text: prepareText(b.text),
            originalText: origBlock?.text || b.text,
            translatedText: b.text,
            lang: effectiveLang,
          });
        } else if (b.type === 'action' && b.text.trim()) {
          this.queue.push({
            sceneId: sceneToPlay.id,
            blockId: b.id,
            speaker: 'Action / Heading',
            text: prepareText(b.text),
            originalText: origBlock?.text || b.text,
            translatedText: b.text,
            lang: effectiveLang,
          });
          lastChar = '';
        }
      }
    }

    if (!this.queue.length) {
      this.stop();
      return;
    }

    const needsCancel = Boolean(this.synth.speaking || this.synth.pending);
    if (needsCancel) {
      this.synth.cancel();
    }

    this.index = 0;
    this.state.error = null;
    this.state.notice = null;
    this.notify();

    const delay = needsCancel ? 60 : 10;
    this.startTimeout = setTimeout(() => {
      this.startTimeout = null;
      if (!this.state.playing) return;
      this.speakCurrent();
    }, delay);
  }

  /**
   * Reads an individual piece of text, dialogue, or selected words immediately in the chosen language.
   */
  async speakText(
    text: string,
    targetLang: Lang,
    sourceLang?: Lang,
    speaker = 'Speaker',
    blockId = '',
    sceneId = ''
  ) {
    if (!text || !text.trim()) return;

    if (this.startTimeout) {
      clearTimeout(this.startTimeout);
      this.startTimeout = null;
    }
    this.currentUtterance = null;

    if (!this.synth) {
      this.stop('Text-to-speech is not supported in this browser.');
      return;
    }

    const voices = await this.getLoadedVoices();
    const best = findBestVoiceForLang(voices, targetLang);
    if (!best) {
      const langName = LANG_LABEL[targetLang] ?? targetLang;
      this.stop(`No voice found on this device to read ${langName}.`);
      return;
    }

    const effectiveLang = best.actualLang;
    if (best.isFallback) {
      const fromName = LANG_LABEL[targetLang] ?? targetLang;
      const toName = LANG_LABEL[effectiveLang] ?? effectiveLang;
      this.state.fallbackLang = effectiveLang;
      this.state.notice = `No native ${fromName} voice on this device. Reading via ${toName} voice.`;
    } else {
      this.state.fallbackLang = null;
      this.state.notice = null;
    }

    let textToSpeak = text;
    if (sourceLang && targetLang !== sourceLang) {
      this.state.notice = `Translating into ${LANG_LABEL[targetLang]}...`;
      this.notify();
      try {
        textToSpeak = await translateText(text, sourceLang, targetLang);
      } catch {}
    }

    const textForVoice = effectiveLang === targetLang ? textToSpeak : adaptTextForSpeech(textToSpeak, effectiveLang, targetLang);
    this.queue = [{
      sceneId,
      blockId,
      speaker,
      text: textForVoice,
      originalText: text,
      translatedText: textToSpeak,
      lang: effectiveLang,
    }];
    this.index = 0;

    const needsCancel = Boolean(this.synth.speaking || this.synth.pending);
    if (needsCancel) {
      this.synth.cancel();
    }

    this.state.playing = true;
    this.state.paused = false;
    this.state.currentLang = effectiveLang;
    this.state.currentBlockId = blockId || null;
    this.state.currentSceneId = sceneId || null;
    this.state.currentSpeaker = speaker;
    this.state.error = null;
    this.notify();

    const delay = needsCancel ? 60 : 10;
    this.startTimeout = setTimeout(() => {
      this.startTimeout = null;
      if (!this.state.playing) return;
      this.speakCurrent();
    }, delay);
  }

  /**
   * Reads prose paragraphs or story/treatment sections chunked by lines.
   */
  async playText(text: string, targetLang: Lang, sourceLang?: Lang, speaker = 'Narrator') {
    if (!text || !text.trim()) return;

    if (this.startTimeout) {
      clearTimeout(this.startTimeout);
      this.startTimeout = null;
    }
    this.currentUtterance = null;

    if (!this.synth) {
      this.stop('Text-to-speech is not supported in this browser.');
      return;
    }

    const voices = await this.getLoadedVoices();
    const best = findBestVoiceForLang(voices, targetLang);
    if (!best) {
      const langName = LANG_LABEL[targetLang] ?? targetLang;
      this.stop(`No voice found on this device to read ${langName}.`);
      return;
    }

    const effectiveLang = best.actualLang;
    if (best.isFallback) {
      const fromName = LANG_LABEL[targetLang] ?? targetLang;
      const toName = LANG_LABEL[effectiveLang] ?? effectiveLang;
      this.state.fallbackLang = effectiveLang;
      this.state.notice = `No native ${fromName} voice on this device. Reading via ${toName} voice.`;
    } else {
      this.state.fallbackLang = null;
      this.state.notice = null;
    }

    let textToPlay = text;
    if (sourceLang && targetLang !== sourceLang) {
      const fromName = LANG_LABEL[sourceLang] ?? sourceLang;
      const toName = LANG_LABEL[targetLang] ?? targetLang;
      this.state.notice = `Translating from ${fromName} into ${toName}...`;
      this.notify();
      try {
        textToPlay = await translateText(text, sourceLang, targetLang);
      } catch {}
    }

    const lines = textToPlay.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;

    const prepareText = (txt: string) => {
      if (effectiveLang === targetLang) return txt;
      return adaptTextForSpeech(txt, effectiveLang, targetLang);
    };

    this.queue = lines.map((line, idx) => ({
      sceneId: '',
      blockId: 'prose-' + idx,
      speaker,
      text: prepareText(line),
      originalText: line,
      translatedText: line,
      lang: effectiveLang,
    }));
    this.index = 0;

    const needsCancel = Boolean(this.synth.speaking || this.synth.pending);
    if (needsCancel) {
      this.synth.cancel();
    }

    this.state.playing = true;
    this.state.paused = false;
    this.state.currentLang = effectiveLang;
    this.state.error = null;
    this.notify();

    const delay = needsCancel ? 60 : 10;
    this.startTimeout = setTimeout(() => {
      this.startTimeout = null;
      if (!this.state.playing) return;
      this.speakCurrent();
    }, delay);
  }

  private speakCurrent() {
    if (!this.synth || this.index >= this.queue.length) {
      this.stop();
      return;
    }

    let item = this.queue[this.index];
    if (item.text.length > 200) {
      const pieces = splitForSpeech(item.text);
      if (pieces.length > 1) {
        this.queue.splice(this.index, 1, ...pieces.map((text) => ({ ...item, text })));
        item = this.queue[this.index];
      }
    }
    this.state.currentSceneId = item.sceneId || null;
    this.state.currentBlockId = item.blockId || null;
    this.state.currentSpeaker = item.speaker;
    this.state.currentLang = item.lang;
    this.state.currentText = item.translatedText || item.text;
    this.state.currentOriginalText = item.originalText || item.text;
    this.notify();

    const profile = this.getVoiceProfile(item.speaker, item.lang);
    const u = new SpeechSynthesisUtterance(item.text);

    let chosenVoice = profile.voice;
    if (this.preferredVoiceURI) {
      const custom = (this.synth?.getVoices() ?? []).find((v) => v.voiceURI === this.preferredVoiceURI);
      if (custom) chosenVoice = custom;
    }

    if (chosenVoice) {
      u.voice = chosenVoice;
      u.lang = chosenVoice.lang || TTS_LANG_CODES[item.lang] || 'en-IN';
    } else {
      u.lang = TTS_LANG_CODES[item.lang] ?? 'en-IN';
    }
    u.pitch = profile.pitch;
    u.rate = profile.rate * this.userRate;

    this.currentUtterance = u;
    let isCanceledOrErrored = false;

    u.onerror = (e) => {
      isCanceledOrErrored = true;
      if (this.currentUtterance === u) {
        this.currentUtterance = null;
      }
      if (e.error === 'canceled' || e.error === 'interrupted') {
        return;
      }
      const langName = LANG_LABEL[item.lang] ?? item.lang;
      this.stop(`Text-to-speech error (${e.error || 'playback failed'}) for ${langName}.`);
    };

    u.onend = () => {
      if (this.currentUtterance === u) {
        this.currentUtterance = null;
      }
      if (!this.state.playing || this.state.paused || isCanceledOrErrored) return;
      this.index++;
      this.speakCurrent();
    };

    this.synth.speak(u);
  }

  pause() {
    if (this.synth && this.state.playing && !this.state.paused) {
      this.state.paused = true;
      // Android Chrome ignores pause(); cancel and re-speak the current line on resume
      if (IS_ANDROID) this.synth.cancel();
      else this.synth.pause();
      this.notify();
    }
  }

  resume() {
    if (this.synth && this.state.playing && this.state.paused) {
      this.state.paused = false;
      if (IS_ANDROID) {
        this.notify();
        this.speakCurrent();
        return;
      }
      this.synth.resume();
      // Some engines (Chrome on Windows) never fire resume — kick the queue if nothing is speaking
      setTimeout(() => {
        if (this.synth && this.state.playing && !this.state.paused && !this.synth.speaking && !this.synth.pending) this.speakCurrent();
      }, 300);
      this.notify();
    }
  }

  stop(error: string | null = null) {
    if (this.startTimeout) {
      clearTimeout(this.startTimeout);
      this.startTimeout = null;
    }
    this.currentUtterance = null;
    if (this.synth) {
      if (this.synth.speaking || this.synth.pending) {
        this.synth.cancel();
      }
    }
    const hadState = this.state.playing || this.state.paused || this.state.error !== error;
    this.state = {
      ...this.state,
      playing: false,
      paused: false,
      currentSceneId: null,
      currentBlockId: null,
      currentSpeaker: '',
      currentText: null,
      currentOriginalText: null,
      currentLang: null,
      error,
    };
    this.queue = [];
    this.index = 0;
    if (hadState) {
      this.notify();
    }
  }
}

export const scriptReader = new ScriptReader();
