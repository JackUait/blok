import type { Page } from '@playwright/test';

import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

interface CardFrame {
  /** Ms after the input event; negative before it. */
  at: number;
  opacity: number;
  box: number[];
}

declare global {
  interface Window {
    blokInstance?: Blok;
    cardFrames?: CardFrame[];
    inputAt?: number;
  }
}

const TRIES = [1, 2, 3, 4, 5];

const mount = async (page: Page, text: string): Promise<void> => {
  await gotoTestPage(page);
  await page.evaluate(async (content) => {
    const holder = document.createElement('div');

    holder.style.cssText = 'max-width:650px;margin:80px auto 0';
    document.body.append(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks: [ { type: 'paragraph', data: { text: content } } ] } });
    await window.blokInstance.isReady;
  }, text);
};

/** Records every frame of a menu card, timed from the next event of the given kind. */
const record = async (page: Page, testId: string, eventName: string): Promise<void> => {
  await page.evaluate(({ id, name }) => {
    const frames: CardFrame[] = [];

    window.cardFrames = frames;
    window.inputAt = undefined;
    document.addEventListener(name, (event) => {
      window.inputAt = event.timeStamp;
    }, { capture: true, once: true });
    const sample = (): void => {
      if (window.cardFrames !== frames) {
        return;
      }
      const card = document.querySelector(`[data-blok-testid="${id}"] > [data-blok-popover-container]`);

      if (card !== null) {
        const { x, y, width, height } = card.getBoundingClientRect();

        frames.push({ at: performance.now(), opacity: Number(getComputedStyle(card).opacity), box: [x, y, width, height].map(Math.round) });
      }
      requestAnimationFrame(sample);
    };

    requestAnimationFrame(sample);
  }, { id: testId, name: eventName });
};

const framesAfterInput = async (page: Page): Promise<CardFrame[]> => {
  // The slowest close seen was under 400 ms.
  await page.evaluate(() => new Promise((resolve) => {
    setTimeout(resolve, 800);
  }));

  return page.evaluate(() => {
    const start = window.inputAt ?? 0;

    return (window.cardFrames ?? []).map((frame) => ({ ...frame, at: Math.round(frame.at - start) })).filter(({ at }) => at >= 0);
  });
};

test.describe('Menu timing, measured', () => {
  test.beforeAll(ensureBlokBundleBuilt);

  for (const attempt of TRIES) {
    test(`Escape in the insert menu, try ${attempt}`, async ({ page, browserName }) => {
      await mount(page, '');
      await page.locator('[data-blok-id] [contenteditable="true"]').click();
      await page.keyboard.type('/');
      await expect(page.getByTestId('toolbox-popover')).toHaveAttribute('data-blok-popover-opened', 'true');
      await page.evaluate(() => new Promise((resolve) => {
        setTimeout(resolve, 500);
      }));
      await record(page, 'toolbox-popover', 'keydown');
      await page.keyboard.press('Escape');
      const seen = (await framesAfterInput(page)).filter(({ opacity }) => opacity > 0);

      console.log(`MEASURE escape ${browserName} ${attempt} ${JSON.stringify({ lastSeenAt: seen.at(-1)?.at ?? null, frames: seen })}`);
      expect(await page.evaluate(() => window.inputAt)).toBeDefined();
    });

    test(`opening the block menu, try ${attempt}`, async ({ page, browserName }) => {
      await mount(page, 'A block with a menu');
      await page.locator('[data-blok-id] [contenteditable="true"]').hover();
      const handle = page.getByTestId('settings-toggler');

      await expect(handle).toBeVisible();
      await record(page, 'block-tunes-popover', 'pointerup');
      await handle.click();
      const seen = (await framesAfterInput(page)).filter(({ opacity }) => opacity > 0);

      console.log(`MEASURE block-menu ${browserName} ${attempt} ${JSON.stringify({ firstAt: seen[0]?.at ?? null, fullAt: seen.find(({ opacity }) => opacity === 1)?.at ?? null, first: seen[0] })}`);
      expect(seen.length).toBeGreaterThan(0);
    });
  }
});
