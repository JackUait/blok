/**
 * A key the table takes changes the document once: the editor must not run its own version of it.
 */

import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

const GRID = [['a1', 'b1', 'c1'], ['a2', 'b2', 'c2'], ['a3', 'b3', 'c3']];

const BLOCKS: OutputBlockData[] = [
  { id: 'before', type: 'paragraph', data: { text: 'before' } },
  { id: 't', type: 'table', data: { withHeadings: false, content: GRID.map((row) => row.map((id) => ({ blocks: [id] }))) }, content: GRID.flat() },
  ...GRID.flat().map((id) => ({ id, type: 'paragraph', data: { text: id }, parent: 't' })),
  { id: 'after', type: 'paragraph', data: { text: 'after' } },
];

interface Saved {
  /** Every block outside the table's cells, in order. */
  outside: string[];
  /** The text of each cell, its lines joined by `+`. */
  grid: string[];
}

const mount = async (page: Page): Promise<void> => {
  await page.evaluate(async (blocks) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:900px;margin:80px auto 0';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks } });
    await window.blokInstance.isReady;
  }, BLOCKS);
  await expect(page.getByText('c3')).toBeVisible();
};

/** The document once a second version of the action has had time to land. */
const saved = async (page: Page): Promise<Saved> => page.evaluate(async () => {
  await new Promise((resolve) => {
    setTimeout(resolve, 300);
  });
  const blocks = (await window.blokInstance?.save())?.blocks ?? [];
  const plain = (value: unknown): string => {
    const box = document.createElement('div');

    box.innerHTML = typeof value === 'string' ? value : (value as { text?: string }[] | undefined ?? []).map(({ text }) => text ?? '').join('');

    return box.textContent ?? '';
  };
  const texts = new Map(blocks.map(({ id, data }) => [id, plain((data as { text?: unknown }).text)]));
  const tables = blocks.filter(({ type }) => type === 'table');

  return {
    outside: blocks.filter(({ parent }) => !tables.some(({ id }) => id === parent)).map(({ type, id }) => `${type}:${texts.get(id)}`),
    grid: tables.flatMap(({ data }) => (data as { content: { blocks: string[] }[][] }).content
      .map((row) => row.map((cell) => cell.blocks.map((id) => texts.get(id)).join('+')).join('|'))),
  };
});

const cell = (page: Page, row: number, col: number): Locator =>
  page.locator(`[data-blok-table-cell-row="${row}"][data-blok-table-cell-col="${col}"]`);

const press = async (page: Page, ...keys: string[]): Promise<void> => {
  for (const key of keys) {
    await page.keyboard.press(key);
  }
};

/** Drags over the four cells of the first two rows and columns. */
const pickRange = async (page: Page): Promise<void> => {
  const from = await cell(page, 0, 0).boundingBox();
  const to = await cell(page, 1, 1).boundingBox();

  if (from === null || to === null) throw new Error('no cells to pick');
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 20, to.y + 10, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[data-blok-table-cell-selected]')).toHaveCount(4);
};

const onRange = (...keys: string[]) => async (page: Page): Promise<void> => {
  await pickRange(page);
  await press(page, ...keys);
};
const onCell = (row: number, col: number, ...keys: string[]) => async (page: Page): Promise<void> => {
  await cell(page, row, col).click();
  await press(page, 'End', ...keys);
};
const copyRangeTo = (row: number, col: number, ...keys: string[]) => async (page: Page): Promise<void> => {
  await onRange('ControlOrMeta+c')(page);
  await onCell(row, col, 'ControlOrMeta+v', ...keys)(page);
};
const inRowMenu = (...keys: string[]) => async (page: Page): Promise<void> => {
  await cell(page, 0, 0).click();
  await page.locator('[data-blok-table-grip-row="0"]').click();
  await expect(page.locator('[data-blok-item-name="table-duplicate-row"]')).toBeVisible();
  await press(page, ...keys);
};

const UNDO = 'ControlOrMeta+z';
const REDO = 'ControlOrMeta+Shift+z';
const same = GRID.map((row) => row.join('|'));
const filledDown = ['a1|b1|c1', 'a1|b1|c2', same[2]];
const emptied = ['||c1', '||c2', same[2]];
const pasted = [same[0], 'a2|a1|b1', 'a3|a2|b2'];

const ACTIONS: { name: string; act: (page: Page) => Promise<void>; grid: string[] }[] = [
  { name: 'Cmd+D on cells', act: onRange('ControlOrMeta+d'), grid: filledDown },
  { name: 'undo after Cmd+D', act: onRange('ControlOrMeta+d', UNDO), grid: same },
  { name: 'redo after Cmd+D', act: onRange('ControlOrMeta+d', UNDO, REDO), grid: filledDown },
  { name: 'Cmd+D, undo and Cmd+D again', act: onRange('ControlOrMeta+d', UNDO, 'ControlOrMeta+d'), grid: filledDown },
  { name: 'Cmd+R on cells', act: onRange('ControlOrMeta+r'), grid: ['a1|a1|c1', 'a2|a2|c2', same[2]] },
  { name: 'Cmd+B on cells', act: onRange('ControlOrMeta+b'), grid: same },
  { name: 'Cmd+A on cells', act: onRange('ControlOrMeta+a'), grid: same },
  { name: 'Backspace on cells', act: onRange('Backspace'), grid: emptied },
  { name: 'Delete on cells', act: onRange('Delete'), grid: emptied },
  { name: 'undo after Backspace', act: onRange('Backspace', UNDO), grid: same },
  { name: 'redo after Backspace', act: onRange('Backspace', UNDO, REDO), grid: emptied },
  { name: 'Cmd+X on cells', act: onRange('ControlOrMeta+x'), grid: emptied },
  { name: 'Cmd+C and Cmd+V of cells', act: copyRangeTo(1, 1), grid: pasted },
  { name: 'undo after Cmd+V', act: copyRangeTo(1, 1, UNDO), grid: same },
  { name: 'redo after Cmd+V', act: copyRangeTo(1, 1, UNDO, REDO), grid: pasted },
  { name: 'Cmd+V past the last cell', act: copyRangeTo(2, 2), grid: ['a1|b1|c1|', 'a2|b2|c2|', 'a3|b3|a1|b1', '||a2|b2'] },
  { name: 'arrows and Escape on cells', act: onRange('Shift+ArrowDown', 'ArrowRight', 'Escape'), grid: same },
  { name: 'Enter in a cell', act: onCell(0, 0, 'Enter'), grid: ['a1+|b1|c1', same[1], same[2]] },
  { name: 'undo after Enter in a cell', act: onCell(0, 0, 'Enter', UNDO), grid: same },
  { name: 'redo after Enter in a cell', act: onCell(0, 0, 'Enter', UNDO, REDO), grid: ['a1+|b1|c1', same[1], same[2]] },
  { name: 'Backspace in a cell', act: onCell(0, 0, 'Backspace'), grid: ['a|b1|c1', same[1], same[2]] },
  { name: 'Tab, arrows and Escape in a cell', act: onCell(0, 0, 'Tab', 'ArrowDown', 'ArrowLeft', 'Shift+Tab', 'Escape'), grid: same },
  { name: 'Cmd+D in the row menu', act: inRowMenu('ControlOrMeta+d'), grid: [same[0], ...same] },
];

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await mount(page);
});

test.describe('the table alone answers', () => {
  for (const { name, act, grid } of ACTIONS) {
    test(name, async ({ page }) => {
      await act(page);

      expect(await saved(page)).toEqual({ outside: ['paragraph:before', 'table:', 'paragraph:after'], grid });
    });
  }
});
