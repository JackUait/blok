/**
 * Links, relations, forms and comments name a database, its views and its rows
 * by id. A database that is cut and pasted on the same page is moved, so they
 * must still find it, with real clipboard keys and through undo and redo.
 */

import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

// A real paste reads the browser clipboard, so tests must not run side by side.
test.describe.configure({ mode: 'default' });

const view = (id: string, name: string, position: string) => ({ id, name, position, type: 'table', sorts: [], filters: [], visibleProperties: [] });

const BLOCKS: OutputBlockData[] = [
  { id: 'above', type: 'paragraph', data: { text: 'Goes along' } },
  {
    id: 'db-1',
    type: 'database',
    data: { schema: [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }], views: [view('v1', 'First', 'a0'), view('v2', 'Second', 'a1')], activeViewId: 'v1' },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'p-title': 'Alpha' } } },
  { id: 'r2', type: 'database-row', parent: 'db-1', data: { position: 'a1', properties: { 'p-title': 'Bravo' } } },
  { id: 'below', type: 'paragraph', data: { text: 'Stays here' } },
];

const mount = async (page: Page): Promise<void> => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(async (blocks) => {
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:1100px;margin:40px auto 0';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks } });
    await window.blokInstance.isReady;
  }, BLOCKS);
};

/** Block ids in document order; a database also names its views and rows. */
const ids = async (page: Page): Promise<string[]> => {
  const saved: OutputData | undefined = await page.evaluate(() => window.blokInstance?.save());

  return (saved?.blocks ?? []).map((block) => {
    const views = (block.data as { views?: Array<{ id: string }> }).views;

    return views === undefined ? String(block.id) : `${block.id} [${views.map(({ id }) => id).join()}] (${(block.content ?? []).join()})`;
  });
};

const selectFirstTwoBlocks = async (page: Page): Promise<void> => {
  await page.getByText('Goes along').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('[data-blok-id="db-1"]')).toHaveAttribute('data-blok-selected', 'true');
};

const pasteBelow = async (page: Page): Promise<void> => {
  await page.getByText('Stays here').click();
  await page.keyboard.press('End');
  await page.keyboard.press('ControlOrMeta+v');
};

const DATABASE = 'db-1 [v1,v2] (r1,r2)';
const START = ['above', DATABASE, 'r1', 'r2', 'below'];
const CUT = ['below'];
const MOVED = ['below', 'above', DATABASE, 'r1', 'r2'];

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await mount(page);
  await expect.poll(() => ids(page)).toEqual(START);
});

test('a cut database keeps the ids of itself, its views and its rows, through undo and redo', async ({ page }) => {
  await selectFirstTwoBlocks(page);
  await page.keyboard.press('ControlOrMeta+x');
  await expect.poll(() => ids(page)).toEqual(CUT);

  await pasteBelow(page);
  await expect.poll(() => ids(page)).toEqual(MOVED);
  await expect(page.locator('[data-blok-database-table-row]').filter({ hasText: 'Alpha' })).toBeVisible();

  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => ids(page)).toEqual(CUT);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => ids(page)).toEqual(START);

  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => ids(page)).toEqual(CUT);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => ids(page)).toEqual(MOVED);
  await expect(page.locator('[data-blok-database-table-row]').filter({ hasText: 'Alpha' })).toBeVisible();
});

test('a second paste of the same cut gets ids of its own', async ({ page }) => {
  await selectFirstTwoBlocks(page);
  await page.keyboard.press('ControlOrMeta+x');
  await expect.poll(() => ids(page)).toEqual(CUT);

  await pasteBelow(page);
  await expect.poll(() => ids(page)).toEqual(MOVED);
  await pasteBelow(page);
  await expect.poll(async () => (await ids(page)).length).toBe(9);

  const named = (await ids(page)).flatMap((entry) => entry.split(/[^\w-]+/).slice(0, entry.includes('[') ? 3 : 1));

  expect(new Set(named).size).toBe(named.length);
});
