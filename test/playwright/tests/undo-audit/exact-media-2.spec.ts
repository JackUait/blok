import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { OutputData } from '@/types';

import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';
import { expectExactUndoE2E, pause, snapshotExact, UNDO, type ExactSnapshot } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set([
  "MEDIA-33 video resize width by drag [table-cell]",
  "MEDIA-46 file picked image becomes an image block, undo in a table cell (Chromium)",
  "MEDIA-47 file link ending .png becomes an image block, undo in a table cell (Chromium)",
  "MEDIA-52 bookmark preview that lands after the link was undone writes nothing (Chromium)",
  "MEDIA-54 paste a YouTube link into an empty paragraph, pick Embed [top]",
  "MEDIA-54 paste link into an empty paragraph, pick Bookmark: one undo brings the link back [column]",
  "MEDIA-54 paste link into an empty paragraph, pick Bookmark: one undo brings the link back [toggle]",
  "MEDIA-54 paste link into an empty paragraph, pick Bookmark: one undo brings the link back [top]",
  "MEDIA-54 paste link into an empty paragraph, pick Bookmark: undo from before the paste [column]",
  "MEDIA-54 paste link into an empty paragraph, pick Bookmark: undo from before the paste [toggle]",
  "MEDIA-54 paste link into an empty paragraph, pick Bookmark: undo from before the paste [top]",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Area MEDIA, part 2 (Chromium half): typing in media fields, pointer resize,
 * real audio decoding, the cover picker and the link paste menu.
 */

type Block = OutputData['blocks'][number];
type Setup = 'none' | 'page';

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const OUT = P('out', 'outside');

const VIDEO_URL = 'http://localhost:4444/public/samples/big-buck-bunny.mp4';
const AUDIO_FILE = join(process.cwd(), 'public/samples/soundhelix-song-1.mp3');
const COVER_FILE = join(process.cwd(), 'public/samples/soundhelix-song-1-cover.png');
const IMAGE_FILE = join(process.cwd(), 'test/playwright/fixtures/image/shot.png');
const TEXT_FILE = join(process.cwd(), 'public/samples/release-notes.txt');
const LINK = 'https://example.com/article';
const UNFURL = { success: 1, link: LINK, meta: { title: 'Stubbed Title' } };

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
        { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content }, content: [...rootIds, ...others.map(o => o.id as string)] },
        ...tableInBox,
        ...others,
        OUT,
      ];
    }
    default:
      throw new Error(`unknown context ${ctx}`);
  }
};

/** mountExact, but tool configs that hold functions are built inside the page. */
const mount = async (page: Page, blocks: Block[], setup: Setup = 'none'): Promise<void> => {
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ list, kind }) => {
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

    if (kind === 'page') {
      tools.page = {
        class: (window as unknown as { defaultBlockTools: Record<string, { class: unknown }> }).defaultBlockTools.page.class,
        config: {
          href: (pageId: string) => `https://workspace.test/pages/${pageId}`,
          pageIdFromHref: (href: string) => href.match(/^https:\/\/workspace\.test\/pages\/([\w-]+)$/)?.[1],
          resolve: () => ({ title: 'Roadmap' }),
        },
      };
    }
    const blok = new window.Blok({ holder: 'blok', tools, data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { list: blocks, kind: setup });
  await openFixtureToggles(page, { blocks });
  await pause(page);
};

const savedData = (page: Page, id: string): Promise<Record<string, unknown> | undefined> => page.evaluate(async (blockId) => {
  const blocks = (await window.blokInstance?.save())?.blocks ?? [];

  return blocks.find(b => b.id === blockId)?.data;
}, id);

const savedTypes = async (page: Page): Promise<string[]> => page.evaluate(async () =>
  ((await window.blokInstance?.save())?.blocks ?? []).map(b => b.type));

const holder = (page: Page, id: string) => page.locator(`[data-blok-id="${id}"]`);

/** The block's own field, not one inside a nested child. */
const own = (page: Page, id: string, selector: string) => holder(page, id).locator(selector).first();

const pasteText = async (page: Page, id: string, text: string): Promise<void> => {
  await holder(page, id).locator('[contenteditable="true"]').first().evaluate((element: HTMLElement, value: string) => {
    const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
      clipboardData: { getData: (type: string): string => (type === 'text/plain' ? value : ''), types: ['text/plain'] },
    });

    element.dispatchEvent(event);
  }, text);
};

