import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';

/**
 * An open toggle shows its empty line while it has no children, and only then,
 * whichever way a block comes in or goes out.
 */

const HOLDER_ID = 'blok';
const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const LINE = '[data-blok-id="box"] [data-blok-toggle-body-placeholder]';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

type BlockData = OutputData['blocks'][number];

const paragraph = (id: string, parent?: string): BlockData => ({
  id,
  type: 'paragraph',
  data: { text: `Paragraph ${id}` },
  ...(parent !== undefined ? { parent } : {}),
});

const KINDS: Array<{ name: string; box: (content: string[]) => BlockData }> = [
  { name: 'toggle', box: (content) => ({ id: 'box', type: 'toggle', data: { text: 'Title', isOpen: true }, content }) },
  { name: 'toggle heading', box: (content) => ({ id: 'box', type: 'header', data: { text: 'Title', level: 2, isToggleable: true, isOpen: true }, content }) },
];

const createBlok = async (page: Page, blocks: BlockData[]): Promise<void> => {
  await page.evaluate(async ({ holder, blokBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: blokBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blokBlocks: blocks });
  await openFixtureToggles(page, { blocks });
};

/** The saved parent of block `a`. */
const parentOfA = async (page: Page): Promise<string | null> =>
  await page.evaluate(async () => (await window.blokInstance?.save())?.blocks.find(({ id }) => id === 'a')?.parent ?? null);

const centerOf = async (page: Page, selector: string): Promise<{ x: number; y: number; bottom: number }> => {
  const box = await page.locator(selector).first().boundingBox();

  if (box === null) {
    throw new Error(`missing bounding box for ${selector}`);
  }

  return { x: box.x + box.width / 2, y: box.y + box.height / 2, bottom: box.y + box.height };
};

const titleOf = (id: string): string => `[data-blok-id="${id}"] [contenteditable="true"]`;

const dragA = async (page: Page, to: { x: number; y: number }): Promise<void> => {
  const title = await centerOf(page, titleOf('a'));

  await page.mouse.move(title.x, title.y);
  await expect(page.locator(HANDLE)).toBeVisible();

  const handle = await centerOf(page, HANDLE);

  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x, handle.y + 10, { steps: 3 });
  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true'
  );
  await page.mouse.move(to.x, to.y, { steps: 15 });
  await page.mouse.up();
  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true'
  );
};

const setParent = async (page: Page, parent: string | null): Promise<void> => {
  await page.evaluate((id) => window.blokInstance?.blocks.setBlockParent('a', id), parent);
};

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

for (const { name, box } of KINDS) {
  test.describe(`empty line of a ${name}`, () => {
    test('goes when Tab moves a block in, and comes back when Shift+Tab moves it out', async ({ page }) => {
      await createBlok(page, [box([]), paragraph('a'), paragraph('z')]);
      await expect(page.locator(LINE)).toBeVisible();

      await page.locator(titleOf('a')).click();
      await page.keyboard.press('Tab');
      expect(await parentOfA(page)).toBe('box');
      await expect(page.locator(LINE)).toBeHidden();

      await page.keyboard.press('Shift+Tab');
      expect(await parentOfA(page)).toBeNull();
      await expect(page.locator(LINE)).toBeVisible();
    });

    test('comes when Shift+Tab moves the last child out', async ({ page }) => {
      await createBlok(page, [box(['a']), paragraph('a', 'box'), paragraph('z')]);
      await expect(page.locator(LINE)).toBeHidden();

      await page.locator(titleOf('a')).click();
      await page.keyboard.press('Shift+Tab');
      expect(await parentOfA(page)).toBeNull();
      await expect(page.locator(LINE)).toBeVisible();
    });

    test('goes when a block is dragged onto it', async ({ page }) => {
      await createBlok(page, [box([]), paragraph('y'), paragraph('a'), paragraph('z')]);
      await expect(page.locator(LINE)).toBeVisible();

      await dragA(page, await centerOf(page, LINE));
      expect(await parentOfA(page)).toBe('box');
      await expect(page.locator(LINE)).toBeHidden();
    });

    test('comes when the last child is dragged out', async ({ page }) => {
      await createBlok(page, [box(['a']), paragraph('a', 'box'), paragraph('y'), paragraph('z')]);
      await expect(page.locator(LINE)).toBeHidden();

      const last = await centerOf(page, titleOf('z'));

      await dragA(page, { x: last.x, y: last.bottom - 2 });
      expect(await parentOfA(page)).toBeNull();
      await expect(page.locator(LINE)).toBeVisible();
    });

    test('follows a program that moves a block in and out', async ({ page }) => {
      await createBlok(page, [box([]), paragraph('a'), paragraph('z')]);

      await setParent(page, 'box');
      expect(await parentOfA(page)).toBe('box');
      await expect(page.locator(LINE)).toBeHidden();

      await setParent(page, null);
      expect(await parentOfA(page)).toBeNull();
      await expect(page.locator(LINE)).toBeVisible();
    });
  });
}
