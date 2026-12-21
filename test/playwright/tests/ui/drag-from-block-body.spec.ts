// A press on a block's body (a picture, a divider row, a callout's padding)
// that moves drags the block, as in Notion. A plain click keeps its own job.

import type { Locator, Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';
const SAMPLE_IMAGE_URL = 'http://localhost:4444/test/playwright/fixtures/image/shot.png';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

const createBlok = async (page: Page, data: OutputData): Promise<void> => {
  await page.evaluate(async ({ holder, initialData }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: initialData });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialData: data });
};

const savedIds = async (page: Page): Promise<string[]> =>
  page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map((block) => block.id ?? '') ?? []);

const selectedIds = async (page: Page): Promise<string[]> =>
  page.evaluate(() => Array.from(document.querySelectorAll('[data-blok-selected="true"]'), (el) => el.getAttribute('data-blok-id') ?? ''));

const centre = async (locator: Locator): Promise<{ x: number; y: number }> => {
  const box = await locator.boundingBox();

  if (box === null) {
    throw new Error('no box');
  }

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** Press at `from`, move past the drag threshold to the bottom of `onto`, release. */
const dragTo = async (page: Page, from: { x: number; y: number }, onto: Locator): Promise<void> => {
  const box = await onto.boundingBox();

  if (box === null) {
    throw new Error('no target box');
  }

  await page.mouse.move(from.x, from.y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + 20, { steps: 4 });
  await page.mouse.move(box.x + 40, box.y + box.height - 3, { steps: 10 });
  await page.mouse.up();
};

const block = (page: Page, id: string): Locator => page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-id="${id}"]`);

test('a press on a divider row drags the divider, and only the divider ends selected', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { id: 'p0', type: 'paragraph', data: { text: 'Top' } },
      { id: 'dv', type: 'divider', data: {} },
      { id: 'p1', type: 'paragraph', data: { text: 'Middle' } },
      { id: 'p2', type: 'paragraph', data: { text: 'Bottom' } },
    ],
  });

  await dragTo(page, await centre(block(page, 'dv').locator('[data-blok-tool="divider"]')), block(page, 'p2'));

  await expect.poll(() => savedIds(page)).toEqual(['p0', 'p1', 'p2', 'dv']);
  expect(await selectedIds(page)).toEqual(['dv']);
});

test('a press on a callout\'s padding drags the callout; a press on its text does not', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { id: 'co', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['co-p'] },
      { id: 'co-p', type: 'paragraph', parent: 'co', data: { text: 'Callout text' } },
      { id: 'p1', type: 'paragraph', data: { text: 'After one' } },
      { id: 'p2', type: 'paragraph', data: { text: 'After two' } },
    ],
  });

  const text = block(page, 'co-p').locator('[contenteditable]');

  await dragTo(page, await centre(text), block(page, 'p2'));
  await expect.poll(() => savedIds(page)).toEqual(['co', 'co-p', 'p1', 'p2']);

  const card = await block(page, 'co').locator('[data-blok-tool="callout"]').boundingBox();

  if (card === null) {
    throw new Error('no card');
  }

  await dragTo(page, { x: card.x + 6, y: card.y + card.height / 2 }, block(page, 'p2'));
  await expect.poll(() => savedIds(page)).toEqual(['p1', 'p2', 'co', 'co-p']);
});

test('a press on a picture that moves drags the image; a click still opens the preview', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { id: 'im', type: 'image', data: { url: SAMPLE_IMAGE_URL, alt: 'pic' } },
      { id: 'p1', type: 'paragraph', data: { text: 'After one' } },
      { id: 'p2', type: 'paragraph', data: { text: 'After two' } },
    ],
  });

  const picture = block(page, 'im').getByAltText('pic');

  await expect(picture).toBeVisible();
  await dragTo(page, await centre(picture), block(page, 'p2'));

  await expect.poll(() => savedIds(page)).toEqual(['p1', 'p2', 'im']);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await picture.click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

// Notion's backdrop (r8 item 7): the release off the menu closes it; a release on the menu would keep it open.
test('with the block menu open, a press-drag-release on another block\'s handle spot closes the menu and drags nothing', async ({ page }) => {
  const ids = Array.from({ length: 10 }, (_, index) => `p${index}`);

  await createBlok(page, { blocks: ids.map((id) => ({ id, type: 'paragraph', data: { text: `Line ${id}` } })) });
  await block(page, 'p0').hover();

  const handle = page.getByTestId('settings-toggler');
  const handleBox = await handle.boundingBox();
  const menu = page.getByTestId('block-tunes-popover').getByTestId('popover-container');

  await handle.click();
  await expect(menu).toBeVisible();

  const last = await block(page, 'p9').boundingBox();
  const menuBox = await menu.boundingBox();

  if (handleBox === null || last === null || menuBox === null) {
    throw new Error('no box');
  }

  // The spot must be outside the open menu, or the press would be inside it.
  expect(last.y).toBeGreaterThan(menuBox.y + menuBox.height);

  const spot = { x: handleBox.x + handleBox.width / 2, y: last.y + last.height / 2 };

  await page.mouse.move(spot.x, spot.y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.move(menuBox.x + menuBox.width + 120, spot.y - 120, { steps: 8 });

  expect(await page.evaluate(() => document.querySelector('[data-blok-dragging="true"]') !== null)).toBe(false);

  await page.mouse.up();

  await expect(menu).toBeHidden();
  expect(await savedIds(page)).toEqual(ids);
});

test('a callout\'s padding shows a text cursor, as Notion\'s; its child text keeps its own', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { id: 'co', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['co-p', 'co-dv'] },
      { id: 'co-p', type: 'paragraph', parent: 'co', data: { text: 'Callout text' } },
      { id: 'co-dv', type: 'divider', parent: 'co', data: {} },
    ],
  });

  const card = await block(page, 'co').locator('[data-blok-tool="callout"]').boundingBox();

  if (card === null) {
    throw new Error('no card');
  }

  const cursorAt = (x: number, y: number): Promise<string> => page.evaluate(([px, py]) => {
    const element = document.elementFromPoint(px, py);

    return element === null ? '' : getComputedStyle(element).cursor;
  }, [x, y]);

  expect(await cursorAt(card.x + 6, card.y + card.height / 2)).toBe('text');
  expect(await cursorAt(card.x + 200, card.y + card.height - 4)).toBe('text');

  const divider = await block(page, 'co-dv').locator('[data-blok-tool="divider"]').boundingBox();

  if (divider === null) {
    throw new Error('no divider');
  }

  expect(await cursorAt(divider.x + divider.width / 2, divider.y + divider.height / 2)).not.toBe('text');
});
