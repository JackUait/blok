import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import type { OutputData } from '@/types';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

/**
 * Media blocks inside a table cell: a resize drag and a GIF that turns into a
 * video must each be one exact undo step, as they are at the top level.
 */

type Block = OutputData['blocks'][number];

const IMAGE_FILE = join(process.cwd(), 'test/playwright/fixtures/image/shot.png');
const IMAGE_URL = 'http://localhost:4444/test/playwright/fixtures/image/shot.png';
const GIF_FILE = join(process.cwd(), 'test/playwright/fixtures/image/animated.gif');
const GIF_URL = 'http://localhost:4444/test/playwright/fixtures/image/animated.gif';
const VIDEO_URL = 'http://localhost:4444/public/samples/big-buck-bunny.mp4';

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const inCell = (child: Block): Block[] => [
  P('before', 'before'),
  {
    id: 'tbl',
    type: 'table',
    data: {
      withHeadings: false,
      withHeadingColumn: false,
      content: [
        [{ blocks: [child.id as string], id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
        [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
      ],
    },
    content: [child.id as string, 'c01', 'c10', 'c11'],
  },
  { ...child, parent: 'tbl' },
  P('c01', 'B1', 'tbl'),
  P('c10', 'A2', 'tbl'),
  P('c11', 'B2', 'tbl'),
  P('out', 'outside'),
];

/**
 * Uploaders that store real links, so redo shows media that still loads. With
 * none the tools keep blob links, which undo revokes.
 */
const mountWithUploads = async (page: Page, blocks: Block[]): Promise<void> => {
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ list, imageUrl, videoUrl }) => {
    const defaults = (window as unknown as { defaultBlockTools: Record<string, { class: unknown }> }).defaultBlockTools;

    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    window.localStorage.clear();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    const tools = {
      video: { class: defaults.video.class, config: { uploader: { uploadByFile: () => Promise.resolve({ url: videoUrl }) } } },
      file: {
        class: defaults.file.class,
        config: { uploader: { uploadByFile: (f: File) => Promise.resolve({ url: imageUrl, fileName: f.name, mimeType: f.type }) } },
      },
    };
    const blok = new window.Blok({ holder: 'blok', tools, data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { list: blocks, imageUrl: IMAGE_URL, videoUrl: VIDEO_URL });
  await pause(page);
};

const tool = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"] [data-blok-tool]`).first();

const savedBlocks = (page: Page): Promise<Block[]> => page.evaluate(async () => (await window.blokInstance?.save())?.blocks ?? []);

const dragRightHandle = async (page: Page, media: Locator, dx: number): Promise<void> => {
  await media.hover();
  const box = await media.locator('[data-role="resize-handle"][data-edge="right"]').first().boundingBox();

  if (box === null) {
    throw new Error('no resize handle box');
  }
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - dx, y, { steps: 8 });
  await page.mouse.up();
};

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.describe('undo of media gestures inside a table cell', () => {
  test('an image resized by its side handle is one undo step', async ({ page }) => {
    await mountExact(page, inCell({ id: 'img', type: 'image', data: { url: IMAGE_URL } }));
    const image = tool(page, 'img');

    await expect.poll(async () => (await savedBlocks(page)).find(b => b.id === 'img')?.data.naturalWidth).toBeGreaterThan(0);
    await pause(page);

    const { after } = await expectExactUndoE2E(page, () => dragRightHandle(page, image, 80), { via: 'api' });

    expect(typeof (after.saved as Block[]).find(b => b.id === 'img')?.data.width).toBe('number');
    // The drag preview writes an inline width on the figure; undo must not leave it.
    expect(await image.locator('[data-role="image-figure"]').evaluate((f: HTMLElement) => f.style.width)).toBe('');
  });

  test('a video resized by drag is one undo step', async ({ page }) => {
    await mountExact(page, inCell({ id: 'm', type: 'video', data: { url: VIDEO_URL } }));

    const { after } = await expectExactUndoE2E(page, () => dragRightHandle(page, tool(page, 'm'), 60), { via: 'api' });

    expect((after.saved as Block[]).find(b => b.id === 'm')?.data.width).toEqual(expect.any(Number));
  });

  test('a GIF file that becomes a video: undo brings the image back into its cell', async ({ page }) => {
    // GIFs convert only where ImageDecoder exists: this project is Chromium.
    test.setTimeout(60_000);
    await mountWithUploads(page, inCell({ id: 'img', type: 'image', data: { url: '' } }));

    const { after } = await expectExactUndoE2E(page, async () => {
      await tool(page, 'img').getByTestId('file-input').setInputFiles(GIF_FILE);
      await expect(page.locator('[data-blok-tool="video"]')).toHaveCount(1, { timeout: 30_000 });
    }, { via: 'api' });

    expect((after.saved as Block[]).some(b => b.type === 'video')).toBe(true);
  });

  test('a GIF link that becomes a video: undo brings the image back into its cell', async ({ page }) => {
    // GIFs convert only where ImageDecoder exists: this project is Chromium.
    test.setTimeout(60_000);
    await mountWithUploads(page, inCell({ id: 'img', type: 'image', data: { url: '' } }));

    const { after } = await expectExactUndoE2E(page, async () => {
      const block = tool(page, 'img');

      await block.locator('[data-action="from-link"]').click();
      await block.getByRole('textbox').fill(GIF_URL);
      await block.locator('[data-action="submit-url"]').click();
      await expect(page.locator('[data-blok-tool="video"]')).toHaveCount(1, { timeout: 30_000 });
    }, { via: 'api' });

    expect((after.saved as Block[]).some(b => b.type === 'video')).toBe(true);
  });

  test('a picked image file turns a file block into an image: undo brings the file block back', async ({ page }) => {
    await mountWithUploads(page, inCell({ id: 'm', type: 'file', data: { url: '' } }));

    const { after } = await expectExactUndoE2E(page, async () => {
      await tool(page, 'm').getByTestId('file-input').setInputFiles(IMAGE_FILE);
      await expect.poll(async () => (await savedBlocks(page)).map(b => b.type)).toContain('image');
    }, { via: 'api' });

    expect((after.saved as Block[]).some(b => b.type === 'image')).toBe(true);
  });

  test('a file link ending in .png turns a file block into an image: undo brings the file block back', async ({ page }) => {
    await mountExact(page, inCell({ id: 'm', type: 'file', data: { url: '' } }));

    const { after } = await expectExactUndoE2E(page, async () => {
      const block = tool(page, 'm');

      await block.locator('[data-action="from-link"]').click();
      const field = block.getByRole('textbox');

      await field.fill(IMAGE_URL);
      await field.press('Enter');
      await expect.poll(async () => (await savedBlocks(page)).map(b => b.type)).toContain('image');
    }, { via: 'api' });

    expect((after.saved as Block[]).some(b => b.type === 'image')).toBe(true);
  });
});
