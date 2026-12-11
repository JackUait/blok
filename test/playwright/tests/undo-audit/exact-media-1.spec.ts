import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import type { OutputData } from '@/types';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';
import { expectExactUndoE2E, pause, snapshotExact } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set([
  "MEDIA-10 image GIF file converted to video (column)",
  "MEDIA-10 image GIF file converted to video (table-cell)",
  "MEDIA-10 image GIF file converted to video (toggle)",
  "MEDIA-10 image GIF file converted to video (top)",
  "MEDIA-11 image GIF URL converted to video (table-cell)",
  "MEDIA-11 image GIF URL converted to video (top)",
  "MEDIA-15 image resized by its side handle (table-cell)",
  "MEDIA-24 image Retry after a failed upload (top)",
  "MEDIA-25 image with a local file deleted from the overlay (top)",
  "MEDIA-27 video entered URL fails after Replace: one undo restores the replaced video (top)",
  "MEDIA-29 video URL pasted, Embed picked (column)",
  "MEDIA-29 video URL pasted, Embed picked (top)",
  "MEDIA-6 image entered URL fails after Replace: one undo restores the replaced image (top)",
  "MEDIA-7 image URL pasted, Embed picked (column)",
  "MEDIA-7 image URL pasted, Embed picked (toggle)",
  "MEDIA-7 image URL pasted, Embed picked (top)",
  "MEDIA-9 image file pasted (column)",
  "MEDIA-9 image file pasted (table-cell)",
  "MEDIA-9 image file pasted (toggle)",
  "MEDIA-9 image file pasted (top)",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

type Block = OutputData['blocks'][number];

declare global {
  interface Window {
    defaultBlockTools: Record<string, { class: unknown }>;
  }
}

const IMAGE_URL = 'http://localhost:4444/test/playwright/fixtures/image/shot.png';
const IMAGE_FILE = join(process.cwd(), 'test/playwright/fixtures/image/shot.png');
const GIF_FILE = join(process.cwd(), 'test/playwright/fixtures/image/animated.gif');
const GIF_URL = 'http://localhost:4444/test/playwright/fixtures/image/animated.gif';
const VIDEO_URL = 'http://localhost:4444/public/samples/big-buck-bunny.mp4';

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const OUT = P('out', 'outside');

/** Puts `blocks` (roots get the parent) inside the container `ctx`, with a root block `out` after. */
const place = (ctx: string, blocks: Block[]): Block[] => {
  const rootIds = blocks.filter(bl => bl.parent === undefined).map(bl => bl.id as string);
  const inBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'box' } : bl));

  switch (ctx) {
    case 'top':
      return [...blocks, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Outer', isOpen: true }, content: rootIds }, ...inBox, OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: rootIds },
        ...inBox,
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    case 'table-cell': {
      const tableInBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'tbl' } : bl));
      const others = [P('c01', 'B1', 'tbl'), P('c10', 'A2', 'tbl'), P('c11', 'B2', 'tbl')];
      const content = [
        [{ blocks: rootIds, id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
        [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
      ];

      return [
        P('before', 'before'),
        {
          id: 'tbl',
          type: 'table',
          data: { withHeadings: false, withHeadingColumn: false, content },
          content: [...rootIds, ...others.map(o => o.id as string)],
        },
        ...tableInBox,
        ...others,
        OUT,
      ];
    }
    default:
      throw new Error(`unknown context ${ctx}`);
  }
};

/**
 * - none: the tools' own defaults (no uploader).
 * - fail-then-ok: image uploadByFile fails once, then stores IMAGE_URL.
 * - url-reject: image and video uploadByUrl always fail.
 * - url-late: image uploadByUrl stores IMAGE_URL after 300ms.
 */
type Mode = 'none' | 'fail-then-ok' | 'url-reject' | 'url-late';

