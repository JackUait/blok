import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';
const IMAGE_BLOCK_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-tool="image"]`;
const SAMPLE_IMAGE_URL = 'http://localhost:4444/test/playwright/fixtures/image/shot.png';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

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

type Rect = { top: number; right: number; bottom: number; left: number };

/** The block's box, the tint's box (the content element's ::after) and the picture's selection ring. */
const measure = (page: Page): Promise<{ box: Rect; tint: Rect; ring: Rect }> => page.locator(IMAGE_BLOCK_SELECTOR).evaluate((tool) => {
  const content = tool.parentElement as HTMLElement;
  const ring = tool.querySelector('[data-role="image-selection-ring"]') as HTMLElement;
  const box = content.getBoundingClientRect();
  const after = getComputedStyle(content, '::after');
  const r = ring.getBoundingClientRect();

  return {
    box: { top: box.top, right: box.right, bottom: box.bottom, left: box.left },
    tint: {
      top: box.top + parseFloat(after.top),
      right: box.right - parseFloat(after.right),
      bottom: box.bottom - parseFloat(after.bottom),
      left: box.left + parseFloat(after.left),
    },
    ring: { top: r.top, right: r.right, bottom: r.bottom, left: r.left },
  };
});

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

const LAYOUTS: Array<{ name: string; data: Record<string, unknown> }> = [
  { name: 'full width', data: {} },
  { name: 'small, centered, with a caption', data: { size: 'sm', alignment: 'center', caption: 'A caption' } },
  { name: 'small, left', data: { size: 'sm', alignment: 'left' } },
  { name: 'small, right', data: { size: 'sm', alignment: 'right' } },
  { name: 'full width, no caption', data: { captionVisible: false } },
];

for (const { name, data } of LAYOUTS) {
  test(`the selection tint covers the selection ring of a selected image: ${name}`, async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { type: 'paragraph', data: { text: 'Above' } },
        { type: 'image', data: { url: SAMPLE_IMAGE_URL, alt: 'pic', ...data } },
        { type: 'paragraph', data: { text: 'Below' } },
      ],
    });

    const imageBlock = page.locator(IMAGE_BLOCK_SELECTOR);
    const ringLocator = imageBlock.locator('[data-role="image-selection-ring"]');

    await expect(imageBlock.getByRole('img', { name: 'pic' })).toBeVisible();
    await imageBlock.getByRole('img', { name: 'pic' }).hover();
    await imageBlock.locator('[data-action="more"]').click();
    await expect(page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-selected="true"]`)).toHaveCount(1);
    // The ring slides out to its gap: measure once it has stopped.
    await expect.poll(() => ringLocator.evaluate((ring) => ring.getAnimations().length)).toBe(0);
    await expect(ringLocator).toHaveCSS('opacity', '1');

    const { box, tint, ring } = await measure(page);

    // The tint reaches the ring where the ring leaves the box, and stays on the box elsewhere.
    const expected = {
      top: Math.min(box.top, ring.top),
      right: Math.max(box.right, ring.right),
      bottom: Math.max(box.bottom, ring.bottom),
      left: Math.min(box.left, ring.left),
    };

    expect(Math.abs(tint.top - expected.top)).toBeLessThanOrEqual(1);
    expect(Math.abs(tint.right - expected.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(tint.bottom - expected.bottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(tint.left - expected.left)).toBeLessThanOrEqual(1);
    expect(tint.top).toBeLessThanOrEqual(ring.top);
    expect(tint.left).toBeLessThanOrEqual(ring.left);
    expect(tint.right).toBeGreaterThanOrEqual(ring.right);
    expect(tint.bottom).toBeGreaterThanOrEqual(ring.bottom);
  });
}
