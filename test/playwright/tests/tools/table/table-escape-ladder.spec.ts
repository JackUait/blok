// spec: the simple table's Escape ladder, as Notion (selection lab RULES C6, C7)
import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const SELECTED_CELL = '[data-blok-table-cell-selected]';

const BLOCKS: OutputBlockData[] = [
  { id: 'above', type: 'paragraph', data: { text: 'Above' } },
  {
    id: 'tbl',
    type: 'table',
    data: { withHeadings: false, content: [ [ 'A', 'B', 'C' ], [ 'D', 'E', 'F' ], [ 'G', 'H', '' ] ] },
  },
  { id: 'below', type: 'paragraph', data: { text: 'Below' } },
];

const mount = async (page: Page, blocks: OutputBlockData[] = BLOCKS, cells = 9): Promise<void> => {
  await page.evaluate(async ({ holder, blocks }) => {
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const classes = (window as unknown as Record<string, Record<string, unknown>>).Blok;
    const blok = new window.Blok({ holder, tools: { table: { class: classes.Table } }, data: { blocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blocks });
  await expect(page.locator('[data-blok-table-cell]')).toHaveCount(cells);
};

const cell = (page: Page, row: number, col: number): ReturnType<Page['locator']> =>
  page.locator('[data-blok-tool="table"] [data-blok-table-row]').nth(row).locator('[data-blok-table-cell]').nth(col);

/** Texts of the selected cells, row by row. */
const selectedCells = (page: Page): Promise<string[]> => page.locator(SELECTED_CELL).evaluateAll(cells =>
  cells.map(el => (el as HTMLElement).innerText.trim()));

const selectedBlocks = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map(el => el.getAttribute('data-blok-id') ?? ''));

/** The text of the cell holding the caret, or null when no cell has it. */
const caretCell = (page: Page): Promise<string | null> => page.evaluate(() => {
  const active = document.activeElement;
  const td = active instanceof HTMLElement ? active.closest<HTMLElement>('[data-blok-table-cell]') : null;

  return td === null ? null : td.innerText.trim();
});

const caretInCell = async (page: Page, row: number, col: number): Promise<void> => {
  await cell(page, row, col).locator('[contenteditable="true"]').first().click();
  await page.keyboard.press('End');
};

/** Escape from a caret in the cell: the cell alone is selected, with no caret. */
const selectCell = async (page: Page, row: number, col: number): Promise<void> => {
  await caretInCell(page, row, col);
  await page.keyboard.press('Escape');
};

const tableTexts = (page: Page): Promise<string[]> => page.locator('[data-blok-tool="table"] [data-blok-table-row]').evaluateAll(rows =>
  rows.map(row => Array.from(row.querySelectorAll('[data-blok-table-cell]')).map(el => (el as HTMLElement).innerText.trim()).join('|')));

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
  await mount(page);
});

test('Escape climbs cell, row, table, then clears', async ({ page }) => {
  await selectCell(page, 1, 1);

  await expect.poll(() => selectedCells(page)).toEqual([ 'E' ]);
  expect(await caretCell(page)).toBeNull();
  expect(await selectedBlocks(page)).toEqual([]);

  await page.keyboard.press('Escape');
  await expect.poll(() => selectedCells(page)).toEqual([ 'D', 'E', 'F' ]);
  expect(await selectedBlocks(page)).toEqual([]);

  await page.keyboard.press('Escape');
  await expect.poll(() => selectedBlocks(page)).toEqual([ 'tbl' ]);
  expect(await selectedCells(page)).toEqual([]);

  await page.keyboard.press('Escape');
  await expect.poll(() => selectedBlocks(page)).toEqual([]);
});

test('Escape that closes the "/" menu in a cell only closes the menu', async ({ page }) => {
  await caretInCell(page, 2, 2);
  await page.keyboard.type('/');
  const toolbox = page.locator('[data-blok-testid="toolbox-popover"][data-blok-popover-opened="true"]');

  await expect(toolbox).toHaveCount(1);

  await page.keyboard.press('Escape');

  await expect(toolbox).toHaveCount(0);
  expect(await caretCell(page)).toBe('/');
  expect(await selectedBlocks(page)).toEqual([]);
});

test('arrows and Tab move a selected cell and never leave the table', async ({ page }) => {
  await selectCell(page, 0, 0);
  await expect.poll(() => selectedCells(page)).toEqual([ 'A' ]);

  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowLeft');
  expect(await selectedCells(page)).toEqual([ 'A' ]);
  expect(await selectedBlocks(page)).toEqual([]);

  await page.keyboard.press('ArrowRight');
  expect(await selectedCells(page)).toEqual([ 'B' ]);
  await page.keyboard.press('ArrowDown');
  expect(await selectedCells(page)).toEqual([ 'E' ]);
  await page.keyboard.press('Tab');
  expect(await selectedCells(page)).toEqual([ 'F' ]);
  await page.keyboard.press('Tab');
  expect(await selectedCells(page)).toEqual([ 'G' ]);
  await page.keyboard.press('Shift+ArrowRight');
  expect(await selectedCells(page)).toEqual([ 'G', 'H' ]);
  expect(await caretCell(page)).toBeNull();
});

