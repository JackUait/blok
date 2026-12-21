import { expect, gotoTestPage, test } from '../helpers/shared-page';

const IMAGE_URL = '/test/playwright/fixtures/image/shot.png';
/** Black at 0.4, as rgba() or as the srgb form a relative colour serializes to. */
const BLACK_04 = /^(rgba\(0, 0, 0, 0\.4\)|color\(srgb 0 0 0 \/ 0\.4\))$/;

test.describe('page cover reposition hint', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  // r9-audit-media cover-page-reposition: Notion's pill is rgba(0, 0, 0, 0.4).
  test('is black at 0.4, as Notion\'s', async ({ page }) => {
    await page.evaluate(async (url) => {
      const win = window as unknown as {
        Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => Promise<void> | void };
        blokInstance?: { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      };

      await win.blokInstance?.destroy?.();
      document.getElementById('blok')?.remove();
      const holder = document.createElement('div');

      holder.id = 'blok';
      holder.style.cssText = 'max-width:650px;margin:200px auto 0';
      document.body.appendChild(holder);
      win.blokInstance = new win.Blok({
        holder,
        pageTitle: { cover: true },
        data: { title: 'Plans', cover: { type: 'image', url }, blocks: [{ type: 'paragraph', data: { text: 'Body' } }] },
      });
      await win.blokInstance.isReady;
    }, IMAGE_URL);

    await page.getByTestId('page-cover').hover();
    await page.getByTestId('page-cover-reposition').click();

    await expect(page.getByText('Drag image to reposition')).toHaveCSS('background-color', BLACK_04);
  });
});
