// spec: moving between table cells and selecting them never reaches onChange
import type { Page } from '@playwright/test';

import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
    reportedChanges?: string[];
  }
}

const cell = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-blok-id="${id}"]`).getByText('Line');

/** The block changes reported during `act`, after the change window has closed. */
const changesDuring = async (page: Page, act: () => Promise<void>): Promise<string[]> => {
  await page.evaluate(() => {
    window.reportedChanges = [];
  });
  await act();
  // Lets the batched onChange window deliver what the act produced.
  await page.evaluate(() => new Promise<void>((resolve) => {
    setTimeout(resolve, 500);
  }));

  return page.evaluate(() => window.reportedChanges ?? []);
};

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
  await page.evaluate(async () => {
    const rows = [0, 1, 2, 3].map((row) => [0, 1, 2].map((column) => `r${row}c${column}`));
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    window.reportedChanges = [];
    window.blokInstance = new window.Blok({
      holder,
      data: {
        blocks: [
          { id: 'table', type: 'table', data: { withHeadings: false, content: rows.map((row) => row.map((id) => ({ blocks: [id] }))) }, content: rows.flat() },
          ...rows.flat().map((id) => ({ id, type: 'paragraph', data: { text: 'Line' }, parent: 'table' })),
        ],
      },
      onChange: (_api: unknown, event: { type: string } | Array<{ type: string }>) => {
        window.reportedChanges?.push(...[event].flat().map(({ type }) => type));
      },
    });
    await window.blokInstance.isReady;
  });
  await cell(page, 'r1c1').click();
});

test.describe('Selecting table cells is not an edit', () => {
  test('Tab to the next cell reports no change', async ({ page }) => {
    expect(await changesDuring(page, () => page.keyboard.press('Tab'))).toEqual([]);
    await expect(page.locator('[data-blok-table-cell-selected]')).toHaveCount(1);
  });

  test('a click in another cell reports no change', async ({ page }) => {
    expect(await changesDuring(page, () => cell(page, 'r2c2').click())).toEqual([]);
  });

  test('dragging over cells, then Escape, reports no change', async ({ page }) => {
    const from = await cell(page, 'r0c0').boundingBox();
    const to = await cell(page, 'r2c1').boundingBox();

    if (from === null || to === null) {
      throw new Error('a cell is not on screen');
    }

    expect(await changesDuring(page, async () => {
      await page.mouse.move(from.x + 5, from.y + 5);
      await page.mouse.down();
      await page.mouse.move(to.x + 5, to.y + 5, { steps: 6 });
      await page.mouse.up();
    })).toEqual([]);
    await expect(page.locator('[data-blok-table-cell-selected]')).toHaveCount(6);
    expect(await changesDuring(page, () => page.keyboard.press('Escape'))).toEqual([]);
  });

  test('typing in a cell still reports a change', async ({ page }) => {
    expect(await changesDuring(page, () => page.keyboard.type('a'))).not.toEqual([]);
  });

  test('clearing the selected cells still reports a change', async ({ page }) => {
    const from = await cell(page, 'r0c0').boundingBox();
    const to = await cell(page, 'r1c1').boundingBox();

    if (from === null || to === null) {
      throw new Error('a cell is not on screen');
    }
    await page.mouse.move(from.x + 5, from.y + 5);
    await page.mouse.down();
    await page.mouse.move(to.x + 5, to.y + 5, { steps: 6 });
    await page.mouse.up();

    expect(await changesDuring(page, () => page.keyboard.press('Backspace'))).not.toEqual([]);
  });
});
