import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, openBlok } from '../helpers/touch';

test.use(PHONE);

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

for (const [where, side] of [['no margin', 16], ['a margin beside the text', 80]] as const) {
  for (const id of ['b1', 'b2']) {
    test(`with ${where} the buttons of ${id} cover no text and stay in the window`, async ({ page }) => {
      await openBlok(page, blocks, side);
      await page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).tap();
      const handle = page.getByTestId('settings-toggler');

      await expect(handle).toBeVisible();
      await expect.poll(() => covered(page)).toEqual([]);
      const box = await page.getByTestId('plus-button').boundingBox();
      const end = await handle.boundingBox();

      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((end?.x ?? 999) + (end?.width ?? 0)).toBeLessThanOrEqual(390);

      await handle.tap();
      await expect(page.getByRole('menuitem', { name: /Delete/ })).toBeVisible();
    });
  }
}

test('the first quick click of a mouse on the arrow of a toggle opens it: the buttons that come do not lie over it', async ({ page }) => {
  await openBlok(page, [
    { id: 't0', type: 'toggle', data: { text: 'Fold' }, content: ['c0'] },
    { id: 'c0', type: 'paragraph', parent: 't0', data: { text: 'Inside' } },
  ], 16);
  const arrow = page.locator('[data-blok-toggle-arrow]');
  const was = await arrow.getAttribute('aria-expanded');

  // The browser asks for the place of the press and of the release with no frame between them.
  await arrow.click();
  await expect(page.getByTestId('settings-toggler')).toBeVisible();
  await expect(arrow).toHaveAttribute('aria-expanded', was === 'true' ? 'false' : 'true');
});
