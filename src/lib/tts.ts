import type { Lang, Scene } from './types';
import { LANG_LABEL } from './types';
import { cueName } from './screenplay';

export interface TTSState {
  playing: boolean;
  paused: boolean;
  currentSceneId: string | null;
  currentBlockId: string | null;
  currentSpeaker: string;
  error: string | null;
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

/**
 * Match voices strictly by language prefix (ml, ta, te, kn, hi, or, en).
 * Does not fall back to an unrelated Indian language voice.
 */
export function findMatchingVoice(voices: SpeechSynthesisVoice[], lang: Lang): SpeechSynthesisVoice | null {
  const prefix = lang.toLowerCase();
  return (
    voices.find((v) => {
      const code = v.lang.toLowerCase().replace('_', '-');
      if (code === prefix || code.startsWith(prefix + '-')) return true;
      if (prefix === 'or' && (code === 'ory' || code.startsWith('ory-'))) return true;
      return false;
    }) ?? null
  );
}

class ScriptReader {
  private queue: { sceneId: string; blockId: string; speaker: string; text: string }[] = [];
  private index = 0;
  private listeners = new Set<TTSListener>();
  private characterProfiles = new Map<string, VoiceProfile>();
  private state: TTSState = {
    playing: false,
    paused: false,
    currentSceneId: null,
    currentBlockId: null,
    currentSpeaker: '',
    error: null,
  };
  private synth: SpeechSynthesis | null = typeof window !== 'undefined' ? window.speechSynthesis : null;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private startTimeout: ReturnType<typeof setTimeout> | null = null;

  subscribe(listener: TTSListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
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

  private getVoiceProfile(speaker: string, lang: Lang): VoiceProfile {
    if (this.characterProfiles.has(speaker)) {
      return this.characterProfiles.get(speaker)!;
    }

    const voices = this.synth?.getVoices() ?? [];
    const langVoice = findMatchingVoice(voices, lang);

    // Deterministically assign pitch and rate based on speaker name hash
    let hash = 0;
    for (let i = 0; i < speaker.length; i++) {
      hash = (hash << 5) - hash + speaker.charCodeAt(i);
      hash |= 0;
    }
    const abs = Math.abs(hash);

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

    const profile: VoiceProfile = { pitch, rate, voice: langVoice };
    this.characterProfiles.set(speaker, profile);
    return profile;
  }

  playScene(scene: Scene, lang: Lang) {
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
    const voice = findMatchingVoice(voices, lang);
    if (!voice) {
      const langName = LANG_LABEL[lang] ?? lang;
      this.stop(`No ${langName} voice found in this browser. Install a ${langName} voice in your system settings.`);
      return;
    }

    console.log(`[TTS] Voice selected: "${voice.name}" (${voice.lang}) for language "${lang}"`);

    // Build speech queue
    this.queue = [];
    if (scene.heading.trim()) {
      this.queue.push({
        sceneId: scene.id,
        blockId: 'h-' + scene.id,
        speaker: 'Action / Heading',
        text: scene.heading,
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
          text: b.text,
        });
      } else if (b.type === 'action' && b.text.trim()) {
        this.queue.push({
          sceneId: scene.id,
          blockId: b.id,
          speaker: 'Action / Heading',
          text: b.text,
        });
        lastChar = '';
      }
    }

    if (!this.queue.length) {
      this.stop();
      return;
    }

    // Cancel existing speech if active. In Chromium, cancel() right before speak()
    // will cancel the new utterance unless there is a short delay.
    const needsCancel = Boolean(this.synth.speaking || this.synth.pending);
    if (needsCancel) {
      this.synth.cancel();
    }

    this.index = 0;
    this.state.playing = true;
    this.state.paused = false;
    this.state.error = null;
    this.notify();

    // Chrome needs a short delay after cancel() for the audio thread to reset
    const delay = needsCancel ? 60 : 10;
    this.startTimeout = setTimeout(() => {
      this.startTimeout = null;
      if (!this.state.playing) return;
      this.speakCurrent(lang);
    }, delay);
  }

  private speakCurrent(lang: Lang) {
    if (!this.synth || this.index >= this.queue.length) {
      this.stop();
      return;
    }

    const item = this.queue[this.index];
    this.state.currentSceneId = item.sceneId;
    this.state.currentBlockId = item.blockId;
    this.state.currentSpeaker = item.speaker;
    this.notify();

    const profile = this.getVoiceProfile(item.speaker, lang);
    const u = new SpeechSynthesisUtterance(item.text);
    if (profile.voice) {
      u.voice = profile.voice;
      // Match u.lang strictly to the chosen voice's lang, or fallback to standard BCP-47
      u.lang = profile.voice.lang || TTS_LANG_CODES[lang] || 'en-IN';
    } else {
      u.lang = TTS_LANG_CODES[lang] ?? 'en-IN';
    }
    u.pitch = profile.pitch;
    u.rate = profile.rate;

    console.log(`[TTS] Speaking item ${this.index + 1}/${this.queue.length}: speaker="${item.speaker}" voice="${u.voice?.name ?? 'default'}" lang="${u.lang}"`);

    // Retain utterance reference on instance so V8 GC does not garbage-collect it mid-speech
    this.currentUtterance = u;

    let isCanceledOrErrored = false;

    u.onstart = () => {
      console.log(`[TTS] onstart: speaker="${item.speaker}" voice="${u.voice?.name ?? 'default'}"`);
    };

    u.onerror = (e) => {
      isCanceledOrErrored = true;
      if (this.currentUtterance === u) {
        this.currentUtterance = null;
      }
      console.log(`[TTS] onerror: "${e.error}" speaker="${item.speaker}" voice="${u.voice?.name ?? 'default'}"`);
      if (e.error === 'canceled' || e.error === 'interrupted') {
        return;
      }
      const langName = LANG_LABEL[lang] ?? lang;
      this.stop(`Text-to-speech error (${e.error || 'playback failed'}) for ${langName}.`);
    };

    u.onend = () => {
      console.log(`[TTS] onend: speaker="${item.speaker}" voice="${u.voice?.name ?? 'default'}"`);
      if (this.currentUtterance === u) {
        this.currentUtterance = null;
      }
      // If utterance was canceled or errored, do not advance to the next block
      if (!this.state.playing || isCanceledOrErrored) return;
      this.index++;
      this.speakCurrent(lang);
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
      playing: false,
      paused: false,
      currentSceneId: null,
      currentBlockId: null,
      currentSpeaker: '',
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
