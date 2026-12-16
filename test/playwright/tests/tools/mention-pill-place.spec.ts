import type { Page } from '@playwright/test';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { ensureBlokBundleBuilt, HOLDER_ID, resetBlok } from './columns-blocks/_helpers';

/**
 * The "@" and "/" pills and the "@" menu's spot, measured in Notion 2026-12-16:
 * the pill is an outline 5.5px around the text, so the text never moves; the
 * "@" menu's card starts 7.62px left of the "@" and 9.5px under the line.
 */

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const createEditor = async (page: Page): Promise<void> => {
  await resetBlok(page);
  await page.evaluate(async ({ holder }) => {
    document.getElementById(holder)?.style.setProperty('margin-top', '120px');
    const blok = new window.Blok({
      holder,
      people: { list: () => [{ id: 'u-ada', name: 'Ada Lovelace' }] },
      data: { blocks: [
        { id: 'ref', type: 'paragraph', data: { text: 'Reference' } },
        { id: 'target', type: 'paragraph', data: { text: '' } },
      ] },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID });
};

/** The first character's box, in the viewport. */
const firstCharBox = (page: Page, index: number): Promise<{ x: number; y: number; height: number }> =>
  page.locator('[data-blok-element-content] [contenteditable="true"]').nth(index).evaluate((host) => {
    const text = document.createTreeWalker(host, NodeFilter.SHOW_TEXT).nextNode();

    if (text === null) {
      throw new Error('no text');
    }
    const range = document.createRange();

    range.setStart(text, 0);
    range.setEnd(text, 1);
    const box = range.getBoundingClientRect();

    return { x: box.x, y: box.y, height: box.height };
  });

const typeOnEmptyLine = async (page: Page, text: string): Promise<void> => {
  await page.locator('[data-blok-element-content] [contenteditable="true"]').nth(1).click();
  await page.keyboard.type(text);
};

test.describe('mention and slash pills', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await createEditor(page);
  });

  for (const trigger of ['@', '/']) {
    test(`"${trigger}" stays where the line's text starts when its pill appears`, async ({ page }) => {
      await typeOnEmptyLine(page, trigger);
      await expect(page.locator('[data-blok-slash-search]')).toHaveCount(1);

      const reference = await firstCharBox(page, 0);
      const typed = await firstCharBox(page, 1);

      expect(Math.abs(typed.x - reference.x)).toBeLessThan(0.5);
    });
  }

  test('the pill reaches 5.5px past a paragraph\'s text and 3px past its line', async ({ page }) => {
    await typeOnEmptyLine(page, '@');
    const pill = page.locator('[data-blok-slash-search]');

    await expect(pill).toHaveCount(1);
    const paint = await pill.evaluate((host) => {
      const before = getComputedStyle(host, '::before');

      return { left: before.left, right: before.right, height: before.height, lineHeight: getComputedStyle(host).lineHeight };
    });

    // A paragraph's text sits 2px inside its editable, so 3.5px more is Notion's 5.5px.
    expect(paint.left).toBe('-3.5px');
    expect(paint.right).toBe('-3.5px');
    expect(parseFloat(paint.height)).toBeCloseTo(parseFloat(paint.lineHeight) + 6, 1);
  });

  test('the "@" menu opens 7.62px left of the "@" and 9.5px under the line', async ({ page }) => {
    await typeOnEmptyLine(page, '@');
    const card = page.locator('[data-blok-popover-container]').filter({ has: page.locator('[data-blok-testid="page-picker-person"]') });

    await expect(card).toBeVisible();
    const at = await firstCharBox(page, 1);
    const lineHeight = await page.locator('[data-blok-slash-search]').evaluate((host) => parseFloat(getComputedStyle(host).lineHeight));
    const lineBottom = at.y + at.height / 2 + lineHeight / 2;

    await expect.poll(async () => {
      const box = await card.boundingBox();

      return box !== null && Math.abs(box.x - at.x + 7.62) < 0.5 && Math.abs(box.y - lineBottom - 9.5) < 0.5;
    }).toBe(true);
  });
});
