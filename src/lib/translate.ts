import type { Block, Lang, Scene, Script } from './types';
import { LANG_LABEL } from './types';
import { adaptTextForSpeech } from './phonetic';

const translationCache = new Map<string, string>();

/**
 * Translates a piece of text from source language to target language.
 * Primary: Google Translate GTX endpoint (free, CORS-enabled, fast).
 * Secondary: Local server /translate proxy if available.
 * Offline Fallback: Phonetic script adaptation.
 */
export async function translateText(text: string, fromLang: Lang, toLang: Lang): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed || fromLang === toLang) {
    return text;
  }

  const cacheKey = `${fromLang}->${toLang}:${trimmed}`;
  if (translationCache.has(cacheKey)) {
    return translationCache.get(cacheKey)!;
  }

  // 1. Primary: Direct Google Translate GTX API
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${fromLang}&tl=${toLang}&dt=t&q=${encodeURIComponent(trimmed)}`;

    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);

    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const translated = data[0].map((chunk: unknown) => (Array.isArray(chunk) ? chunk[0] : '')).join('').trim();
        if (translated) {
          translationCache.set(cacheKey, translated);
          return translated;
        }
      }
    }
  } catch {
    // Primary failed or offline, try local fallback
  }

  // 2. Secondary: Local dev server translate proxy (if server.py running)
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    const serverUrl = `http://127.0.0.1:8000/translate?sl=${fromLang}&tl=${toLang}&q=${encodeURIComponent(trimmed)}`;

    const response = await fetch(serverUrl, { signal: controller.signal });
    clearTimeout(timeout);

    if (response.ok) {
      const data = await response.json();
      if (data && typeof data.translated === 'string' && data.translated.trim()) {
        const translated = data.translated.trim();
        translationCache.set(cacheKey, translated);
        return translated;
      }
    }
  } catch {
    // Server not available
  }

  // 3. Fallback: Phonetic script adaptation if network is offline
  return adaptTextForSpeech(text, toLang, fromLang);
}

/**
 * Translates an array of text strings with bounded concurrency.
 */
export async function translateTexts(
  texts: string[],
  fromLang: Lang,
  toLang: Lang,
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
