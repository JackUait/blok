// spec: a key that extends or moves a block selection restyles a bounded number of elements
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
const PARAGRAPHS = 100;

const BLOCKS: OutputBlockData[] = Array.from({ length: PARAGRAPHS }, (_, index) => ({
  id: `p${index}`,
  type: 'paragraph',
  data: { text: `Paragraph <b>${index}</b> with some <i>inline</i> text` },
}));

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
  await expect(page.locator('[data-blok-element]')).toHaveCount(BLOCKS.length);

  return page.evaluate(() => document.querySelectorAll('*').length);
};

const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

const selectedIds = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map((el) => el.getAttribute('data-blok-id') ?? ''));

/** Escape from a caret in p50: p50 is selected. */
const selectMiddle = async (page: Page): Promise<void> => {
  await page.locator('[data-blok-id="p50"] [contenteditable="true"]').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Escape');
  await settle(page);
  expect(await selectedIds(page)).toEqual([ 'p50' ]);
  // Let the selection's own paint and the toolbar settle before counting.
  await page.evaluate(() => new Promise<void>(resolve => {
    setTimeout(resolve, 400);
  }));
};

/** The ids around p50 in saved order. */
const around = (page: Page): Promise<string> => page.evaluate(async () => {
  const saved = await window.blokInstance?.save();
  const ids = (saved?.blocks ?? []).map((block) => block.id ?? '');
  const at = ids.indexOf('p50');

  return ids.slice(at - 1, at + 2).join(' ');
});

/*
 * Measured on 100 paragraphs, in Chromium 159 and Chrome for Testing 157
 * alike: 52 (Shift+Down), 55 (Shift+Up), 13 (each move). The page has about
 * 540 elements, so a whole-editor restyle would read far above the budget.
 */
const KEYS: Array<{ key: string; selected: string[]; order: string; budget: number }> = [
  { key: 'Shift+ArrowDown', selected: [ 'p50', 'p51' ], order: 'p49 p50 p51', budget: 100 },
  { key: 'Shift+ArrowUp', selected: [ 'p49', 'p50' ], order: 'p49 p50 p51', budget: 100 },
  { key: 'ControlOrMeta+Shift+ArrowDown', selected: [ 'p50' ], order: 'p51 p50 p52', budget: 40 },
  { key: 'ControlOrMeta+Shift+ArrowUp', selected: [ 'p50' ], order: 'p48 p50 p49', budget: 40 },
];

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await gotoTestPage(page);
});

for (const { key, selected, order, budget } of KEYS) {
  test(`${key} on a selected block restyles only the blocks around it`, async ({ page }) => {
    const total = await mount(page);

    await selectMiddle(page);

    const styled = await countStyled(page, async () => {
      await page.keyboard.press(key);
      await settle(page);
    });

    expect(await selectedIds(page)).toEqual(selected);
    expect(await around(page)).toBe(order);
    expect(total).toBeGreaterThan(budget * 5);
    expect(styled).toBeLessThanOrEqual(budget);
  });
}

// Cmd+Shift+P opens Move to (selection lab RULES K41). With no page to move to it does nothing.
// Measured: 2 elements in Chromium 159.
test('Cmd+Shift+P on a selected block with no page to move to restyles almost nothing', async ({ page }) => {
  const total = await mount(page);

  await selectMiddle(page);

  const styled = await countStyled(page, async () => {
    await page.keyboard.press('ControlOrMeta+Shift+KeyP');
    await settle(page);
  });

  expect(await selectedIds(page)).toEqual([ 'p50' ]);
  expect(total).toBeGreaterThan(100);
  expect(styled).toBeLessThanOrEqual(10);
});

/*
 * The table's Escape ladder (selection lab RULES C6) on a 10x5 table between
 * 100 paragraphs, about 1,500 elements. Measured in Chromium 159: 5 (cell),
 * 40 (row), 928 (table). Selecting the table by an arrow costs 828 too: a
 * selected table restyles its cell blocks, whichever way it got selected.
 */
const LADDER_BUDGETS = { cell: 20, row: 80, tableOverArrow: 200 };

