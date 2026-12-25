import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import type { Blok } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { selectAllInEditable } from '../helpers/selection';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const mount = async (page: Page, theme: string, width: number): Promise<void> => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (mode) => {
    document.documentElement.setAttribute('data-blok-theme', mode);
    document.body.style.background = mode === 'dark' ? '#191919' : '#fff';
    localStorage.setItem('blok-recent-blocks', JSON.stringify(['callout', 'header-2', 'table', 'quote']));
    localStorage.setItem('blok-recent-colors', JSON.stringify([['red', 'bg'], ['pink', 'bg'], ['blue', 'text'], ['green', 'bg'], ['yellow', 'text'], ['gray', 'bg']]
      .map(([name, field]) => ({ name, field }))));
    const holder = document.createElement('div');

    holder.style.cssText = 'max-width:650px;margin:40px auto;padding:0 8px';
    document.body.append(holder);
    window.blokInstance = new window.Blok({ holder, theme: mode === 'dark' ? 'dark' : 'light', data: { blocks: [
      { type: 'paragraph', data: { text: 'First plain line' } },
      { type: 'paragraph', data: { text: '' } },
    ] } });
    await window.blokInstance.isReady;
  }, theme);
};

const shoot = async (page: Page, name: string): Promise<void> => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: `test-results/menus/${name}.png` });
};

const openBlockMenu = async (page: Page, row: string): Promise<void> => {
  await page.getByText('First plain line').click();
  await page.getByTestId('settings-toggler').first().click();
  await page.locator(`[data-blok-item-name="${row}"]:visible`).click();
};

test.beforeAll(ensureBlokBundleBuilt);

for (const [theme, width] of [['light', 1280], ['dark', 1280], ['light', 390]] as const) {
  const label = `${theme}-${width}`;

  test(`pictures ${label}: insert menu`, async ({ page }, info) => {
    await mount(page, theme, width);
    await page.locator('[data-blok-component="paragraph"] [contenteditable="true"]').last().click();
    await page.keyboard.type('/');
    await expect(page.getByTestId('toolbox-popover')).toHaveAttribute('data-blok-popover-opened', 'true');
    await shoot(page, `${info.project.name}-${label}-insert`);
  });

  for (const [row, name] of [['convert-to', 'turn-into'], ['block-color', 'block-colour']] as const) {
    test(`pictures ${label}: ${name}`, async ({ page }, info) => {
      await mount(page, theme, width);
      await openBlockMenu(page, row);
      await shoot(page, `${info.project.name}-${label}-${name}`);
    });
  }

  test(`pictures ${label}: toolbar colour`, async ({ page }, info) => {
    await mount(page, theme, width);
    await selectAllInEditable(page.locator('[data-blok-component="paragraph"] [contenteditable="true"]').first());
    await page.locator('[data-blok-interface="inline-toolbar"] [data-blok-item-name="marker"]').click();
    await shoot(page, `${info.project.name}-${label}-toolbar-colour`);
  });
}

test('pictures: search for a heading level in the block menu', async ({ page }, info) => {
  await mount(page, 'light', 1280);
  await page.getByText('First plain line').click();
  await page.getByTestId('settings-toggler').first().click();
  await page.getByTestId('popover-search-input').first().fill('heading 5');
  await expect(page.locator('[data-blok-item-name="header-5"]:visible')).toHaveCount(1);
  await shoot(page, `${info.project.name}-search-heading-5`);
  await page.locator('[data-blok-item-name="header-5"]:visible').click();
  await expect(page.locator('h5')).toHaveText('First plain line');
});
