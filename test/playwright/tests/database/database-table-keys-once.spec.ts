/**
 * A key or a drop the table takes changes the document once: the editor must not run its own version of it.
 */

import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

interface Saved {
  /** Every block but the rows, in order. */
  outside: string[];
  /** `title|note|amount|done` of each row, in order. */
  rows: string[];
}

const ROWS = [['r1', 'Alpha', 1], ['r2', 'Bravo', 2], ['r3', 'Charlie', 3]] as const;
const [ALPHA, BRAVO, CHARLIE] = ['Alpha||1|', 'Bravo||2|', 'Charlie||3|'];

const BLOCKS: OutputBlockData[] = [
  { id: 'before', type: 'paragraph', data: { text: 'before' } },
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: [
        { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
        { id: 'p-note', name: 'Note', type: 'text', position: 'a1' },
        { id: 'p-amount', name: 'Amount', type: 'number', position: 'a2' },
        { id: 'p-done', name: 'Done', type: 'checkbox', position: 'a3' },
      ],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v1',
    },
    content: ROWS.map(([id]) => id),
  },
  ...ROWS.map(([id, title, amount], i) => ({
    id, type: 'database-row', parent: 'db-1', data: { position: `a${i}`, properties: { 'p-title': title, 'p-amount': amount } },
  })),
  { id: 'after', type: 'paragraph', data: { text: 'after' } },
];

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
  await expect(page.getByRole('grid')).toBeVisible();
};

/** The document once a second version of the action has had time to land. */
const saved = async (page: Page): Promise<Saved> => page.evaluate(async () => {
  await new Promise((resolve) => {
    setTimeout(resolve, 250);
  });
  const blocks = (await window.blokInstance?.save())?.blocks ?? [];
  const text = (value: unknown): string => {
    if (value === undefined || value === null || value === false) return '';

    return Array.isArray(value) ? value.map((part: { text: string }) => part.text).join('') : JSON.stringify(value).replaceAll('"', '');
  };
  const rows = blocks.filter((block) => block.type === 'database-row')
    .map((block) => block.data as { position: string; properties: Record<string, unknown> })
    .sort((a, b) => Number(a.position > b.position) - Number(a.position < b.position));

  return {
    outside: blocks.filter((block) => block.type !== 'database-row').map((block) => `${block.type}:${text((block.data as { text?: string }).text)}`),
    rows: rows.map(({ properties }) => ['p-title', 'p-note', 'p-amount', 'p-done'].map((id) => text(properties[id])).join('|')),
  };
});

const row = (page: Page, rowId: string): Locator => page.locator(`[data-blok-database-table-row][data-row-id="${rowId}"]`);
const cell = (page: Page, rowId: string, propertyId: string): Locator =>
  row(page, rowId).locator(`[role="gridcell"][data-property-id="${propertyId}"]`);

/** Selects a cell without leaving its editor open. */
const selectCell = async (page: Page, rowId: string, propertyId = 'p-title'): Promise<void> => {
  await cell(page, rowId, propertyId).click();
  if (await page.locator('[data-blok-database-cell-editor]').count() > 0) {
    await page.keyboard.press('Escape');
  }
};

const pickRows = async (page: Page): Promise<void> => {
  await row(page, 'r1').hover();
  await row(page, 'r1').locator('[data-blok-database-table-row-checkbox]').click();
  await row(page, 'r2').hover();
  await row(page, 'r2').locator('[data-blok-database-table-row-checkbox]').click();
};

const press = async (page: Page, ...keys: string[]): Promise<void> => {
  for (const key of keys) {
    await page.keyboard.press(key);
  }
};

interface Action {
  name: string;
  act: (page: Page) => Promise<void>;
  rows: string[];
}

const same = [ALPHA, BRAVO, CHARLIE];
const onCell = (...keys: string[]) => async (page: Page): Promise<void> => {
  await selectCell(page, 'r1');
  await press(page, ...keys);
};
const onRows = (...keys: string[]) => async (page: Page): Promise<void> => {
  await pickRows(page);
  await press(page, ...keys);
};

