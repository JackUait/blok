/**
 * The block handle (+ ⋮⋮) stays beside the block's content column when the
 * page moves under it, without a new hover (the side peek slides the page aside).
 */

import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

const WINDOW_WIDTH = 1400;

const BLOCKS: OutputBlockData[] = [
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: [
        { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
        { id: 'p-notes', name: 'Notes', type: 'text', position: 'a1' },
      ],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v1',
    },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', data: { position: 'a0', properties: { 'p-title': 'Alpha' } } },
  { id: 'r2', type: 'database-row', data: { position: 'a1', properties: { 'p-title': 'Bravo' } } },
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
    // Full width, so the wide page centres the column and the narrow one does not.
    holder.style.cssText = 'margin:40px 0 0';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks } });
    await window.blokInstance.isReady;
  }, BLOCKS);
  await expect(page.locator('[data-blok-database-wrapper]')).toBeVisible();
};

/** How far the handle's end sits from the start of the column it belongs to (the database title). */
const handleGap = async (page: Page): Promise<number> => {
  const actions = await page.getByTestId('toolbar-actions').boundingBox();
  const title = await page.locator('[data-blok-database-title]').first().boundingBox();

  if (actions === null || title === null) {
    return Number.NaN;
  }

  return Math.round(title.x - (actions.x + actions.width));
};

const titleStart = async (page: Page): Promise<number> => Math.round((await page.locator('[data-blok-database-title]').first().boundingBox())?.x ?? 0);

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: WINDOW_WIDTH, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

test('the block handle follows the content column as the side peek slides the page aside, and hides as it closes', async ({ page }) => {
  await mount(page);
  const title = page.locator('[data-blok-database-title]').first();
  // A row shows its own + and ⋮⋮ and hides the block's (05eb928d12), so the pointer
  // stays on the title and the row's OPEN is pressed from script.
  const pressOpen = async (): Promise<void> => {
    await page.locator('[data-blok-database-table-row][data-row-id="r1"] [data-blok-database-table-open]').first().evaluate((button) => {
      (button as HTMLElement).click();
    });
  };

  await title.hover();
  await expect(page.getByTestId('toolbar-actions')).toBeVisible();
  const wideGap = await handleGap(page);
  const wideTitleStart = await titleStart(page);

  await pressOpen();
  // The column moved: without this the check below would pass on an unmoved page.
  await expect.poll(() => titleStart(page)).toBeLessThan(wideTitleStart - 100);

  await expect.poll(() => handleGap(page)).toBe(wideGap);

  // notion-motion.md Round 14: the handle hides as the peek starts to close and stays hidden with the pointer still.
  await pressOpen();
  await expect(page.locator('[data-blok-database-drawer]')).toHaveCount(0);
  await expect.poll(() => titleStart(page)).toBe(wideTitleStart);
  await expect(page.getByTestId('toolbar-actions')).toBeHidden();

  // The next pointer move brings it back beside the widened column.
  await title.hover({ position: { x: 20, y: 10 } });
  await expect(page.getByTestId('toolbar-actions')).toBeVisible();
  await expect.poll(() => handleGap(page)).toBe(wideGap);
});
