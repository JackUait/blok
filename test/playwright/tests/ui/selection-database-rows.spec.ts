// spec: Up and Down walk into a database's rows (selection lab RULES C8, Q9)
import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

const blocks = (view: 'table' | 'list'): OutputBlockData[] => [
  { id: 'above', type: 'paragraph', data: { text: 'Above the database' } },
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [ { id: 'name', name: 'Name', type: 'title', position: 'a0' } ],
      views: [ { id: 'v', name: view === 'table' ? 'Table' : 'List', type: view, position: 'a0', sorts: [], filters: [], visibleProperties: [] } ],
      activeViewId: 'v',
    },
    content: [ 'r1', 'r2', 'r3' ],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { name: 'First row' } } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { position: 'a1', properties: { name: 'Second row' } } },
  { id: 'r3', type: 'database-row', parent: 'db', data: { position: 'a2', properties: { name: 'Third row' } } },
  { id: 'below', type: 'paragraph', data: { text: 'Below the database' } },
];

const mount = async (page: Page, view: 'table' | 'list'): Promise<void> => {
  await page.evaluate(async ({ holder, data }) => {
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);
    const blok = new window.Blok({ holder, data: { blocks: data } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks(view) });
  await expect(page.getByText('Third row')).toBeVisible();
};

const ROW = {
  table: '[data-blok-database-table-row]',
  list: '[data-blok-database-list-row]',
};

/** The rows the view shows picked, by id. */
const pickedRows = (page: Page, view: 'table' | 'list'): Promise<string[]> => page.evaluate((selector) =>
  Array.from(document.querySelectorAll(`${selector}[aria-selected="true"]`)).map((el) => el.getAttribute('data-row-id') ?? ''), ROW[view]);

const selectedBlocks = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map((el) => el.getAttribute('data-blok-id') ?? ''));

const select = async (page: Page, id: string): Promise<void> => {
  await page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first().click();
  await page.keyboard.press('Escape');
  await expect.poll(() => selectedBlocks(page)).toEqual([ id ]);
};

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await gotoTestPage(page);
});

for (const view of [ 'table', 'list' ] as const) {
  test.describe(`${view} view`, () => {
    test('Up from the block below picks the last row, then steps up through the rows', async ({ page }) => {
      await mount(page, view);
      await select(page, 'below');

      await page.keyboard.press('ArrowUp');
      await expect.poll(() => pickedRows(page, view)).toEqual([ 'r3' ]);
      expect(await selectedBlocks(page)).toEqual([]);
      await expect(page.getByText('1 selected')).toBeVisible();

      await page.keyboard.press('ArrowUp');
      await expect.poll(() => pickedRows(page, view)).toEqual([ 'r2' ]);
      await page.keyboard.press('ArrowUp');
      await expect.poll(() => pickedRows(page, view)).toEqual([ 'r1' ]);

      // Past the first row: the database itself.
      await page.keyboard.press('ArrowUp');
      await expect.poll(() => selectedBlocks(page)).toContain('db');
      expect(await pickedRows(page, view)).toEqual([]);
    });

    test('Down from the selected database picks the first row; past the last row selects the block after', async ({ page }) => {
      await mount(page, view);
      await select(page, 'above');

      await page.keyboard.press('ArrowDown');
      await expect.poll(() => selectedBlocks(page)).toContain('db');
      expect(await pickedRows(page, view)).toEqual([]);

      await page.keyboard.press('ArrowDown');
      await expect.poll(() => pickedRows(page, view)).toEqual([ 'r1' ]);
      expect(await selectedBlocks(page)).toEqual([]);

      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => pickedRows(page, view)).toEqual([ 'r3' ]);
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => selectedBlocks(page)).toEqual([ 'below' ]);
      expect(await pickedRows(page, view)).toEqual([]);
    });

    test('Escape ends the pick as the view does, and the next arrow leaves the rows alone', async ({ page }) => {
      await mount(page, view);
      await select(page, 'below');
      await page.keyboard.press('ArrowUp');
      await expect.poll(() => pickedRows(page, view)).toEqual([ 'r3' ]);

      await page.keyboard.press('Escape');
      await expect.poll(() => pickedRows(page, view)).toEqual([]);
      await page.keyboard.press('ArrowUp');
      expect(await pickedRows(page, view)).toEqual([]);
      expect(await selectedBlocks(page)).toEqual([]);
    });
  });
}

