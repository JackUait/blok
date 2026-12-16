// test/playwright/tests/tools/checklist-notion-look.spec.ts

import type { Page } from '@playwright/test';
import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * The to-do box as measured in Notion: 16px, 4px past the paragraph text edge,
 * text 30px past it, and read-only looking the same as editable.
 */

const HOLDER_ID = 'blok';
const BOX = `${BLOK_INTERFACE_SELECTOR} [data-list-style="checklist"] input[type="checkbox"]`;

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const create = async (page: Page, readOnly: boolean): Promise<void> => {
  await page.evaluate(async ({ holder, ro }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({
      holder,
      readOnly: ro,
      data: {
        blocks: [
          { type: 'list', data: { style: 'checklist', text: 'Open', checked: false } },
          { type: 'list', data: { style: 'checklist', text: 'Done', checked: true } },
          { type: 'list', data: { style: 'checklist', text: '' } },
          { type: 'paragraph', data: { text: 'Plain paragraph' } },
        ],
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, ro: readOnly });
};

const textLeft = async (page: Page, text: string): Promise<number> =>
  page.getByText(text, { exact: true }).evaluate((el) => {
    const range = document.createRange();

    range.selectNodeContents(el);

    return range.getClientRects()[0].left;
  });

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test('the box is 16px, 4px past the paragraph edge, and the text starts 30px in', async ({ page }) => {
  await create(page, false);

  const box = await page.locator(BOX).first().boundingBox();
  const paragraph = await textLeft(page, 'Plain paragraph');
  const text = await textLeft(page, 'Open');

  expect(box?.width).toBe(16);
  expect(box?.height).toBe(16);
  expect((box?.x ?? 0) - paragraph).toBeCloseTo(4, 1);
  expect(text - paragraph).toBeCloseTo(30, 1);
});

test('read-only boxes look the same as editable ones', async ({ page }) => {
  const paint = async (): Promise<string[]> => page.locator(BOX).evaluateAll(boxes => boxes.map((el) => {
    const style = getComputedStyle(el);

    return [style.backgroundColor, style.borderTopColor, style.borderTopWidth, style.opacity, style.backgroundImage].join(' | ');
  }));

  await create(page, false);
  const editable = await paint();

  await create(page, true);

  expect(await paint()).toEqual(editable);
});

test('an empty to-do keeps its height in read-only mode', async ({ page }) => {
  const emptyRowHeight = async (): Promise<number | undefined> =>
    (await page.locator(`${BLOK_INTERFACE_SELECTOR} [data-list-style="checklist"]`).nth(2).boundingBox())?.height;

  await create(page, false);
  const editable = await emptyRowHeight();

  await create(page, true);

  expect(await emptyRowHeight()).toBe(editable);
});

test('an empty checked to-do shows a struck space when the caret is elsewhere, as Notion does', async ({ page }) => {
  await page.evaluate(async (holder) => {
    await window.blokInstance?.destroy?.();
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({
      holder,
      data: {
        blocks: [
          { type: 'list', data: { style: 'checklist', text: '', checked: true } },
          { type: 'paragraph', data: { text: 'Plain paragraph' } },
        ],
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, HOLDER_ID);

  const text = page.locator(`${BLOK_INTERFACE_SELECTOR} [data-list-style="checklist"] [contenteditable]`).first();
  const mark = async (): Promise<{ content: string; deco: string }> => text.evaluate((el) => ({
    content: getComputedStyle(el, '::before').content,
    deco: getComputedStyle(el).textDecorationLine,
  }));

  const resting = await mark();

  expect(resting.content).toBe('"\u00a0"');
  expect(resting.deco).toBe('line-through');

  await text.click();

  const focused = await text.evaluate((el) => {
    const before = getComputedStyle(el, '::before');

    return { content: before.content, deco: before.textDecorationLine };
  });

  // Notion strikes the "Type @" placeholder of a checked to-do too.
  expect(focused.content).toBe('"Type @ to assign or add a due date"');
  expect(focused.deco).toBe('line-through');
});
