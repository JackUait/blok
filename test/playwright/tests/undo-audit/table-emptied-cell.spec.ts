import { expect, test, type Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

declare global {
  interface Window {
    blokInstance?: Blok;
    defaultBlockTools: Record<string, { class: unknown }>;
  }
}

const TABLE: OutputData['blocks'] = [
  {
    id: 'tbl',
    type: 'table',
    data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['x1'] }, { blocks: ['x2'] }], [{ blocks: ['x3'] }, { blocks: ['x4'] }]] },
    content: ['x1', 'x2', 'x3', 'x4'],
  },
  ...['one', 'two', 'three', 'four'].map((text, i) => ({ id: `x${i + 1}`, type: 'paragraph', data: { text: `cell ${text}` }, parent: 'tbl' })),
  { id: 'end', type: 'paragraph', data: { text: 'below' } },
];

const boot = async (page: Page): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (list) => {
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder: 'blok', tools: window.defaultBlockTools, data: { blocks: list } });
    await window.blokInstance.isReady;
  }, TABLE);
};

/** Text of each cell in the save, a line each, then the text of the blocks on the page itself. */
const saved = (page: Page): Promise<{ cells: string[][]; page: string[] }> => page.evaluate(async () => {
  const blocks = (await window.blokInstance?.save())?.blocks ?? [];
  // Saved text is a string or a list of runs.
  const plain = (text: unknown): string => (Array.isArray(text) ? text.map(run => String((run as { text?: string }).text ?? '')).join('') : String(text));
  const textOf = (id: string): string => plain(blocks.find(block => block.id === id)?.data.text);
  const content = blocks.find(block => block.id === 'tbl')?.data.content as Array<Array<{ blocks: string[] }>>;

  return {
    cells: content.flat().map(cell => cell.blocks.map(textOf)),
    page: blocks.filter(block => block.parent === undefined && block.id !== 'tbl').map(block => plain(block.data.text)),
  };
});

const START = { cells: [['cell one'], ['cell two'], ['cell three'], ['cell four']], page: ['below'] };
const AFTER = { cells: [['cell one'], ['cell two'], ['cexll four'], ['']], page: ['below'] };

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test('text typed into a cell a delete emptied stays in that cell after undo and redo', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit keeps a text selection inside the cell it starts in');
  await boot(page);
  await page.locator('[data-blok-id="x3"] [contenteditable="true"]').click();
  await page.evaluate(() => {
    const text = (id: string): Node => {
      const node = document.querySelector(`[data-blok-id="${id}"] [contenteditable="true"]`)?.firstChild;

      if (!node) {
        throw new Error(`no text in ${id}`);
      }

      return node;
    };

    window.getSelection()?.setBaseAndExtent(text('x3'), 2, text('x4'), 2);
  });
  await page.keyboard.press('x');
  await expect.poll(() => saved(page)).toEqual(AFTER);

  for (const round of [1, 2]) {
    await page.keyboard.press(`${MOD}+z`);
    await expect.poll(() => saved(page), `undo ${round}`).toEqual(START);
    await page.keyboard.press(`${MOD}+Shift+z`);
    await expect.poll(() => saved(page), `redo ${round}`).toEqual(AFTER);
  }

  await page.locator('[data-blok-table-cell]').nth(3).click();
  await page.keyboard.type('typed there');
  await expect.poll(() => saved(page)).toEqual({ ...AFTER, cells: [...AFTER.cells.slice(0, 3), ['typed there']] });
});
