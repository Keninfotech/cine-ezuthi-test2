import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'fs';

const SHOTS = process.env.SHOTS_DIR ?? 'e2e/screenshots';
fs.mkdirSync(SHOTS, { recursive: true });

/** Fake Web Speech recognition: every start() "hears" one phrase. */
const FAKE_SPEECH = `
  window.__heard = []; window.__say = 0;
  class FakeRec {
    constructor(){ this.lang=''; }
    start(){ window.__heard.push(this.lang); setTimeout(()=>{
      if (window.__say > 0) {
        window.__say--;
        const res=[{0:{transcript: this.lang.startsWith('ml') ? 'ഞാൻ വന്നു' : 'I came home'}, isFinal:true}];
        this.onresult && this.onresult({resultIndex:0, results:res});
      }
      this.onend && this.onend();   // mobile engines end after each phrase; Dictation restarts
    }, 50); }
    stop(){ this.onend && this.onend(); }
    abort(){}
  }
  window.SpeechRecognition = FakeRec;
`;

async function newMalayalamScript(ctx: BrowserContext): Promise<Page> {
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as unknown as { errs: string[] }).errs = errors;
  await page.route('https://translate.googleapis.com/**', (r) =>
    r.fulfill({ json: [[['ഞാൻ വീട്ടിൽ വന്നു', 'I came home']]], headers: { 'access-control-allow-origin': '*' } })
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Start writing', exact: false }).or(page.getByRole('button', { name: 'Close' })).first().click();
  await page.getByRole('button', { name: '+ New script' }).click();
  await page.getByLabel('Title').fill('voice');
  await page.getByRole('button', { name: 'മലയാളം' }).click();
  await page.getByRole('button', { name: 'Create' }).click();
  const hide = page.getByRole('button', { name: 'Hide handwriting pad' });
  if (await hide.isVisible().catch(() => false)) await hide.click();
  return page;
}

for (const dev of [
  { name: 'desktop', opts: { viewport: { width: 1280, height: 800 } } },
  { name: 'android-phone', opts: { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36' } },
  { name: 'iphone', opts: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' } },
]) {
  test(`voice, translate and phonetic typing — ${dev.name}`, async ({ browser }) => {
    const ctx = await browser.newContext(dev.opts);
    await ctx.addInitScript(FAKE_SPEECH);
    const page = await newMalayalamScript(ctx);
    const field = page.locator('.page textarea').nth(1);

    // phonetic typing with the fixed rules
    await field.click();
    await page.keyboard.type('avide kadal ');
    await expect(field).toHaveValue('അവിടെ കടൽ ');

    // backspace right after conversion restores the English
    await page.keyboard.press('Backspace');
    await expect(field).toHaveValue('അവിടെ kadal');
    await page.keyboard.type(' ');

    // paste converts every word
    await field.evaluate((el: HTMLTextAreaElement) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', 'njaan vannu ');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await expect(field).toHaveValue(/ഞാൻ വന്നു $/);

    // soft-keyboard IME: composition must not be rewritten mid-word; converted after the space
    await field.evaluate((el: HTMLTextAreaElement) => {
      el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    });
    await page.keyboard.insertText('pidichu');
    await field.evaluate((el: HTMLTextAreaElement) => {
      el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'pidichu' }));
    });
    await page.keyboard.insertText(' ');
    await expect(field).toHaveValue(/പിടിച്ചു $/);

    // dictation button inserts recognised Malayalam at the caret
    await page.evaluate(() => ((window as unknown as { __say: number }).__say = 1));
    await page.getByRole('button', { name: /Dictate/ }).first().click();
    await expect(field).toHaveValue(/പിടിച്ചു ഞാൻ വന്നു$/);
    await page.getByRole('button', { name: /Stop/ }).first().click();
    expect(await page.evaluate(() => (window as unknown as { __heard: string[] }).__heard[0])).toBe('ml-IN');

    // Voice & Translate dialog: dictate in English, translate to Malayalam, insert
    await page.getByRole('button', { name: /Voice & Translate/ }).first().click();
    const dlg = page.locator('.vt-dialog');
    await expect(dlg).toBeVisible();
    await dlg.getByLabel('From language').selectOption('en');
    await dlg.getByLabel('To language').selectOption('ml');
    await dlg.locator('textarea').first().fill('');
    await page.evaluate(() => ((window as unknown as { __say: number }).__say = 1));
    await dlg.getByRole('button', { name: /Dictate/ }).click();
    await expect(dlg.locator('textarea').first()).toHaveValue('I came home');
    await dlg.getByRole('button', { name: /Stop/ }).first().click();
    await dlg.getByRole('button', { name: 'Translate', exact: true }).click();
    await expect(dlg.locator('textarea').nth(1)).toHaveValue('ഞാൻ വീട്ടിൽ വന്നു');
    await page.screenshot({ path: `${SHOTS}/voice-${dev.name}.png` });
    await dlg.getByRole('button', { name: 'Insert into script' }).click();
    await expect(field).toHaveValue(/ഞാൻ വീട്ടിൽ വന്നു$/);

    // no horizontal overflow on the page
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    expect((page as unknown as { errs: string[] }).errs).toEqual([]);
    await ctx.close();
  });
}
