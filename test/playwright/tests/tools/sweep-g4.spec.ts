import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * A line turned into a code block, a divider or an image keeps its nested
 * children. jsdom cannot tell whether they really show, so a browser checks
 * that each child has a box and is the top element at its center.
 */

const HOLDER_ID = 'blok';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

type Fixture = OutputData['blocks'];

const createBlok = async (page: Page, blocks: Fixture): Promise<void> => {
  await page.evaluate(async ({ holder, blokBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: blokBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blokBlocks: blocks });
};

/** Whether the block's own text is the top element at its center. */
const topAtCenter = (page: Page, id: string): Promise<boolean> =>
  page.evaluate((blockId) => {
    const holder = document.querySelector(`[data-blok-id="${blockId}"]`);
    const rect = holder?.getBoundingClientRect();

    if (holder === null || rect === undefined || rect.width === 0 || rect.height === 0) {
      return false;
    }
    holder.scrollIntoView({ block: 'center' });
    const fresh = holder.getBoundingClientRect();
    const top = document.elementFromPoint(fresh.left + Math.min(40, fresh.width / 2), fresh.top + fresh.height / 2);

    return top !== null && holder.contains(top);
  }, id);

const parentOf = (page: Page, id: string): Promise<string | null> =>
  page.evaluate(async (blockId) => {
    const output = await window.blokInstance?.save();

    return output?.blocks.find(block => block.id === blockId)?.parent ?? null;
  }, id);

const WITH_KID: Fixture = [
  { id: 'q', type: 'quote', data: { text: 'Said', size: 'default' }, content: ['q1'] },
  { id: 'q1', type: 'paragraph', data: { text: 'A nested child line' }, parent: 'q' },
  { id: 'x', type: 'paragraph', data: { text: 'After' } },
];

const EMPTY_WITH_KID: Fixture = [
  { id: 'e', type: 'paragraph', data: { text: '' }, content: ['q1'] },
  { id: 'q1', type: 'paragraph', data: { text: 'A nested child line' }, parent: 'e' },
  { id: 'x', type: 'paragraph', data: { text: 'After' } },
];

test.describe('sweep G4: children of a block turned into a leaf tool', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('G4-1 quote with a nested child into code: the child shows on screen', async ({ page }) => {
    await createBlok(page, WITH_KID);
    await page.evaluate(async () => {
      await window.blokInstance?.blocks.convert('q', 'code');
    });

    await expect(page.locator('[data-blok-id="q1"]')).toBeVisible();
    await expect(page.getByText('A nested child line')).toBeVisible();
    expect(await topAtCenter(page, 'q1')).toBe(true);
    expect(await parentOf(page, 'q1')).toBe('q');
  });

  test('G4-2b an empty line with a nested child replaced by a divider: the child shows on screen', async ({ page }) => {
    await createBlok(page, EMPTY_WITH_KID);
    await page.evaluate(() => {
      window.blokInstance?.blocks.insert('divider', undefined, undefined, 0, undefined, true, undefined, undefined, 'user');
    });

    await expect(page.locator('[data-blok-id="q1"]')).toBeVisible();
    await expect(page.getByText('A nested child line')).toBeVisible();
    expect(await topAtCenter(page, 'q1')).toBe(true);
  });

  test('G4-3b an empty line with a nested child replaced by an image: the child shows on screen', async ({ page }) => {
    await createBlok(page, EMPTY_WITH_KID);
    await page.evaluate((url) => {
      window.blokInstance?.blocks.insert('image', { url }, undefined, 0, undefined, true, undefined, undefined, 'user');
    }, PNG);

    await expect(page.locator('[data-blok-id="q1"]')).toBeVisible();
    await expect(page.getByText('A nested child line')).toBeVisible();
    expect(await topAtCenter(page, 'q1')).toBe(true);
  });
});
