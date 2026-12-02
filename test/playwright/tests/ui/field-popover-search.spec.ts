import { expect, test } from '@playwright/test';
import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expectBlokField } from '../helpers/field';
import { gotoTestPage } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

const CODE = 'const field = 1;';

test.beforeAll(ensureBlokBundleBuilt);

for (const [theme, width] of [['light', 1280], ['dark', 1280]] as const) {
  test.describe(`${theme}, ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test.beforeEach(async ({ page }) => {
      await gotoTestPage(page);
      await page.evaluate(async code => {
        const holder = document.createElement('div');

        holder.style.cssText = 'max-width:650px;margin:200px auto 0';
        document.body.appendChild(holder);
        window.blokInstance = new window.Blok({
          holder,
          data: { blocks: [{ type: 'code', data: { code, language: 'javascript' } }] },
        });
        await window.blokInstance.isReady;
      }, CODE);
      await page.evaluate(value => document.documentElement.setAttribute('data-blok-theme', value), theme);
    });

    // "Turn into" lost its search field in c2965ab9; the code language picker still has one.
    test('the code language search is the shared search field', async ({ page }) => {
      await page.getByTestId('code-content').hover();
      await page.getByTestId('code-language-btn').click();
      const field = page.getByTestId('popover-container')
        .filter({ has: page.getByRole('menuitemradio', { name: /JavaScript/ }) }).last()
        .getByTestId('popover-search-field');

      await expect(field).toBeVisible();
      await expectBlokField(field, field.getByRole('combobox'), 'search', { radius: '7px' });
    });
  });
}