/** Like mountExact, but tool configs with functions are built inside the page. */
const mountMedia = async (page: Page, blocks: Block[], mode: Mode = 'none'): Promise<void> => {
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ list, how, stored }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    window.localStorage.clear();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    const tools: Record<string, unknown> = {};
    const calls = { n: 0 };

    if (how === 'fail-then-ok') {
      tools.image = {
        class: window.defaultBlockTools.image.class,
        config: {
          uploader: {
            uploadByFile: (f: File) => {
              calls.n++;

              return calls.n === 1 ? Promise.reject(new Error('500')) : Promise.resolve({ url: stored, fileName: f.name });
            },
          },
        },
      };
    }
    if (how === 'url-reject') {
      tools.image = {
        class: window.defaultBlockTools.image.class,
        config: { uploader: { uploadByUrl: () => Promise.reject(new Error('404')) } },
      };
      tools.video = {
        class: window.defaultBlockTools.video.class,
        config: { uploader: { uploadByUrl: () => Promise.reject(new Error('404')) } },
      };
    }
    if (how === 'url-late') {
      tools.image = {
        class: window.defaultBlockTools.image.class,
        config: {
          uploader: {
            uploadByUrl: () => new Promise((resolve) => {
              window.setTimeout(() => resolve({ url: stored }), 300);
            }),
          },
        },
      };
    }
    const blok = new window.Blok({ holder: 'blok', tools, data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { list: blocks, how: mode, stored: IMAGE_URL });
  await openFixtureToggles(page, { blocks });
  await pause(page);
};

/** The darkroom, opened from the overlay's ⋯ menu: a narrow figure has no room for the crop button. */
const openDarkroom = async (page: Page, image: Locator): Promise<Locator> => {
  await image.hover();
  await image.locator('[data-action="more"]').click();
  await page.locator('[data-blok-item-name="image-crop"]').click();
  const dialog = page.getByRole('dialog', { name: 'Crop image' });

  await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);

  return dialog;
};

const tool = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"] [data-blok-tool]`).first();

const blockData = (page: Page, id: string): Promise<Record<string, unknown> | undefined> =>
  page.evaluate(async (blockId) => {
    const out = await window.blokInstance?.blocks.getById(blockId)?.save();

    return out ? out.data : undefined;
  }, id);

