import type { Lang, Scene } from './types';
import { LANG_LABEL } from './types';
import { cueName } from './screenplay';
import { adaptTextForSpeech } from './phonetic';

export interface TTSState {
  playing: boolean;
  paused: boolean;
  currentSceneId: string | null;
  currentBlockId: string | null;
  currentSpeaker: string;
  currentLang: Lang | null;
  error: string | null;
  availableLangs: Lang[];
}

export type TTSListener = (state: TTSState) => void;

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

const ALL_LANGS: Lang[] = ['ml', 'ta', 'te', 'kn', 'hi', 'or', 'en'];

/**
 * Filter voices matching a given language prefix.
 */
export function getAvailableVoices(voices: SpeechSynthesisVoice[], lang: Lang): SpeechSynthesisVoice[] {
  const prefix = lang.toLowerCase();
  const targetCode = TTS_LANG_CODES[lang]?.toLowerCase();
  return voices.filter((v) => {
    const code = v.lang.toLowerCase().replace('_', '-');
    if (targetCode && code === targetCode) return true;
    if (code === prefix || code.startsWith(prefix + '-')) return true;
    if (prefix === 'or' && (code === 'ory' || code.startsWith('ory-'))) return true;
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

  // Prefer exact targetCode (e.g. en-IN over en-US)
  const targetCode = TTS_LANG_CODES[lang]?.toLowerCase();
  if (targetCode) {
    const exact = matching.find((v) => v.lang.toLowerCase().replace('_', '-') === targetCode);
    if (exact) return exact;
  }
  return matching[0];
}

export function detectAvailableLangs(voices: SpeechSynthesisVoice[]): Lang[] {
  return ALL_LANGS.filter((l) => findMatchingVoice(voices, l) !== null);
}

class ScriptReader {
  private queue: { sceneId: string; blockId: string; speaker: string; text: string; lang: Lang }[] = [];
  private index = 0;
  private listeners = new Set<TTSListener>();
  private characterProfiles = new Map<string, VoiceProfile>();
  private synth: SpeechSynthesis | null = typeof window !== 'undefined' ? window.speechSynthesis : null;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private startTimeout: ReturnType<typeof setTimeout> | null = null;
  private state: TTSState = {
    playing: false,
    paused: false,
    currentSceneId: null,
    currentBlockId: null,
    currentSpeaker: '',
    currentLang: null,
    error: null,
    availableLangs: [],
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

  clearError() {
    if (this.state.error) {
      this.state.error = null;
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
    const langVoice = matching.length > 0 ? matching[0] : findMatchingVoice(voices, lang);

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
   * Written words are phonetically adapted so the target language voice can pronounce them accurately.
   */
  playScene(scene: Scene, targetLang: Lang, sourceLang?: Lang) {
    if (this.startTimeout) {
      clearTimeout(this.startTimeout);
      this.startTimeout = null;
    }
    this.currentUtterance = null;

    if (!this.synth) {
      this.stop('Text-to-speech is not supported in this browser.');
      return;
    }

    const voices = this.synth.getVoices();
    const voice = findMatchingVoice(voices, targetLang);
    if (!voice) {
      const langName = LANG_LABEL[targetLang] ?? targetLang;
      this.stop(`No ${langName} voice found on this device. You can choose another language (e.g. English or Hindi) or install a ${langName} voice in system settings.`);
      return;
    }

    // Build speech queue with text phonetically adapted for targetLang
    this.queue = [];
    if (scene.heading.trim()) {
      this.queue.push({
        sceneId: scene.id,
        blockId: 'h-' + scene.id,
        speaker: 'Action / Heading',
        text: adaptTextForSpeech(scene.heading, targetLang, sourceLang),
        lang: targetLang,
      });
    }

    let lastChar = '';
    for (const b of scene.blocks) {
      if (b.type === 'character') {
        lastChar = cueName(b.text);
      } else if (b.type === 'dialogue' && b.text.trim()) {
        this.queue.push({
          sceneId: scene.id,
          blockId: b.id,
          speaker: lastChar || 'Speaker',
          text: adaptTextForSpeech(b.text, targetLang, sourceLang),
          lang: targetLang,
        });
      } else if (b.type === 'action' && b.text.trim()) {
        this.queue.push({
          sceneId: scene.id,
          blockId: b.id,
          speaker: 'Action / Heading',
          text: adaptTextForSpeech(b.text, targetLang, sourceLang),
          lang: targetLang,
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
    this.state.currentLang = targetLang;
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
   * Reads an individual piece of text, dialogue, or selected words immediately in the chosen language.
   */
  speakText(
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

    const voices = this.synth.getVoices();
    const voice = findMatchingVoice(voices, targetLang);
    if (!voice) {
      const langName = LANG_LABEL[targetLang] ?? targetLang;
      this.stop(`No ${langName} voice found on this device. Choose another language or install a ${langName} voice in system settings.`);
      return;
    }

    const adapted = adaptTextForSpeech(text, targetLang, sourceLang);
    this.queue = [{
      sceneId,
      blockId,
      speaker,
      text: adapted,
      lang: targetLang,
    }];
    this.index = 0;

    const needsCancel = Boolean(this.synth.speaking || this.synth.pending);
    if (needsCancel) {
      this.synth.cancel();
    }

    this.state.playing = true;
    this.state.paused = false;
    this.state.currentLang = targetLang;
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
  playText(text: string, targetLang: Lang, sourceLang?: Lang, speaker = 'Narrator') {
    if (!text || !text.trim()) return;
    const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;

    if (this.startTimeout) {
      clearTimeout(this.startTimeout);
      this.startTimeout = null;
    }
    this.currentUtterance = null;

    if (!this.synth) {
      this.stop('Text-to-speech is not supported in this browser.');
      return;
    }

    const voices = this.synth.getVoices();
    const voice = findMatchingVoice(voices, targetLang);
    if (!voice) {
      const langName = LANG_LABEL[targetLang] ?? targetLang;
      this.stop(`No ${langName} voice found on this device. Choose another language or install a ${langName} voice in system settings.`);
      return;
    }

    this.queue = lines.map((line, idx) => ({
      sceneId: '',
      blockId: 'prose-' + idx,
      speaker,
      text: adaptTextForSpeech(line, targetLang, sourceLang),
      lang: targetLang,
    }));
    this.index = 0;

    const needsCancel = Boolean(this.synth.speaking || this.synth.pending);
    if (needsCancel) {
      this.synth.cancel();
    }

    this.state.playing = true;
    this.state.paused = false;
    this.state.currentLang = targetLang;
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

    const item = this.queue[this.index];
    this.state.currentSceneId = item.sceneId || null;
    this.state.currentBlockId = item.blockId || null;
    this.state.currentSpeaker = item.speaker;
    this.state.currentLang = item.lang;
    this.notify();

    const profile = this.getVoiceProfile(item.speaker, item.lang);
    const u = new SpeechSynthesisUtterance(item.text);
    if (profile.voice) {
      u.voice = profile.voice;
      u.lang = profile.voice.lang || TTS_LANG_CODES[item.lang] || 'en-IN';
    } else {
      u.lang = TTS_LANG_CODES[item.lang] ?? 'en-IN';
    }
    u.pitch = profile.pitch;
    u.rate = profile.rate;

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
      if (!this.state.playing || isCanceledOrErrored) return;
      this.index++;
      this.speakCurrent();
    };

    this.synth.speak(u);
  }

  pause() {
    if (this.synth && this.state.playing && !this.state.paused) {
      this.synth.pause();
      this.state.paused = true;
      this.notify();
    }
  }

  resume() {
    if (this.synth && this.state.playing && this.state.paused) {
      this.synth.resume();
      this.state.paused = false;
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
