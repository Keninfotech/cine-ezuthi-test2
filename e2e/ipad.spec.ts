import { test, expect, type Page } from '@playwright/test';
import fs from 'fs';

const SHOTS = 'screenshots';
fs.mkdirSync(SHOTS, { recursive: true });

async function mockRecognizer(page: Page) {
  const calls: string[] = [];
  await page.exposeFunction('__recordHwCall', (lang: string) => calls.push(lang));
  await page.addInitScript(() => {
    (window as unknown as { HandwritingStroke?: unknown }).HandwritingStroke = class {
      pts: unknown[] = [];
      addPoint(p: unknown) { this.pts.push(p); }
    };
    Object.defineProperty(navigator, 'queryHandwritingRecognizer', {
      configurable: true,
      value: async () => ({}),
    });
    Object.defineProperty(navigator, 'createHandwritingRecognizer', {
      configurable: true,
      value: async (opts: { languages: string[] }) => {
        const lang = opts.languages[0] ?? 'ml';
        return {
          startDrawing: () => ({
            addStroke: () => {},
            getPrediction: async () => {
              await (window as unknown as { __recordHwCall: (l: string) => Promise<void> }).__recordHwCall(lang);
              const cands = lang === 'en' ? ['hello', 'hallo'] : ['മഴ', 'മഴു', 'മാഴ'];
              return cands.map((text) => ({ text }));
            },
            clear: () => {},
          }),
          finish: () => {},
        };
      },
    });
  });
  return calls;
}

async function enterSampleScript(page: Page) {
  const welcome = page.getByRole('dialog', { name: 'Welcome' });
  await welcome.waitFor({ state: 'visible', timeout: 3000 }).catch(() => null);
  if (await welcome.isVisible()) {
    for (let i = 0; i < 4; i++) {
      const next = page.getByRole('button', { name: 'Next' });
      if (await next.isVisible()) {
        await next.click();
        await page.waitForTimeout(100);
      }
    }
    const openSample = page.getByRole('button', { name: 'Open the sample' });
    if (await openSample.isVisible()) await openSample.click();
  } else {
    const sampleBtn = page.getByRole('button', { name: 'Open sample script' });
    if (await sampleBtn.isVisible()) await sampleBtn.click();
    else {
      const firstCard = page.locator('.script-card .open').first();
      if (await firstCard.isVisible()) await firstCard.click();
    }
  }
  await expect(page.locator('.editor')).toBeVisible({ timeout: 5000 });
}

/** Simulate drawing pen strokes on canvas */
async function drawStroke(page: Page, box: { x: number; y: number }, pts: [number, number][]) {
  await page.mouse.move(box.x + pts[0][0], box.y + pts[0][1]);
  await page.mouse.down();
  for (const [x, y] of pts.slice(1)) {
    await page.mouse.move(box.x + x, box.y + y, { steps: 3 });
  }
  await page.mouse.up();
}

