import type { Locator, Page } from '@playwright/test';

import type { Blok, BlockToolConstructable } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HEADINGS = ['header-1', 'header-2', 'header-3', 'header-4', 'header-5', 'header-6'];

const mount = async (page: Page, levels?: number[]): Promise<void> => {
  await gotoTestPage(page);
  await page.evaluate(async (headingLevels) => {
    localStorage.removeItem('blok-recent-blocks');
    const holder = document.createElement('div');
    const { defaultBlockTools } = window as unknown as { defaultBlockTools: Record<string, { class: BlockToolConstructable }> };

    document.body.append(holder);
    window.blokInstance = new window.Blok({
      holder,
      ...(headingLevels === undefined ? {} : { tools: { header: { class: defaultBlockTools.header.class, config: { levels: headingLevels } } } }),
      data: { blocks: [{ type: 'paragraph', data: { text: '' } }] },
    });
    await window.blokInstance.isReady;
  }, levels);
};

const menuOf = (page: Page): Locator => page.getByTestId('toolbox-popover');

const openInLastBlock = async (page: Page): Promise<Locator> => {
  await page.getByTestId('block-wrapper').last().locator('[contenteditable="true"]').click();
  await page.keyboard.type('/');
  await expect(menuOf(page)).toHaveAttribute('data-blok-popover-opened', 'true');

  return menuOf(page);
};

const visibleNames = (menu: Locator, start: string): Promise<string[]> => menu.locator(`[data-blok-item-name^="${start}"]:visible`)
  .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-blok-item-name') ?? ''));

test.describe('Insert menu groups', () => {
  test.beforeAll(ensureBlokBundleBuilt);

  test('heading levels 5 and 6 show only for a search', async ({ page }) => {
    await mount(page);
    const menu = await openInLastBlock(page);

    expect(await visibleNames(menu, 'header-')).toEqual(HEADINGS.slice(0, 4));
    await page.keyboard.type('heading');
    await expect.poll(() => visibleNames(menu, 'header-')).toEqual(HEADINGS);
  });

  test('a host that names its levels sees each of them', async ({ page }) => {
    await mount(page, [2, 5]);
    const menu = await openInLastBlock(page);

    expect(await visibleNames(menu, 'header-')).toEqual(['header-2', 'header-5']);
  });

  test('the last pick leads the next menu, and leaves while a query is typed', async ({ page }) => {
    await mount(page);
    const menu = await openInLastBlock(page);

    expect(await visibleNames(menu, 'suggested-')).toEqual([]);
    await menu.locator('[data-blok-item-name="header-2"]').click();
    await expect(menu).not.toHaveAttribute('data-blok-popover-opened', 'true');
    // The closed menu is rebuilt when the browser is idle.
    await expect(menu.locator('[data-blok-item-name="suggested-header-2"]')).toHaveCount(1);
    await page.keyboard.type('Title');
    await page.keyboard.press('Enter');

    const next = await openInLastBlock(page);

    expect(await visibleNames(next, 'suggested-')).toEqual(['suggested-header-2']);
    await expect(next.getByTestId('toolbox-section-title').first()).toHaveText('Suggested');
    await page.keyboard.type('head');
    await expect.poll(() => visibleNames(next, 'suggested-')).toEqual([]);
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Backspace');
    }
    await expect.poll(() => visibleNames(next, 'suggested-')).toEqual(['suggested-header-2']);

    await next.locator('[data-blok-item-name="suggested-header-2"]').click();
    await expect(page.locator('[data-blok-component="header"]')).toHaveCount(2);
  });
});
