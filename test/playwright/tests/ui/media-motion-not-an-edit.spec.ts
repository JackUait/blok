// spec: motion inside a media block (a card's springs, a playhead) never reaches onChange
import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
    changeCount?: number;
  }
}

const AUDIO_URL = new URL('/test/playwright/fixtures/audio/sample.mp3', TEST_PAGE_URL).href;
const ARCHIVE_URL = new URL('/test/playwright/fixtures/notes.zip', TEST_PAGE_URL).href;

/** Mounts an editor that counts every block change it reports. */
const createBlok = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async (data) => {
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:760px;margin:40px auto 0';
    document.body.appendChild(holder);
    window.changeCount = 0;
    window.blokInstance = new window.Blok({
      holder,
      data: { blocks: data },
      onChange: (_api: unknown, event: unknown) => {
        window.changeCount = (window.changeCount ?? 0) + (Array.isArray(event) ? event.length : 1);
      },
    });
    await window.blokInstance.isReady;
  }, blocks);
};

/** Lets time pass in the page: the checks count what happens over a span. */
const pause = (page: Page, ms: number): Promise<void> =>
  page.evaluate(delay => new Promise<void>(resolve => {
    setTimeout(resolve, delay);
  }), ms);

/** Block changes reported during `act`, after the change window has closed. */
const changesDuring = async (page: Page, act: () => Promise<void>): Promise<number> => {
  await page.evaluate(() => {
    window.changeCount = 0;
  });
  await act();
  // Lets the batched onChange window deliver what the act produced.
  await pause(page, 500);

  return page.evaluate(() => window.changeCount ?? 0);
};

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

// The page is shared between tests.
test.afterEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: null });
});

test.describe('Media motion is not an edit', () => {
  test('hovering a file card reports no block change', async ({ page }) => {
    await createBlok(page, [
      { id: 'file', type: 'file', data: { url: ARCHIVE_URL, fileName: 'notes.zip', mimeType: 'application/zip', size: 2048 } },
    ]);
    const card = page.locator('[data-blok-tool="file"] [data-role="file-card"]');

    await expect(page.locator('[data-blok-tool="file"] [data-role="file-object"]')).toBeAttached();
    // Lets the card finish reading the file before counting.
    await pause(page, 800);
    const box = await card.boundingBox();

    expect(box).not.toBeNull();
    const { x, y, width, height } = box ?? { x: 0, y: 0, width: 0, height: 0 };

    const changes = await changesDuring(page, async () => {
      await page.mouse.move(x + 10, y + height / 2);
      await page.mouse.move(x + width / 2, y + height / 2, { steps: 10 });
      await pause(page, 600);
      await page.mouse.move(0, 0);
      await pause(page, 600);
    });

    expect(changes).toBe(0);
  });

  test('a playing audio block reports no block change as it plays', async ({ page }) => {
    // No per-frame loop under reduced motion: only the playhead's timeupdate writes remain.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await createBlok(page, [
      { id: 'audio', type: 'audio', data: { url: AUDIO_URL, title: 'Song' } },
    ]);
    const media = page.locator('[data-blok-tool="audio"] audio');

    await expect(media).toBeAttached();
    await media.evaluate(async (element: HTMLAudioElement) => {
      // eslint-disable-next-line no-param-reassign -- muted so headless autoplay rules allow play()
      element.muted = true;
      await element.play();
    });
    // Starting playback flips the figure's playing state once; count after it.
    await pause(page, 300);

    const changes = await changesDuring(page, async () => {
      await pause(page, 1200);
    });
    const advanced = await media.evaluate((element: HTMLAudioElement) => !element.paused && element.currentTime > 0.5);

    expect(changes).toBe(0);
    expect(advanced).toBe(true);
  });
});
