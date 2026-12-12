import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { MODIFIER_KEY } from '../../../../src/components/constants';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * Deleting a callout or a toggle deletes everything inside it, wherever it
 * stands. One undo brings it all back.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

const P = (id: string, text: string, parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const CALLOUT_IN_COLUMN: OutputBlockData[] = [
  { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
  { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['co', 'z'] },
  { id: 'co', type: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: null }, parent: 'c1', content: ['in'] },
  P('in', 'inside the callout', 'co'),
  P('z', 'line in the column', 'c1'),
  { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
  P('r', 'right column', 'c2'),
  P('below', 'below the columns'),
];

const COLLAPSED_TOGGLE: OutputBlockData[] = [
  P('a', 'above'),
  { id: 't', type: 'toggle', data: { text: 'Details' }, content: ['k1', 'k2'] },
  P('k1', 'hidden one', 't'),
  { id: 'k2', type: 'toggle', data: { text: 'inner' }, parent: 't', content: ['k3'] },
  P('k3', 'hidden deep', 'k2'),
  P('x', 'below'),
];

const createBlok = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async ({ holder, data }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: data } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks });
};

/** Saved blocks as `id:parent`. */
const saved = async (page: Page): Promise<string[]> =>
  await page.evaluate(async () => ((await window.blokInstance?.save())?.blocks ?? [])
    .map(block => `${String(block.id)}:${(block as { parent?: string }).parent ?? 'root'}`));

/** Hovers the block, opens its ⋮⋮ menu. */
const openBlockMenu = async (page: Page, id: string): Promise<void> => {
  await page.locator(`[data-blok-id="${id}"]`).hover();
  await expect(page.getByTestId('toolbar').locator('xpath=..')).toHaveAttribute('data-blok-id', id);
  await page.getByTestId('settings-toggler').click();
  await expect(page.getByRole('menuitem', { name: 'Delete', exact: true })).toBeVisible();
};

test.describe('deleting a callout or a toggle deletes all its content', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('menu Delete on a callout in a column deletes its text too, and undo brings it back', async ({ page }) => {
    await createBlok(page, CALLOUT_IN_COLUMN);
    const before = await saved(page);

    await page.locator('[data-blok-id="in"] [contenteditable="true"]').click();
    await openBlockMenu(page, 'co');
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();

    await expect.poll(() => saved(page)).toEqual(['cl:root', 'c1:cl', 'z:c1', 'c2:cl', 'r:c2', 'below:root']);
    await expect(page.getByText('inside the callout')).toHaveCount(0);

    await page.keyboard.press(`${MODIFIER_KEY}+z`);

    await expect.poll(() => saved(page)).toEqual(before);
    await expect(page.getByText('inside the callout')).toBeVisible();
  });

  test('menu Delete on a collapsed toggle deletes its hidden content too, and undo brings it back', async ({ page }) => {
    await createBlok(page, COLLAPSED_TOGGLE);
    const before = await saved(page);

    await page.locator('[data-blok-id="t"] [contenteditable="true"]').first().click();
    await openBlockMenu(page, 't');
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();

    await expect.poll(() => saved(page)).toEqual(['a:root', 'x:root']);
    await expect(page.getByText('hidden one')).toHaveCount(0);

    await page.keyboard.press(`${MODIFIER_KEY}+z`);

    await expect.poll(() => saved(page)).toEqual(before);
    await expect(page.getByText('hidden one')).toBeHidden();
  });

  test('a selected collapsed toggle deleted with Backspace takes its hidden content, and undo brings it back', async ({ page }) => {
    await createBlok(page, COLLAPSED_TOGGLE);
    const before = await saved(page);

    await page.locator('[data-blok-id="t"] [contenteditable="true"]').first().click();
    await openBlockMenu(page, 't');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-id="t"]')).toHaveAttribute('data-blok-selected', 'true');
    await page.keyboard.press('Backspace');

    await expect.poll(() => saved(page)).toEqual(['a:root', 'x:root']);

    await page.keyboard.press(`${MODIFIER_KEY}+z`);

    await expect.poll(() => saved(page)).toEqual(before);
  });
});
