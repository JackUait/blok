import { defineConfig } from '@playwright/test';

import base from './playwright.config';

const SPECS = [
  'modules/selection-format',
  'inline-tools/link', 'inline-tools/link-edge-cases', 'inline-tools/link-list',
  'inline-tools/bold', 'inline-tools/italic', 'ui/keyboard-shortcuts', 'inline-tools/marker', 'undo-audit/w4-inline', 'ui/selection-read-only-law',
];

/** Both arms run all of it, so what already fails in a browser is known. */
export default defineConfig({
  ...base,
  retries: 0,
  reporter: [['list']],
  projects: (['chromium', 'firefox', 'webkit'] as const).map((browserName) => ({
    name: browserName,
    use: { browserName },
    testMatch: SPECS.map((name) => `**/${name}.spec.ts`),
  })),
});
