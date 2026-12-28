/**
 * Speed law: making a column wider reads the cells once, at the release. The
 * widths are in no save before that, but a host still hears of every move.
 * Counts reads, not milliseconds. See .claude/rules/speed.md.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Blok, OutputBlockData } from '@/types';

import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';

declare global {
  interface Window {
    blokInstance?: Blok;
    /** Cells asked for their blocks, as a save of the table does. */
    cellReads?: number;
    reported?: string[];
  }
}

type Change = CustomEvent<{ target: { id: string } }>;

const SIDE = 20;
const MOVES = Array.from({ length: 10 }, (_, at) => at + 1);

const open = async (page: Page): Promise<void> => {
  const rows = Array.from({ length: SIDE }, (_, row) => Array.from({ length: SIDE }, (_cell, column) => `r${row}c${column}`));
  const blocks: OutputBlockData[] = [
    { id: 'table', type: 'table', data: { withHeadings: false, content: rows.map((row) => row.map((id) => ({ blocks: [id] }))), colWidths: rows.map(() => 120) }, content: rows.flat() },
    ...rows.flat().map((id) => ({ id, type: 'paragraph', data: { text: id }, parent: 'table' })),
  ];

  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (data) => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    window.reported = [];
    window.blokInstance = new window.Blok({
      holder,
      data: { blocks: data },
      onChange: (_api: unknown, event: Change | Change[]) => {
        [event].flat().forEach(({ type, detail }) => window.reported?.push(`${type} ${detail.target.id}`));
      },
    });
    await window.blokInstance.isReady;

    const find = Element.prototype.querySelector;

    window.cellReads = 0;
    Element.prototype.querySelector = function (this: Element, selector: string): Element | null {
      if (selector === '[data-blok-table-cell-blocks]') {
        window.cellReads = (window.cellReads ?? 0) + 1;
      }

      return find.call(this, selector);
    };
  }, blocks);
};

const widths = (page: Page): Promise<number[]> => page.evaluate(async () => {
  const saved = await window.blokInstance?.save();
  const data = saved?.blocks.find(({ id }) => id === 'table')?.data as { colWidths: number[] } | undefined;

  return data?.colWidths ?? [];
});

/** Reads and host events since the last call. */
const taken = (page: Page): Promise<{ reads: number; changes: string[] }> => page.evaluate(() => {
  const result = { reads: window.cellReads ?? 0, changes: window.reported ?? [] };

  window.cellReads = 0;
  window.reported = [];

  return result;
});

const pressEdge = async (page: Page): Promise<{ x: number; y: number }> => {
  const cell = await page.locator('[data-blok-table-cell-row="1"][data-blok-table-cell-col="1"]').boundingBox();

  if (cell === null) {
    throw new Error('the cell has no box');
  }
  const at = { x: cell.x + cell.width - 1, y: cell.y + 8 };

  await page.mouse.move(at.x, at.y);
  await page.mouse.down();

  return at;
};

test.describe('making a column of a big table wider', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await open(page);
  });

  test('reads the cells at the release only, and is one undo step', async ({ page }) => {
    const at = await pressEdge(page);

    // The first move leaves the press behind.
    await page.mouse.move(at.x + 2, at.y);
    await expect.poll(async () => (await taken(page)).reads).toBe(0);

    for (const move of MOVES) {
      await page.mouse.move(at.x + 2 + move * 5, at.y);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    }
    // A host still hears of the moves, but only later: it gets changes in groups.
    const heard: string[] = [];
    const reads: number[] = [];

    await expect.poll(async () => {
      const { reads: count, changes } = await taken(page);

      reads.push(count);
      heard.push(...changes);

      return heard.length;
    }).toBeGreaterThan(0);
    expect(new Set(heard)).toEqual(new Set(['block-changed table']));
    expect(reads.reduce((sum, count) => sum + count, 0)).toBe(0);

    await page.mouse.up();
    const wider = Array.from({ length: SIDE }, (_, column) => (column === 1 ? 172 : 120));

    await expect.poll(() => widths(page)).toEqual(wider);

    // The document has it too, not only a fresh save.
    await page.locator('[data-blok-id="r0c0"] [contenteditable="true"]').click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => widths(page)).toEqual(wider.map(() => 120));
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(() => widths(page)).toEqual(wider);
  });

  test('Escape in the middle leaves nothing to save and nothing to undo', async ({ page }) => {
    const at = await pressEdge(page);

    await page.mouse.move(at.x + 50, at.y);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect.poll(() => widths(page)).toEqual(Array.from({ length: SIDE }, () => 120));

    // A later resize is saved again.
    const again = await pressEdge(page);

    await page.mouse.move(again.x + 30, again.y);
    await page.mouse.up();
    await expect.poll(async () => (await widths(page))[1]).toBe(150);
  });

  test('a cell the host changes in the middle is saved', async ({ page }) => {
    const at = await pressEdge(page);

    await page.mouse.move(at.x + 20, at.y);
    await page.evaluate(() => window.blokInstance?.blocks.update('r3c3', { text: 'New words' }));
    await page.mouse.move(at.x + 40, at.y);
    await page.mouse.up();

    await expect.poll(() => page.evaluate(async () => {
      const saved = await window.blokInstance?.save();

      return JSON.stringify(saved?.blocks.find(({ id }) => id === 'r3c3')?.data);
    })).toContain('New words');
    expect((await widths(page))[1]).toBe(160);
  });
});
