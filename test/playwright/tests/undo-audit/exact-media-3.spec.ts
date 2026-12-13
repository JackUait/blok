import type { Locator, Page } from '@playwright/test';
import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';
import { expectExactUndoE2E, mountExact, pause, snapshotExact, UNDO } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "MEDIA-59 paste a YouTube URL, pick Embed (top)",
  "MEDIA-59 the Embed pick alone is one step (top)",
]);
/**
 * Area MEDIA, part 3 (e2e half): gestures jsdom cannot drive. Embed paste,
 * resize and caption; code keys, paste, merge and mermaid; spacer drag;
 * divider shortcut and paste; inline equations; image failure Retry.
 */

type Block = OutputData['blocks'][number];

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const OUT = P('out', 'outside');
const IMAGE_URL = 'http://localhost:4444/test/playwright/fixtures/image/shot.png';
const PHOTO = 'test/playwright/fixtures/image/photo.jpg';
const YOUTUBE = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

/** Puts `blocks` (roots get the parent) inside the container `ctx`, with a root block `out` after. */
const place = (ctx: string, blocks: Block[]): Block[] => {
  const rootIds = blocks.filter(bl => bl.parent === undefined).map(bl => bl.id as string);
  const inBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'box' } : bl));

  switch (ctx) {
    case 'top':
      return [...blocks, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Outer', isOpen: true }, content: rootIds }, ...inBox, OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: rootIds }, ...inBox, OUT];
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

type Extra = 'equation' | 'flaky-upload' | 'fail-then-ok';

/**
 * mountExact passes config through page.evaluate, which drops functions and
 * classes; these configs are built in the page.
 */
const mountWith = async (page: Page, blocks: Block[], extra: Extra): Promise<void> => {
  await mountExact(page, [P('tmp', 'tmp')]);
  await page.evaluate(async ({ list, kind, url }) => {
    await window.blokInstance?.destroy?.();
    window.blokInstance = undefined;
    document.getElementById('blok')?.remove();
    window.localStorage.clear();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    // Runtime-only bundle; the specifier stays non-literal so tsc does not resolve it.
    const toolsUrl = '/dist/tools.mjs';
    const mods = await import(toolsUrl) as { Equation: unknown; Image: unknown };
    const calls = { n: 0 };
    const tools: Record<string, unknown> = kind === 'equation'
      ? { equation: { class: mods.Equation } }
      : {
        image: {
          class: mods.Image,
          config: {
            reloadAttempts: 0,
            uploader: {
              // flaky-upload: the first two uploads fail; fail-then-ok: only the first. Every later one lands.
              uploadByFile: async (file: File) => {
                calls.n += 1;
                if (calls.n <= (kind === 'fail-then-ok' ? 1 : 2)) {
                  throw new Error('offline');
                }

                return { url, fileName: file.name };
              },
            },
          },
        },
      };
    const blok = new window.Blok({ holder: 'blok', tools, data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { list: blocks, kind: extra, url: IMAGE_URL });
  await openFixtureToggles(page, { blocks });
  await pause(page);
};

/** A paste event Blok handles itself (it reads clipboardData and prevents the default). */
const pasteData = async (locator: Locator, data: { text?: string; html?: string }): Promise<void> => {
  await locator.evaluate((element: HTMLElement, value: { text?: string; html?: string }) => {
    const types = [value.html === undefined ? null : 'text/html', value.text === undefined ? null : 'text/plain']
      .filter((t): t is string => t !== null);
    const pasteEvent = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
      clipboardData: {
        getData: (type: string): string => ({ 'text/plain': value.text, 'text/html': value.html } as Record<string, string | undefined>)[type] ?? '',
        types,
        files: [],
        items: [],
      },
    });

    element.dispatchEvent(pasteEvent);
  }, data);
};

/** Drag the centre of `locator` by (dx, dy). */
const dragBy = async (page: Page, locator: Locator, dx: number, dy: number): Promise<void> => {
  const box = await locator.boundingBox();

  if (box === null) {
    throw new Error('drag handle has no box');
  }
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
};

const editable = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();
const codeOf = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"] code[contenteditable]`);

type Saved = { id: string; type: string; data: Record<string, unknown>; parent?: string };
const savedOf = (snap: { saved: unknown }): Saved[] => snap.saved as Saved[];
const dataIn = (snap: { saved: unknown }, id: string): Record<string, unknown> | undefined => savedOf(snap).find(b => b.id === id)?.data;

const DRIVE: Block = {
  id: 'e',
  type: 'embed',
  data: { service: 'googledrive', source: 'https://drive.google.com/file/d/abc/view', embed: 'https://drive.google.com/file/d/abc/preview', width: 600, height: 320 },
};

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
  test.setTimeout(60_000);
  await page.route('**/drive.google.com/**', route => route.fulfill({ contentType: 'text/html', body: '<p>x</p>' }));
  await page.route(/youtube/, route => route.fulfill({ contentType: 'text/html', body: '<p>yt</p>' }));
});

test.describe('MEDIA part 3: embed', () => {
  for (const ctx of ['top', 'table-cell']) {
    test(`MEDIA-59 paste a YouTube URL, pick Embed (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('p', '')]));
      const target = editable(page, 'p');

      // A collapsed-caret http URL always opens the link paste menu (pattern-handler.ts handle).
      // UNP-6 says the paste and the pick are two steps. Extra undo presses are no-ops,
      // so this passes even when they are one; the pick-alone test below checks the split.
      const { after } = await expectExactUndoE2E(page, async () => {
        await target.click();
        await pasteData(target, { text: YOUTUBE });
        await page.locator('[data-blok-item-name="paste-menu-embed"]').click();
        await expect(page.locator('[data-blok-tool="embed"]')).toHaveCount(1);
      }, { steps: 2 });

      expect(savedOf(after).some(b => b.type === 'embed')).toBe(true);
    });
  }

  test('MEDIA-59 the Embed pick alone is one step (top)', async ({ page }) => {
    await mountExact(page, place('top', [P('p', '')]));
    const target = editable(page, 'p');

    await target.click();
    await pasteData(target, { text: YOUTUBE });
    await expect(page.locator('[data-blok-item-name="paste-menu-embed"]')).toBeVisible();
    await pause(page);

    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-item-name="paste-menu-embed"]').click();
      await expect(page.locator('[data-blok-tool="embed"]')).toHaveCount(1);
    }, { freshLoad: false });

    expect(savedOf(after).some(b => b.type === 'embed')).toBe(true);
  });

  const aspectStyle = (page: Page): Promise<string> => page.locator('[data-blok-id="e"] [data-role="embed-figure"]')
    .evaluate(fig => `${fig.getAttribute('style') ?? ''} | ${fig.querySelector('[data-role="embed-aspect"]')?.getAttribute('style') ?? ''}`);

  for (const ctx of ['top', 'column']) {
    test(`MEDIA-61 embed width drag (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [DRIVE]));
      const style = await aspectStyle(page);

      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-id="e"] [data-role="embed-figure"]').hover();
        await dragBy(page, page.locator('[data-blok-id="e"] [data-role="resize-handle"][data-edge="right"]'), -120, 0);
      });

      expect(dataIn(after, 'e')?.widthPercent).toBeDefined();
      expect(await aspectStyle(page), 'figure and aspect inline style after undo').toBe(style);
    });

    test(`MEDIA-61 embed height drag (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [DRIVE]));
      const style = await aspectStyle(page);

      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-id="e"] [data-role="embed-figure"]').hover();
        await dragBy(page, page.locator('[data-blok-id="e"] [data-role="resize-handle"][data-edge="bottom"]'), 0, 100);
      });

      expect(dataIn(after, 'e')?.height).not.toBe(320);
      expect(await aspectStyle(page), 'figure and aspect inline style after undo').toBe(style);
    });
  }

  test('MEDIA-63 embed caption typed and committed on blur (top)', async ({ page }) => {
    await mountExact(page, place('top', [{ ...DRIVE, data: { ...DRIVE.data, captionVisible: true } }]));
    const caption = page.locator('[data-blok-id="e"] [data-role="embed-caption"]');

    const { after } = await expectExactUndoE2E(page, async () => {
      // The bottom resize handle sits over the empty caption's top edge and takes a click there.
      await caption.focus();
      await page.keyboard.type('Hello');
      await page.getByText('outside', { exact: true }).click();
    });

    expect(dataIn(after, 'e')?.caption).toBe('Hello');
  });

  test('MEDIA-63 Cmd+Z in the caption before blur restores the caption (top)', async ({ page }) => {
    await mountExact(page, place('top', [{ ...DRIVE, data: { ...DRIVE.data, captionVisible: true } }]));
    const caption = page.locator('[data-blok-id="e"] [data-role="embed-caption"]');
    const before = await snapshotExact(page);

    await caption.focus();
    await page.keyboard.type('Hello');
    await pause(page);
    await page.keyboard.press(UNDO);
    await pause(page);

    const after = await snapshotExact(page);

    await expect(caption, 'caption text after undo').toHaveText('');
    expect(after.saved, 'saved after undo').toEqual(before.saved);
  });
});

test.describe('MEDIA part 3: code', () => {
  const CODE = (code = 'x = 1', extra: Record<string, unknown> = {}): Block =>
    ({ id: 'c', type: 'code', data: { code, language: 'plain text', ...extra } });

  test('MEDIA-66 code language to mermaid from the picker (top)', async ({ page }) => {
    await mountExact(page, place('top', [CODE('graph TD; A-->B')]));

    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-id="c"] [data-blok-testid="code-language-btn"]').click();
      await page.locator('[data-blok-item-name="mermaid"]').click();
    });

    expect(dataIn(after, 'c')?.language).toBe('mermaid');
  });

  for (const ctx of ['top', 'table-cell']) {
    test(`MEDIA-68 Tab indents a code line (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [CODE('line')]));

      const { after } = await expectExactUndoE2E(page, async () => {
        await codeOf(page, 'c').click();
        await page.keyboard.press('Home');
        await page.keyboard.press('Tab');
      });

      expect(dataIn(after, 'c')?.code).toBe('\tline');
    });

    test(`MEDIA-68 Shift+Tab outdents a code line (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [CODE('\tline')]));

      const { after } = await expectExactUndoE2E(page, async () => {
        await codeOf(page, 'c').click();
        await page.keyboard.press('End');
        await page.keyboard.press('Shift+Tab');
      });

      expect(dataIn(after, 'c')?.code).toBe('line');
    });
  }

  for (const ctx of ['top', 'toggle', 'table-cell']) {
    test(`MEDIA-69 type, Enter, type in code (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [CODE('')]));

      const { after } = await expectExactUndoE2E(page, async () => {
        await codeOf(page, 'c').click();
        await page.keyboard.type('one');
        await page.keyboard.press('Enter');
        await page.keyboard.type('two');
      });

      expect(dataIn(after, 'c')?.code).toBe('one\ntwo');
    });
  }

  for (const ctx of ['top', 'toggle', 'column', 'table-cell']) {
    test(`MEDIA-70 Shift+Enter leaves code into a new paragraph (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [CODE()]));

      const { before, after } = await expectExactUndoE2E(page, async () => {
        await codeOf(page, 'c').click();
        await page.keyboard.press('End');
        await page.keyboard.press('Shift+Enter');
      });
      const added = savedOf(after).filter(b => !savedOf(before).some(o => o.id === b.id));
      const code = savedOf(after).find(b => b.id === 'c');

      expect(added).toHaveLength(1);
      expect(added[0].parent, 'the new paragraph sits beside the code').toBe(code?.parent);
    });
  }

  for (const ctx of ['top', 'table-cell']) {
    test(`MEDIA-71 paste fenced code text into an empty paragraph (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('p', '')]));
      const target = editable(page, 'p');

      const { after } = await expectExactUndoE2E(page, async () => {
        await target.click();
        await pasteData(target, { text: '```js\nx\n```' });
      });

      expect(savedOf(after).some(b => b.type === 'code')).toBe(true);
    });

    test(`MEDIA-71 paste <pre> with language and filename (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('p', '')]));
      const target = editable(page, 'p');

      const { after } = await expectExactUndoE2E(page, async () => {
        await target.click();
        await pasteData(target, {
          html: '<pre data-blok-code-language="python" data-blok-code-filename="a.py">x = 1</pre>',
          text: 'x = 1',
        });
      });
      const code = savedOf(after).find(b => b.type === 'code');

      expect(code?.data.language).toBe('python');
    });
  }

  for (const ctx of ['top', 'toggle']) {
    test(`MEDIA-72 Backspace at a paragraph start merges it into the code above (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [CODE(), P('p', 'tail')]));

      const { after } = await expectExactUndoE2E(page, async () => {
        await page.getByText('tail', { exact: true }).click();
        await page.keyboard.press('Home');
        await page.keyboard.press('Backspace');
      });

      expect(String(dataIn(after, 'c')?.code)).toContain('tail');
    });
  }
});