const pasteInto = async (page: Page, id: string, kind: 'text' | 'html', value: string): Promise<void> => {
  const target = page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

  await target.click();
  await target.evaluate((element: HTMLElement, { type, data }) => {
    const dt = new DataTransfer();

    if (type === 'html') {
      dt.setData('text/html', data);
    }
    dt.setData('text/plain', type === 'html' ? '' : data);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, { type: kind, data: value });
};

const enterUrl = async (page: Page, id: string, url: string): Promise<void> => {
  const block = tool(page, id);

  await block.locator('[data-action="from-link"]').click();
  await block.getByRole('textbox').fill(url);
  await block.locator('[data-action="submit-url"]').click();
};

const savedOf = (saved: unknown): Array<{ id: string; type: string; data: Record<string, unknown> }> =>
  saved as Array<{ id: string; type: string; data: Record<string, unknown> }>;

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.describe('undo exactness: MEDIA part 1 (e2e)', () => {
  // MEDIA-6 Chromium repro of the jsdom red.
  test('MEDIA-6 image entered URL fails after Replace: one undo restores the replaced image (top)', async ({ page }) => {
    const variants = [{ url: IMAGE_URL, mimeType: 'image/png' }, { url: 'http://localhost:4444/x.avif', mimeType: 'image/avif' }];

    await mountMedia(page, place('top', [{ id: 'img', type: 'image', data: { url: IMAGE_URL, variants } }]), 'url-reject');
    const fresh = await snapshotExact(page);
    const image = tool(page, 'img');

    await image.hover();
    await image.locator('[data-action="replace"]').click();
    await expect(image).toHaveAttribute('data-state', 'empty');
    await pause(page);
    const mid = await snapshotExact(page);

    await enterUrl(page, 'img', 'https://elsewhere.example.com/pic.png');
    await expect(image).toHaveAttribute('data-state', 'error');
    await pause(page);
    const post = await snapshotExact(page);

    expect(post.model, 'failure: model').toEqual(mid.model);
    await page.evaluate(() => window.blokInstance?.history.undo());
    await pause(page, 300);
    const undone = await snapshotExact(page);

    expect(undone.saved, 'undo: saved').toEqual(fresh.saved);
    expect(undone.model, 'undo: model').toEqual(fresh.model);
  });

  // MEDIA-24 Chromium repro: undo of Retry.
  test('MEDIA-24 image Retry after a failed upload (top)', async ({ page }) => {
    await mountMedia(page, place('top', [{ id: 'img', type: 'image', data: { url: '' } }]), 'fail-then-ok');
    const image = tool(page, 'img');

    await image.getByTestId('file-input').setInputFiles(IMAGE_FILE);
    await expect(image).toHaveAttribute('data-state', 'error');
    await pause(page);
    const { after } = await expectExactUndoE2E(page, async () => {
      await image.locator('[data-action="retry"]').click();
      await expect.poll(async () => (await blockData(page, 'img'))?.url).toBe(IMAGE_URL);
    }, { via: 'api' });

    expect(savedOf(after.saved).find(b => b.id === 'img')?.data.url).toBe(IMAGE_URL);
  });

  // MEDIA-7: the paste menu's Embed pick on a pasted image URL (applyResult).
  for (const ctx of ['top', 'toggle', 'column', 'table-cell']) {
    test(`MEDIA-7 image URL pasted, Embed picked (${ctx})`, async ({ page }) => {
      await mountMedia(page, place(ctx, [P('p', '')]));
      await pasteInto(page, 'p', 'text', IMAGE_URL);
      await expect(page.locator('[data-blok-item-name="paste-menu-embed"]')).toBeVisible();
      await pause(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-item-name="paste-menu-embed"]').click();
        await expect(page.locator('[data-blok-tool="image"]')).toHaveAttribute('data-state', 'rendered');
      }, { via: 'api', freshLoad: false });

      expect(savedOf(after.saved).some(b => b.type === 'image' && b.data.url === IMAGE_URL)).toBe(true);
    });
  }

  // MEDIA-8: HTML <img> paste: Blok-marked (applyResult) vs foreign data: URL (startUrl).
  for (const ctx of ['top', 'table-cell', 'column']) {
    test(`MEDIA-8 image <img> pasted with the Blok mark (${ctx})`, async ({ page }) => {
      await mountMedia(page, place(ctx, [P('p', '')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await pasteInto(page, 'p', 'html', `<img src="${IMAGE_URL}" data-blok-hosted="">`);
        await expect(page.locator('[data-blok-tool="image"]')).toHaveAttribute('data-state', 'rendered');
      }, { via: 'api' });

      expect(savedOf(after.saved).some(b => b.type === 'image' && b.data.url === IMAGE_URL)).toBe(true);
    });

    test(`MEDIA-8 image foreign <img> data URL pasted (${ctx})`, async ({ page }) => {
      await mountMedia(page, place(ctx, [P('p', '')]));
      const dataUrl = await page.evaluate(async (src) => {
        const blob = await (await fetch(src)).blob();

        return await new Promise<string>((resolve) => {
          const reader = new FileReader();

          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.readAsDataURL(blob);
        });
      }, IMAGE_URL);
      const { after } = await expectExactUndoE2E(page, async () => {
        await pasteInto(page, 'p', 'html', `<img src="${dataUrl}">`);
        await expect(page.locator('[data-blok-tool="image"]')).toHaveAttribute('data-state', 'rendered');
      }, { via: 'api' });

      expect(savedOf(after.saved).some(b => b.type === 'image')).toBe(true);
    });
  }

  // MEDIA-9: an image file pasted into an empty paragraph.
  for (const ctx of ['top', 'toggle', 'column', 'table-cell']) {
    test(`MEDIA-9 image file pasted (${ctx})`, async ({ page }) => {
      await mountMedia(page, place(ctx, [P('p', '')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        const target = page.locator('[data-blok-id="p"] [contenteditable="true"]').first();

        await target.click();
        await target.evaluate(async (element: HTMLElement, src) => {
          const blob = await (await fetch(src)).blob();
          const dt = new DataTransfer();

          dt.items.add(new File([blob], 'shot.png', { type: 'image/png' }));
          element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        }, IMAGE_URL);
        await expect(page.locator('[data-blok-tool="image"]')).toHaveAttribute('data-state', 'rendered');
      }, { via: 'api' });

      expect(savedOf(after.saved).some(b => b.type === 'image' && b.data.fileName === 'shot.png')).toBe(true);
    });
  }

  // MEDIA-10: a GIF file becomes a video block, as derived data of the pick.
  for (const ctx of ['top', 'toggle', 'column', 'table-cell']) {
    test(`MEDIA-10 image GIF file converted to video (${ctx})`, async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'Only Chromium has ImageDecoder, so only it converts GIFs');
      test.setTimeout(60_000);
      await mountMedia(page, place(ctx, [{ id: 'img', type: 'image', data: { url: '' } }]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await tool(page, 'img').getByTestId('file-input').setInputFiles(GIF_FILE);
        await expect(page.locator('[data-blok-tool="video"]')).toHaveCount(1, { timeout: 30_000 });
      }, { via: 'api' });

      expect(savedOf(after.saved).some(b => b.type === 'video')).toBe(true);
    });
  }

  // MEDIA-11: a GIF link becomes a video block.
  for (const ctx of ['top', 'table-cell']) {
    test(`MEDIA-11 image GIF URL converted to video (${ctx})`, async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'Only Chromium has ImageDecoder, so only it converts GIFs');
      test.setTimeout(60_000);
      await mountMedia(page, place(ctx, [{ id: 'img', type: 'image', data: { url: '' } }]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await enterUrl(page, 'img', GIF_URL);
        await expect(page.locator('[data-blok-tool="video"]')).toHaveCount(1, { timeout: 30_000 });
      }, { via: 'api' });

      expect(savedOf(after.saved).some(b => b.type === 'video')).toBe(true);
    });
  }

  // MEDIA-12: the natural size cached on load joins the url step, and alone adds none.
  for (const ctx of ['top', 'table-cell', 'column']) {
    test(`MEDIA-12 image natural size joins the link step (${ctx})`, async ({ page }) => {
      await mountMedia(page, place(ctx, [{ id: 'img', type: 'image', data: { url: '' } }]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await enterUrl(page, 'img', IMAGE_URL);
        await expect.poll(async () => (await blockData(page, 'img'))?.naturalWidth).toBeGreaterThan(0);
      }, { via: 'api' });

      expect(savedOf(after.saved).find(b => b.id === 'img')?.data.naturalWidth).toBeGreaterThan(0);
    });
  }

  test('MEDIA-12 image natural size cached on load adds no step (top)', async ({ page }) => {
    await mountMedia(page, place('top', [{ id: 'img', type: 'image', data: { url: IMAGE_URL } }]));
    await expect.poll(async () => (await blockData(page, 'img'))?.naturalWidth).toBeGreaterThan(0);
    await pause(page);

    expect(await page.evaluate(() => window.blokInstance?.history.canUndo())).toBe(false);
  });

  // MEDIA-13: caption typed, committed on blur.
  for (const ctx of ['top', 'toggle', 'column', 'table-cell']) {
    test(`MEDIA-13 image caption typed then blurred (${ctx})`, async ({ page }) => {
      await mountMedia(page, place(ctx, [{ id: 'img', type: 'image', data: { url: IMAGE_URL } }]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await tool(page, 'img').getByRole('textbox').click();
        await page.keyboard.type('cap');
        await page.getByText('outside', { exact: true }).click();
      });

      expect(savedOf(after.saved).find(b => b.id === 'img')?.data.caption).toBe('cap');
    });
  }

  // MEDIA-14: Cmd+Z inside the caption before blur; the later blur must not commit again.
  test('MEDIA-14 image caption typed, undone before blur (top)', async ({ page }) => {
    await mountMedia(page, place('top', [{ id: 'img', type: 'image', data: { url: IMAGE_URL } }]));
    const caption = tool(page, 'img').getByRole('textbox');
    const { before, after } = await expectExactUndoE2E(page, async () => {
      await caption.click();
      await page.keyboard.type('cap');
    });

    expect(savedOf(after.saved).find(b => b.id === 'img')?.data.caption).toBe('cap');
    await page.getByText('outside', { exact: true }).click();
    await pause(page);
    const blurred = await snapshotExact(page);

    expect(blurred.saved, 'blur after undo: saved').toEqual(before.saved);
    expect(blurred.model, 'blur after undo: model').toEqual(before.model);
    expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'blur after undo made a step').toBe(false);
  });

  // MEDIA-15: drag the right resize handle.
  for (const ctx of ['top', 'column', 'table-cell', 'toggle']) {
    test(`MEDIA-15 image resized by its side handle (${ctx})`, async ({ page }) => {
      await mountMedia(page, place(ctx, [{ id: 'img', type: 'image', data: { url: IMAGE_URL } }]));
      const image = tool(page, 'img');

      await expect.poll(async () => (await blockData(page, 'img'))?.naturalWidth).toBeGreaterThan(0);
      const { after } = await expectExactUndoE2E(page, async () => {
        await image.hover();
        const handle = image.locator('[data-role="resize-handle"][data-edge="right"]');
        const box = await handle.boundingBox();

        if (box === null) {
          throw new Error('no handle box');
        }
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;

        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - 40, y, { steps: 5 });
        await page.mouse.move(x - 80, y, { steps: 5 });
        await page.mouse.up();
      }, { via: 'api' });

      expect(typeof savedOf(after.saved).find(b => b.id === 'img')?.data.width).toBe('number');
      // The drag preview writes an inline width on the figure; undo must not leave it.
      const inline = await image.locator('[data-role="image-figure"]').evaluate((f: HTMLElement) => f.style.width);

      expect(inline).toBe('');
    });
  }

  // MEDIA-21: alt text saved, and an existing alt cleared.
  for (const ctx of ['top', 'table-cell']) {
    test(`MEDIA-21 image alt text saved (${ctx})`, async ({ page }) => {
      await mountMedia(page, place(ctx, [{ id: 'img', type: 'image', data: { url: IMAGE_URL } }]));
      const image = tool(page, 'img');
      const { after } = await expectExactUndoE2E(page, async () => {
        await image.hover();
        await image.locator('[data-action="alt-edit"]').click();
        const field = page.locator('[data-role="image-alt-popover"] textarea');

        await field.fill('A cat');
        await field.press('Enter');
        await expect(image).toHaveAttribute('data-alt', 'set');
      }, { via: 'api' });

      expect(savedOf(after.saved).find(b => b.id === 'img')?.data.alt).toBe('A cat');
    });

    test(`MEDIA-21 image alt text cleared (${ctx})`, async ({ page }) => {
      await mountMedia(page, place(ctx, [{ id: 'img', type: 'image', data: { url: IMAGE_URL, alt: 'old alt' } }]));
      const image = tool(page, 'img');
      const { after } = await expectExactUndoE2E(page, async () => {
        await image.hover();
        await image.locator('[data-action="alt-edit"]').click();
        const field = page.locator('[data-role="image-alt-popover"] textarea');

        await field.fill('');
        await field.press('Enter');
        await expect(image).toHaveAttribute('data-alt', 'none');
      }, { via: 'api' });

      expect(savedOf(after.saved).find(b => b.id === 'img')?.data.alt).toBeUndefined();
    });
  }

  // MEDIA-22: darkroom Apply with crop ratio, rotate and flip.
  for (const ctx of ['top', 'table-cell', 'column']) {
    test(`MEDIA-22 image darkroom applied (${ctx})`, async ({ page }) => {
      await mountMedia(page, place(ctx, [{ id: 'img', type: 'image', data: { url: IMAGE_URL, width: 60 } }]));
      const image = tool(page, 'img');

      await expect.poll(async () => (await blockData(page, 'img'))?.naturalWidth).toBeGreaterThan(0);
      await pause(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        const dialog = await openDarkroom(page, image);

        await page.locator('[data-ratio="1"]').click();
        await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);
        await dialog.getByRole('button', { name: 'Rotate left' }).click();
        await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);
        await dialog.getByRole('button', { name: 'Flip' }).click();
        await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);
        await dialog.locator('[data-action="done"]').click();
        await expect(dialog).toHaveCount(0);
      }, { via: 'api' });
      const data = savedOf(after.saved).find(b => b.id === 'img')?.data;

      expect(data?.crop).toBeDefined();
      expect(data?.flipX).toBe(true);
    });
  }

  // MEDIA-23: Cancel writes nothing.
  test('MEDIA-23 image darkroom cancelled (top)', async ({ page }) => {
    await mountMedia(page, place('top', [{ id: 'img', type: 'image', data: { url: IMAGE_URL } }]));
    const image = tool(page, 'img');

    await expect.poll(async () => (await blockData(page, 'img'))?.naturalWidth).toBeGreaterThan(0);
    await pause(page);
    const before = await snapshotExact(page);

    const dialog = await openDarkroom(page, image);

    await dialog.getByRole('button', { name: 'Rotate left' }).click();
    await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);
    await dialog.locator('[data-action="cancel"]').click();
    await expect(dialog).toHaveCount(0);
    await pause(page);
    const after = await snapshotExact(page);

    expect(after.saved).toEqual(before.saved);
    expect(after.model).toEqual(before.model);
    expect(await page.evaluate(() => window.blokInstance?.history.canUndo())).toBe(false);
  });

  // MEDIA-29: a video URL pasted, Embed picked (video applyResult).
  for (const ctx of ['top', 'table-cell', 'column']) {
    test(`MEDIA-29 video URL pasted, Embed picked (${ctx})`, async ({ page }) => {
      await mountMedia(page, place(ctx, [P('p', '')]));
      await pasteInto(page, 'p', 'text', VIDEO_URL);
      await expect(page.locator('[data-blok-item-name="paste-menu-embed"]')).toBeVisible();
      await pause(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-item-name="paste-menu-embed"]').click();
        await expect(page.locator('[data-blok-tool="video"]')).toHaveCount(1);
      }, { via: 'api', freshLoad: false });

      expect(savedOf(after.saved).some(b => b.type === 'video' && b.data.url === VIDEO_URL)).toBe(true);
    });
  }
  // MEDIA-8 with a host uploader: the late upload result must join the paste step.
  test('MEDIA-8 image foreign <img> data URL pasted, uploaded late by the host (top)', async ({ page }) => {
    await mountMedia(page, place('top', [P('p', '')]), 'url-late');
    const dataUrl = await page.evaluate(async (src) => {
      const blob = await (await fetch(src)).blob();

      return await new Promise<string>((resolve) => {
        const reader = new FileReader();

        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.readAsDataURL(blob);
      });
    }, IMAGE_URL);
    const { after } = await expectExactUndoE2E(page, async () => {
      await pasteInto(page, 'p', 'html', `<img src="${dataUrl}">`);
      await expect.poll(async () => savedOf((await snapshotExact(page)).saved).some(b => b.type === 'image' && b.data.url === IMAGE_URL)).toBe(true);
    }, { via: 'api' });

    expect(savedOf(after.saved).some(b => b.type === 'image' && b.data.url === IMAGE_URL)).toBe(true);
  });

  // MEDIA-20: Replace from the overlay, with the animated swap a browser runs.
  test('MEDIA-20 image Replace from the overlay (top)', async ({ page }) => {
    await mountMedia(page, place('top', [{ id: 'img', type: 'image', data: { url: IMAGE_URL, fileName: 'shot.png', caption: 'cap' } }]));
    const image = tool(page, 'img');

    await expect.poll(async () => (await blockData(page, 'img'))?.naturalWidth).toBeGreaterThan(0);
    await pause(page);
    const { after } = await expectExactUndoE2E(page, async () => {
      await image.hover();
      await image.locator('[data-action="replace"]').click();
      await expect(image).toHaveAttribute('data-state', 'empty');
    }, { via: 'api' });

    expect(savedOf(after.saved).some(b => b.id === 'img')).toBe(false);
  });

  // MEDIA-25: delete a local (blob:) image from the overlay; undo must show it again.
  test('MEDIA-25 image with a local file deleted from the overlay (top)', async ({ page }) => {
    await mountMedia(page, place('top', [P('keep', 'keep'), { id: 'img', type: 'image', data: { url: '' } }]));
    const image = tool(page, 'img');

    await image.getByTestId('file-input').setInputFiles(IMAGE_FILE);
    await expect(image).toHaveAttribute('data-state', 'rendered');
    await expect.poll(async () => (await blockData(page, 'img'))?.naturalWidth).toBeGreaterThan(0);
    await pause(page);
    const { after } = await expectExactUndoE2E(page, async () => {
      await image.locator('[data-action="delete"]').dispatchEvent('click');
      await expect(page.locator('[data-blok-id="img"]')).toHaveCount(0);
    }, { via: 'api', freshLoad: false });

    expect(savedOf(after.saved).some(b => b.id === 'img')).toBe(false);
  });
  // MEDIA-27 Chromium repro of the jsdom red. Replace runs the menu item's own tool method.
  test('MEDIA-27 video entered URL fails after Replace: one undo restores the replaced video (top)', async ({ page }) => {
    await mountMedia(page, place('top', [{ id: 'vid', type: 'video', data: { url: VIDEO_URL } }]), 'url-reject');
    const fresh = await snapshotExact(page);

    await page.evaluate(() => window.blokInstance?.blocks.getById('vid')?.call('transitionToEmpty'));
    await expect(tool(page, 'vid').locator('[data-action="from-link"]')).toHaveCount(1);
    await pause(page);
    const mid = await snapshotExact(page);

    await enterUrl(page, 'vid', 'https://elsewhere.example.com/clip.mp4');
    await expect(tool(page, 'vid').locator('[data-role="video-error"]')).toHaveCount(1);
    await pause(page);
    const post = await snapshotExact(page);

    expect(post.model, 'failure: model').toEqual(mid.model);
    await page.evaluate(() => window.blokInstance?.history.undo());
    await pause(page, 300);
    const undone = await snapshotExact(page);

    expect(undone.saved, 'undo: saved').toEqual(fresh.saved);
    expect(undone.model, 'undo: model').toEqual(fresh.model);
  });
});



