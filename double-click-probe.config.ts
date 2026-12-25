import { defineConfig } from '@playwright/test';

import base from './playwright.config';

export default defineConfig({
  ...base,
  retries: 0,
  reporter: [['list']],
  projects: (['chromium', 'firefox', 'webkit'] as const).map((browserName) => ({
    name: browserName,
    use: { browserName },
    testMatch: ['**/modules/double-click-probe.spec.ts'],
  })),
});