test.describe('MEDIA part 3: spacer', () => {
  const SPACER: Block = { id: 's', type: 'spacer', data: { height: 60 } };

  for (const ctx of ['top', 'column', 'toggle', 'callout']) {
    test(`MEDIA-74 drag the spacer bottom grip (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('a', 'anchor'), SPACER]));

      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-id="s"]').hover();
        await dragBy(page, page.locator('[data-blok-id="s"] [data-blok-spacer-grip="bottom"]'), 0, 80);
      });

      expect(dataIn(after, 's')?.height).not.toBe(60);
    });
  }

  test('MEDIA-74 drag the spacer top grip (top)', async ({ page }) => {
    await mountExact(page, place('top', [P('a', 'anchor'), SPACER]));

    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-id="s"]').hover();
      await dragBy(page, page.locator('[data-blok-id="s"] [data-blok-spacer-grip="top"]'), 0, -40);
    });

    expect(dataIn(after, 's')?.height).not.toBe(60);
  });
});

test.describe('MEDIA part 3: divider', () => {
  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell']) {
    test(`MEDIA-77 "---" in an empty paragraph makes a divider (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('p', '')]));

      // "--" turns into an em dash, then "—-" into a divider; each conversion is a step
      // of its own over the typing (undo-history.ts startSubStep). Four steps:
      // divider, the third "-", the em dash, the first two "-".
      const { after } = await expectExactUndoE2E(page, async () => {
        await editable(page, 'p').click();
        await page.keyboard.type('---');
        // steps: 3 leaves the first "--" behind, so 4 is the true count.
      }, { steps: 4 });

      expect(savedOf(after).some(b => b.type === 'divider')).toBe(true);
    });
  }

  for (const ctx of ['top', 'table-cell']) {
    test(`MEDIA-78 paste <hr> into an empty paragraph (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('p', '')]));
      const target = editable(page, 'p');

      const { after } = await expectExactUndoE2E(page, async () => {
        await target.click();
        await pasteData(target, { html: '<hr>', text: '' });
      });

      expect(savedOf(after).some(b => b.type === 'divider')).toBe(true);
    });
  }

  test('MEDIA-78 paste "---" text into an empty paragraph (top)', async ({ page }) => {
    await mountExact(page, place('top', [P('p', '')]));
    const target = editable(page, 'p');

    const { after } = await expectExactUndoE2E(page, async () => {
      await target.click();
      await pasteData(target, { text: '---' });
    });

    expect(savedOf(after).some(b => b.type === 'divider')).toBe(true);
  });
});

test.describe('MEDIA part 3: equation', () => {
  const selectText = async (page: Page, id: string, word: string): Promise<void> => {
    await editable(page, id).click();
    await page.evaluate(({ blockId, needle }) => {
      const root = document.querySelector(`[data-blok-id="${blockId}"] [contenteditable="true"]`);
      const walker = document.createTreeWalker(root ?? document.body, NodeFilter.SHOW_TEXT);

      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const at = node.textContent?.indexOf(needle) ?? -1;

        if (at >= 0) {
          const range = document.createRange();

          range.setStart(node, at);
          range.setEnd(node, at + needle.length);
          window.getSelection()?.removeAllRanges();
          window.getSelection()?.addRange(range);

          return;
        }
      }
      throw new Error(`no ${needle}`);
    }, { blockId: id, needle: word });
  };
  const chipIn = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"] span[data-latex]`);

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell']) {
    test(`MEDIA-81 equation over a selection, Enter (${ctx})`, async ({ page }) => {
      await mountWith(page, place(ctx, [P('p', 'calc x^2 end')]), 'equation');

      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'p', 'x^2');
        await page.keyboard.press('ControlOrMeta+Shift+KeyE');
        await page.getByTestId('inline-equation-input').press('Enter');
        await expect(chipIn(page, 'p').locator('math')).toHaveCount(1);
      });

      expect(JSON.stringify(dataIn(after, 'p'))).toContain('"equation"');
    });
  }

  test('MEDIA-82 equation over a selection, Escape (top)', async ({ page }) => {
    await mountWith(page, place('top', [P('p', 'calc x^2 end')]), 'equation');

    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'p', 'x^2');
      await page.keyboard.press('ControlOrMeta+Shift+KeyE');
      await expect(page.getByTestId('inline-equation-input')).toBeVisible();
      await page.keyboard.press('Escape');
    });

    expect(JSON.stringify(dataIn(after, 'p'))).toContain('"equation"');
  });

  for (const ctx of ['top', 'table-cell']) {
    test(`MEDIA-83 edit an existing equation chip (${ctx})`, async ({ page }) => {
      await mountWith(page, place(ctx, [P('p', 'mass: <span data-latex="E=mc^2">E=mc^2</span> end')]), 'equation');
      await expect(chipIn(page, 'p').locator('math')).toHaveCount(1);
      await pause(page);

      const { after } = await expectExactUndoE2E(page, async () => {
        await chipIn(page, 'p').click();
        const input = page.getByTestId('inline-equation-input');

        await input.fill('E=mc^3');
        await input.press('Enter');
      });

      expect(JSON.stringify(dataIn(after, 'p'))).toContain('E=mc^3');
    });
  }

  test('MEDIA-84 equation at a bare caret (top)', async ({ page }) => {
    await mountWith(page, place('top', [P('p', 'calc end')]), 'equation');

    const { after } = await expectExactUndoE2E(page, async () => {
      await page.getByText('calc end', { exact: true }).click();
      await page.keyboard.press('End');
      await page.keyboard.press('ControlOrMeta+Shift+KeyE');
      const input = page.getByTestId('inline-equation-input');

      await input.fill('a+b');
      await input.press('Enter');
      await expect(chipIn(page, 'p').locator('math')).toHaveCount(1);
    });

    expect(JSON.stringify(dataIn(after, 'p'))).toContain('a+b');
  });
});