const ACTIONS: Action[] = [
  { name: 'Enter and Escape on a cell', act: onCell('Enter', 'Escape'), rows: same },
  { name: 'Escape twice on a cell', act: onCell('Escape', 'Escape'), rows: same },
  { name: 'typing over a cell', act: onCell('Z', 'Enter'), rows: ['Z||1|', BRAVO, CHARLIE] },
  { name: 'a slash on a cell', act: onCell('/', 'Enter'), rows: ['/||1|', BRAVO, CHARLIE] },
  { name: 'Backspace on a cell', act: onCell('Backspace'), rows: ['||1|', BRAVO, CHARLIE] },
  { name: 'Delete on a cell', act: onCell('Delete'), rows: ['||1|', BRAVO, CHARLIE] },
  { name: 'undo after a cleared cell', act: onCell('Backspace', 'ControlOrMeta+z'), rows: same },
  { name: 'redo after a cleared cell', act: onCell('Backspace', 'ControlOrMeta+z', 'ControlOrMeta+Shift+z'), rows: ['||1|', BRAVO, CHARLIE] },
  { name: 'Tab and arrows on a cell', act: onCell('Tab', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'Shift+ArrowDown'), rows: same },
  { name: 'Cmd+Shift+arrows on a cell', act: onCell('ControlOrMeta+Shift+ArrowDown', 'ControlOrMeta+Shift+ArrowUp'), rows: same },
  { name: 'Cmd+Enter on a cell', act: onCell('ControlOrMeta+Enter'), rows: same },
  { name: 'Cmd+A on a cell', act: onCell('ControlOrMeta+a'), rows: same },
  { name: 'Cmd+X on a cell', act: onCell('ControlOrMeta+x'), rows: same },
  { name: 'Cmd+C and Cmd+V on a cell', act: onCell('ControlOrMeta+c', 'ArrowDown', 'ControlOrMeta+v'), rows: [ALPHA, 'Alpha||2|', CHARLIE] },
  {
    name: 'Cmd+V past the last row',
    act: onCell('Shift+ArrowDown', 'ControlOrMeta+c', 'ArrowDown', 'ArrowDown', 'ControlOrMeta+v'),
    rows: [ALPHA, BRAVO, 'Alpha||3|', 'Bravo|||'],
  },
  { name: 'Cmd+D on a range', act: onCell('Shift+ArrowDown', 'ControlOrMeta+d'), rows: [ALPHA, 'Alpha||2|', CHARLIE] },
  { name: 'Cmd+Shift+D on a range', act: onCell('Shift+ArrowDown', 'ControlOrMeta+Shift+d'), rows: [ALPHA, 'Alpha||2|', CHARLIE] },
  { name: 'Cmd+R on a range', act: onCell('Shift+ArrowRight', 'ControlOrMeta+r'), rows: ['Alpha|Alpha|1|', BRAVO, CHARLIE] },
  { name: 'a checkbox click', act: (page) => cell(page, 'r2', 'p-done').click(), rows: [ALPHA, 'Bravo||2|true', CHARLIE] },
  { name: 'Cmd+D on rows', act: onRows('ControlOrMeta+d'), rows: [ALPHA, ALPHA, BRAVO, BRAVO, CHARLIE] },
  { name: 'Cmd+Shift+D on rows', act: onRows('ControlOrMeta+Shift+d'), rows: [ALPHA, ALPHA, BRAVO, BRAVO, CHARLIE] },
  { name: 'Backspace on rows', act: onRows('Backspace'), rows: [CHARLIE] },
  { name: 'Delete on rows', act: onRows('Delete'), rows: [CHARLIE] },
  { name: 'undo after deleted rows', act: onRows('Delete', 'ControlOrMeta+z'), rows: same },
  { name: 'redo after deleted rows', act: onRows('Delete', 'ControlOrMeta+z', 'ControlOrMeta+Shift+z'), rows: [CHARLIE] },
  { name: 'Cmd+X on rows', act: onRows('ControlOrMeta+x'), rows: same },
  { name: 'Enter, a slash and Escape on rows', act: onRows('Enter', '/', 'Escape'), rows: same },
  {
    name: 'a row drop',
    act: async (page) => {
      await row(page, 'r1').hover();
      await row(page, 'r1').locator('[data-blok-database-table-row-handle]').hover();
      const target = await row(page, 'r3').boundingBox();

      if (target === null) throw new Error('no row to drop on');
      await page.mouse.down();
      await page.mouse.move(target.x + 60, target.y + 4, { steps: 6 });
      await page.mouse.move(target.x + 60, target.y + target.height - 2, { steps: 6 });
      await page.mouse.up();
    },
    rows: [BRAVO, CHARLIE, ALPHA],
  },
];

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await mount(page);
});

test.describe('the table alone answers', () => {
  for (const { name, act, rows } of ACTIONS) {
    test(name, async ({ page }) => {
      await act(page);
      const after = await saved(page);

      expect(after).toEqual({ outside: ['paragraph:before', 'database:', 'paragraph:after'], rows });
    });
  }
});
