/**
 * Speech-to-text (dictation) for every language in WORLD_LANGS.
 *
 * Uses the Web Speech API (SpeechRecognition / webkitSpeechRecognition):
 *  - Chrome / Edge on Windows, macOS, Linux, ChromeOS and Android: all listed languages.
 *  - Safari on iOS 14.5+ / iPadOS / macOS: uses Siri dictation (needs Siri & Dictation
 *    enabled in Settings; language availability depends on the device).
 *  - Firefox: not supported — callers get `sttSupported() === false` and should hide the mic.
 *
 * Mobile engines stop after each phrase even with continuous=true, so we restart
 * automatically until the user presses stop.
 */

interface SRResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface SREvent {
  resultIndex: number;
  results: ArrayLike<SRResult>;
}
interface SR {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: SREvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SRCtor = new () => SR;

const getCtor = (): SRCtor | undefined => {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

export const sttSupported = () => !!getCtor();

export const isIOS = () =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

export interface DictationHandlers {
  /** text still being recognised (replace on each call) */
  onInterim?: (text: string) => void;
  /** a finished phrase — insert it */
  onFinal: (text: string) => void;
  onError?: (message: string) => void;
  onStateChange?: (listening: boolean) => void;
}

const MESSAGES: Record<string, string> = {
  'not-allowed': 'Microphone permission was denied. Allow microphone access for this site in your browser settings.',
  'service-not-allowed': 'Speech recognition is turned off. On iPhone/iPad enable Settings → General → Keyboard → Enable Dictation (and Siri).',
  'language-not-supported': 'This language is not available for dictation on this device/browser. Try Chrome or Edge, or another language.',
  network: 'Dictation needs an internet connection on this browser.',
  'audio-capture': 'No microphone was found.',
};

export class Dictation {
  private rec: SR | null = null;
  private wanted = false;
  private lang = 'en-IN';
  private h: DictationHandlers | null = null;
  private restarts = 0;

  get listening() {
    return this.wanted;
  }

  start(bcp47: string, handlers: DictationHandlers) {
    const Ctor = getCtor();
    if (!Ctor) {
      handlers.onError?.('Speech-to-text is not supported in this browser. Use Chrome, Edge or Safari.');
      return;
    }
    this.stop();
    this.lang = bcp47;
    this.h = handlers;
    this.wanted = true;
    this.restarts = 0;
    this.h.onStateChange?.(true);
    this.spawn(Ctor);
  }

  private spawn(Ctor: SRCtor) {
    const rec = new Ctor();
    rec.lang = this.lang;
    rec.interimResults = true;
    // iOS Safari misbehaves (duplicated results) with continuous=true
    rec.continuous = !isIOS();
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      this.restarts = 0;
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r[0]?.transcript ?? '';
        if (r.isFinal) {
          if (text.trim()) this.h?.onFinal(text.trim());
        } else interim += text;
      }
      this.h?.onInterim?.(interim);
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return; // harmless; onend restarts
      this.h?.onError?.(MESSAGES[e.error] ?? `Dictation error: ${e.error}`);
      this.wanted = false;
    };
    rec.onend = () => {
      this.h?.onInterim?.('');
      if (this.wanted && this.rec === rec && this.restarts++ < 50) {
        try {
          this.spawn(Ctor);
          return;
        } catch {}
      }
      if (this.rec === rec) {
        this.rec = null;
        this.wanted = false;
        this.h?.onStateChange?.(false);
      }
    };
    this.rec = rec;
    try {
      rec.start();
    } catch (err) {
      this.h?.onError?.(err instanceof Error ? err.message : String(err));
      this.wanted = false;
      this.rec = null;
      this.h?.onStateChange?.(false);
    }
  }

  stop() {
    this.wanted = false;
    const r = this.rec;
    this.rec = null;
    if (r) {
      try {
        r.stop();
      } catch {}
    }
    this.h?.onInterim?.('');
    this.h?.onStateChange?.(false);
  }
}

export const dictation = new Dictation();
