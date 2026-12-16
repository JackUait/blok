import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

// Chrome pauses a media element that stays out of the document past a task, and
// that pause also takes away its right to autoplay. Hosts that build the editor
// off the page (blok-react does) or move it later must not leave a GIF frozen.

const CLIP_URL = new URL('/autoplay-clip.webm', TEST_PAGE_URL).href;
const CLIP_PATH = join(process.cwd(), 'test/playwright/fixtures/video/clip.webm');
const PLAYER = `${BLOK_INTERFACE_SELECTOR} [data-blok-tool="video"] video`;
// Longer than a task, so Chrome's removal pause runs while the editor is away.
const AWAY_MS = 100;

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
    blokHolder?: HTMLElement;
  }
}

/** A converted GIF: plays on its own, on loop, with no player chrome. */
const gifDocument = (): OutputData => ({
  blocks: [{ id: 'gif', type: 'video', data: { url: CLIP_URL, autoplay: true, loop: true, hideControls: true } }],
});

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }) => {
  await page.route(CLIP_URL, (route) => route.fulfill({ path: CLIP_PATH, contentType: 'video/webm' }));
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

/**
 * @param attachAfterMs - when the holder joins the page: 'before' renders into it on the page; null keeps it out
 */
const createBlok = async (page: Page, data: OutputData, options: { readOnly?: boolean; attachAfterMs: number | 'before' | null }): Promise<void> => {
  await page.evaluate(async ({ initialData, readOnly, attachAfterMs }) => {
    await window.blokInstance?.destroy?.();
    const holder = document.createElement('div');

    window.blokHolder = holder;
    if (attachAfterMs === 'before') document.body.appendChild(holder);
    const blok = new window.Blok({ holder, data: initialData, readOnly });

    window.blokInstance = blok;
    await blok.isReady;
    if (typeof attachAfterMs === 'number') {
      setTimeout(() => document.body.appendChild(holder), attachAfterMs);
    }
  }, { initialData: data, readOnly: options.readOnly === true, attachAfterMs: options.attachAfterMs });
};

const createOffPage = (page: Page, data: OutputData, options: { readOnly?: boolean } = {}): Promise<void> =>
  createBlok(page, data, { ...options, attachAfterMs: AWAY_MS });

const createOnPage = (page: Page, data: OutputData): Promise<void> => createBlok(page, data, { attachAfterMs: 'before' });

/** Takes the editor out of the page and puts it back a little later. */
const moveOutAndBack = (page: Page): Promise<void> => page.evaluate((awayMs) => new Promise<void>((resolve) => {
  const holder = window.blokHolder;

  if (!holder?.parentNode) throw new Error('holder is not on the page');
  const parent = holder.parentNode;
  const next = holder.nextSibling;

  holder.remove();
  setTimeout(() => {
    parent.insertBefore(holder, next);
    resolve();
  }, awayMs);
}), AWAY_MS);

/** True while the frame moves on: a paused or frozen player is not playing. */
const isPlaying = (page: Page): Promise<boolean> => page.locator(PLAYER).evaluate((el: HTMLVideoElement) => {
  const from = el.currentTime;

  return new Promise<boolean>((resolve) => {
    setTimeout(() => resolve(!el.paused && el.currentTime !== from), 200);
  });
});

test.describe('a GIF video keeps playing when the page moves the editor', () => {
  test('plays when the editor renders before its holder joins the page', async ({ page }) => {
    await createOffPage(page, gifDocument());

    await expect.poll(() => isPlaying(page)).toBe(true);
  });

  test('plays in read-only when the holder joins the page later', async ({ page }) => {
    await createOffPage(page, gifDocument(), { readOnly: true });

    await expect.poll(() => isPlaying(page)).toBe(true);
  });

  test('plays again after the editor leaves the page and comes back', async ({ page }) => {
    await createOnPage(page, gifDocument());
    await expect.poll(() => isPlaying(page)).toBe(true);

    await moveOutAndBack(page);

    await expect.poll(() => isPlaying(page)).toBe(true);
  });

  test('plays when the editor leaves and comes back while the file is still loading', async ({ page }) => {
    const served: { release?: () => void } = {};
    const gate = new Promise<void>((resolve) => {
      served.release = resolve;
    });

    await page.unroute(CLIP_URL);
    await page.route(CLIP_URL, async (route) => {
      await gate;
      await route.fulfill({ path: CLIP_PATH, contentType: 'video/webm' });
    });
    await createOnPage(page, gifDocument());
    await expect(page.locator(PLAYER)).toHaveAttribute('autoplay', '');

    await moveOutAndBack(page);
    served.release?.();

    await expect.poll(() => isPlaying(page)).toBe(true);
  });

  test('plays again when it is scrolled back after moving while off screen', async ({ page }) => {
    await createOnPage(page, gifDocument());
    await expect.poll(() => isPlaying(page)).toBe(true);
    await page.evaluate(() => {
      const spacer = document.createElement('div');

      spacer.id = 'spacer';
      spacer.style.height = '5000px';
      document.body.appendChild(spacer);
      window.scrollTo(0, document.body.scrollHeight);
    });

    await expect.poll(() => page.locator(PLAYER).evaluate((el: HTMLVideoElement) => el.paused)).toBe(true);

    await moveOutAndBack(page);
    await page.locator(PLAYER).scrollIntoViewIfNeeded();

    await expect.poll(() => isPlaying(page)).toBe(true);
  });

  // Chrome's own menu on a read-only player offers Pause and Show controls.
  test('stays paused when the reader pauses it, and plays when they play it', async ({ page }) => {
    await createOffPage(page, gifDocument(), { readOnly: true });
    await expect.poll(() => isPlaying(page)).toBe(true);

    const pausedLater = await page.locator(PLAYER).evaluate((el: HTMLVideoElement) => {
      el.pause();

      return new Promise<boolean>((resolve) => {
        setTimeout(() => resolve(el.paused), 500);
      });
    });

    expect(pausedLater).toBe(true);

    await page.locator(PLAYER).evaluate((el: HTMLVideoElement) => el.play());

    await expect.poll(() => isPlaying(page)).toBe(true);
  });

  test('stops for good once the editor leaves the page for good', async ({ page }) => {
    await createOnPage(page, gifDocument());
    await expect.poll(() => isPlaying(page)).toBe(true);

    await page.evaluate(() => window.blokHolder?.remove());

    await expect.poll(() => page.evaluate(() => window.blokHolder?.querySelector('video')?.paused)).toBe(true);
  });
});

test('an autoplay video with controls plays in read-only when the holder joins the page later', async ({ page }) => {
  await createOffPage(page, {
    blocks: [{ id: 'clip', type: 'video', data: { url: CLIP_URL, autoplay: true, loop: true } }],
  }, { readOnly: true });

  await expect.poll(() => isPlaying(page)).toBe(true);
});
