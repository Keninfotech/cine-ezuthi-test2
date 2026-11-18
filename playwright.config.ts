import { defineConfig, devices } from '@playwright/test';
import fs from 'fs';

const localChromium = '/opt/pw-browsers/chromium';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    // iPad Pro 11" landscape
    viewport: { width: 1194, height: 834 },
    // UTF-8 locale so Malayalam/Tamil download filenames survive on bare Linux CI boxes
    launchOptions: { env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' }, ...(fs.existsSync(localChromium) ? { executablePath: localChromium } : {}) },
    permissions: ['clipboard-read'],
  },
  projects: [
    {
      name: 'chromium',
      testMatch: /(app|voice)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1194, height: 834 } },
    },
    {
      // Safari engine (iPhone / iPad / Mac) for voice, translate and soft-keyboard typing
      name: 'webkit-voice',
      testMatch: /voice\.spec\.ts/,
      use: { browserName: 'webkit' },
    },
    {
      name: 'webkit-ipad-pro-11',
      testMatch: /ipad\.spec\.ts/,
      use: {
        ...devices['iPad Pro 11 landscape'],
        browserName: 'webkit',
      },
    },
    {
      name: 'webkit-ipad-10th-portrait',
      testMatch: /ipad\.spec\.ts/,
      use: {
        ...devices['iPad (gen 11)'],
        viewport: { width: 820, height: 1180 },
        browserName: 'webkit',
      },
    },
  ],
  webServer: { command: 'npm run build && npx vite preview --port 4173 --strictPort', port: 4173, reuseExistingServer: true, timeout: 120_000 },
});
