import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * The to-do box is Notion's 16x16, 4px in from the text edge (USER 2026-12-15,
 * notion-live.json hover-inline). The text still starts 30px in.
 */

const HOLDER_ID = 'blok';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

const createBlok = async (page: Page, data: OutputData): Promise<void> => {
  await page.evaluate(async ({ holder, initialData }) => {
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);
    const blok = new window.Blok({ holder, data: initialData });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialData: data });
};

/** Left edge of the first glyph of a text. */
const textLeft = (page: Page, text: string): Promise<number> => page.evaluate((needle) => {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.textContent === needle) {
      const range = document.createRange();

      range.setStart(node, 0);
      range.setEnd(node, 1);

      return range.getBoundingClientRect().left;
    }
  }
  throw new Error(`no text ${needle}`);
}, text);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test('the to-do box is 16px, 4px in from the text edge, the text 30px in', async ({ page }) => {
  await createBlok(page, { blocks: [
    { type: 'paragraph', data: { text: 'Edge' } },
    { type: 'list', data: { style: 'checklist', text: 'Task', checked: false } },
  ] });
  const edge = await textLeft(page, 'Edge');
  const box = await page.getByRole('checkbox').first().boundingBox();

  if (box === null) {
    throw new Error('no checkbox');
  }
  expect(box.width).toBeCloseTo(16, 1);
  expect(box.height).toBeCloseTo(16, 1);
  expect(box.x).toBeCloseTo(edge + 4, 0);
  expect(await textLeft(page, 'Task')).toBeCloseTo(edge + 30, 0);
});