test.describe('iPad WebKit Suite', () => {
  test('iPad 11" Landscape — full pencil writing and layout test', async ({ page }) => {
    await page.setViewportSize({ width: 1194, height: 834 });
    const calls = await mockRecognizer(page);

    await page.addInitScript(() => {
      // In Playwright WebKit, Service Workers bypass Playwright network mocks.
      // Disable SW registration during tests so fetch() is intercepted by route().
      if ('serviceWorker' in navigator) {
        Object.defineProperty(navigator, 'serviceWorker', {
          get: () => ({
            register: () => Promise.reject(new Error('SW disabled for test')),
            addEventListener: () => {},
            removeEventListener: () => {},
          }),
        });
      }
    });

    await page.goto('/');
    await enterSampleScript(page);

    // 1. Verify no horizontal overflow
    const hasOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth || document.body.scrollWidth > window.innerWidth;
    });
    expect(hasOverflow).toBe(false);

    // 2. In landscape, verify navigator is docked side-by-side
    const nav = page.locator('.nav');
    if (await nav.isVisible()) {
      const navPosition = await nav.evaluate((el) => window.getComputedStyle(el).position);
      expect(navPosition).toBe('static');
    }

    // 3. Touch target sizes verification
    const exportBtn = page.getByRole('button', { name: 'Export', exact: true });
    await expect(exportBtn).toBeVisible();
    const exportBox = (await exportBtn.boundingBox())!;
    expect(exportBox.height).toBeGreaterThanOrEqual(32);

    // 4. Test Handwriting pad with simulated pen strokes
    const penToggle = page.locator('.pen-toggle');
    if (!(await page.locator('.pad').isVisible())) {
      await penToggle.click();
    }
    await expect(page.locator('.pad')).toBeVisible();

    const lastField = page.locator('.page textarea').last();
    await lastField.click();

    const canvas = page.locator('.pad-canvas');
    const box = (await canvas.boundingBox())!;
    // Draw strokes
    await drawStroke(page, box, [[60, 90], [80, 60], [100, 100], [120, 60], [140, 95]]);
    await drawStroke(page, box, [[170, 60], [175, 110]]);

    // Verify candidate bar and text insertion (on-device W3C recognizer)
    await expect(lastField).toHaveValue(/മഴ/, { timeout: 5000 });
    await expect(page.locator('.cand')).toHaveCount(4);

    // One-tap replacement: pick 'മഴു'
    await page.locator('.cand', { hasText: 'മഴു' }).click();
    await expect(lastField).toHaveValue(/മഴു/);

    // Test scratch-out gesture
    const callsBefore = calls.length;
    await drawStroke(page, box, [[300, 80], [360, 80]]);
    await drawStroke(page, box, [
      [290, 80], [370, 82], [292, 84], [368, 80], [294, 83], [366, 81], [296, 80],
    ]);
    await page.waitForTimeout(1200);
    expect(calls.length).toBe(callsBefore);

    // 5. Drag-reorder or Touch Reorder on cards
    const cardsTab = page.getByRole('tab', { name: 'Cards' }).or(page.getByText('Switch to Cards Board'));
    if (await page.getByRole('tab', { name: 'Cards' }).isVisible()) {
      await page.getByRole('tab', { name: 'Cards' }).click();
      await expect(page.locator('.board')).toBeVisible();
      // Test touch reorder action button
      const rightBtns = page.locator('.card-reorder-actions button[title="Move card right"]');
      if (await rightBtns.first().isVisible()) {
        const firstHeading = await page.locator('.card h3').first().textContent();
        await rightBtns.first().click();
        const newFirstHeading = await page.locator('.card h3').first().textContent();
        expect(newFirstHeading).not.toBe(firstHeading);
      }
    }

    // 6. Test Offline Reload & Persistence
    await page.waitForTimeout(600);
    await page.reload();
    await expect(page.locator('.editor')).toBeVisible();
    await expect(page.locator('.scene')).toHaveCount(3);
  });

  test('iPad Portrait (820x1180) — slide-over drawers and More menu', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await mockRecognizer(page);

    await page.addInitScript(() => {
      // In Playwright WebKit, Service Workers bypass Playwright network mocks.
      // Disable SW registration during tests so fetch() is intercepted by route().
      if ('serviceWorker' in navigator) {
        Object.defineProperty(navigator, 'serviceWorker', {
          get: () => ({
            register: () => Promise.reject(new Error('SW disabled for test')),
            addEventListener: () => {},
            removeEventListener: () => {},
          }),
        });
      }
    });

    await page.goto('/');
    await enterSampleScript(page);

    // Verify More menu button is visible in portrait
    const moreBtn = page.locator('.more-btn');
    await expect(moreBtn).toBeVisible();
    await moreBtn.click();

    // Verify More menu options
    const moreMenu = page.locator('.topbar-more-menu');
    await expect(moreMenu).toBeVisible();
    await expect(moreMenu.getByText('Characters')).toBeVisible();
    await expect(moreMenu.getByText('Version History')).toBeVisible();

    // Close more menu
    await page.locator('.topbar-more-backdrop').click({ position: { x: 10, y: 10 } });
    await expect(moreMenu).not.toBeVisible();

    // Verify slide-over drawer toggle for Navigator
    const navBtn = page.getByRole('button', { name: 'Toggle scene list' });
    await navBtn.click();
    const nav = page.locator('.nav');
    await expect(nav).toBeVisible();
    const navPosition = await nav.evaluate((el) => window.getComputedStyle(el).position);
    expect(navPosition).toBe('fixed');

    // Click drawer overlay to dismiss
    const overlay = page.locator('.drawer-overlay.nav-overlay');
    if (await overlay.isVisible()) {
      await overlay.click({ position: { x: 400, y: 400 } });
      await expect(nav).not.toBeVisible();
    }
  });

  test('Split View & Slide Over (320px) — compact fit and touch friendliness', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 834 });
    await mockRecognizer(page);

    await page.addInitScript(() => {
      // In Playwright WebKit, Service Workers bypass Playwright network mocks.
      // Disable SW registration during tests so fetch() is intercepted by route().
      if ('serviceWorker' in navigator) {
        Object.defineProperty(navigator, 'serviceWorker', {
          get: () => ({
            register: () => Promise.reject(new Error('SW disabled for test')),
            addEventListener: () => {},
            removeEventListener: () => {},
          }),
        });
      }
    });

    await page.goto('/');
    await enterSampleScript(page);

    // Verify no horizontal document overflow at 320px
    const hasOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth || document.body.scrollWidth > window.innerWidth;
    });
    expect(hasOverflow).toBe(false);

    // Verify Export button remains accessible
    const exportBtn = page.getByRole('button', { name: 'Export', exact: true });
    await expect(exportBtn).toBeVisible();
  });
});
