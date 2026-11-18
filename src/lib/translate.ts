import type { Block, Lang, Scene, Script } from './types';
import { LANG_LABEL } from './types';
import { adaptTextForSpeech } from './phonetic';

const translationCache = new Map<string, string>();

const TRANSLIT_LANGS = ['ml', 'ta', 'te', 'kn', 'hi', 'or', 'en'];

/** Google codes: "en-GB"/"en-US" → "en"; everything else unchanged. */
const gcode = (c: string) => (c.startsWith('en') ? 'en' : c);

/**
 * Optional proxy (server.py /translate). Only used when configured, so the app never
 * fires a plain-http request from an https page (blocked as mixed content on iOS/Android).
 */
function proxyBase(): string {
  const env = (import.meta.env?.VITE_XLIT_URL as string | undefined)?.trim();
  if (env) return env.replace(/\/+$/, '');
  if (typeof location !== 'undefined' && location.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    return 'http://127.0.0.1:8000';
  }
  return '';
}

/** Split long text into ≤ max-char pieces on sentence / line boundaries (GET URL limits). */
function chunks(text: string, max = 1200): string[] {
  if (text.length <= max) return [text];
  const out: string[] = [];
  let cur = '';
  for (const piece of text.split(/(?<=[.!?।॥\n])/)) {
    if ((cur + piece).length > max && cur) {
      out.push(cur);
      cur = '';
    }
    cur += piece;
    while (cur.length > max) {
      out.push(cur.slice(0, max));
      cur = cur.slice(max);
    }
  }
  if (cur) out.push(cur);
  return out;
}

async function fetchJson(url: string, ms: number): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ms);
  try {
    const r = await fetch(url, { signal: controller.signal });
    return r.ok ? await r.json() : null;
  } finally {
    clearTimeout(timeout);
  }
}

