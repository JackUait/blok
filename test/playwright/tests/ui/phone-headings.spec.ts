import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, openBlok } from '../helpers/touch';

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const BLOCKS = [
  { id: 'text', type: 'paragraph', data: { text: 'Text' } },
  ...[1, 2, 3, 4].map((level) => ({ id: `h${level}`, type: 'header', data: { text: `Heading ${level}`, level } })),
];

/** Font size and block height of the four levels. */
const measure = (page: Page): Promise<number[][]> => page.evaluate(() => [1, 2, 3, 4].map((level) => {
  const block = document.querySelector(`[data-blok-id="h${level}"]`);
  const text = block?.querySelector('[data-blok-heading-level]');

  return block && text ? [parseFloat(getComputedStyle(text).fontSize), block.getBoundingClientRect().height] : [];
}));

test.describe('on a phone', () => {
  test.use(PHONE);

  test('the four levels have the phone sizes and block heights', async ({ page }) => {
    await openBlok(page, BLOCKS, 0);
    const seen = await measure(page);

    for (const [at, [size, height]] of [[24, 71.2], [20, 62], [18.72, 56.3], [17.6, 50.9]].entries()) {
      expect(seen[at][0], `size of level ${at + 1}`).toBeCloseTo(size, 1);
      expect(Math.abs(seen[at][1] - height), `height of level ${at + 1}: ${seen[at][1]}, not ${height}`).toBeLessThanOrEqual(0.5);
    }
  });

  test('a size the host sets still wins', async ({ page }) => {
    await openBlok(page, BLOCKS, 0);
    await page.addStyleTag({ content: '[data-blok-interface] { --blok-heading-1-font-size: 40px }' });
    expect((await measure(page))[0][0]).toBe(40);
  });
});

test('a desktop keeps 30, 24, 20 and 18', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openBlok(page, BLOCKS, 0);
  expect((await measure(page)).map(([size]) => size)).toEqual([30, 24, 20, 18]);
});
