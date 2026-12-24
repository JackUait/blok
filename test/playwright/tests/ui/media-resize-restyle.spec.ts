// spec: one eased width step of a picture or video resize restyles a bounded number of elements
import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { countStyled } from '../helpers/style-trace';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const IMAGE_URL = new URL('/test/playwright/fixtures/image/shot.png', TEST_PAGE_URL).href;
const VIDEO_URL = new URL('/public/samples/big-buck-bunny.mp4', TEST_PAGE_URL).href;
// A step eases over 0.2s, about 12 frames. Each frame may restyle the picture's own
// chrome (handles, pill), never every element under the figure.
const STEP_BUDGET = 300;

const mount = async (page: Page, block: OutputBlockData): Promise<void> => {
  await page.evaluate(async ({ holder, blocks }) => {
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blocks: [block] });
};

const settled = (figure: Locator): Promise<void> =>
  figure.evaluate(async (el) => {
    // The chrome inside fades in on hover too; left running, its frames count as the step's.
    const ending = el.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().endTime !== Infinity);

    await Promise.allSettled(ending.map((a) => a.finished));
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });

/** Styles computed over one eased step: press, a first move (it jumps), then one more step. */
const styledPerStep = async (page: Page, figure: Locator): Promise<number> => {
  await figure.hover();
  const handle = figure.locator('[data-role="resize-handle"][data-edge="right"]').first();
  const box = await handle.boundingBox();

  if (box === null) {
    throw new Error('no handle box');
  }
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 20, y);
  await settled(figure);

  const styled = await countStyled(page, async () => {
    await page.mouse.move(x - 29, y);
    await settled(figure);
  });

  await page.mouse.up();

  return styled;
};

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test('an eased width step of a picture restyles only its own chrome', async ({ page }) => {
  await mount(page, { type: 'image', data: { url: IMAGE_URL, alt: 'pic' } });
  const block = page.locator('[data-blok-tool="image"]');

  await expect(block.getByRole('img')).toBeVisible();
  const styled = await styledPerStep(page, block.locator('[data-role="image-figure"]'));

  console.log(`image step styled ${styled}`);
  expect(styled).toBeLessThan(STEP_BUDGET);
});

test('an eased width step of a video restyles only its own chrome', async ({ page }) => {
  await mount(page, { type: 'video', data: { url: VIDEO_URL } });
  const block = page.locator('[data-blok-tool="video"]');

  await expect(block).toHaveAttribute('data-state', 'rendered');
  await block.getByTestId('video-player').hover({ position: { x: 20, y: 20 } });
  const styled = await styledPerStep(page, block.locator('[data-role="video-figure"]'));

  console.log(`video step styled ${styled}`);
  expect(styled).toBeLessThan(STEP_BUDGET);
});
