// test/playwright/tests/tools/image.spec.ts

import type { Locator, Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { openBlok, PHONE } from '../helpers/touch';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';
const IMAGE_BLOCK_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-tool="image"]`;
// Served by the fixture server; a slow third-party image made the spec flaky.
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

const resetBlok = async (page: Page): Promise<void> => {
  await page.evaluate(async ({ holder }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');
    container.id = holder;
    document.body.appendChild(container);
  }, { holder: HOLDER_ID });
};

const createBlok = async (page: Page, data?: OutputData): Promise<void> => {
  await resetBlok(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(
    async ({ holder, initialData }) => {
      const blok = new window.Blok({ holder, ...(initialData ? { data: initialData } : {}) });
      window.blokInstance = blok;
      await blok.isReady;
    },
    { holder: HOLDER_ID, initialData: data ?? null }
  );
};

type BoundingBox = { x: number; y: number; width: number; height: number };

const requireBoundingBox = async (locator: Locator, label: string): Promise<BoundingBox> => {
  const box = await locator.boundingBox();

  expect(box, `${label} bounding box missing`).not.toBeNull();

  return box as BoundingBox;
};

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test('inserts image via slash menu and embeds URL', async ({ page }) => {
  await createBlok(page);

  const defaultParagraph = page.locator(
    `${BLOK_INTERFACE_SELECTOR} [data-blok-component="paragraph"] [contenteditable]`
  );

  await defaultParagraph.click();
  await page.keyboard.type('/image', { delay: 50 });

  const imageMenuItem = page.locator('[data-blok-item-name="image"]');

  await expect(imageMenuItem).toBeVisible();
  await imageMenuItem.click();

  const imageBlock = page.locator(IMAGE_BLOCK_SELECTOR);

  await expect(imageBlock).toBeVisible();

  await imageBlock.locator('[data-action="from-link"]').click();
  await imageBlock.getByPlaceholder('Paste an image link…').fill(SAMPLE_IMAGE_URL);
  await imageBlock.locator('[data-action="submit-url"]').click();

  await expect(imageBlock).toHaveAttribute('data-state', 'rendered');
});

// Measured in Notion: a picture with no side saved is centered on the page, and starts at the left when nested.
test('a picture with no side saved is centered on the page and starts at the left when nested', async ({ page }) => {
  const image = (id: string, parent?: string): OutputData['blocks'][number] =>
    ({ id, type: 'image', data: { url: SAMPLE_IMAGE_URL, alt: id, width: 30 }, ...(parent === undefined ? {} : { parent }) });

  await createBlok(page, {
    blocks: [
      image('root'),
      { id: 't', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['inToggle'] },
      image('inToggle', 't'),
      { id: 'c', type: 'callout', data: { emoji: '💡' }, content: ['inCallout'] },
      image('inCallout', 'c'),
      { id: 'l', type: 'list', data: { text: 'Row', style: 'unordered' }, content: ['inList'] },
      image('inList', 'l'),
    ],
  });
  await page.getByRole('button', { name: 'Expand' }).click();
  await expect(page.getByAltText('inToggle')).toBeVisible();
  /** Where the picture stands in its block's room: 0 at the left, 0.5 centered. */
  const place = async (id: string): Promise<number> => page.locator(`[data-blok-id="${id}"] [data-blok-tool="image"]`).evaluate((root) => {
    const figure = root.querySelector('figure');

    if (figure === null) {
      throw new Error('no figure');
    }
    const style = getComputedStyle(root);
    const room = root.getBoundingClientRect();
    const box = figure.getBoundingClientRect();
    const left = room.left + parseFloat(style.paddingLeft);

    return (box.left - left) / (room.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - box.width);
  });

  await expect(page.getByAltText('inList')).toBeVisible();
  expect(await place('root')).toBeCloseTo(0.5, 1);
  expect(await place('inToggle')).toBeCloseTo(0, 1);
  expect(await place('inCallout')).toBeCloseTo(0, 1);
  expect(await place('inList')).toBeCloseTo(0, 1);
});

test('clicking image opens lightbox; Escape closes it', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { type: 'image', data: { url: SAMPLE_IMAGE_URL, alt: 'pic' } },
    ],
  });

  const imageBlock = page.locator(IMAGE_BLOCK_SELECTOR);
  const imageEl = imageBlock.getByAltText('pic');

  await expect(imageEl).toBeVisible();
  await imageEl.click();

  const dialog = page.getByRole('dialog');

  await expect(dialog).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('on a touch screen the lightbox bar is in sight from the start and stays', async ({ browser }) => {
  const context = await browser.newContext({ ...PHONE });
  const page = await context.newPage();

  await page.clock.install();
  await openBlok(page, [{ id: 'pic', type: 'image', data: { url: SAMPLE_IMAGE_URL, alt: 'pic' } }]);
  await page.getByAltText('pic').tap();

  const bar = page.getByRole('dialog').getByRole('toolbar');
  const zoom = bar.locator('[data-action="zoom-reset"]');

  await expect(bar).toHaveCSS('opacity', '1');
  await bar.locator('[data-action="zoom-in"]').tap();
  await expect(zoom).toHaveText('125%');
  // Longer than the 2s after which a resting mouse loses the bar.
  await page.clock.runFor(5000);
  await expect(bar).toHaveCSS('opacity', '1');
  await context.close();
});

test('lightbox toolbar hides filename, shows copy-url, has no backdrop-filter', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { type: 'image', data: { url: SAMPLE_IMAGE_URL, alt: 'pic', fileName: 'photo.png' } },
    ],
  });

  const imageEl = page.locator(IMAGE_BLOCK_SELECTOR).getByAltText('pic');

  await expect(imageEl).toBeVisible();
  await imageEl.click();

  const dialog = page.getByRole('dialog');
  const toolbar = dialog.locator('[data-role="lightbox-toolbar"]');

  await expect(toolbar).toBeVisible();
  await expect(toolbar.locator('[data-role="lightbox-filename"]')).toHaveCount(0);
  await expect(toolbar.locator('[data-action="lightbox-copy-url"]')).toBeVisible();

  const backdrop = await toolbar.evaluate((el) => getComputedStyle(el).backdropFilter);
  expect(backdrop).toBe('none');

  await toolbar.locator('[data-action="lightbox-collapse"]').click();
  await expect(dialog).toHaveCount(0);
});

const openLightboxImage = async (page: Page): Promise<{ dialog: Locator; image: Locator }> => {
  await createBlok(page, {
    blocks: [
      { type: 'image', data: { url: SAMPLE_IMAGE_URL, alt: 'pic' } },
    ],
  });

  const imageEl = page.locator(IMAGE_BLOCK_SELECTOR).getByAltText('pic');

  await expect(imageEl).toBeVisible();
  await imageEl.click();

  const dialog = page.getByRole('dialog');
  const image = dialog.getByAltText('pic');

  await expect(image).toBeVisible();

  return { dialog, image };
};

const dragBy = async (page: Page, startX: number, startY: number, dx: number, dy: number): Promise<void> => {
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps: 10 });
  await page.mouse.up();
};

test('a dragged lightbox image springs back to the center when it fits the screen', async ({ page }) => {
  const { image } = await openLightboxImage(page);
  // Wait out the open animation so the start box is the resting one.
  await expect(async () => {
    expect(await image.evaluate((el) => el.getAnimations().length)).toBe(0);
  }).toPass();
  const before = await requireBoundingBox(image, 'lightbox image');

  await dragBy(page, before.x + before.width / 2, before.y + before.height / 2, 150, 100);

  await expect(async () => {
    const after = await requireBoundingBox(image, 'lightbox image');

    expect(Math.abs(after.x - before.x)).toBeLessThan(1);
    expect(Math.abs(after.y - before.y)).toBeLessThan(1);
  }).toPass();
});

test('a zoomed-in lightbox image stays where it was dragged', async ({ page }) => {
  const { dialog, image } = await openLightboxImage(page);
  const zoomIn = dialog.locator('[data-action="zoom-in"]');

  while (await zoomIn.isEnabled()) {
    await zoomIn.click();
  }
  await expect(async () => {
    expect(await image.evaluate((el) => el.getAnimations().length)).toBe(0);
  }).toPass();
  const before = await requireBoundingBox(image, 'lightbox image');
  const screen = await requireBoundingBox(dialog, 'lightbox dialog');

  expect(before.width).toBeGreaterThan(screen.width);

  await dragBy(page, screen.x + screen.width / 2, screen.y + screen.height / 2, 100, 0);

  // Notion pans by the travel over the zoom (80px at 150% moves 53.33): 100px at 400% is 25.
  await expect(async () => {
    const after = await requireBoundingBox(image, 'lightbox image');

    expect(after.x - before.x).toBeGreaterThan(20);
    expect(after.x - before.x).toBeLessThan(30);
  }).toPass();
});

test('image controls only show when hovering image or caption, not surrounding whitespace', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { type: 'image', data: { url: SAMPLE_IMAGE_URL, alt: 'pic', caption: 'hello caption', size: 'sm', alignment: 'center' } },
    ],
  });

  const imageBlock = page.locator(IMAGE_BLOCK_SELECTOR);
  const img = imageBlock.getByRole('img');
  const toolbar = imageBlock.locator('[data-role="image-overlay"]');
  const caption = imageBlock.getByRole('textbox');

  await expect(img).toBeVisible();

  await page.mouse.move(0, 0);
  expect(await toolbar.evaluate((el) => getComputedStyle(el).opacity)).toBe('0');

  // Hover empty space inside the tool root but outside the image figure.
  const rootBox = await requireBoundingBox(imageBlock, 'image block root');
  const figureBox = await requireBoundingBox(imageBlock.locator('[data-role="image-figure"]'), 'image figure');
  const whitespaceX = rootBox.x + 4;
  const whitespaceY = figureBox.y + figureBox.height / 2;
  await page.mouse.move(whitespaceX, whitespaceY);
  await expect.poll(() => toolbar.evaluate((el) => getComputedStyle(el).opacity)).toBe('0');

  await caption.hover();
  await expect.poll(() => toolbar.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');

  await page.mouse.move(0, 0);
  await expect.poll(() => toolbar.evaluate((el) => getComputedStyle(el).opacity)).toBe('0');

  await img.hover();
  await expect.poll(() => toolbar.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
});

test('alignment change does not leave controls stuck visible after mouse leaves', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      // md, not sm: below 360px the layout island (align) moves into the "more" menu.
      { type: 'image', data: { url: SAMPLE_IMAGE_URL, alt: 'pic', size: 'md', alignment: 'center' } },
    ],
  });

  const imageBlock = page.locator(IMAGE_BLOCK_SELECTOR);
  const img = imageBlock.getByRole('img');
  const toolbar = imageBlock.locator('[data-role="image-overlay"]');

  await expect(img).toBeVisible();
  await img.hover();
  await imageBlock.locator('[data-action="align-trigger"]').click();
  await imageBlock.locator('[data-action="align-left"]').click();

  await page.mouse.move(0, 0);
  await expect.poll(() => toolbar.evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
  await expect(imageBlock).not.toHaveAttribute('data-align-open', 'true');
});

test('drops an image file onto the editor and inserts an image block', async ({ page }) => {
  await createBlok(page);

  const paragraph = page.locator(
    `${BLOK_INTERFACE_SELECTOR} [data-blok-component="paragraph"] [contenteditable]`
  );

  await paragraph.click();

  const dropTarget = page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-component="paragraph"]`);
  const PNG_1x1_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

  await dropTarget.evaluate((element: HTMLElement, base64: string) => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);

    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    const file = new File([ bytes ], 'dropped.png', { type: 'image/png' });
    const dataTransfer = new DataTransfer();

    dataTransfer.items.add(file);

    const createDragEvent = (type: string): DragEvent => {
      const event = new DragEvent(type, { bubbles: true, cancelable: true });

      if (event.dataTransfer !== dataTransfer) {
        Object.defineProperty(event, 'dataTransfer', {
          value: dataTransfer,
          writable: false,
          configurable: true,
        });
      }

      return event;
    };

    element.dispatchEvent(createDragEvent('dragenter'));
    element.dispatchEvent(createDragEvent('dragover'));
    element.dispatchEvent(createDragEvent('drop'));
  }, PNG_1x1_BASE64);

  const imageBlock = page.locator(IMAGE_BLOCK_SELECTOR);

  await expect(imageBlock).toBeVisible();
  await expect(imageBlock).toHaveAttribute('data-state', 'rendered');
});

