/**
 * Speed law for a gesture over a table: a pointer move costs the same over a
 * small and a large one. The box of a cell far from the screen costs a layout
 * of its own, so it counts layouts, not milliseconds. See .claude/rules/speed.md.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Blok, OutputBlockData } from '@/types';

import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { layoutsOf } from '../helpers/layout-count';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

// A trace takes a snapshot of the page around each action, and that lays out every cell.
test.use({ trace: 'off', video: 'off' });

/** About two per move. With every cell measured it is over 200 at 400 cells and over 1,400 at 1,600. */
const LAYOUTS = 45;
const MOVES = Array.from({ length: 8 }, (_, at) => at + 1);
const LINES_ABOVE = 8;

const documentWith = (side: number): OutputBlockData[] => {
  const rows = Array.from({ length: side }, (_, row) => Array.from({ length: side }, (_cell, column) => `r${row}c${column}`));
  const line = (id: string): OutputBlockData => ({ id, type: 'paragraph', data: { text: `Line ${id}` } });

  return [
    ...Array.from({ length: LINES_ABOVE }, (_, at) => line(`above${at}`)),
    { id: 'table', type: 'table', data: { withHeadings: false, content: rows.map((row) => row.map((id) => ({ blocks: [id] }))) }, content: rows.flat() },
    ...rows.flat().map((id) => ({ ...line(id), parent: 'table' })),
    line('below'),
  ];
};

const open = async (page: Page, side: number): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (blocks) => {
    // A variable keeps TypeScript from resolving the built file.
    const toolsUrl = '/dist/tools.mjs';
    const { Paragraph, Table } = await import(toolsUrl) as Record<string, unknown>;
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, tools: { paragraph: Paragraph, table: Table } as never, data: { blocks } });
    await window.blokInstance.isReady;
  }, documentWith(side));
};

const boxOf = async (page: Page, id: string): Promise<{ x: number; y: number }> => {
  const box = await page.locator(`[data-blok-id="${id}"]`).boundingBox();

  if (box === null) {
    throw new Error(`${id} has no box`);
  }

  return box;
};

const isSelected = (page: Page, id: string): Promise<boolean> =>
  page.locator(`[data-blok-id="${id}"]`).evaluate((holder) => holder.getAttribute('data-blok-selected') === 'true');

test.describe('gestures over a table', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  for (const side of [20, 40]) {
    test(`a selection box over a table of ${side} by ${side} measures no cell`, async ({ page }) => {
      await open(page, side);

      const from = await boxOf(page, 'above6');
      const x = Math.max(12, from.x - 60);

      const layouts = await layoutsOf(page, async () => {
        await page.mouse.move(x, from.y + 2);
        await page.mouse.down();
        for (const move of MOVES) {
          await page.mouse.move(x + move * 20, from.y + 2 + move * 30);
        }
        await expect.poll(() => isSelected(page, 'table')).toBe(true);
        await page.mouse.up();
      });

      expect(await isSelected(page, 'above7')).toBe(true);
      expect(await isSelected(page, 'above5')).toBe(false);
      expect(layouts).toBeLessThanOrEqual(LAYOUTS);
    });

    test(`a selection box from outside the editor to a table of ${side} by ${side} measures no cell`, async ({ page }) => {
      await open(page, side);
      await page.getByTestId('redactor').evaluate((editor) => {
        Object.assign(editor.style, { width: '600px', margin: '0 auto' });
      });

      const from = await boxOf(page, 'above6');

      const layouts = await layoutsOf(page, async () => {
        await page.mouse.move(20, from.y + 2);
        await page.mouse.down();
        for (const move of MOVES) {
          await page.mouse.move(20 + move * 10, from.y + 2 + move * 30);
        }
        expect(await isSelected(page, 'table')).toBe(false);
        await page.mouse.move(from.x + 40, from.y + 270);
        await expect.poll(() => isSelected(page, 'table')).toBe(true);
        await page.mouse.up();
      });

      expect(layouts).toBeLessThanOrEqual(LAYOUTS);
    });

    test(`dragging a table of ${side} by ${side} measures no cell`, async ({ page }) => {
      await open(page, side);
      await page.locator('[data-blok-id="r0c0"]').hover();

      const handle = page.getByTestId('settings-toggler');

      await expect(handle).toBeVisible();

      const box = await handle.boundingBox();

      if (box === null) {
        throw new Error('the handle has no box');
      }
      const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

      const layouts = await layoutsOf(page, async () => {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        for (const move of MOVES) {
          await page.mouse.move(from.x + move * 5, from.y - move * 12);
        }
        await expect(page.locator('[data-drop-indicator]')).toHaveCount(1);
      });

      await page.mouse.up();
      expect(layouts).toBeLessThanOrEqual(LAYOUTS);

      // The table really moved, with every cell in it.
      await expect.poll(async () => {
        const saved = await page.evaluate(() => window.blokInstance?.save());
        const at = saved?.blocks.findIndex(({ id }) => id === 'table') ?? -1;

        return at >= 0 && at < LINES_ABOVE ? saved?.blocks[at].content?.length : 'not moved';
      }).toBe(side * side);
    });
  }
});
