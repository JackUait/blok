// spec: Enter in the middle of a cell block, then read-only, merge or row delete
// seed: test/playwright/tests/tools/table/table-readonly-toggle.spec.ts

import type { Page } from '@playwright/test';

import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

type SavedBlock = { id?: string; type: string; parent?: string; data: Record<string, unknown> };
type Saved = { blocks: SavedBlock[] };
type SavedCell = { blocks?: string[] };

const HOLDER_ID = 'blok';
const TABLE_ID = 'tbl';
const CELL_BLOCK_ID = 'cell-block';

const createTableWithCellBlock = async (page: Page, type: 'paragraph' | 'list'): Promise<void> => {
  await page.evaluate(async ({ holder, blockType, tableId, cellBlockId }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const tools = (window as unknown as { Blok: Record<string, unknown> }).Blok;
    const blok = new window.Blok({
      holder,
      tools: {
        table: { class: tools.Table },
        paragraph: { class: tools.Paragraph },
        list: { class: tools.List },
      },
      data: {
        blocks: [
          {
            id: tableId,
            type: 'table',
            data: { withHeadings: false, content: [[{ blocks: [cellBlockId] }, 'x'], ['y', 'z']] },
          },
          {
            id: cellBlockId,
            type: blockType,
            parent: tableId,
            data: blockType === 'list'
              ? { text: 'one<br>two<br>three', style: 'unordered' }
              : { text: 'one<br>two<br>three' },
          },
        ],
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blockType: type, tableId: TABLE_ID, cellBlockId: CELL_BLOCK_ID });
};

/** Put the caret right after the first line break of the focused block. */
const caretAfterFirstBreak = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    const editable = document.activeElement;
    const lineBreak = editable?.querySelector('br');
    const selection = window.getSelection();

    if (!lineBreak || !selection) {
      throw new Error('No line break in the focused block');
    }

    const range = document.createRange();

    range.setStartAfter(lineBreak);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  });
};

const save = async (page: Page): Promise<Saved> => page.evaluate(async () => {
  if (!window.blokInstance) {
    throw new Error('blokInstance is not initialized');
  }

  return await window.blokInstance.save();
});

const firstCellBlockIds = (saved: Saved): string[] => {
  const table = saved.blocks.find(block => block.type === 'table');
  const content = table?.data.content as SavedCell[][] | undefined;

  return content?.[0]?.[0]?.blocks ?? [];
};

const textOf = (saved: Saved, id: string): string => {
  const text = saved.blocks.find(block => block.id === id)?.data.text;

  if (typeof text === 'string') {
    return text;
  }

  return Array.isArray(text)
    ? text.map(segment => (segment as { text?: string }).text ?? '').join('')
    : '';
};

const cellAt = (page: Page, row: number, col: number): ReturnType<Page['locator']> =>
  page.locator(`[data-blok-table-cell-row="${row}"][data-blok-table-cell-col="${col}"]`);

/** Enter right after the first line break of the cell block: "one" stays, "two<br>three" moves to a new block. */
const splitCellBlock = async (page: Page): Promise<void> => {
  await page.locator(`[data-blok-id="${CELL_BLOCK_ID}"] [contenteditable="true"]`).click();
  await caretAfterFirstBreak(page);
  await page.keyboard.press('Enter');
  await expect(page.locator(`[data-blok-id="${CELL_BLOCK_ID}"]`)).not.toContainText('two');
};

const splitTailId = (saved: Saved): string | undefined =>
  saved.blocks.find(block => block.id !== CELL_BLOCK_ID && textOf(saved, block.id ?? '').startsWith('two'))?.id;

