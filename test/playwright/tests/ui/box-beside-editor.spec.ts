/**
 * A selection box beside the editor reaches the blocks once it crosses the
 * widest of them, and the scrolled-out columns of a table count. The editor
 * reads that width from a few elements; here every block is measured.
 */
import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

type Cell = { blocks: string[]; colspan?: number; rowspan?: number; mergedInto?: [number, number] };

const COLUMNS = 8;
/** How far the scrolled columns reach past the editor. */
const PAST = 200;
/** Wider than what lies between a cell and the block in it. */
const NEAR = 14;
/** On the page, far to the right of every block. */
const START_X = 1240;

const line = (id: string, parent?: string): OutputBlockData => ({ id, type: 'paragraph', data: { text: id }, ...(parent === undefined ? {} : { parent }) });

/** A line, a table of 150px columns, a line, and enough lines to scroll the page. */
const documentWith = (rows: number, change: (cells: Cell[][]) => OutputBlockData[] = () => [], first = line('above')): OutputBlockData[] => {
  const cells: Cell[][] = Array.from({ length: rows }, (_, row) => Array.from({ length: COLUMNS }, (_cell, column) => ({ blocks: [`r${row}c${column}`] })));
  const extra = change(cells);
  const inCells = cells.flat().flatMap(({ blocks }) => blocks);

  return [
    first,
    {
      id: 'table', type: 'table', content: inCells,
      data: { withHeadings: false, colWidths: Array.from({ length: COLUMNS }, () => 150), content: cells },
    },
    ...inCells.filter((id) => !extra.some((block) => block.id === id)).map((id) => line(id, 'table')),
    ...extra,
    line('below'),
    ...Array.from({ length: 60 }, (_, at) => line(`more${at}`)),
  ];
};

const open = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async (input) => {
    const holder = document.createElement('div');

    holder.style.width = '600px';
    holder.style.margin = '0 auto';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks: input } });
    await window.blokInstance.isReady;
  }, blocks);
};

/** Scrolls the table so its columns reach `past` pixels beyond the editor. */
const scrollTable = (page: Page, past: number): Promise<void> => page.evaluate((reach) => {
  const scroller = document.querySelector('[data-blok-table-scroll]');
  const cells = document.querySelectorAll('[data-blok-table-scroll] [data-blok-table-cell]');
  const right = Math.max(...Array.from(cells, (cell) => cell.getBoundingClientRect().right));
  const editor = document.querySelector('[data-blok-testid="redactor"]');

  scroller?.scrollBy({ left: right - (editor?.getBoundingClientRect().right ?? 0) - reach });
}, past);

/** The right end of the widest block, with every block measured. */
const rightEnd = (page: Page): Promise<number> => page.evaluate(() => Math.max(
  ...Array.from(document.querySelectorAll('[data-blok-testid="block-wrapper"], [data-blok-testid="redactor"]'), (element) => element.getBoundingClientRect().right)
));

const middleOf = (page: Page, id: string): Promise<number> => page.locator(`[data-blok-id="${id}"]`).evaluate((holder) => {
  const { top, height } = holder.getBoundingClientRect();

  return top + height / 2;
});

const selected = (page: Page): Promise<(string | null)[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-selected="true"]'), (holder) => holder.getAttribute('data-blok-id')));

const frames = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 60)));
}));

/** In the editor, over every block. */
const INSIDE_X = 640;

/** Presses beside `from` and draws to the height of `to`, still past every block. */
const startBeside = async (page: Page, from: string, to: string): Promise<number> => {
  // Not `scrollIntoView`: it also scrolls the table back to its first column.
  await page.locator(`[data-blok-id="${to}"]`).evaluate((holder) => window.scrollBy(0, holder.getBoundingClientRect().top - window.innerHeight / 2));
  await frames(page);
  // A pointer outside the window sends no moves.
  expect(await rightEnd(page) + NEAR).toBeLessThan(START_X);
  const y = await middleOf(page, to);

  await page.mouse.move(START_X, await middleOf(page, from));
  await page.mouse.down();
  await page.mouse.move(await rightEnd(page) + NEAR, y, { steps: 3 });
  await frames(page);

  return y;
};

/**
 * Draws the box over the blocks and back to `x` in one move. A box that still
 * crosses a block gives up the ones it left; one beside them all changes nothing.
 */
const leaveTo = async (page: Page, x: number, y: number): Promise<(string | null)[]> => {
  await page.mouse.move(INSIDE_X, y);
  // Not a poll: the table may still be selected from before, and this move has to be heard.
  await frames(page);
  expect(await selected(page)).toContain('table');
  await page.mouse.move(x, y);
  await frames(page);

  return selected(page);
};

/** The box answers by the widest block, and not a little before or after it. */
const expectEndAt = async (page: Page, end: number, y: number): Promise<void> => {
  expect(await leaveTo(page, end + NEAR, y)).toContain('table');
  expect(await leaveTo(page, end - NEAR, y)).toEqual([]);
};

const nestedBlocks = (cells: Cell[][]): OutputBlockData[] => {
  const wide = Array.from({ length: 6 }, (_, at) => `inner${at}`);

  cells.at(-1)?.[COLUMNS - 1].blocks.splice(0, 1, 'toggle');

  return [
    { id: 'toggle', type: 'toggle', parent: 'table', data: { text: 'toggle', isOpen: true }, content: ['item', 'nested'] },
    { id: 'item', type: 'list', parent: 'toggle', data: { text: 'item', style: 'unordered' } },
    {
      id: 'nested', type: 'table', parent: 'toggle', content: wide,
      data: { withHeadings: false, colWidths: wide.map(() => 60), content: [wide.map((id) => ({ blocks: [id] }))] },
    },
    ...wide.map((id) => line(id, 'nested')),
  ];
};

