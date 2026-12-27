import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, openBlok } from '../helpers/touch';

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const LONG = 'A line that is long enough to fill the whole width of the phone and to go on over the next one';
const blocks = [LONG, 'Short line', LONG, 'Last line'].map((text, at) => ({ id: `b${at}`, type: 'paragraph', data: { text } }));

/** Text lines, of any block, that the block buttons lie on. */
const covered = (page: Page): Promise<string[]> => page.evaluate(() => {
  const buttons = [...document.querySelectorAll('[data-blok-testid="plus-button"], [data-blok-testid="settings-toggler"]')].map((one) => one.getBoundingClientRect());

  return [...document.querySelectorAll('[data-blok-testid="block-wrapper"] [contenteditable="true"]')].flatMap((text) => {
    const range = document.createRange();

    range.selectNodeContents(text);

    return [...range.getClientRects()]
      .filter((line) => buttons.some((box) => box.width > 0 && line.left < box.right - 1 && line.right > box.left + 1 && line.top + 4 < box.bottom && line.bottom - 4 > box.top))
      .map(() => text.textContent?.slice(0, 12) ?? '');
  });
});

test.describe('by touch', () => {
  test.use(PHONE);

  test('a tap in text shows no buttons beside the line, the bar has them', async ({ page }) => {
    await openBlok(page, blocks, 80);
    await page.locator('[data-blok-id="b1"] [contenteditable="true"]').tap();
    await expect(page.locator('[data-blok-mobile-bar]')).toBeVisible();
    await expect(page.getByTestId('settings-toggler')).toBeHidden();
    await expect(page.getByTestId('plus-button')).toBeHidden();
  });

  test('a block may still be added under one that has no text', async ({ page }) => {
    await openBlok(page, [{ id: 'rule', type: 'divider', data: {} }, ...blocks]);
    await page.locator('[data-blok-id="rule"]').tap();
    await page.getByRole('menuitem', { name: 'Insert below' }).tap();
    await page.getByRole('option', { name: 'Quote', exact: true }).tap();
    await expect.poll(async () => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map(({ type }) => type)))
      .toEqual(['divider', 'quote', 'paragraph', 'paragraph', 'paragraph', 'paragraph']);
  });
});

test.describe('in a narrow window with a mouse', () => {
  test.use({ viewport: PHONE.viewport });

  for (const [where, side] of [['no margin', 16], ['a margin beside the text', 80]] as const) {
    for (const id of ['b1', 'b2']) {
      test(`with ${where} the buttons of ${id} cover no text and stay in the window`, async ({ page }) => {
        await openBlok(page, blocks, side);
        await page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).click();
        const handle = page.getByTestId('settings-toggler');

        await expect(handle).toBeVisible();
        await expect.poll(() => covered(page)).toEqual([]);
        const box = await page.getByTestId('plus-button').boundingBox();
        const end = await handle.boundingBox();

        expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
        expect((end?.x ?? 999) + (end?.width ?? 0)).toBeLessThanOrEqual(390);

        await handle.click();
        await expect(page.getByRole('menuitem', { name: /Delete/ })).toBeVisible();
      });
    }
  }
});
