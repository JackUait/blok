/**
 * Speed law: a table has next to no `content-visibility: auto` boxes. The
 * browser checks every such box on each frame of a scroll and lays out the ones
 * that come or go, so one per cell makes a big table scroll slowly.
 */
import { expect, test } from '@playwright/test';
import type { Blok, OutputBlockData } from '@/types';

import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HANDFUL = 5;

const tableOf = (rows: number, columns: number): OutputBlockData[] => {
  const ids = Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_cell, column) => `r${row}c${column}`));

  return [
    { id: 'table', type: 'table', data: { withHeadings: false, content: ids.map((row) => row.map((id) => ({ blocks: [id] }))) }, content: ids.flat() },
    ...ids.flat().map((id) => ({ id, type: 'paragraph', data: { text: id }, parent: 'table' })),
  ];
};

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

for (const readOnly of [false, true]) {
  test(`a table of 200 by 10 has only a few boxes the browser checks on each frame${readOnly ? ', read-only' : ''}`, async ({ page }) => {
    await page.goto(TEST_PAGE_URL);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    await page.evaluate(async ({ blocks, isReadOnly }) => {
      const holder = document.createElement('div');

      document.body.appendChild(holder);
      window.blokInstance = new window.Blok({ holder, readOnly: isReadOnly, data: { blocks } });
      await window.blokInstance.isReady;
    }, { blocks: tableOf(200, 10), isReadOnly: readOnly });
    await expect(page.locator('[data-blok-table-cell]')).toHaveCount(2000);

    const boxes = await page.locator('[data-blok-id="table"]').evaluate((table) => [table, ...table.querySelectorAll('*')]
      .filter((element) => getComputedStyle(element).getPropertyValue('content-visibility') === 'auto').length);

    expect(boxes).toBeLessThanOrEqual(HANDFUL);
  });
}
