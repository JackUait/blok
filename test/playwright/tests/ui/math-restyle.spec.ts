// spec: a key typed into the equation editor restyles the equation and its editor, not the page
import type { Page } from '@playwright/test';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { countStyled } from '../helpers/style-trace';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/** An equation over 300 paragraphs: restyling the page whole costs about 1,500 styles. */
const mountLongPage = async (page: Page): Promise<void> => {
  await page.evaluate(async () => {
    const win = window as unknown as {
      Blok: new (config: unknown) => { isReady: Promise<void> };
      BlokBlockEquation: unknown;
    };
    const holder = document.createElement('div');
    const paragraphs = Array.from({ length: 300 }, (_, index) => ({ type: 'paragraph', data: { text: `Line ${index}` } }));

    holder.id = 'blok';
    document.body.append(holder);
    const blok = new win.Blok({
      holder,
      tools: { math: { class: win.BlokBlockEquation } },
      data: { blocks: [{ type: 'math', data: { latex: 'a^2 + b^2' } }, ...paragraphs] },
    });

    await blok.isReady;
  });
  await page.locator('[data-blok-math-body] annotation').waitFor({ state: 'attached' });
};

const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

const pageSize = (page: Page): Promise<number> => page.evaluate(() => document.querySelectorAll('*').length);

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test('a key typed into the equation editor restyles the equation and the editor only', async ({ page }) => {
  await mountLongPage(page);
  const size = await pageSize(page);

  expect(size).toBeGreaterThan(1500);

  await page.locator('[data-blok-math-card]').click();
  const field = page.getByRole('textbox', { name: 'Equation (LaTeX)' });

  await expect(field).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => window.getSelection()?.isCollapsed)).toBe(true);
  await settle(page);

  const styled = await countStyled(page, async () => {
    await page.keyboard.type('+');
    await expect(page.locator('[data-blok-math-body] annotation')).toHaveText('a^2 + b^2+');
    await settle(page);
  });
  const own = await page.evaluate(() =>
    document.querySelectorAll('[data-blok-math-card], [data-blok-math-card] *, [data-blok-math-editor], [data-blok-math-editor] *').length);

  // A key restyles in up to three passes (the field, its highlight, the redrawn formula), each over these parts only.
  expect(styled).toBeLessThan(own * 3);
  expect(styled).toBeLessThan(size * 0.15);
});