// r12-notion item 4: Notion eases each width step over 0.2s while a side handle is held. A change made by the
// gesture's first pointermove jumps in one frame; the release drops the transition.
const resizeEaseCheck = async (page: Page, figure: Locator): Promise<void> => {
  await figure.hover();
  const handle = figure.locator('[data-role="resize-handle"][data-edge="right"]').first();
  const box = await handle.boundingBox();

  if (!box) {
    throw new Error('no handle box');
  }
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const widthNextFrame = (): Promise<number> => figure.evaluate((el) => new Promise<number>((resolve) => {
    requestAnimationFrame(() => resolve(el.getBoundingClientRect().width));
  }));
  const settled = (): Promise<number> => figure.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));

    return el.getBoundingClientRect().width;
  });
  const transition = (): Promise<string> => figure.evaluate((el) => `${getComputedStyle(el).transitionProperty} ${getComputedStyle(el).transitionDuration} ${getComputedStyle(el).transitionTimingFunction}`);
  const start = await figure.evaluate((el) => el.getBoundingClientRect().width);

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, y);
  const firstFrame = await widthNextFrame();
  const first = await settled();

  expect(first).toBeLessThan(start - 1);
  expect(Math.abs(firstFrame - first)).toBeLessThan(0.5);

  await page.mouse.move(x - 100, y);
  const nextFrame = await widthNextFrame();

  expect(await transition()).toBe('width 0.2s ease');
  const second = await settled();

  expect(second).toBeLessThan(first - 1);
  expect(nextFrame).toBeGreaterThan(second + 1);
  await page.mouse.up();
  expect(await transition()).toBe('all 0s ease');
};