test.describe('MEDIA part 3: image failures', () => {
  test('MEDIA-86 Retry on the save notice re-sends two failed uploads (top)', async ({ page }) => {
    await mountWith(page, [{ id: 'i1', type: 'image', data: {} }, { id: 'i2', type: 'image', data: {} }, OUT], 'flaky-upload');
    for (const id of ['i1', 'i2']) {
      await page.locator(`[data-blok-id="${id}"]`).getByTestId('file-input').setInputFiles(PHOTO);
      await expect(page.locator(`[data-blok-id="${id}"] [data-role="error-state"]`)).toBeVisible();
    }
    await page.evaluate(() => window.blokInstance?.save());
    const card = page.locator('[data-blok-testid="notification-error"][data-state="open"]');

    await expect(card).toContainText("Won't be saved: 2");
    await pause(page);

    const { after } = await expectExactUndoE2E(page, async () => {
      await card.getByRole('button', { name: 'Retry' }).click();
      await expect(page.locator('[data-blok-id="i2"] img')).toBeVisible();
      await expect(page.locator('[data-blok-id="i1"] img')).toBeVisible();
    }, { via: 'api' });

    expect(savedOf(after).filter(b => b.type === 'image' && b.data.url === IMAGE_URL)).toHaveLength(2);

    // Undo put both failures back, so a save counts them again and its Retry re-sends both.
    await page.evaluate(() => window.blokInstance?.save());
    await expect(card).toContainText("Won't be saved: 2");
    await card.getByRole('button', { name: 'Retry' }).click();
    await expect(page.locator('[data-blok-id="i1"] img')).toBeVisible();
    await expect(page.locator('[data-blok-id="i2"] img')).toBeVisible();
  });

  test('MEDIA-87 delete an image showing a failed upload from the block menu (top)', async ({ page }) => {
    await mountWith(page, [P('keep', 'keep'), { id: 'img', type: 'image', data: { url: '' } }, OUT], 'fail-then-ok');
    const image = page.locator('[data-blok-id="img"]');

    await image.getByTestId('file-input').setInputFiles(PHOTO);
    await expect(image.locator('[data-role="error-state"]')).toBeVisible();
    await pause(page);

    await expectExactUndoE2E(page, async () => {
      await image.hover();
      await page.locator('[data-blok-interface=blok] [data-blok-testid="settings-toggler"]').click();
      await page.locator('[data-blok-testid="popover-item"][data-blok-item-name="delete"]').click();
      await expect(image).toHaveCount(0);
    }, { via: 'api' });

    await expect(image.locator('[data-role="error-state"]')).toContainText('photo.jpg');

    // The restored card is a live failure: a save counts it and its Retry sends again.
    await page.evaluate(() => window.blokInstance?.save());
    const card = page.locator('[data-blok-testid="notification-error"][data-state="open"]');

    await expect(card).toContainText("Won't be saved: 1");
    await image.locator('[data-action="retry"]').click();
    await expect(page.locator('[data-blok-id="img"] img')).toBeVisible();
    await expect.poll(async () => JSON.stringify(await page.evaluate(() => window.blokInstance?.save()))).toContain(IMAGE_URL);
  });

  for (const key of ['Backspace', 'Delete']) {
    test(`MEDIA-87 delete a selected image showing a failed upload with ${key} (top)`, async ({ page }) => {
      await mountWith(page, [P('keep', 'keep'), { id: 'img', type: 'image', data: { url: '' } }, OUT], 'fail-then-ok');
      const image = page.locator('[data-blok-id="img"]');

      await image.getByTestId('file-input').setInputFiles(PHOTO);
      await expect(image.locator('[data-role="error-state"]')).toBeVisible();
      await pause(page);

      await expectExactUndoE2E(page, async () => {
        await image.hover();
        await page.locator('[data-blok-interface=blok] [data-blok-testid="settings-toggler"]').click();
        // Escape closes the menu and leaves the block selected.
        await page.keyboard.press('Escape');
        await expect(image).toHaveAttribute('data-blok-selected', 'true');
        await page.keyboard.press(key);
        await expect(image).toHaveCount(0);
      }, { via: 'api' });

      await expect(image.locator('[data-role="error-state"]')).toContainText('photo.jpg');
      await image.locator('[data-action="retry"]').click();
      await expect(page.locator('[data-blok-id="img"] img')).toBeVisible();
    });
  }
});