test('a cell selection in the table keeps its own arrows', async ({ page }) => {
  await mount(page, 'table');
  await page.getByText('First row').click();
  await page.keyboard.press('Escape');
  const anchor = (): Promise<string | null> => page.evaluate(() =>
    document.querySelector('[data-blok-database-table-cell-anchor]')?.closest('[data-blok-database-table-row]')?.getAttribute('data-row-id') ?? null);

  await expect.poll(anchor).toBe('r1');
  await page.keyboard.press('ArrowDown');
  await expect.poll(anchor).toBe('r2');
  expect(await pickedRows(page, 'table')).toEqual([]);
  expect(await selectedBlocks(page)).toEqual([]);
});

test('Backspace on an arrow-picked row trashes that row only', async ({ page }) => {
  await mount(page, 'table');
  await select(page, 'below');
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => pickedRows(page, 'table')).toEqual([ 'r3' ]);

  await page.keyboard.press('Backspace');
  await expect(page.getByText('Third row')).toHaveCount(0);
  await expect(page.getByText('Second row')).toBeVisible();
  await expect(page.getByText('Below the database')).toBeVisible();
  await expect(page.getByText('Tasks')).toBeVisible();
});

test('a row ticked by its checkbox stays after a click outside the editor and a Backspace', async ({ page }) => {
  await mount(page, 'table');
  await page.locator('[data-row-id="r1"] [data-blok-database-table-row-checkbox]').click();
  await expect.poll(() => pickedRows(page, 'table')).toEqual([ 'r1' ]);
  await page.mouse.click(5, 5);
  await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true);

  await page.keyboard.press('Backspace');
  await expect.poll(() => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map((block) => block.id))).toContain('r1');
  await expect(page.getByText('First row')).toBeVisible();
});

test('Backspace on an arrow-picked row leaves a ticked row in another table alone', async ({ page }) => {
  const table = (id: string, rows: string[]): OutputBlockData[] => [
    {
      id,
      type: 'database',
      data: {
        title: id,
        schema: [ { id: 'name', name: 'Name', type: 'title', position: 'a0' } ],
        views: [ { id: `${id}-v`, name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] } ],
        activeViewId: `${id}-v`,
      },
      content: rows,
    },
    ...rows.map((rowId, index): OutputBlockData => ({ id: rowId, type: 'database-row', parent: id, data: { position: `a${index}`, properties: { name: `Row ${rowId}` } } })),
  ];

  await page.evaluate(async ({ holder, data }) => {
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);
    const blok = new window.Blok({ holder, data: { blocks: data } });

    window.blokInstance = blok;
    await blok.isReady;
  }, {
    holder: HOLDER_ID,
    data: [
      { id: 'above', type: 'paragraph', data: { text: 'Above' } },
      ...table('A', [ 'a1', 'a2' ]),
      { id: 'mid', type: 'paragraph', data: { text: 'Middle' } },
      ...table('B', [ 'b1', 'b2' ]),
      { id: 'below', type: 'paragraph', data: { text: 'Below the tables' } },
    ],
  });
  await expect(page.getByText('Row b2')).toBeVisible();

  await page.locator('[data-row-id="a1"] [data-blok-database-table-row-checkbox]').click();
  await expect.poll(() => pickedRows(page, 'table')).toEqual([ 'a1' ]);
  await select(page, 'below');
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => pickedRows(page, 'table')).toContain('b2');

  await page.keyboard.press('Backspace');
  await expect(page.getByText('Row b2')).toHaveCount(0);
  await expect(page.getByText('Row a1')).toBeVisible();
});
