import type { Locator, Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * Notion (USER 2026-12-15): a click in the empty part of an image or video row,
 * beside a picture narrower than the column, selects the block. A click on the
 * picture keeps its own job: the image opens its preview, the video plays.
 */

const HOLDER_ID = 'blok';
const IMAGE_URL = 'http://localhost:4444/test/playwright/fixtures/image/shot.png';
const VIDEO_URL = 'http://localhost:4444/test/playwright/fixtures/video/clip.webm';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

const createBlok = async (page: Page, data: OutputData): Promise<void> => {
  await page.evaluate(async ({ holder, initialData }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);
    const blok = new window.Blok({ holder, data: initialData });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialData: data });
};

const holderOf = (page: Page, tool: string): Locator =>
  page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-component="${tool}"]`);

/** Clicks the row's empty room to the right of the picture, at the picture's middle, inside the block box (RULES E2). */
const clickBeside = async (page: Page, holder: Locator, picture: Locator): Promise<void> => {
  const row = await holder.locator(':scope > [data-blok-element-content]').boundingBox();
  const frame = await picture.boundingBox();

  if (row === null || frame === null) {
    throw new Error('no box');
  }
  expect(row.x + row.width - (frame.x + frame.width)).toBeGreaterThan(60);
  await page.mouse.click(row.x + row.width - 30, frame.y + frame.height / 2);
};

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test.describe('a click beside a narrow picture selects the block', () => {
  test('image: beside selects, the picture opens the preview', async ({ page }) => {
    await createBlok(page, { blocks: [
      { type: 'paragraph', data: { text: 'Above' } },
      { type: 'image', data: { url: IMAGE_URL, alt: 'pic', width: 40, alignment: 'left' } },
    ] });
    const holder = holderOf(page, 'image');
    const picture = holder.getByAltText('pic');

    await expect(picture).toBeVisible();
    await clickBeside(page, holder, picture);

    await expect(holder).toHaveAttribute('data-blok-selected', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await picture.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(holder).not.toHaveAttribute('data-blok-selected', 'true');
  });

  test('video: beside selects, the picture plays and selects nothing', async ({ page }) => {
    await createBlok(page, { blocks: [
      { type: 'paragraph', data: { text: 'Above' } },
      { type: 'video', data: { url: VIDEO_URL, width: 40, alignment: 'left' } },
    ] });
    const holder = holderOf(page, 'video');
    const picture = holder.getByRole('figure');

    await expect(picture).toBeVisible();
    await clickBeside(page, holder, picture);

    await expect(holder).toHaveAttribute('data-blok-selected', 'true');

    // A layer over the <video> takes the press, as for a user. Above the caption line.
    const frame = await picture.boundingBox();

    if (frame === null) {
      throw new Error('no video box');
    }
    await page.mouse.click(frame.x + frame.width / 2, frame.y + frame.height * 0.4);
    await expect(holder).not.toHaveAttribute('data-blok-selected', 'true');
  });
});