async function onlineTranslate(text: string, sl: string, tl: string): Promise<string | null> {
  // 1. Google Translate GTX endpoint (CORS-enabled)
  try {
    const data = await fetchJson(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&q=${encodeURIComponent(text)}`,
      8000
    );
    if (Array.isArray(data) && Array.isArray(data[0])) {
      const out = (data[0] as unknown[]).map((c) => (Array.isArray(c) ? c[0] ?? '' : '')).join('');
      if (out.trim()) return out;
    }
  } catch {}
  // 2. Optional local / self-hosted proxy
  const base = proxyBase();
  if (base) {
    try {
      const data = (await fetchJson(`${base}/translate?sl=${sl}&tl=${tl}&q=${encodeURIComponent(text)}`, 5000)) as {
        translated?: string;
      } | null;
      if (data && typeof data.translated === 'string' && data.translated.trim()) return data.translated;
    } catch {}
  }
  return null;
}

export interface TranslationResult {
  text: string;
  /** false when we were offline and fell back to script conversion only */
  translated: boolean;
}

/**
 * Translate text between any two languages (app languages or WORLD_LANGS codes).
 * Use fromLang "auto" to detect. Offline it falls back to phonetic script
 * conversion between Indic scripts and reports `translated: false`.
 */
export async function translateDetailed(text: string, fromLang: string, toLang: string): Promise<TranslationResult> {
  const trimmed = text.trim();
  if (!trimmed || gcode(fromLang) === gcode(toLang)) return { text, translated: true };

  const sl = fromLang === 'auto' ? 'auto' : gcode(fromLang);
  const tl = gcode(toLang);
  const cacheKey = `${sl}->${tl}:${trimmed}`;
  const hit = translationCache.get(cacheKey);
  if (hit !== undefined) return { text: hit, translated: true };

  const parts = chunks(trimmed);
  const outs: string[] = [];
  for (const part of parts) {
    const o = await onlineTranslate(part, sl, tl);
    if (o === null) {
      // offline: script-only fallback between the app's own languages
      if (TRANSLIT_LANGS.includes(tl) && (sl === 'auto' || TRANSLIT_LANGS.includes(sl))) {
        return {
          text: adaptTextForSpeech(text, tl as Lang, sl === 'auto' ? undefined : (sl as Lang)),
          translated: false,
        };
      }
      return { text, translated: false };
    }
    outs.push(o);
  }
  const result = outs.join(parts.length > 1 ? ' ' : '').trim();
  translationCache.set(cacheKey, result);
  return { text: result, translated: true };
}

/** Translate text; returns the best available string (see translateDetailed). */
export async function translateText(text: string, fromLang: string, toLang: string): Promise<string> {
  return (await translateDetailed(text, fromLang, toLang)).text;
}

/**
 * Translates an array of text strings with bounded concurrency.
 */
export async function translateTexts(
  texts: string[],
  fromLang: string,
  toLang: string,
  concurrency = 4
): Promise<string[]> {
  const results = new Array<string>(texts.length);
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < texts.length) {
      const idx = nextIdx++;
      results[idx] = await translateText(texts[idx], fromLang, toLang);
    }
  }

  const pool = Array.from({ length: Math.min(concurrency, texts.length) }, () => worker());
  await Promise.all(pool);
  return results;
}

/**
 * Translates all dialogue, action, and heading texts of a Scene.
 */
export async function translateScene(scene: Scene, fromLang: Lang, toLang: Lang): Promise<Scene> {
  if (fromLang === toLang) return scene;

  // Collect all translatable texts
  const headingPromise = scene.heading ? translateText(scene.heading, fromLang, toLang) : Promise.resolve(scene.heading);
  const synopsisPromise = scene.synopsis ? translateText(scene.synopsis, fromLang, toLang) : Promise.resolve(scene.synopsis);

  const blockPromises = scene.blocks.map(async (block): Promise<Block> => {
    if (!block.text.trim()) return { ...block };
    const translatedText = await translateText(block.text, fromLang, toLang);
    return {
      ...block,
      text: translatedText,
    };
  });

  const [translatedHeading, translatedSynopsis, translatedBlocks] = await Promise.all([
    headingPromise,
    synopsisPromise,
    Promise.all(blockPromises),
  ]);

  return {
    ...scene,
    heading: translatedHeading,
    synopsis: translatedSynopsis,
    blocks: translatedBlocks,
  };
}

/**
 * Translates an entire Screenplay script into the target language.
 * Returns a new cloned Script with target language set.
 */
export async function translateScript(
  script: Script,
  toLang: Lang,
  onProgress?: (done: number, total: number) => void
): Promise<Script> {
  const fromLang = script.language;
  if (fromLang === toLang) return script;

  const total = script.scenes.length + (script.story ? 1 : 0) + (script.synopsis ? 1 : 0);
  let done = 0;

  // Translate title
  const translatedTitle = await translateText(script.title || 'Untitled', fromLang, toLang);

  // Translate scenes sequentially or in small batches to report progress
  const translatedScenes: Scene[] = [];
  for (let i = 0; i < script.scenes.length; i++) {
    const s = script.scenes[i];
    const trans = await translateScene(s, fromLang, toLang);
    translatedScenes.push(trans);
    done++;
    onProgress?.(done, total);
  }

  // Translate optional story / synopsis / idea / treatment data if present
  let translatedStory = script.story;
  if (script.story) {
    const transProse = script.story.prose ? await translateText(script.story.prose, fromLang, toLang) : '';
    const transMoments = script.story.keyMoments
      ? await Promise.all(
          script.story.keyMoments.map(async (km) => ({
            ...km,
            title: km.title ? await translateText(km.title, fromLang, toLang) : km.title,
            note: km.note ? await translateText(km.note, fromLang, toLang) : km.note,
          }))
        )
      : [];
    translatedStory = { prose: transProse, keyMoments: transMoments };
    done++;
    onProgress?.(done, total);
  }

  let translatedSynopsis = script.synopsis;
  if (script.synopsis) {
    const transProse = script.synopsis.prose ? await translateText(script.synopsis.prose, fromLang, toLang) : '';
    const transBeats = script.synopsis.beats
      ? await Promise.all(
          script.synopsis.beats.map(async (b) => ({
            ...b,
            name: b.name ? await translateText(b.name, fromLang, toLang) : b.name,
            summary: b.summary ? await translateText(b.summary, fromLang, toLang) : b.summary,
          }))
        )
      : [];
    translatedSynopsis = { ...script.synopsis, prose: transProse, beats: transBeats };
    done++;
    onProgress?.(done, total);
  }

  let translatedIdea = script.idea;
  if (script.idea) {
    const transSeed = script.idea.seed ? await translateText(script.idea.seed, fromLang, toLang) : '';
    const transGenre = script.idea.genre ? await translateText(script.idea.genre, fromLang, toLang) : script.idea.genre;
    const transLogline = script.idea.logline
      ? {
          protagonist: script.idea.logline.protagonist ? await translateText(script.idea.logline.protagonist, fromLang, toLang) : '',
          incitingIncident: script.idea.logline.incitingIncident ? await translateText(script.idea.logline.incitingIncident, fromLang, toLang) : '',
          goal: script.idea.logline.goal ? await translateText(script.idea.logline.goal, fromLang, toLang) : '',
          conflict: script.idea.logline.conflict ? await translateText(script.idea.logline.conflict, fromLang, toLang) : '',
        }
      : script.idea.logline;
    translatedIdea = { ...script.idea, seed: transSeed, genre: transGenre, logline: transLogline };
  }

  let translatedTreatment = script.treatment;
  if (script.treatment?.scenes && script.treatment.scenes.length > 0) {
    const transScenes = await Promise.all(
      script.treatment.scenes.map(async (ts) => ({
        ...ts,
        slug: ts.slug ? await translateText(ts.slug, fromLang, toLang) : ts.slug,
        description: ts.description ? await translateText(ts.description, fromLang, toLang) : ts.description,
        location: ts.location ? await translateText(ts.location, fromLang, toLang) : ts.location,
        time: ts.time ? await translateText(ts.time, fromLang, toLang) : ts.time,
        characters: await Promise.all(ts.characters.map((c) => translateText(c, fromLang, toLang))),
      }))
    );
    translatedTreatment = { scenes: transScenes };
  }

  let translatedCharacters = script.characters;
  if (script.characters && script.characters.length > 0) {
    translatedCharacters = await Promise.all(
      script.characters.map(async (c) => ({
        name: await translateText(c.name, fromLang, toLang),
        description: c.description ? await translateText(c.description, fromLang, toLang) : '',
      }))
    );
  }

  let translatedTitlePage = script.titlePage;
  if (script.titlePage) {
    translatedTitlePage = {
      ...script.titlePage,
      title: translatedTitle || script.titlePage.title,
      basedOn: script.titlePage.basedOn ? await translateText(script.titlePage.basedOn, fromLang, toLang) : '',
      writtenBy: script.titlePage.writtenBy ? await translateText(script.titlePage.writtenBy, fromLang, toLang) : '',
    };
  }

  const now = Date.now();
  const newId = 's-' + Math.random().toString(36).slice(2, 10);
  const targetLabel = LANG_LABEL[toLang] ?? toLang;

  return {
    ...script,
    id: newId,
    title: `${translatedTitle || script.title} (${targetLabel})`,
    language: toLang,
    scenes: translatedScenes,
    story: translatedStory,
    synopsis: translatedSynopsis,
    idea: translatedIdea,
    treatment: translatedTreatment,
    characters: translatedCharacters,
    titlePage: translatedTitlePage,
    createdAt: now,
    updatedAt: now,
  };
}
