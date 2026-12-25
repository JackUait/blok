import { defineConfig } from '@playwright/test';

import base from './playwright.config';

export default defineConfig({
  ...base,
  retries: 0,
  reporter: [['list']],
  use: { ...base.use, screenshot: 'on' },
  projects: (['chromium', 'webkit'] as const).map((browserName) => ({
    name: browserName,
    use: { browserName },
    testMatch: ['**/ui/menu-timing.spec.ts', '**/ui/menu-timing-measure.spec.ts'],
  })),
});