test.describe('a split in a table cell belongs to the cell model', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  for (const type of ['paragraph', 'list'] as const) {
    test(`Enter mid-${type} keeps both halves in the cell after read-only on and off`, async ({ page }) => {
      await createTableWithCellBlock(page, type);

      const cellBlock = page.locator(`[data-blok-id="${CELL_BLOCK_ID}"] [contenteditable="true"]`);

      await cellBlock.click();
      await caretAfterFirstBreak(page);
      await page.keyboard.press('Enter');
      await caretAfterFirstBreak(page);
      await page.keyboard.press('Enter');

      const before = await save(page);
      const splitIds = before.blocks
        .filter(block => block.type === type && ['two', 'three'].includes(textOf(before, block.id ?? '')))
        .map(block => block.id ?? '');

      expect(splitIds).toHaveLength(2);

      await page.evaluate(async () => {
        await window.blokInstance?.readOnly.toggle(true);
      });

      const firstCell = page.getByTestId(HOLDER_ID).getByRole('cell').first();

      await expect(firstCell).toContainText('one');
      await expect(firstCell).toContainText('two');
      await expect(firstCell).toContainText('three');

      await page.evaluate(async () => {
        await window.blokInstance?.readOnly.toggle(false);
      });

      const after = await save(page);
      const cellIds = firstCellBlockIds(after);

      for (const id of splitIds) {
        expect(after.blocks.find(block => block.id === id)?.parent, `${textOf(after, id)} keeps its table parent`).toBe(TABLE_ID);
        expect(cellIds, `${textOf(after, id)} stays in the cell`).toContain(id);
      }

      expect(cellIds.map(id => textOf(after, id)).join('|')).toBe('one|two|three');
    });
  }

  test('merging cells after a split keeps the split line in the merged cell', async ({ page }) => {
    await createTableWithCellBlock(page, 'paragraph');
    await splitCellBlock(page);

    const tailId = splitTailId(await save(page));
    const start = await cellAt(page, 0, 0).boundingBox();
    const end = await cellAt(page, 1, 1).boundingBox();

    if (start === null || end === null) {
      throw new Error('cells have no bounding box');
    }

    await page.mouse.move(start.x + start.width * 0.25, start.y + start.height * 0.75);
    await page.mouse.down();
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 10 });
    await page.mouse.up();
    await expect(page.locator('[data-blok-table-cell-selected]')).toHaveCount(4);

    const pill = page.locator('[data-blok-table-selection-pill]');

    await pill.hover();
    await pill.click();
    await page.getByText('Merge cells', { exact: true }).click();
    await expect(cellAt(page, 0, 0)).toHaveAttribute('colspan', '2');

    await expect(cellAt(page, 0, 0)).toContainText('two');

    const saved = await save(page);

    expect(saved.blocks.find(block => block.id === tailId)?.parent).toBe(TABLE_ID);
    expect(firstCellBlockIds(saved)).toContain(tailId);
  });

  test('deleting the row after a split deletes the split line too', async ({ page }) => {
    await createTableWithCellBlock(page, 'paragraph');
    await splitCellBlock(page);

    await cellAt(page, 0, 1).click();

    const grip = page.locator('[data-blok-table-grip-row="0"]');

    await expect(grip).toBeVisible();
    await grip.click();
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect(page.getByTestId(HOLDER_ID)).not.toContainText('one');

    const saved = await save(page);
    const texts = saved.blocks.map(block => textOf(saved, block.id ?? ''));

    expect(texts.filter(text => text.includes('two'))).toStrictEqual([]);
  });

  test('lines typed after the last flat cell block stay in that cell through Enter, splits and read-only', async ({ page }) => {
    // Legacy string cells mint their blocks at load, so the block cell (1,0)
    // is the table's last child in flat order.
    await page.evaluate(async ({ holder, tableId }) => {
      if (window.blokInstance) {
        await window.blokInstance.destroy?.();
        window.blokInstance = undefined;
      }

      document.getElementById(holder)?.remove();

      const container = document.createElement('div');

      container.id = holder;
      container.setAttribute('data-blok-testid', holder);
      document.body.appendChild(container);

      const tools = (window as unknown as { Blok: Record<string, unknown> }).Blok;
      const blok = new window.Blok({
        holder,
        tools: { table: { class: tools.Table }, paragraph: { class: tools.Paragraph } },
        data: {
          blocks: [
            { id: tableId, type: 'table', data: { withHeadings: false, content: [['Да', 'Нет'], [{ blocks: ['c10'] }, 'x']] } },
            { id: 'c10', type: 'paragraph', parent: tableId, data: { text: 'Объясни' } },
            { id: 'after', type: 'paragraph', data: { text: 'after' } },
          ],
        },
      });

      window.blokInstance = blok;
      await blok.isReady;
    }, { holder: HOLDER_ID, tableId: TABLE_ID });

    await page.locator('[data-blok-id="c10"] [contenteditable="true"]').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('one');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('two');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('three');
    await caretAfterFirstBreak(page);
    await page.keyboard.press('Enter');
    await caretAfterFirstBreak(page);
    await page.keyboard.press('Enter');

    const cell = cellAt(page, 1, 0);

    await expect(cell).toContainText('three');

    await page.evaluate(async () => {
      await window.blokInstance?.readOnly.toggle(true);
    });

    const readOnlyCell = page.getByTestId(HOLDER_ID).getByRole('row').nth(1).getByRole('cell').first();

    await expect(readOnlyCell).toContainText('Объясни');
    await expect(readOnlyCell).toContainText('two');
    await expect(readOnlyCell).toContainText('three');

    await page.evaluate(async () => {
      await window.blokInstance?.readOnly.toggle(false);
    });

    const saved = await save(page);
    const table = saved.blocks.find(block => block.type === 'table');
    const content = table?.data.content as SavedCell[][] | undefined;
    const cellTexts = (content?.[1]?.[0]?.blocks ?? []).map(id => textOf(saved, id));

    expect(cellTexts).toEqual(['Объясни', 'one', 'two', 'three']);
    expect(saved.blocks.filter(block => block.parent === undefined).map(block => block.type)).toEqual(['table', 'paragraph']);
  });
});
