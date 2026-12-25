import type { Page } from '@playwright/test';

import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

interface ToolbarFrame {
  at: number;
  opacity: number;
}

declare global {
  interface Window {
    blokInstance?: Blok;
    toolbarFrames?: ToolbarFrame[];
    releasedAt?: number;
    cardFades?: number;
  }
}

const TOOLBAR_CARD = '[data-blok-interface="inline-toolbar"] [data-blok-popover-container]';

const mount = async (page: Page, text: string, paragraphs = 1): Promise<void> => {
  await gotoTestPage(page);
  await page.evaluate(async ({ content, count }) => {
    const app = document.createElement('div');
    const sidebar = document.createElement('nav');
    const row = document.createElement('div');
    const main = document.createElement('main');
    const holder = document.createElement('div');

    app.style.cssText = 'display:flex;height:600px';
    sidebar.style.cssText = 'width:200px';
    sidebar.setAttribute('data-blok-testid', 'host-sidebar');
    row.style.cssText = 'height:200px';
    row.setAttribute('role', 'treeitem');
    row.setAttribute('data-blok-testid', 'host-row');
    sidebar.append(row);
    main.style.cssText = 'flex:1;padding:0 120px';
    main.append(holder);
    app.append(sidebar, main);
    document.body.append(app);
    window.blokInstance = new window.Blok({ holder, minHeight: 400, data: { blocks: Array.from({ length: count }, () => ({ type: 'paragraph', data: { text: content } })) } });
    await window.blokInstance.isReady;
  }, { content: text, count: paragraphs });
};

/** A box starts only beside the blocks, not beside the empty zone under them. */
const PARAGRAPHS_BESIDE_THE_PRESS = 12;

const expectBlocksBeside = async (page: Page, y: number): Promise<void> => {
  const last = await page.getByTestId('block-wrapper').last().boundingBox();

  expect(last?.y).toBeGreaterThan(y);
};

test.describe('Menu timing', () => {
  test.beforeAll(ensureBlokBundleBuilt);

  test('the selection toolbar waits 250 ms after the release, then fades in, and closes with no copy left', async ({ page }) => {
    await mount(page, 'Select these words with the pointer');
    await page.evaluate((card) => {
      const frames: ToolbarFrame[] = [];

      window.toolbarFrames = frames;
      document.addEventListener('pointerup', (event) => {
        window.releasedAt = event.timeStamp;
      }, true);
      const sample = (): void => {
        const element = document.querySelector(card);

        if (element !== null) {
          frames.push({ at: performance.now(), opacity: Number(getComputedStyle(element).opacity) });
        }
        requestAnimationFrame(sample);
      };

      requestAnimationFrame(sample);
    }, TOOLBAR_CARD);

    const text = await page.locator('[data-blok-id] [contenteditable="true"]').boundingBox();

    if (text === null) {
      throw new Error('The text has no box');
    }

    const line = text.y + text.height / 2;

    await page.mouse.move(text.x + 4, line);
    await page.mouse.down();
    await page.mouse.move(text.x + 120, line, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => window.toolbarFrames?.at(-1)?.opacity)).toBe(1);

    const { frames, releasedAt } = await page.evaluate(() => ({ frames: window.toolbarFrames ?? [], releasedAt: window.releasedAt ?? Infinity }));
    const opacities = frames.map(({ opacity }) => opacity);

    // 5 ms for the clocks, which browsers round.
    expect(frames[0].at - releasedAt).toBeGreaterThanOrEqual(245);
    expect(opacities[0]).toBeLessThan(0.5);
    expect(opacities).toEqual([...opacities].sort((a, b) => a - b));

    await page.keyboard.press('Escape');
    await expect(page.locator(TOOLBAR_CARD)).toHaveCount(0);
    expect(await page.evaluate(() => document.querySelectorAll('[data-blok-inline-toolbar-ghost]').length)).toBe(0);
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

  test('a drag of a sidebar row beside the page draws no selection box', async ({ page }) => {
    await mount(page, 'Beside the sidebar', PARAGRAPHS_BESIDE_THE_PRESS);
    const row = await page.getByTestId('host-row').boundingBox();

    if (row === null) {
      throw new Error('The row has no box');
    }

    await expectBlocksBeside(page, row.y + 60);
    await page.mouse.move(row.x + 50, row.y + 60);
    await page.mouse.down();
    await page.mouse.move(row.x + 500, row.y + 5, { steps: 10 });

    await expect(page.getByTestId('overlay-rectangle')).toBeHidden();
    await page.mouse.up();
    await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(0);
  });

  test('a drag that starts in the page margin still draws the box', async ({ page }) => {
    await mount(page, 'Beside the margin', PARAGRAPHS_BESIDE_THE_PRESS);
    const sidebar = await page.getByTestId('host-sidebar').boundingBox();

    if (sidebar === null) {
      throw new Error('The sidebar has no box');
    }

    const margin = sidebar.x + sidebar.width + 20;

    await expectBlocksBeside(page, sidebar.y + 60);
    await page.mouse.move(margin, sidebar.y + 60);
    await page.mouse.down();
    await page.mouse.move(margin + 300, sidebar.y + 5, { steps: 10 });

    await expect(page.getByTestId('overlay-rectangle')).toBeVisible();
    await page.mouse.up();
  });
});
