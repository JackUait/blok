import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { gotoTestPage } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

const DRIVE_ID = '1qtIZSKz0mtJWlBxi5Ylb3LIFLRjzv45Z';

const mount = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.route(/drive\.google\.com|youtube\.com\/embed/, route => route.fulfill({ status: 200, contentType: 'text/html', body: '' }));
  await gotoTestPage(page);
  await page.evaluate(async (data) => {
    const holder = document.createElement('div');

    holder.style.cssText = 'max-width:650px;margin:80px auto 0';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, readOnly: true, data: { blocks: data } });
    await window.blokInstance.isReady;
  }, blocks);
};

/** Frames render in block order: Drive first, YouTube second. */
const frameCorner = (page: Page, index: number): Promise<string> =>
  page.getByTestId('embed-frame').nth(index).evaluate((frame) => {
    const box = frame.parentElement;

    return box === null ? '' : getComputedStyle(box).borderTopLeftRadius;
  });

test.beforeAll(ensureBlokBundleBuilt);

test.describe('Embed frame corners', () => {
  // Drive's "Open in new tab" does nothing when its frame is inside a rounded clip.
  test('a Google Drive frame has square corners, other providers stay rounded', async ({ page }) => {
    await mount(page, [
      {
        type: 'embed',
        data: {
          service: 'googledrive',
          source: `https://drive.google.com/file/d/${DRIVE_ID}/view`,
          embed: `https://drive.google.com/file/d/${DRIVE_ID}/preview`,
          width: 580,
          height: 480,
        },
      },
      {
        type: 'embed',
        data: {
          service: 'youtube',
          source: 'https://youtu.be/dQw4w9WgXcQ',
          embed: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
          width: 580,
          height: 320,
        },
      },
    ]);

    await expect.poll(() => frameCorner(page, 0)).toBe('0px');
    await expect.poll(() => frameCorner(page, 1)).toBe('10px');
  });
});
