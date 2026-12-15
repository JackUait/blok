import type { Locator, Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

/**
 * A table that renders inside a collapsed toggle measures every column as 0px.
 * That measurement must not become the width a new column gets later: a 0px
 * width is invalid, so redo (which normalizes) drops every column width.
 */

type Saved = Record<string, unknown>;

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const ids = [['c00', 'c01'], ['c10', 'c11']];
const BLOCKS: Saved[] = [
  { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['tbl'] },
  {
    id: 'tbl',
    type: 'table',
    parent: 'box',
    data: { withHeadings: false, withHeadingColumn: false, content: ids.map(row => row.map(id => ({ blocks: [id] }))) },
    content: ids.flat(),
  },
  ...ids.flat().map(id => P(id, id, 'tbl')),
  P('out', 'outside'),
];

const T = (page: Page): Locator => page.locator('[data-blok-id="tbl"]');
const cell = (page: Page, row: number, col: number): Locator =>
  T(page).locator('[data-blok-table-row]').nth(row).locator('[data-blok-table-cell]').nth(col);
const colCount = (page: Page): Promise<number> =>
  T(page).locator('[data-blok-table-row]').first().locator('[data-blok-table-cell]').count();
const tableData = (snap: { saved: unknown }): Record<string, unknown> =>
  ((snap.saved as Array<{ id: string; data: Record<string, unknown> }>).find(b => b.id === 'tbl')?.data ?? {});

test.describe('add column in a table inside a toggle', () => {
  test('the new column gets a real width that survives undo and redo', async ({ page }) => {
    await mountExact(page, BLOCKS as never);
    await cell(page, 0, 0).hover();
    await pause(page);

    const { after } = await expectExactUndoE2E(page, async () => {
      await cell(page, 1, 1).hover();
      const button = T(page).locator('[data-blok-table-add-col]');

      await expect(button).toBeVisible();
      const b = await button.boundingBox();

      if (b === null) {
        throw new Error('add-column button has no box');
      }
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.mouse.up();
      await expect.poll(() => colCount(page)).toBe(3);
    }, { via: 'api' });

    const widths = tableData(after).colWidths as number[] | undefined;

    expect(widths).toHaveLength(3);
    expect(widths?.every(w => w > 0)).toBe(true);
  });
});

test.describe('delete a table inside a toggle', () => {
  test('undo draws it back with the data it had, not a width measured now', async ({ page }) => {
    await mountExact(page, BLOCKS as never);
    await pause(page);

    await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        const blocks = window.blokInstance?.blocks;

        await blocks?.delete(blocks.getBlockIndex('tbl'));
      });
      await expect(T(page)).toHaveCount(0);
    });
  });
});

test.describe('a table loaded where it shows', () => {
  test('keeps the column width it measured, as a paste or a new table does', async ({ page }) => {
    await mountExact(page, [
      {
        id: 'tbl',
        type: 'table',
        data: { withHeadings: false, withHeadingColumn: false, content: ids.map(row => row.map(id => ({ blocks: [id] }))) },
        content: ids.flat(),
      },
      ...ids.flat().map(id => P(id, id, 'tbl')),
    ] as never);

    const saved = await page.evaluate(async () => (await window.blokInstance?.save())?.blocks.find(b => b.id === 'tbl')?.data);

    expect(saved?.initialColWidth).toBeGreaterThan(0);
  });
});