test('a side resize jumps on its first move and eases each later step over 0.2s, as Notion', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { type: 'image', data: { url: SAMPLE_IMAGE_URL, alt: 'pic' } },
    ],
  });

  const imageBlock = page.locator(IMAGE_BLOCK_SELECTOR);

  await expect(imageBlock.getByRole('img')).toBeVisible();
  await resizeEaseCheck(page, imageBlock.locator('[data-role="image-figure"]'));
});

test('read-only mode hides overlay and resize handles', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { type: 'image', data: { url: SAMPLE_IMAGE_URL, alt: 'pic' } },
    ],
  });

  const imageBlock = page.locator(IMAGE_BLOCK_SELECTOR);

  await expect(imageBlock.getByRole('img')).toBeVisible();

  await page.evaluate(async () => {
    const blok = window.blokInstance ?? (() => {
      throw new Error('Blok instance not found');
    })();

    await blok.readOnly.toggle(true);
  });

  await page.waitForFunction(() => window.blokInstance?.readOnly.isEnabled === true);

  await expect(imageBlock.locator('[data-role="image-overlay"]')).toHaveCount(0);
  await expect(imageBlock.locator('[data-role="resize-handle"]')).toHaveCount(0);
});

test('one Escape closes the align popover and keeps focus on its trigger; the next enters navigation mode', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { type: 'image', data: { url: SAMPLE_IMAGE_URL, alt: 'pic', size: 'md', alignment: 'center' } },
    ],
  });

  const imageBlock = page.locator(IMAGE_BLOCK_SELECTOR);
  const wrapper = page.getByTestId('block-wrapper').filter({ has: page.getByRole('img', { name: 'pic' }) });
  const trigger = imageBlock.getByRole('button', { name: 'Alignment', exact: true });

  await imageBlock.getByRole('img').hover();
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(trigger).toBeFocused();

  await page.keyboard.press('Escape');

  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(wrapper).not.toHaveAttribute('data-blok-navigation-focused', 'true');
  await expect(trigger).toBeFocused();

  await page.keyboard.press('Escape');

  await expect(wrapper).toHaveAttribute('data-blok-navigation-focused', 'true');
});
