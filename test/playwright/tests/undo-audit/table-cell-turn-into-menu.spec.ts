import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { mountExact, pause } from '../helpers/undo-exactness';

/**
 * The Turn into menu of a block inside a table cell lists no tool the cell
 * refuses (headings, tables, columns, tabs): picking one would change nothing.
 */

type Saved = Record<string, unknown>;

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const BLOCKS: Saved[] = [
  P('top', 'top level'),
  { id: 'tbl', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] }, content: ['a', 'b'] },
  P('a', 'in a cell', 'tbl'),
  P('b', 'B', 'tbl'),
];

const MENU_KEY = process.platform === 'darwin' ? 'Meta+/' : 'Control+/';
const TUNES = '[data-blok-testid="block-tunes-popover"]';

/** Opens the block menu of `id`, then its Turn into submenu, and returns the listed item names. */
const turnIntoItems = async (page: Page, id: string): Promise<string[]> => {
  await page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first().click();
  await page.keyboard.press(MENU_KEY);
  await page.locator(`${TUNES} [data-blok-item-name="convert-to"]`).first().click();
  await pause(page, 300);

  return page.locator(`${TUNES} [data-blok-item-name]`).evaluateAll(items =>
    items.map(item => item.getAttribute('data-blok-item-name') ?? ''));
};

test.describe('Turn into inside a table cell', () => {
  test('lists no heading for a block in a cell', async ({ page }) => {
    await mountExact(page, BLOCKS as never);
    const names = await turnIntoItems(page, 'a');

    expect(names.includes('bulleted-list')).toBe(true);
    expect(names.filter(name => /header/.test(name))).toEqual([]);
  });

  test('still lists headings for a block outside the table', async ({ page }) => {
    await mountExact(page, BLOCKS as never);
    const names = await turnIntoItems(page, 'top');

    expect(names.includes('header-2')).toBe(true);
  });
});