const expectSameDoc = (now: ExactSnapshot, before: ExactSnapshot, when: string): void => {
  expect(now.saved, `${when}: saved`).toEqual(before.saved);
  expect(now.model, `${when}: model`).toEqual(before.model);
  expect(now.dom, `${when}: dom`).toEqual(before.dom);
};

test.describe('undo exactness: MEDIA part 2 (e2e)', () => {
  // ------------------------------------------------------------ video caption

  for (const ctx of ['top', 'table-cell']) {
    test(`MEDIA-32 video caption typed and committed on blur [${ctx}]`, async ({ page }) => {
      await mount(page, place(ctx, [{ id: 'm', type: 'video', data: { url: VIDEO_URL, captionVisible: true } }]));
      const caption = own(page, 'm', '[data-role="video-caption"]');

      const { after } = await expectExactUndoE2E(page, async () => {
        await caption.click();
        await page.keyboard.type('Big bunny');
        await page.getByText('outside', { exact: true }).click();
      });

      expect((after.saved as Block[]).find(b => b.id === 'm')?.data.caption).toBe('Big bunny');
    });
  }

  test('MEDIA-32 video caption: Cmd+Z before blur takes back the typing, not an older edit', async ({ page }) => {
    await mount(page, place('top', [{ id: 'm', type: 'video', data: { url: VIDEO_URL, captionVisible: true } }]));
    await page.getByText('outside', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.type('X');
    await pause(page);
    const before = await snapshotExact(page);

    await own(page, 'm', '[data-role="video-caption"]').click();
    await page.keyboard.type('Big bunny');
    await page.keyboard.press(UNDO);
    await pause(page, 300);
    // Blur the caption without depending on the paragraph's text.
    await holder(page, 'out').locator('[contenteditable="true"]').first().click();
    await pause(page);
    const now = await snapshotExact(page);

    const redoAfterBlur = await page.evaluate(() => window.blokInstance?.history.canRedo());

    expect(JSON.stringify((now.saved as Block[]).find(b => b.id === 'out')?.data.text), `Cmd+Z in the caption undid the older paragraph edit (canRedo after blur: ${String(redoAfterBlur)})`).toContain('outsideX');
    expectSameDoc(now, before, 'Cmd+Z before blur');
  });

  // ------------------------------------------------------------ video resize

  for (const ctx of ['top', 'column', 'table-cell']) {
    test(`MEDIA-33 video resize width by drag [${ctx}]`, async ({ page }) => {
      await mount(page, place(ctx, [{ id: 'm', type: 'video', data: { url: VIDEO_URL } }]));
      const handle = own(page, 'm', '[data-role="resize-handle"][data-edge="right"]');

      const { after } = await expectExactUndoE2E(page, async () => {
        await holder(page, 'm').hover();
        const box = await handle.boundingBox();

        if (box === null) {
          throw new Error('no resize handle box');
        }
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x - 60, box.y + box.height / 2, { steps: 8 });
        await page.mouse.up();
      }, { via: 'api' });

      expect((after.saved as Block[]).find(b => b.id === 'm')?.data.width).toEqual(expect.any(Number));
    });
  }



  // ------------------------------------------------------------ audio

  test('MEDIA-38 audio picked mp3: metadata and waveform land in the pick step', async ({ page }) => {
    await mount(page, place('top', [{ id: 'm', type: 'audio', data: { url: '' } }]));

    const { after } = await expectExactUndoE2E(page, async () => {
      await own(page, 'm', '[data-blok-testid="file-input"]').setInputFiles(AUDIO_FILE);
      await expect.poll(async () => ((await savedData(page, 'm'))?.peaks as unknown[] | undefined)?.length ?? 0, { timeout: 15000 }).toBeGreaterThan(0);
    }, { via: 'api' });

    expect((after.saved as Block[]).find(b => b.id === 'm')?.data.peaks).toBeTruthy();
  });

  for (const ctx of ['top', 'column']) {
    for (const field of ['audio-title', 'audio-artist']) {
      test(`MEDIA-40 audio ${field} typed and committed on blur [${ctx}]`, async ({ page }) => {
        await mount(page, place(ctx, [{ id: 'm', type: 'audio', data: { url: 'http://localhost:4444/public/samples/soundhelix-song-1.mp3' } }]));

        const { after } = await expectExactUndoE2E(page, async () => {
          await own(page, 'm', `[data-role="${field}"]`).click();
          await page.keyboard.type('Named');
          await page.getByText('outside', { exact: true }).click();
        });

        expect(JSON.stringify((after.saved as Block[]).find(b => b.id === 'm')?.data)).toContain('Named');
      });
    }

    test(`MEDIA-40 audio caption typed and committed on blur [${ctx}]`, async ({ page }) => {
      await mount(page, place(ctx, [{ id: 'm', type: 'audio', data: { url: 'http://localhost:4444/public/samples/soundhelix-song-1.mp3', captionVisible: true } }]));

      const { after } = await expectExactUndoE2E(page, async () => {
        await own(page, 'm', '[data-role="audio-caption"]').click();
        await page.keyboard.type('Liner');
        await page.getByText('outside', { exact: true }).click();
      });

      expect((after.saved as Block[]).find(b => b.id === 'm')?.data.caption).toBe('Liner');
    });

    test(`MEDIA-40 audio title cleared removes the key [${ctx}]`, async ({ page }) => {
      await mount(page, place(ctx, [{ id: 'm', type: 'audio', data: { url: 'http://localhost:4444/public/samples/soundhelix-song-1.mp3', title: 'Old' } }]));

      const { after } = await expectExactUndoE2E(page, async () => {
        await own(page, 'm', '[data-role="audio-title"]').click();
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.press('Backspace');
        await page.getByText('outside', { exact: true }).click();
      });

      expect((after.saved as Block[]).find(b => b.id === 'm')?.data.title).toBeUndefined();
    });
  }

  test('MEDIA-40 audio title: Cmd+Z before blur takes back the typing, not an older edit', async ({ page }) => {
    await mount(page, place('top', [{ id: 'm', type: 'audio', data: { url: 'http://localhost:4444/public/samples/soundhelix-song-1.mp3' } }]));
    await page.getByText('outside', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.type('X');
    await pause(page);
    const before = await snapshotExact(page);

    await own(page, 'm', '[data-role="audio-title"]').click();
    await page.keyboard.type('Named');
    await page.keyboard.press(UNDO);
    await pause(page, 300);
    await holder(page, 'out').locator('[contenteditable="true"]').first().click();
    await pause(page);
    const now = await snapshotExact(page);

    expect(JSON.stringify((now.saved as Block[]).find(b => b.id === 'out')?.data.text), 'Cmd+Z in the title undid the older paragraph edit').toContain('outsideX');
    expectSameDoc(now, before, 'Cmd+Z before blur');
  });

  test('MEDIA-43 audio cover picked from a file lands after the upload', async ({ page }) => {
    await mount(page, place('top', [{ id: 'm', type: 'audio', data: { url: 'http://localhost:4444/public/samples/soundhelix-song-1.mp3' } }]));

    const { after } = await expectExactUndoE2E(page, async () => {
      await own(page, 'm', '[data-role="audio-cover-change"]').click({ force: true });
      await page.locator('[data-role="audio-cover-picker"] input[type="file"]').setInputFiles(COVER_FILE);
      await expect.poll(async () => (await savedData(page, 'm'))?.coverUrl, { timeout: 10000 }).toBeTruthy();
    }, { via: 'api' });

    expect((after.saved as Block[]).find(b => b.id === 'm')?.data.coverUrl).toBeTruthy();
  });

  // ------------------------------------------------------------ file

  for (const ctx of ['top', 'table-cell']) {
    test(`MEDIA-48 file renamed in the card [${ctx}]`, async ({ page }) => {
      await mount(page, place(ctx, [{ id: 'm', type: 'file', data: { url: 'http://localhost:4444/public/samples/release-notes.txt', fileName: 'release-notes.txt' } }]));

      const { after } = await expectExactUndoE2E(page, async () => {
        const name = own(page, 'm', '[data-role="file-name"]');

        await name.click();
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.type('notes.txt');
        await page.keyboard.press('Enter');
        await page.getByText('outside', { exact: true }).click();
      });

      expect((after.saved as Block[]).find(b => b.id === 'm')?.data.fileName).toBe('notes.txt');
    });

    test(`MEDIA-49 file caption typed and committed on blur [${ctx}]`, async ({ page }) => {
      await mount(page, place(ctx, [{ id: 'm', type: 'file', data: { url: 'http://localhost:4444/public/samples/release-notes.txt', fileName: 'release-notes.txt', captionVisible: true } }]));

      const { after } = await expectExactUndoE2E(page, async () => {
        await own(page, 'm', '[data-role="file-caption"]').click();
        await page.keyboard.type('Read me');
        await page.getByText('outside', { exact: true }).click();
      });

      expect((after.saved as Block[]).find(b => b.id === 'm')?.data.caption).toBe('Read me');
    });
  }

  // Chromium repro of the jsdom red: undo of a file that became an image inside a table cell.
  test('MEDIA-46 file picked image becomes an image block, undo in a table cell (Chromium)', async ({ page }) => {
    await mount(page, place('table-cell', [{ id: 'm', type: 'file', data: { url: '' } }]));

    const { after } = await expectExactUndoE2E(page, async () => {
      await own(page, 'm', '[data-blok-testid="file-input"]').setInputFiles(IMAGE_FILE);
      await expect.poll(() => savedTypes(page)).toContain('image');
    }, { via: 'api' });

    expect((after.saved as Block[]).some(b => b.type === 'image')).toBe(true);
  });

  // Chromium repro of the jsdom red: a link ending .png turns the file block into an image inside a table cell.
  test('MEDIA-47 file link ending .png becomes an image block, undo in a table cell (Chromium)', async ({ page }) => {
    await mount(page, place('table-cell', [{ id: 'm', type: 'file', data: { url: '' } }]));

    const { after } = await expectExactUndoE2E(page, async () => {
      await own(page, 'm', '[data-action="from-link"]').click();
      const field = own(page, 'm', 'input[type="url"]');

      await field.fill('http://localhost:4444/test/playwright/fixtures/image/shot.png');
      await field.press('Enter');
      await expect.poll(() => savedTypes(page)).toContain('image');
    }, { via: 'api' });

    expect((after.saved as Block[]).some(b => b.type === 'image')).toBe(true);
  });

  test('MEDIA-45 file picked text file in a table cell (Chromium control)', async ({ page }) => {
    await mount(page, place('table-cell', [{ id: 'm', type: 'file', data: { url: '' } }]));

    const { after } = await expectExactUndoE2E(page, async () => {
      await own(page, 'm', '[data-blok-testid="file-input"]').setInputFiles(TEXT_FILE);
      await expect.poll(async () => (await savedData(page, 'm'))?.url).toBeTruthy();
    }, { via: 'api' });

    expect((after.saved as Block[]).find(b => b.id === 'm')?.data.fileName).toBe('release-notes.txt');
  });

  // ------------------------------------------------------------ bookmark

  const submitBookmark = async (page: Page): Promise<void> => {
    const field = own(page, 'm', 'input[type="url"]');

    await field.fill(LINK);
    await field.press('Enter');
  };

  test('MEDIA-52 bookmark preview that lands after the link was undone writes nothing (Chromium)', async ({ page }) => {
    const gate: { release: () => void } = { release: () => undefined };
    const held = new Promise<void>((r) => {
      gate.release = r;
    });

    await page.route('**/__unfurl*', async (route) => {
      await held;
      await route.fulfill({ json: UNFURL });
    });
    await mount(page, place('top', [{ id: 'm', type: 'bookmark', data: { url: '' } }]));
    const before = await snapshotExact(page);

    await submitBookmark(page);
    await pause(page);
    await page.evaluate(() => window.blokInstance?.history.undo());
    await pause(page);
    gate.release();
    await pause(page);
    await pause(page);
    const now = await snapshotExact(page);

    expect(await savedData(page, 'm'), 'the late preview brought back the undone bookmark').toBeUndefined();
    expectSameDoc(now, before, 'undo then late preview');
  });

  test('MEDIA-53 bookmark redo refetches the preview, one undo removes it all (Chromium)', async ({ page }) => {
    const calls = { count: 0 };
    const gate: { release: () => void } = { release: () => undefined };
    const held = new Promise<void>((r) => {
      gate.release = r;
    });

    await page.route('**/__unfurl*', async (route) => {
      calls.count += 1;
      if (calls.count === 1) {
        await held;
      }
      await route.fulfill({ json: UNFURL });
    });
    await mount(page, place('top', [{ id: 'm', type: 'bookmark', data: { url: '' } }]));
    const before = await snapshotExact(page);

    await submitBookmark(page);
    await pause(page);
    await page.evaluate(() => window.blokInstance?.history.undo());
    await pause(page);
    await page.evaluate(() => window.blokInstance?.history.redo());
    await expect.poll(async () => (await savedData(page, 'm'))?.title).toBe('Stubbed Title');
    await pause(page);
    const redone = await snapshotExact(page);

    await page.evaluate(() => window.blokInstance?.history.undo());
    await pause(page);
    const undone = await snapshotExact(page);

    gate.release();
    expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'undo: a phantom step remains').toBe(false);
    expectSameDoc(undone, before, 'undo after refetch');
    expect((redone.saved as Block[]).find(b => b.id === 'm')?.data.title).toBe('Stubbed Title');
  });

  test('MEDIA-53 bookmark redo refetch answered at once (in-page fetch), one undo removes it all (Chromium)', async ({ page }) => {
    await mount(page, place('top', [{ id: 'm', type: 'bookmark', data: { url: '' } }]));
    await page.evaluate((body) => {
      const w = window as unknown as { __origFetch?: typeof fetch; __fetchCalls?: number };
      const original = window.fetch;

      w.__origFetch = original;
      w.__fetchCalls = 0;
      window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const href = input instanceof Request ? input.url : input.toString();

        if (!href.includes('__unfurl')) {
          return original(input, init);
        }
        w.__fetchCalls = (w.__fetchCalls ?? 0) + 1;

        return w.__fetchCalls === 1
          ? new Promise<Response>(() => undefined)
          : Promise.resolve(new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }));
      };
    }, UNFURL);
    try {
      const before = await snapshotExact(page);

      await submitBookmark(page);
      await pause(page);
      await page.evaluate(() => window.blokInstance?.history.undo());
      await pause(page);
      await page.evaluate(() => window.blokInstance?.history.redo());
      await expect.poll(async () => (await savedData(page, 'm'))?.title).toBe('Stubbed Title');
      await pause(page);
      await page.evaluate(() => window.blokInstance?.history.undo());
      await pause(page);
      const undone = await snapshotExact(page);

      expect(JSON.stringify(undone.model), 'undo left the refetched preview in the model').not.toContain('Stubbed Title');
      expectSameDoc(undone, before, 'undo after refetch');
    } finally {
      await page.evaluate(() => {
        const w = window as unknown as { __origFetch?: typeof fetch };

        if (w.__origFetch !== undefined) {
          window.fetch = w.__origFetch;
        }
      });
    }
  });

  test('MEDIA-51 pasted link picked as Bookmark in a table cell, preview lands after the step closed', async ({ page }) => {
    const gate: { release: () => void } = { release: () => undefined };
    const held = new Promise<void>((r) => {
      gate.release = r;
    });

    await page.route('**/__unfurl*', async (route) => {
      await held;
      await route.fulfill({ json: UNFURL });
    });
    await mount(page, place('table-cell', [P('q', '')]));
    await holder(page, 'q').locator('[contenteditable="true"]').first().click();
    await pasteText(page, 'q', LINK);
    await page.locator('[data-blok-item-name="paste-menu-bookmark"]').waitFor();
    await pause(page);
    const linked = await snapshotExact(page);

    await page.locator('[data-blok-item-name="paste-menu-bookmark"]').click();
    await pause(page);
    gate.release();
    await expect(page.getByTestId('bookmark-card')).toContainText('Stubbed Title');
    await pause(page);
    await page.evaluate(() => window.blokInstance?.history.undo());
    await pause(page, 300);
    const undone = await snapshotExact(page);

    expect(JSON.stringify(undone.saved), 'one undo left the late preview behind').not.toContain('Stubbed Title');
    expectSameDoc(undone, linked, 'undo after late preview');
  });

  // ------------------------------------------------------------ link paste menu

  const unfurl = async (page: Page): Promise<void> => {
    await page.route('**/__unfurl*', async (route) => {
      await route.fulfill({ json: UNFURL });
    });
  };

  for (const ctx of ['top', 'toggle', 'column', 'table-cell']) {
    test(`MEDIA-54 paste link into an empty paragraph, pick Bookmark: one undo brings the link back [${ctx}]`, async ({ page }) => {
      await unfurl(page);
      await mount(page, place(ctx, [P('q', '')]));
      await holder(page, 'q').locator('[contenteditable="true"]').first().click();
      await pasteText(page, 'q', LINK);
      await page.locator('[data-blok-item-name="paste-menu-bookmark"]').waitFor();
      await pause(page);

      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-item-name="paste-menu-bookmark"]').click();
        await expect(page.getByTestId('bookmark-card')).toContainText('Stubbed Title');
      }, { freshLoad: false });

      expect((after.saved as Block[]).some(b => b.type === 'bookmark')).toBe(true);
    });

    test(`MEDIA-54 paste link into an empty paragraph, pick Bookmark: undo from before the paste [${ctx}]`, async ({ page }) => {
      await unfurl(page);
      await mount(page, place(ctx, [P('q', '')]));
      await holder(page, 'q').locator('[contenteditable="true"]').first().click();

      const { after } = await expectExactUndoE2E(page, async () => {
        await pasteText(page, 'q', LINK);
        await page.locator('[data-blok-item-name="paste-menu-bookmark"]').click();
        await expect(page.getByTestId('bookmark-card')).toContainText('Stubbed Title');
      }, { steps: 2 });

      expect((after.saved as Block[]).some(b => b.type === 'bookmark')).toBe(true);
    });
  }

  test('MEDIA-54 paste a YouTube link into an empty paragraph, pick Embed [top]', async ({ page }) => {
    await mount(page, place('top', [P('q', '')]));
    await holder(page, 'q').locator('[contenteditable="true"]').first().click();
    await pasteText(page, 'q', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await page.locator('[data-blok-item-name="paste-menu-embed"]').waitFor();
    await pause(page);

    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-item-name="paste-menu-embed"]').click();
    }, { freshLoad: false });

    expect((after.saved as Block[]).some(b => b.type === 'embed')).toBe(true);
  });

  for (const ctx of ['top', 'toggle', 'table-cell']) {
    test(`MEDIA-55 paste link after text, pick Bookmark: one undo brings the inline link back [${ctx}]`, async ({ page }) => {
      await unfurl(page);
      await mount(page, place(ctx, [P('q', 'hello')]));
      await page.getByText('hello', { exact: true }).click();
      await page.keyboard.press('End');
      await page.keyboard.type(' ');
      await pause(page);
      await pasteText(page, 'q', LINK);
      await page.locator('[data-blok-item-name="paste-menu-bookmark"]').waitFor();
      await pause(page);

      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-item-name="paste-menu-bookmark"]').click();
        await expect(page.getByTestId('bookmark-card')).toContainText('Stubbed Title');
      }, { freshLoad: false });

      expect((after.saved as Block[]).some(b => b.type === 'bookmark')).toBe(true);
    });
  }

  for (const ctx of ['top', 'table-cell']) {
    test(`MEDIA-56 paste a page link, pick Mention [${ctx}]`, async ({ page }) => {
      await mount(page, place(ctx, [P('q', 'See')]), 'page');
      await page.getByText('See', { exact: true }).click();
      await page.keyboard.press('End');
      await page.keyboard.type(' ');
      await pause(page);
      await pasteText(page, 'q', 'https://workspace.test/pages/roadmap');
      await page.locator('[data-blok-item-name="paste-menu-mention"]').waitFor();
      await pause(page);

      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-item-name="paste-menu-mention"]').click();
        await expect(holder(page, 'q').getByTestId('page-reference-title')).toHaveText('Roadmap');
      }, { freshLoad: false });

      expect(JSON.stringify((after.saved as Block[]).find(b => b.id === 'q')?.data)).toContain('roadmap');
    });
  }

  for (const how of ['Escape', 'Plain']) {
    test(`MEDIA-57 paste a link into an empty paragraph, ${how}: one undo removes the link`, async ({ page }) => {
      await mount(page, place('top', [P('q', '')]));
      await holder(page, 'q').locator('[contenteditable="true"]').first().click();

      const { after } = await expectExactUndoE2E(page, async () => {
        await pasteText(page, 'q', LINK);
        await page.locator('[data-blok-item-name="paste-menu-plain"]').waitFor();
        if (how === 'Escape') {
          await page.keyboard.press('Escape');
        } else {
          await page.locator('[data-blok-item-name="paste-menu-plain"]').click();
        }
        await expect(page.locator('[data-blok-item-name="paste-menu-plain"]')).toHaveCount(0);
      });

      expect(JSON.stringify(after.saved)).toContain(LINK);
    });
  }

  test('MEDIA-57 paste a link after text, Escape keeps the inline link; one undo removes it', async ({ page }) => {
    await mount(page, place('top', [P('q', 'hello')]));
    await page.getByText('hello', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' ');
    await pause(page);

    const { after } = await expectExactUndoE2E(page, async () => {
      await pasteText(page, 'q', LINK);
      await page.locator('[data-blok-item-name="paste-menu-plain"]').waitFor();
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-blok-item-name="paste-menu-plain"]')).toHaveCount(0);
    }, { freshLoad: false });

    expect(JSON.stringify(after.saved)).toContain(LINK);
  });

  test('MEDIA-58 embed submit a link in the empty form (Chromium control)', async ({ page }) => {
    await mount(page, place('top', [{ id: 'm', type: 'embed', data: {} }]));

    const { after } = await expectExactUndoE2E(page, async () => {
      const input = own(page, 'm', '[data-role="embed-url-input"]');

      await input.fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
      await input.press('Enter');
    }, { via: 'api' });

    expect((after.saved as Block[]).find(b => b.id === 'm')?.data.service).toBe('youtube');
  });
});

