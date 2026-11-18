/**
 * Read any text aloud in any language (BCP-47), independent of the script reader.
 * Handles the cross-platform quirks: async voice loading, Chrome's ~15 s cut-off
 * (sentence chunking), and iOS gesture unlocking (done in tts.ts on first tap).
 */
import { scriptReader, splitForSpeech } from './tts';

const synth = (): SpeechSynthesis | null => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null);

export const ttsSupported = () => !!synth();

/** Wait (max ~1.5 s) for voices — Chrome/Android load them asynchronously. */
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  const s = synth();
  if (!s) return Promise.resolve([]);
  const v = s.getVoices();
  if (v.length) return Promise.resolve(v);
  return new Promise((resolve) => {
    const done = () => resolve(s.getVoices());
    s.addEventListener?.('voiceschanged', done, { once: true });
    setTimeout(done, 1500);
  });
}

export function pickVoice(voices: SpeechSynthesisVoice[], bcp47: string): SpeechSynthesisVoice | null {
  const want = bcp47.toLowerCase().replace('_', '-');
  const base = want.split('-')[0];
  const norm = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace('_', '-');
  return (
    voices.find((v) => norm(v) === want && /google|natural|neural|enhanced|premium/i.test(v.name)) ??
    voices.find((v) => norm(v) === want) ??
    voices.find((v) => norm(v).split('-')[0] === base) ??
    null
  );
}

let token = 0;

/**
 * Speak `text` in `bcp47`. Resolves when finished or stopped.
 * Returns whether a matching voice was installed (if not, the browser may still
 * speak via a network voice — or fall back to its default voice).
 */
export async function speakPlain(text: string, bcp47: string, rate = 1): Promise<{ hadVoice: boolean }> {
  const s = synth();
  if (!s || !text.trim()) return { hadVoice: false };
  scriptReader.stop();
  s.cancel();
  const my = ++token;
  const voice = pickVoice(await loadVoices(), bcp47);
  const pieces = splitForSpeech(text);
  for (const piece of pieces) {
    if (my !== token) break;
    await new Promise<void>((resolve) => {
      const u = new SpeechSynthesisUtterance(piece);
      u.lang = voice?.lang ?? bcp47;
      if (voice) u.voice = voice;
      u.rate = rate;
      u.onend = () => resolve();
      u.onerror = () => resolve();
      // keep a reference so Chrome doesn't garbage-collect the utterance mid-speech
      (speakPlain as unknown as { _u?: SpeechSynthesisUtterance })._u = u;
      s.speak(u);
    });
  }
  return { hadVoice: !!voice };
}

export function stopPlain() {
  token++;
  synth()?.cancel();
}
