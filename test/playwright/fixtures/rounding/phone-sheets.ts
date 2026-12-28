import type { Locator, Page } from '@playwright/test';

import { selectWord } from '../menu-geometry/helpers';
import { database, mount, settleMenu, view } from './database-menus';

/** Menus, panels and pickers that open as a sheet in a window as narrow as a phone. */
const sheet = (id: string, { source }: { source: string[] }, open: (page: Page) => Promise<void>): { id: string; group: string; source: string[]; open: (page: Page) => Promise<Locator> } => ({
  id: `phone-${id}`,
  group: 'Dialogs',
  source,
  open: async (page) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    const card = page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]').last().getByTestId('popover-container').first();

    await card.waitFor();
    await settleMenu(page);

    return card;
  },
});

const table = (page: Page): Promise<void> => mount(page, database([view({ visibleProperties: ['p-title', 'p-stage', 'p-due'] })]));
const cell = (page: Page, property: string): Locator => page.locator(`[data-blok-database-table-cell][data-property-id="${property}"]`).first();
const text = (page: Page): Promise<void> => mount(page, [{ id: 'line', type: 'paragraph', data: { text: 'Plant the beans' } }]);
const tool = async (page: Page, name: string): Promise<void> => {
  await text(page);
  await selectWord(page, 'Plant the beans', 0, 5);
  await page.locator(`[data-blok-popover-inline] [data-blok-item-name="${name}"]`).click();
};

/** The page of this test is a computer's. The bar comes only for a finger (isPhoneTouch). */
const byFinger = (page: Page): Promise<void> => page.evaluate(() => {
  const ask = window.matchMedia.bind(window);

  window.matchMedia = (query) => ask(query.replace('(hover: none) and (pointer: coarse) and ', ''));
});

export const surfaces = [
  sheet('database-settings', { source: ['src/tools/database/database-panel.ts'] }, async (page) => {
    await table(page);
    await page.getByTestId('database-toolbar-settings').click();
  }),
  sheet('database-options', { source: ['src/tools/database/cells/select-editor.ts'] }, async (page) => {
    await table(page);
    await cell(page, 'p-stage').click();
  }),
  sheet('database-date', { source: ['src/tools/database/cells/date-editor.ts'] }, async (page) => {
    await table(page);
    await cell(page, 'p-due').click();
  }),
  sheet('database-column', { source: ['src/tools/database/database-menu-sheet.ts', 'src/tools/database/database-property-menu.ts'] }, async (page) => {
    await table(page);
    await page.locator('[data-blok-database-table-column-name]').nth(1).click();
  }),
  sheet('database-views', { source: ['src/components/utils/overflow-list.ts'] }, async (page) => {
    await table(page);
    await page.locator('[data-blok-database-tab-compact]').click();
  }),
  sheet('emoji', { source: ['src/tools/callout/emoji-picker/index.ts'] }, async (page) => {
    await mount(page, [{ id: 'note', type: 'callout', data: { emoji: '\u{1F4A1}' }, content: ['line'] }, { id: 'line', type: 'paragraph', parent: 'note', data: { text: 'A note' } }]);
    await page.getByTestId('callout-emoji-btn').click();
    await page.locator('[data-blok-emoji-picker] [data-emoji-native]').first().waitFor();
  }),
  sheet('code-languages', { source: ['src/tools/code/index.ts'] }, async (page) => {
    await mount(page, [{ id: 'code', type: 'code', data: { code: 'let a = 1', language: 'plain text' } }]);
    await page.getByTestId('code-language-btn').click();
  }),
  {
    id: 'phone-tool-bar',
    group: 'Menus',
    source: ['src/components/modules/toolbar/mobile-bar.ts', 'src/components/utils/stand-on-keyboard.ts'],
    open: async (page: Page): Promise<Locator> => {
      await page.setViewportSize({ width: 390, height: 844 });
      await text(page);
      await byFinger(page);
      await page.locator('[data-blok-id="line"] [contenteditable="true"]').click();
      const bar = page.locator('[data-blok-mobile-bar]');

      await bar.waitFor();

      return bar;
    },
  },
  {
    id: 'phone-selection-bar',
    group: 'Menus',
    source: ['src/components/utils/stand-on-keyboard.ts'],
    open: async (page: Page): Promise<Locator> => {
      await page.setViewportSize({ width: 390, height: 844 });
      await text(page);
      await byFinger(page);
      await selectWord(page, 'Plant the beans', 0, 5);
      const card = page.getByTestId('inline-toolbar').getByTestId('popover-container').first();

      await card.waitFor();

      return card;
    },
  },
  sheet('turn-into', { source: ['src/components/utils/popover/popover-inline.ts'] }, (page) => tool(page, 'convert-to')),
  sheet('link', { source: ['src/components/inline-tools/inline-tool-link.ts'] }, async (page) => {
    await tool(page, 'link');
    await page.getByTestId('inline-tool-input').fill('beans.test');
  }),
  sheet('colors', { source: ['src/components/shared/color-picker.ts'] }, (page) => tool(page, 'marker')),
];
