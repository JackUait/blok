import type { Locator, Page } from '@playwright/test';
import type { OutputData } from '@/types';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, test } from '../helpers/shared-page';
import { mountExact, pause } from '../helpers/undo-exactness';

/**
 * The selection Notion keeps through undo and redo, measured 2026-12-13
 * (undo-exact-kit/notion-run/results.md cases 10-12). The exact-* harnesses
 * leave selection out, so these read it directly.
 */

type Block = OutputData['blocks'][number];

const SCHEMA = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  { id: 'n', name: 'Qty', type: 'number', position: 'a1' },
];

const DOC: Block[] = [
  { id: 'c1', type: 'paragraph', data: { text: 'first' } },
  {
    id: 'db', type: 'database',
    data: {
      title: 'Tasks', schema: SCHEMA, activeViewId: 'v',
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t', 'n'] }],
    },
    content: ['r1', 'r2', 'r3'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One', n: 1 }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Two', n: 2 }, position: 'a1' } },
  { id: 'r3', type: 'database-row', parent: 'db', data: { properties: { t: 'Three', n: 3 }, position: 'a2' } },
  { id: 'out', type: 'paragraph', data: { text: 'outside' } },
];

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const TUNES_POPOVER = '[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]';
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

const tableRow = (page: Page, id: string): Locator => page.locator(`[data-blok-database-table-row][data-row-id="${id}"]`);

const pickedRows = (page: Page): Promise<string[]> => page.evaluate(() =>
  [...document.querySelectorAll('[data-blok-database-table-row][aria-selected="true"]')].map(el => el.getAttribute('data-row-id') ?? ''));

const rowOrder = (page: Page): Promise<string[]> => page.evaluate(() =>
  [...document.querySelectorAll('[data-blok-database-table-row]')].map(el => el.getAttribute('data-row-id') ?? ''));

/** Top-level blocks whose holder is block-selected, in document order. */
const selectedBlocks = (page: Page): Promise<string[]> => page.evaluate(() =>
  [...document.querySelectorAll('#blok [data-blok-element][data-blok-selected="true"]')]
    .filter(el => el.parentElement?.closest('[data-blok-id]') === null)
    .map(el => el.getAttribute('data-blok-id') ?? ''));

const databases = (page: Page): Promise<string[]> => page.evaluate(async () =>
  ((await window.blokInstance?.save())?.blocks ?? []).filter(b => b.type === 'database').map(b => b.id ?? ''));

const history = async (page: Page, kind: 'undo' | 'redo'): Promise<void> => {
  await page.evaluate((k) => window.blokInstance?.history[k](), kind);
  await pause(page, 300);
};

const openTunes = async (page: Page, id: string): Promise<void> => {
  const box = await page.locator(`[data-blok-id="${id}"] [data-blok-element-content]`).first().boundingBox();

  if (box === null) {
    throw new Error(`no box for ${id}`);
  }
  for (const [fx, fy] of [[0.5, 0.02], [0.1, 0.1], [0.5, 0.5], [0.9, 0.5]]) {
    await page.mouse.move(box.x + box.width * fx, box.y + Math.max(2, Math.min(box.height * fy, box.height - 2)));
    if (!(await page.locator(HANDLE).isVisible())) {
      continue;
    }
    await page.locator(HANDLE).click();
    await expect(page.locator(TUNES_POPOVER)).toBeVisible();
    if (await page.locator(`[data-blok-id="${id}"][data-blok-selected="true"]`).count() > 0) {
      return;
    }
    await page.keyboard.press('Escape');
    await pause(page, 200);
  }
  throw new Error(`could not open the block menu for ${id}`);
};

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.describe('selection through undo and redo follows Notion', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await mountExact(page, DOC);
  });

  test('a row deleted from its menu comes back picked; redo leaves nothing picked (case 10)', async ({ page }) => {
    await tableRow(page, 'r2').hover();
    await tableRow(page, 'r2').locator('[data-blok-database-table-row-handle]').click();
    await expect.poll(() => pickedRows(page)).toEqual(['r2']);
    await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
    await expect(tableRow(page, 'r2')).toHaveCount(0);
    await pause(page);

    await history(page, 'undo');
    expect(await pickedRows(page)).toEqual(['r2']);

    await history(page, 'redo');
    await expect(tableRow(page, 'r2')).toHaveCount(0);
    expect(await pickedRows(page)).toEqual([]);
  });

  test('a dragged row stays picked after the drop, the undo and the redo (case 11)', async ({ page }) => {
    const handle = tableRow(page, 'r3').locator('[data-blok-database-table-row-handle]');

    await tableRow(page, 'r3').hover();
    const from = await handle.boundingBox();
    const onto = await tableRow(page, 'r1').boundingBox();

    if (from === null || onto === null) {
      throw new Error('no box');
    }
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, onto.y + 4, { steps: 12 });
    await page.mouse.up();
    await pause(page);
    expect(await rowOrder(page)).toEqual(['r3', 'r1', 'r2']);
    expect(await pickedRows(page)).toEqual(['r3']);

    await history(page, 'undo');
    expect(await rowOrder(page)).toEqual(['r1', 'r2', 'r3']);
    expect(await pickedRows(page)).toEqual(['r3']);

    await history(page, 'redo');
    expect(await rowOrder(page)).toEqual(['r3', 'r1', 'r2']);
    expect(await pickedRows(page)).toEqual(['r3']);
  });

  test('Duplicate with content selects the copy; undo selects the original, redo the copy (case 12)', async ({ page }) => {
    await openTunes(page, 'db');
    await page.locator(`${TUNES_POPOVER} [data-blok-item-name="duplicate"]`).click();
    await page.locator('[data-blok-item-name="duplicate-with-content"]:visible').click();
    await expect.poll(() => databases(page)).toHaveLength(2);
    await pause(page);
    const copy = (await databases(page)).find(id => id !== 'db') ?? '';

    expect(await selectedBlocks(page)).toEqual([copy]);

    await history(page, 'undo');
    expect(await databases(page)).toEqual(['db']);
    expect(await selectedBlocks(page)).toEqual(['db']);

    await history(page, 'redo');
    expect(await databases(page)).toEqual(['db', copy]);
    expect(await selectedBlocks(page)).toEqual([copy]);
  });

  test('Cmd+D on a selected database selects the copy; undo selects the original, redo the copy (case 12)', async ({ page }) => {
    await page.evaluate(() => {
      const blok = window.blokInstance as unknown as {
        module: { blockManager: { getBlockById: (id: string) => unknown }; blockSelection: { selectBlock: (block: unknown) => void } };
      };

      (document.activeElement as HTMLElement | null)?.blur();
      window.getSelection()?.removeAllRanges();
      blok.module.blockSelection.selectBlock(blok.module.blockManager.getBlockById('db'));
    });
    await page.keyboard.press(`${MOD}+d`);
    await expect.poll(() => databases(page)).toHaveLength(2);
    await pause(page);
    const copy = (await databases(page)).find(id => id !== 'db') ?? '';

    expect(await selectedBlocks(page)).toEqual([copy]);

    await history(page, 'undo');
    expect(await databases(page)).toEqual(['db']);
    expect(await selectedBlocks(page)).toEqual(['db']);

    await history(page, 'redo');
    expect(await databases(page)).toEqual(['db', copy]);
    expect(await selectedBlocks(page)).toEqual([copy]);
  });
});