const mergedFirstRow = (cells: Cell[][]): OutputBlockData[] => {
  const last = COLUMNS - 1;

  Object.assign(cells[0][0], { colspan: 2, rowspan: 2 });
  Object.assign(cells[0][last - 1], { colspan: 2, rowspan: 2 });
  [[0, 1], [1, 0], [1, 1]].forEach(([row, column]) => {
    Object.assign(cells[row][column], { blocks: [], mergedInto: [0, 0] });
  });
  [[0, last], [1, last - 1], [1, last]].forEach(([row, column]) => {
    Object.assign(cells[row][column], { blocks: [], mergedInto: [0, last - 1] });
  });

  return [];
};

test.describe('a selection box beside the editor', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.setViewportSize({ width: 1280, height: 720 });
  });

  const cases: { name: string; blocks: OutputBlockData[]; from: string; to: string }[] = [
    { name: 'at the height of the first row', blocks: documentWith(4), from: 'above', to: 'r0c0' },
    { name: 'at the height of row 100', blocks: documentWith(100), from: 'below', to: 'r99c0' },
    { name: 'with merged cells in the first row', blocks: documentWith(4, mergedFirstRow), from: 'below', to: 'r3c0' },
    { name: 'with blocks and a wide table inside a cell', blocks: documentWith(4, nestedBlocks), from: 'below', to: 'r3c0' },
  ];

  for (const { name, blocks, from, to } of cases) {
    test(`reaches the blocks where the widest one ends, ${name}`, async ({ page }) => {
      await open(page, blocks);
      await scrollTable(page, PAST);
      const y = await startBeside(page, from, to);

      expect(await selected(page)).toEqual([]);
      const end = await rightEnd(page);
      const editor = await page.getByTestId('redactor').evaluate((element) => element.getBoundingClientRect().right);

      expect(end - editor).toBeGreaterThan(PAST / 2);
      await expectEndAt(page, end, y);
      await page.mouse.up();
    });
  }

  test('keeps its place while the page scrolls by the wheel', async ({ page }) => {
    await open(page, documentWith(4));
    await scrollTable(page, PAST);
    const y = await startBeside(page, 'above', 'r0c0');

    await page.mouse.wheel(0, 60);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(30);
    await frames(page);
    expect(await selected(page)).toEqual([]);

    await expectEndAt(page, await rightEnd(page), y);
    await page.mouse.up();
  });

  test('reaches the columns that a sideways scroll of the table brings closer', async ({ page }) => {
    await open(page, documentWith(4));
    await scrollTable(page, PAST);
    const y = await startBeside(page, 'above', 'r0c0');
    const x = await rightEnd(page) + NEAR;

    expect(await leaveTo(page, x, y)).toContain('table');
    await scrollTable(page, PAST + 3 * NEAR);
    await frames(page);
    expect(await leaveTo(page, x, y)).toEqual([]);
    await expectEndAt(page, await rightEnd(page), y);
    await page.mouse.up();
  });

  test('keeps its place while the page scrolls by itself', async ({ page }) => {
    await open(page, documentWith(4));
    await scrollTable(page, PAST);
    await startBeside(page, 'above', 'r0c0');
    const x = await rightEnd(page);

    await page.mouse.move(x + NEAR, 716, { steps: 3 });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
    expect(await selected(page)).toEqual([]);

    await expectEndAt(page, x, 600);
    await page.mouse.up();
  });

  test('reaches a column that becomes wider while the page keeps its height', async ({ page }) => {
    await open(page, documentWith(4));
    await scrollTable(page, PAST);
    const y = await startBeside(page, 'above', 'r0c0');
    const x = await rightEnd(page) + NEAR;

    expect(await leaveTo(page, x, y)).toContain('table');
    // What a peer's column resize ends in: the same cells under other widths.
    await page.evaluate(() => {
      const [table] = document.querySelectorAll('[data-blok-table-scroll] table');
      const column = table?.querySelector('col');

      if (table instanceof HTMLElement && column instanceof HTMLElement) {
        table.style.width = `${table.getBoundingClientRect().width + 60}px`;
        column.style.width = `${column.getBoundingClientRect().width + 60}px`;
      }
    });
    await frames(page);
    expect(await rightEnd(page)).toBeGreaterThan(x + NEAR);

    expect(await leaveTo(page, x, y)).toEqual([]);
    await expectEndAt(page, await rightEnd(page), y);
    await page.mouse.up();
  });

  test('takes the blocks at its height after a picture loads above them', async ({ page }) => {
    await open(page, documentWith(4));
    await scrollTable(page, PAST);
    await startBeside(page, 'below', 'r3c0');
    const before = await middleOf(page, 'r3c0');

    // A picture gets its height when its bytes arrive.
    await page.locator('[data-blok-id="above"]').evaluate(async (holder) => {
      const picture = document.createElement('img');

      picture.src = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"/>')}`;
      holder.appendChild(picture);
      await picture.decode();
    });
    await frames(page);
    expect(await middleOf(page, 'r3c0')).toBeGreaterThan(before + 60);
    expect(await selected(page)).toEqual([]);

    await page.mouse.move(INSIDE_X, await middleOf(page, 'r3c0'));
    await expect.poll(() => selected(page)).toContain('table');
    expect(await selected(page)).not.toContain('above');
    await page.mouse.up();
  });
});