test('Escape in a table cell climbs cell, row, table and restyles only the table', async ({ page }) => {
  await page.evaluate(async ({ holder, blocks }) => {
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const content = Array.from({ length: 10 }, (_, row) => Array.from({ length: 5 }, (__, col) => `R${row}C${col}`));
    const classes = (window as unknown as Record<string, Record<string, unknown>>).Blok;
    const blok = new window.Blok({
      holder,
      tools: { table: { class: classes.Table } },
      data: { blocks: [ ...blocks.slice(0, 50), { id: 'tbl', type: 'table', data: { withHeadings: false, content } }, ...blocks.slice(50) ] },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blocks: BLOCKS });
  await expect(page.locator('[data-blok-table-cell]')).toHaveCount(50);

  const total = await page.evaluate(() => document.querySelectorAll('*').length);
  const pause = (): Promise<void> => page.evaluate(() => new Promise<void>(resolve => {
    setTimeout(resolve, 400);
  }));
  const escape = (): Promise<number> => countStyled(page, async () => {
    await page.keyboard.press('Escape');
    await settle(page);
  });

  // The reference: Escape from a caret in a paragraph selects it.
  await page.locator('[data-blok-id="p10"] [contenteditable="true"]').click();
  await page.keyboard.press('End');
  await pause();
  const paragraphStyled = await escape();

  expect(await selectedIds(page)).toEqual([ 'p10' ]);

  await page.keyboard.press('Escape');
  await page.locator('[data-blok-table-row]').nth(5).locator('[data-blok-table-cell]').nth(2).locator('[contenteditable="true"]').first().click();
  await page.keyboard.press('End');
  await pause();

  const cellStyled = await escape();

  await expect(page.locator('[data-blok-table-cell-selected]')).toHaveCount(1);
  await pause();
  const rowStyled = await escape();

  await expect(page.locator('[data-blok-table-cell-selected]')).toHaveCount(5);
  await pause();
  const tableStyled = await escape();

  expect(await selectedIds(page)).toEqual([ 'tbl' ]);

  // The reference for the last rung: the same table selected by an arrow, not by the ladder.
  await page.keyboard.press('Escape');
  await pause();
  const arrowStyled = await countStyled(page, async () => {
    await page.keyboard.press('ArrowDown');
    await settle(page);
  });

  expect(await selectedIds(page)).toEqual([ 'tbl' ]);
  expect(paragraphStyled).toBeLessThanOrEqual(LADDER_BUDGETS.cell);
  expect(total).toBeGreaterThan(LADDER_BUDGETS.row * 10);
  expect(cellStyled).toBeLessThanOrEqual(LADDER_BUDGETS.cell);
  expect(rowStyled).toBeLessThanOrEqual(LADDER_BUDGETS.row);
  expect(tableStyled).toBeLessThanOrEqual(arrowStyled + LADDER_BUDGETS.tableOverArrow);
});

/** A press 2px inside p50's top edge: its box, off the text line (RULES E2). */
const boxPoint = (page: Page): Promise<{ x: number; y: number }> => page.evaluate(() => {
  const holder = document.querySelector('[data-blok-id="p50"]');
  const rect = holder?.getBoundingClientRect();

  if (rect === undefined) {
    throw new Error('no p50');
  }

  return { x: rect.left + 40, y: rect.top + 2 };
});

// Measured on 100 paragraphs (about 1,100 elements): 11 in Chromium 159 and in Chrome for Testing 157.
test('a click on a block box selects it and restyles only that block', async ({ page }) => {
  const total = await mount(page);

  await page.locator('[data-blok-id="p50"]').scrollIntoViewIfNeeded();
  const point = await boxPoint(page);

  await page.mouse.move(point.x, point.y);
  await page.evaluate(() => new Promise<void>(resolve => {
    setTimeout(resolve, 400);
  }));

  const styled = await countStyled(page, async () => {
    await page.mouse.down();
    await page.mouse.up();
    await settle(page);
  });

  expect(await selectedIds(page)).toEqual([ 'p50' ]);
  expect(total).toBeGreaterThan(500);
  expect(styled).toBeLessThanOrEqual(25);
});
