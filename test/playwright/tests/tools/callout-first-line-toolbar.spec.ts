import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';

/**
 * A callout's first line is the callout's own line, so the block toolbar
 * never sits on it. Any path that opens the toolbar there aims it at the
 * callout instead.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

const BLOCKS: OutputBlockData[] = [
  { id: 'C', type: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: null }, content: ['c1', 'c2'] },
  { id: 'c1', type: 'paragraph', data: { text: 'first' }, parent: 'C' },
  { id: 'c2', type: 'paragraph', data: { text: 'second' }, parent: 'C' },
];

/** A callout whose first child draws nothing: a column list with one empty column. */
const BLOCKS_WITH_EMPTY_FIRST_CHILD: OutputBlockData[] = [
  { id: 'C', type: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: null }, content: ['cl', 'line'] },
  { id: 'cl', type: 'column_list', data: {}, parent: 'C', content: ['col'] },
  { id: 'col', type: 'column', data: {}, parent: 'cl', content: [] },
  { id: 'line', type: 'paragraph', data: { text: '' }, parent: 'C' },
];

const createBlok = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async ({ holder, blocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blocks });
};

const toolbarHost = (page: Page) => page.getByTestId('toolbar').locator('xpath=..');

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test('hovering the first line aims the toolbar at the callout', async ({ page }) => {
  await createBlok(page, BLOCKS);
  await page.locator('[data-blok-id="c1"] [contenteditable="true"]').hover();

  await expect(toolbarHost(page)).toHaveAttribute('data-blok-id', 'C');
});

test('hovering the second line aims the toolbar at that line', async ({ page }) => {
  await createBlok(page, BLOCKS);
  await page.locator('[data-blok-id="c2"] [contenteditable="true"]').hover();

  await expect(toolbarHost(page)).toHaveAttribute('data-blok-id', 'c2');
});

test('a first child that draws nothing does not make the visible first line lose the callout toolbar', async ({ page }) => {
  await createBlok(page, BLOCKS_WITH_EMPTY_FIRST_CHILD);

  const line = page.locator('[data-blok-id="line"] [contenteditable="true"]');

  await expect(page.locator('[data-blok-id="cl"]')).toHaveCount(1);
  expect((await page.locator('[data-blok-id="cl"]').boundingBox())?.height).toBe(0);

  await line.click();
  await line.hover();

  await expect(toolbarHost(page)).toHaveAttribute('data-blok-id', 'C');
});
