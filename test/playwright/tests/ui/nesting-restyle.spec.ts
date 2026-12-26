// spec: a new nesting depth restyles the block's holder, not everything inside the block
import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { countStyled } from '../helpers/style-trace';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const WORDS = 600;

test.beforeAll(ensureBlokBundleBuilt);

test('Tab restyles a small part of a long line with many marks', async ({ page }) => {
  await gotoTestPage(page);
  await page.evaluate(async (text) => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({
      holder,
      data: { blocks: [{ id: 'a', type: 'paragraph', data: { text: 'Parent' } }, { id: 'b', type: 'paragraph', data: { text } }] },
    });
    await window.blokInstance.isReady;
  }, Array.from({ length: WORDS }, (_, at) => `<b>w${at}</b>`).join(' '));

  const block = page.locator('[data-blok-id="b"]');

  await block.getByText('w0', { exact: true }).click();
  // The first Tab warms up what a key press loads.
  await page.keyboard.press('Tab');
  await expect(block).toHaveAttribute('data-blok-depth', '1');
  await page.keyboard.press('Shift+Tab');
  await expect(block).toHaveAttribute('data-blok-depth', '0');

  const styled = await countStyled(page, async () => {
    await page.keyboard.press('Tab');
    await expect(block).toHaveAttribute('data-blok-depth', '1');
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  });

  expect(styled).toBeLessThan(WORDS / 2);
});
