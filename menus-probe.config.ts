import { defineConfig } from '@playwright/test';

import base from './playwright.config';

const CHANGED = ['ui/insert-menu-groups', 'ui/color-picker-list', 'ui/convert-menu-polish'];
/** Every other spec that opens one of these menus. */
const TOUCHED = [
  'ui/menu-timing', 'ui/plus-button-slash', 'ui/toolbox-preview', 'ui/menu-polish', 'ui/menu-geometry-law', 'ui/menu-width-core',
  'ui/selection-menu-multi', 'inline-tools/color-picker-redesign', 'inline-tools/marker', 'inline-tools/notion-toolbar', 'undo-audit/w4-inline',
  'ui/menus-pictures', 'accessibility/semantic-contracts', 'accessibility/editor-chrome-axe', 'accessibility/pointer-focus-ring', 'tools/header-notion-parity',
];

/** Both arms run all of it: most of these specs never run in WebKit otherwise, so their old state there must be known. */
export default defineConfig({
  ...base,
  retries: 0,
  reporter: [['list']],
  use: { ...base.use, screenshot: 'on' },
  projects: (['chromium', 'webkit'] as const).map((browserName) => ({
    name: browserName,
    use: { browserName },
    testMatch: [...CHANGED, ...TOUCHED].map((name) => `**/${name}.spec.ts`),
  })),
});
