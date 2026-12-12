import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { historyKeys } from '../helpers/history-keys';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * User decision, with real keys and a real click: Backspace on an empty line
 * right below an image removes the line and selects the image, the same as
 * Delete on an empty line before one. No caret goes into the caption.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const createBlok = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async ({ holder, initialBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: initialBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialBlocks: blocks });
};

/** `id@parent` per saved block. */
const savedIds = async (page: Page): Promise<string[]> => page.evaluate(async () =>
  ((await window.blokInstance?.save())?.blocks ?? []).map(block => `${block.id ?? ''}@${block.parent ?? 'root'}`));

const block = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-blok-id="${id}"]`);

const CASES: Array<[string, string, OutputBlockData[], string[]]> = [
  ['at the root', 'cr-', [
    { id: 'cr-a', type: 'paragraph', data: { text: 'above' } },
    { id: 'cr-im', type: 'image', data: { url: PNG, caption: '' } },
    { id: 'cr-x', type: 'paragraph', data: { text: '' } },
  ], ['cr-a@root', 'cr-im@root']],
  ['after a callout ending in an image', 'cc-', [
    { id: 'cc-co', type: 'callout', data: { emoji: '' }, content: ['cc-k', 'cc-im'] },
    { id: 'cc-k', type: 'paragraph', data: { text: 'kid' }, parent: 'cc-co' },
    { id: 'cc-im', type: 'image', data: { url: PNG, caption: '' }, parent: 'cc-co' },
    { id: 'cc-x', type: 'paragraph', data: { text: '' } },
  ], ['cc-co@root', 'cc-k@cc-co', 'cc-im@cc-co']],
  ['inside a callout', 'ci-', [
    { id: 'ci-co', type: 'callout', data: { emoji: '' }, content: ['ci-im', 'ci-x'] },
    { id: 'ci-im', type: 'image', data: { url: PNG, caption: '' }, parent: 'ci-co' },
    { id: 'ci-x', type: 'paragraph', data: { text: '' }, parent: 'ci-co' },
  ], ['ci-co@root', 'ci-im@ci-co']],
];

test.describe('Backspace on an empty line below an image (user decision)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  for (const [where, prefix, blocks, after] of CASES) {
    test(`${where}: the line goes, the image is selected, one undo brings the line back`, async ({ page }) => {
      await createBlok(page, blocks);
      const before = await savedIds(page);

      await block(page, `${prefix}x`).locator('[contenteditable="true"]').first().click();
      await page.keyboard.press('Backspace');

      await expect(block(page, `${prefix}x`)).toHaveCount(0);
      await expect(block(page, `${prefix}im`)).toHaveAttribute('data-blok-selected', 'true');
      await expect(block(page, `${prefix}im`).locator(':focus')).toHaveCount(0);
      await expect.poll(() => savedIds(page)).toEqual(after);

      const { undo } = await historyKeys(page);

      await page.keyboard.press(undo);
      await expect.poll(() => savedIds(page)).toEqual(before);
    });
  }
});
