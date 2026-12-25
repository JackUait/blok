import type { Page } from '@playwright/test';

import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { selectAllInEditable } from '../helpers/selection';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
    toolbarOpacities?: number[];
    cardFades?: number;
  }
}

const TOOLBAR_CARD = '[data-blok-interface="inline-toolbar"] [data-blok-popover-container]';

const mount = async (page: Page, text: string): Promise<void> => {
  await gotoTestPage(page);
  await page.evaluate(async (content) => {
    const app = document.createElement('div');
    const sidebar = document.createElement('nav');
    const main = document.createElement('main');
    const holder = document.createElement('div');

    app.style.cssText = 'display:flex;height:600px';
    sidebar.style.cssText = 'width:200px';
    sidebar.setAttribute('data-testid', 'host-sidebar');
    main.style.cssText = 'flex:1;padding:0 120px';
    main.append(holder);
    app.append(sidebar, main);
    document.body.append(app);
    window.blokInstance = new window.Blok({ holder, minHeight: 400, data: { blocks: [ { type: 'paragraph', data: { text: content } } ] } });
    await window.blokInstance.isReady;
  }, text);
};

test.describe('Menu timing', () => {
  test.beforeAll(ensureBlokBundleBuilt);

  test('the selection toolbar fades in from its first value and never shows at full strength first', async ({ page }) => {
    await mount(page, 'Select these words');
    await page.evaluate((card) => {
      const seen: number[] = [];

      window.toolbarOpacities = seen;
      const sample = (): void => {
        const element = document.querySelector(card);

        if (element !== null) {
          seen.push(Number(getComputedStyle(element).opacity));
        }
        requestAnimationFrame(sample);
      };

      requestAnimationFrame(sample);
    }, TOOLBAR_CARD);

    await selectAllInEditable(page.locator('[data-blok-id] [contenteditable="true"]'));
    await expect.poll(() => page.evaluate(() => window.toolbarOpacities?.at(-1))).toBe(1);

    const opacities = await page.evaluate(() => window.toolbarOpacities ?? []);

    expect(opacities[0]).toBeLessThan(0.5);
    expect(opacities).toEqual([...opacities].sort((a, b) => a - b));
  });

  test('the insert menu goes at once on Escape, with no fade', async ({ page }) => {
    await mount(page, '');
    const editable = page.locator('[data-blok-id] [contenteditable="true"]');
    const menu = page.getByTestId('toolbox-popover');

    await editable.click();
    await page.keyboard.type('/');
    await expect(menu).toHaveAttribute('data-blok-popover-opened', 'true');
    await menu.evaluate(async (element) => {
      await Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)));
      window.cardFades = 0;
      element.addEventListener('transitionrun', (event) => {
        if (event.target instanceof Element && event.target.matches('[data-blok-popover-container]')) {
          window.cardFades = (window.cardFades ?? 0) + 1;
        }
      });
    });

    await page.keyboard.press('Escape');
    await expect(menu).not.toHaveAttribute('data-blok-popover-opened', 'true');
    // Two frames: a transition starts with the first style after the close.
    await page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));

    expect(await page.evaluate(() => window.cardFades)).toBe(0);
  });

  test('a drag that starts in a sidebar beside the page draws no selection box', async ({ page }) => {
    await mount(page, 'Beside the sidebar');
    const sidebar = await page.getByTestId('host-sidebar').boundingBox();

    if (sidebar === null) {
      throw new Error('The sidebar has no box');
    }

    await page.mouse.move(sidebar.x + 50, sidebar.y + 20);
    await page.mouse.down();
    await page.mouse.move(sidebar.x + 500, sidebar.y + 120, { steps: 10 });

    await expect(page.getByTestId('overlay-rectangle')).toBeHidden();
    await page.mouse.up();
    await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(0);
  });

  test('a drag that starts in the page margin still draws the box', async ({ page }) => {
    await mount(page, 'Beside the margin');
    const sidebar = await page.getByTestId('host-sidebar').boundingBox();

    if (sidebar === null) {
      throw new Error('The sidebar has no box');
    }

    const margin = sidebar.x + sidebar.width + 20;

    await page.mouse.move(margin, sidebar.y + 60);
    await page.mouse.down();
    await page.mouse.move(margin + 300, sidebar.y + 5, { steps: 10 });

    await expect(page.getByTestId('overlay-rectangle')).toBeVisible();
    await page.mouse.up();
  });
});
