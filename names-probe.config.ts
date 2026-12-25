import { defineConfig } from '@playwright/test';

import base from './playwright.config';

export default defineConfig({
  ...base,
  retries: 0,
  reporter: [['list']],
  use: { ...base.use, screenshot: 'on' },
  projects: (['chromium', 'firefox', 'webkit'] as const).map((browserName) => ({
    name: browserName,
    use: { browserName },
    testMatch: ['**/database/database-names-one-line.spec.ts'],
  })),
});
