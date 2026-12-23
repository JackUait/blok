// spec: an arrow into a database's rows restyles a bounded number of elements (RULES C8)
import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { countStyled } from '../helpers/style-trace';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const ROWS = 20;

const BLOCKS: OutputBlockData[] = [
  { id: 'above', type: 'paragraph', data: { text: 'Above the database' } },
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [
        { id: 'name', name: 'Name', type: 'title', position: 'a0' },
        { id: 'note', name: 'Note', type: 'text', position: 'a1' },
        { id: 'done', name: 'Done', type: 'checkbox', position: 'a2' },
      ],
      views: [ { id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [ 'name', 'note', 'done' ] } ],
      activeViewId: 'v',
    },
    content: Array.from({ length: ROWS }, (_, index) => `r${index}`),
  },
  ...Array.from({ length: ROWS }, (_, index): OutputBlockData => ({
    id: `r${index}`,
    type: 'database-row',
    parent: 'db',
    data: { position: `a${String(index).padStart(2, '0')}`, properties: { name: `Row ${index}`, note: `Note ${index}`, done: index % 2 === 0 } },
  })),
  { id: 'below', type: 'paragraph', data: { text: 'Below the database' } },
];

const mount = async (page: Page): Promise<number> => {
  await page.evaluate(async ({ holder, blocks }) => {
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);
    const blok = new window.Blok({ holder, data: { blocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blocks: BLOCKS });
  await expect(page.getByText(`Row ${ROWS - 1}`, { exact: true })).toBeVisible();

  return page.evaluate(() => document.querySelectorAll('*').length);
};

const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

const pickedRows = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-database-table-row][aria-selected="true"]')).map((el) => el.getAttribute('data-row-id') ?? ''));

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await gotoTestPage(page);
});

/*
 * Measured: 159 in Chromium 159 and Chrome for Testing 157 alike, with 20
 * rows or 40, so the count does not grow with the rows. The page has about
 * 1,700 elements, so a whole-editor restyle reads far above the budget.
 */
const BUDGET = 200;

test('Up from the block below into a table view restyles only the picked row and the bar', async ({ page }) => {
  const total = await mount(page);

  await page.locator('[data-blok-id="below"] [contenteditable="true"]').click();
  await page.keyboard.press('Escape');
  await settle(page);
  await page.evaluate(() => new Promise<void>(resolve => {
    setTimeout(resolve, 400);
  }));

  const styled = await countStyled(page, async () => {
    await page.keyboard.press('ArrowUp');
    await settle(page);
  });

  expect(await pickedRows(page)).toEqual([ `r${ROWS - 1}` ]);
  expect(total).toBeGreaterThan(BUDGET * 5);
  expect(styled).toBeLessThanOrEqual(BUDGET);
});
