import { test, expect, type Page } from '@playwright/test';
import fs from 'fs';

const AUDIT_DIR = 'screenshots/audit';
fs.mkdirSync(AUDIT_DIR, { recursive: true });

const VIEWPORTS = [
  { name: 'ipad-10th-portrait', width: 820, height: 1180 },
  { name: 'ipad-10th-landscape', width: 1180, height: 820 },
  { name: 'ipad-11-portrait', width: 834, height: 1194 },
  { name: 'ipad-11-landscape', width: 1194, height: 834 },
  { name: 'ipad-13-portrait', width: 1032, height: 1376 },
  { name: 'ipad-13-landscape', width: 1376, height: 1032 },
  { name: 'ipad-mini-portrait', width: 744, height: 1133 },
  { name: 'ipad-mini-landscape', width: 1133, height: 744 },
  { name: 'split-view-half', width: 597, height: 834 },
  { name: 'split-view-third', width: 375, height: 834 },
  { name: 'slide-over', width: 320, height: 834 },
];

async function mockRecognizer(page: Page) {
  await page.route(/inputtools\.google\.com/, async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}');
    const lang = body.requests?.[0]?.language;
    const cands = lang === 'en' ? ['hello', 'hallo'] : ['മഴ', 'മഴു', 'മാഴ'];
    await route.fulfill({ json: ['SUCCESS', [['id', cands, [], {}]]] });
  });
}

for (const vp of VIEWPORTS) {
  test(`audit screenshot: ${vp.name}`, async ({ playwright }) => {
    const browser = await playwright.webkit.launch();
    const context = await browser.newContext({
      baseURL: 'http://localhost:4173',
      viewport: { width: vp.width, height: vp.height },
      hasTouch: true,
      isMobile: true,
      userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    });
    const page = await context.newPage();
    await mockRecognizer(page);

    try {
      await page.goto('/');
      // Wait for app or welcome modal
      const welcome = page.getByRole('dialog', { name: 'Welcome' });
      try {
        await expect(welcome).toBeVisible({ timeout: 3000 });
        for (let i = 0; i < 3; i++) {
          await page.getByRole('button', { name: 'Next' }).click();
          await page.waitForTimeout(100);
        }
        await page.getByRole('button', { name: 'Open the sample' }).click();
      } catch {
        const sampleBtn = page.getByRole('button', { name: 'Open sample script' });
        if (await sampleBtn.isVisible()) {
          await sampleBtn.click();
        } else {
          const firstCard = page.locator('.script-card .open').first();
          if (await firstCard.isVisible()) await firstCard.click();
        }
      }
    } catch (e) {
      console.error(`[${vp.name}] Failed during flow:`, e);
      await context.close();
      await browser.close();
      throw e;
    }

    await page.waitForSelector('.editor', { timeout: 5000 });
    await page.waitForTimeout(300);

    // 02: Screenplay writing page
    await page.screenshot({ path: `${AUDIT_DIR}/${vp.name}-02-editor.png` });

    // Check horizontal overflow
    const hasHorizontalOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth || document.body.scrollWidth > window.innerWidth;
    });
    console.log(`[${vp.name}] Horizontal overflow: ${hasHorizontalOverflow}`);

    // Check if handwriting pad can be toggled
    const penToggle = page.locator('.pen-toggle');
    if (await penToggle.isVisible()) {
      await penToggle.click();
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${AUDIT_DIR}/${vp.name}-03-pad.png` });
    }

    // Switch to Cards board if button is visible
    const cardsTab = page.getByRole('tab', { name: 'Cards' });
    if (await cardsTab.isVisible()) {
      await cardsTab.click();
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${AUDIT_DIR}/${vp.name}-04-cards.png` });
    }

    await context.close();
    await browser.close();
  });
}
