import type { Page } from '@playwright/test';
import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    editors?: Blok[];
  }
}

const TOGGLE_ALL = process.platform === 'darwin' ? 'Meta+Alt+KeyT' : 'Control+Alt+KeyT';

/** Two editors on one page, each with one closed toggle. */
const mountTwo = async (page: Page): Promise<void> => {
  await page.evaluate(async () => {
    window.editors = [];
    for (const name of ['first', 'second']) {
      const host = document.createElement('div');

      host.id = name;
      host.style.width = '650px';
      document.body.appendChild(host);

      const blok = new window.Blok({
        holder: name,
        data: { blocks: [
          { id: `${name}-t`, type: 'toggle', data: { text: `The ${name} toggle` } },
          { id: `${name}-p`, type: 'paragraph', data: { text: `A line in the ${name} editor` } },
        ] },
      });

      window.editors.push(blok);
      await blok.isReady;
    }
  });
};

const toggleOf = (page: Page, editor: string) => page.locator(`[data-blok-id="${editor}-t"] [data-blok-toggle-open]`).first();

test.describe('Cmd+Alt+T with two editors on one page', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test('the key in the first editor opens its toggles, not the second editor\'s', async ({ page }) => {
    await gotoTestPage(page);
    await mountTwo(page);

    await page.getByText('A line in the first editor').click();
    await page.keyboard.press(TOGGLE_ALL);

    await expect(toggleOf(page, 'first')).toHaveAttribute('data-blok-toggle-open', 'true');
    await expect(toggleOf(page, 'second')).toHaveAttribute('data-blok-toggle-open', 'false');
  });

  test('a block selection in the first editor takes the key', async ({ page }) => {
    await gotoTestPage(page);
    await mountTwo(page);

    await page.getByText('A line in the first editor').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(1);
    await page.keyboard.press(TOGGLE_ALL);

    await expect(toggleOf(page, 'first')).toHaveAttribute('data-blok-toggle-open', 'true');
    await expect(toggleOf(page, 'second')).toHaveAttribute('data-blok-toggle-open', 'false');
  });

  test('destroying the second editor leaves the first working', async ({ page }) => {
    await gotoTestPage(page);
    await mountTwo(page);

    await page.evaluate(() => window.editors?.[1]?.destroy());
    await page.getByText('A line in the first editor').click();
    await page.keyboard.press(TOGGLE_ALL);

    await expect(toggleOf(page, 'first')).toHaveAttribute('data-blok-toggle-open', 'true');
  });
});
