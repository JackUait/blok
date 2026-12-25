import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, openBlok } from '../helpers/touch';

const LINE = [{ id: 'a', type: 'paragraph', data: { text: 'Words enough to fill the whole width of the phone, and then to go on over the next line of it' } }];

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.describe('on a phone', () => {
  test.use(PHONE);

  for (const width of [390, 360]) {
    test(`text starts 26 from the window and ends 26 before it, at ${width}, editing or not`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await openBlok(page, LINE, 0);
      const edges = (): Promise<number[]> => page.locator('[data-blok-id="a"] [contenteditable]').evaluate((node) => {
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);

        return [box.left + parseFloat(style.paddingLeft), box.right - parseFloat(style.paddingRight)];
      });

      expect(await edges()).toEqual([26, width - 26]);
      await page.evaluate(() => window.blokInstance?.readOnly.set(true));
      expect(await edges()).toEqual([26, width - 26]);
    });
  }

  test('a face beside a block fits in the space', async ({ page }) => {
    await openBlok(page, LINE, 0);
    await page.addStyleTag({ path: resolve(__dirname, '../../../../src/styles/presence.css') });
    const room = await page.locator('[data-blok-redactor]').evaluate((node) => {
      const style = getComputedStyle(node);
      const px = (name: string): number => parseFloat(style.getPropertyValue(name));

      return px('--blok-editor-gutter-start') - px('--blok-presence-face-size') - px('--blok-presence-gap');
    });

    expect(room).toBeGreaterThanOrEqual(0);
  });
});

test('a desktop keeps 56 at the start and nothing at the end', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openBlok(page, LINE, 0);
  await expect(page.locator('[data-blok-redactor]')).toHaveCSS('padding-left', '56px');
  await expect(page.locator('[data-blok-redactor]')).toHaveCSS('padding-right', '0px');
});