test('a selected cell: Backspace empties it, Enter and typing put the caret at its end', async ({ page }) => {
  await selectCell(page, 1, 1);
  await page.keyboard.press('Backspace');

  await expect.poll(() => tableTexts(page)).toEqual([ 'A|B|C', 'D||F', 'G|H|' ]);
  expect(await selectedCells(page)).toEqual([ '' ]);

  await selectCell(page, 0, 0);
  await page.keyboard.type('x');
  await expect.poll(() => tableTexts(page)).toEqual([ 'Ax|B|C', 'D||F', 'G|H|' ]);
  expect(await caretCell(page)).toBe('Ax');

  await selectCell(page, 0, 1);
  await page.keyboard.press('Enter');
  expect(await caretCell(page)).toBe('B');
  await page.keyboard.type('y');
  await expect.poll(() => tableTexts(page)).toEqual([ 'Ax|By|C', 'D||F', 'G|H|' ]);
});

test('a selected row: arrows move it, Enter does nothing, Backspace deletes it in one undo step', async ({ page }) => {
  await selectCell(page, 2, 0);
  await page.keyboard.press('Escape');
  await expect.poll(() => selectedCells(page)).toEqual([ 'G', 'H', '' ]);

  await page.keyboard.press('ArrowUp');
  expect(await selectedCells(page)).toEqual([ 'D', 'E', 'F' ]);
  await page.keyboard.press('Enter');
  expect(await selectedCells(page)).toEqual([ 'D', 'E', 'F' ]);
  expect(await caretCell(page)).toBeNull();

  await page.keyboard.press('Backspace');
  await expect.poll(() => tableTexts(page)).toEqual([ 'A|B|C', 'G|H|' ]);
  await expect.poll(() => selectedCells(page)).toEqual([ 'A', 'B', 'C' ]);

  await page.evaluate(() => document.body.focus());
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => tableTexts(page)).toEqual([ 'A|B|C', 'D|E|F', 'G|H|' ]);
});

test('a selected table: Enter puts the caret in a cell, Cmd+Shift+Up moves it', async ({ page }) => {
  await selectCell(page, 1, 1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect.poll(() => selectedBlocks(page)).toEqual([ 'tbl' ]);

  await page.keyboard.press('ControlOrMeta+Shift+ArrowUp');
  await expect.poll(async () => (await page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map(b => b.id).filter(id => id === 'above' || id === 'tbl' || id === 'below')))).toEqual([ 'tbl', 'above', 'below' ]);
  expect(await selectedBlocks(page)).toEqual([ 'tbl' ]);

  await page.keyboard.press('Enter');
  await expect.poll(() => caretCell(page)).toBe('A');
});

test('a click back into the selected cell ends the ladder: keys edit the text again', async ({ page }) => {
  await selectCell(page, 0, 0);
  await expect.poll(() => selectedCells(page)).toEqual([ 'A' ]);

  await cell(page, 0, 0).locator('[contenteditable="true"]').first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('x');

  await expect.poll(() => tableTexts(page)).toEqual([ 'xA|B|C', 'D|E|F', 'G|H|' ]);
  expect(await caretCell(page)).toBe('xA');
});

test('typing on a selected cell lands at the end of its last shown line, not in a closed toggle', async ({ page }) => {
  await mount(page, [
    {
      id: 'tbl',
      type: 'table',
      data: { withHeadings: false, content: [ [ { blocks: [ 't' ] }, { blocks: [ 'p' ] } ] ] },
      content: [ 't', 'p' ],
    },
    { id: 't', type: 'toggle', data: { text: 'Title', isOpen: false }, parent: 'tbl', content: [ 'tc' ] },
    { id: 'tc', type: 'paragraph', data: { text: 'Hidden' }, parent: 't' },
    { id: 'p', type: 'paragraph', data: { text: 'B' }, parent: 'tbl' },
  ], 2);
  await expect(page.getByText('Hidden')).toBeHidden();

  await cell(page, 0, 0).getByText('Title').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Escape');
  await expect.poll(() => selectedCells(page)).toEqual([ 'Title' ]);

  await page.keyboard.type('x');

  await expect(cell(page, 0, 0).getByText('Titlex')).toBeVisible();
  await expect(page.getByText('Hidden')).toBeHidden();
});
