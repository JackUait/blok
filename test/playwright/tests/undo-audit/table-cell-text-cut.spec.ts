import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

/**
 * Cutting or copying part of the text in a table cell is a text cut, not a
 * whole-cell cut. Blok's document clipboard listener handles it first; the
 * table's own listener must not then clear the whole cell.
 */

type Saved = Record<string, unknown>;

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const TABLE: Saved[] = [
  P('before', 'before'),
  {
    id: 'tbl',
    type: 'table',
    data: {
      withHeadings: false,
      withHeadingColumn: false,
      content: [
        [{ blocks: ['a', 'z'], id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
        [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
      ],
    },
    content: ['a', 'z', 'c01', 'c10', 'c11'],
  },
  P('a', 'hello world', 'tbl'),
  P('z', 'other', 'tbl'),
  P('c01', 'B1', 'tbl'),
  P('c10', 'A2', 'tbl'),
  P('c11', 'B2', 'tbl'),
  P('out', 'outside'),
];

/** Clicks into block `a`, then selects "world" with a set range (Shift+Arrow can grow into a cell selection). */
const selectWorld = async (page: Page): Promise<void> => {
  await page.locator('[data-blok-id="a"] [contenteditable="true"]').first().click();
  await page.evaluate(() => {
    const text = document.querySelector('[data-blok-id="a"] [contenteditable="true"]')?.firstChild;

    if (text === null || text === undefined) {
      throw new Error('no text in a');
    }
    window.getSelection()?.setBaseAndExtent(text, 6, text, 11);
  });
  await pause(page, 100);
};

/** Dispatches a clipboard event where the browser would, and returns its plain text payload. */
const clipboard = (page: Page, type: 'cut' | 'copy'): Promise<string> => page.evaluate((kind) => {
  const transfer = new DataTransfer();

  (document.activeElement ?? document.body).dispatchEvent(
    new ClipboardEvent(kind, { bubbles: true, cancelable: true, clipboardData: transfer })
  );

  return transfer.getData('text/plain');
}, type);

test.describe('text cut and copy inside a table cell', () => {
  test('cutting a word cuts only that word, and undo brings it back exactly', async ({ page }) => {
    await mountExact(page, TABLE as never);
    const plain: string[] = [];
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectWorld(page);
      plain.push(await clipboard(page, 'cut'));
    });
    const saved = JSON.stringify(after.saved);

    expect(saved).toContain('hello ');
    expect(saved).not.toContain('world');
    expect(saved).toContain('other');
    expect(plain[0]).toBe('world');
  });

  test('copying a word copies only that word', async ({ page }) => {
    await mountExact(page, TABLE as never);
    await selectWorld(page);

    expect(await clipboard(page, 'copy')).toBe('world');
  });
});
