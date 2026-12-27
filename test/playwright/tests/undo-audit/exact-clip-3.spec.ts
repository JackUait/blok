import type { Browser, Page } from '@playwright/test';

import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { dragBetweenCharacters } from '../helpers/text-drag';
import { openFixtureToggles } from '../helpers/toggle-open';
import { expectExactUndoE2E, pause } from '../helpers/undo-exactness';

/**
 * Undo exactness in Chromium, area CLIP part 3: drops, paste and cut over
 * selections, the page title, code blocks, the paste pipeline loading, table
 * and database grid pastes, block drag (CLIP-55..CLIP-81).
 *
 * Pastes and cuts use the real keys: the gesture opens on the keydown, which a
 * bare synthetic event skips. `plant` puts the flavours on the real clipboard.
 */

// One worker: a real paste reads the browser clipboard, so two tests at once could read each other's.
test.describe.configure({ mode: 'default' });

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };
type Clip = Record<string, string>;

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const withParent = (blocks: Saved[], parent: string): Saved[] =>
  blocks.map(x => (x.parent === undefined ? { ...x, parent } : x));
const topIds = (blocks: Saved[]): string[] => blocks.filter(x => x.parent === undefined).map(x => x.id ?? '');

/** Puts `kids` (blocks with no parent) inside a container, with a root block `out` after it. */
const CONTAINERS: Record<string, (kids: Saved[]) => Saved[]> = {
  top: kids => [...kids, P('out', 'outside')],
  toggle: kids => [
    { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  'header-toggle': kids => [
    { id: 'box', type: 'header', data: { text: 'Heading', level: 2, isToggleable: true, isOpen: true }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  callout: kids => [
    { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  column: kids => [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
    P('out', 'outside'),
  ],
  tab: kids => [
    { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
    { id: 'box', type: 'tab', data: { title: 'Alpha tab' }, parent: 'tabs', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'tab2', type: 'tab', data: { title: 'Beta tab' }, parent: 'tabs', content: ['y'] },
    P('y', 'beta body', 'tab2'),
    P('out', 'outside'),
  ],
  // All kids in cell (0,0) of a 2x2 table.
  'table-cell': kids => {
    const others = [P('c01', 'B1', 'tbl'), P('c10', 'A2', 'tbl'), P('c11', 'B2', 'tbl')];
    const content = [
      [{ blocks: topIds(kids), id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
      [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
    ];

    return [
      P('before', 'before'),
      { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content }, content: [...topIds(kids), ...others.map(o => o.id ?? '')] },
      ...withParent(kids, 'tbl'),
      ...others,
      P('out', 'outside'),
    ];
  },
};

const inCtx = (ctx: string, kids: Saved[], extra: Saved[] = []): Saved[] => [...CONTAINERS[ctx](kids), ...extra];

const bootInPage = async (page: Page, blocks: Saved[], setup: string, preload: boolean): Promise<void> => {
  await page.evaluate(async ({ list, src, load }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    window.localStorage.clear();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    // eslint-disable-next-line no-eval -- the config factory is test source, built in the page
    const factory = (0, eval)(`(${src})`) as (w: Window) => Record<string, unknown>;
    const extra = factory(window);
    const blok = new window.Blok({ holder: 'blok', ...extra, data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
    if (load) {
      await (blok as unknown as { module: { paste: { load: () => Promise<void> } } }).module.paste.load();
    }
  }, { list: blocks, src: setup, load: preload });
  await openFixtureToggles(page, { blocks });
  await pause(page);
};

/**
 * Mounts like mountExact. `setup` is the source of a function the page runs
 * to build extra config. The paste pipeline is loaded first.
 */
const mount = async (page: Page, blocks: Saved[], setup = '() => ({})'): Promise<void> => {
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await bootInPage(page, blocks, setup, true);
};

const editableOf = `(h) => Array.from(h?.querySelectorAll('[contenteditable="true"], [contenteditable="plaintext-only"]') ?? []).find(e => e.closest('[data-blok-id]') === h)`;

/** Clicks block `id`'s own editable and puts a collapsed caret `offset` characters in, or at the end. */
const caretIn = async (page: Page, id: string, offset?: number): Promise<void> => {
  await page.locator(`[data-blok-id="${id}"]`).locator('[contenteditable="true"], [contenteditable="plaintext-only"]').first().click();
  await page.evaluate(({ blockId, at, find }) => {
    const h = document.querySelector(`[data-blok-id="${blockId}"]`);
    // eslint-disable-next-line no-eval -- shared finder source
    const finder = (0, eval)(find) as (holder: Element | null) => HTMLElement | undefined;
    const el = finder(h);

    if (el === undefined) {
      throw new Error(`no editable in ${blockId}`);
    }
    el.focus();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];

    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      texts.push(n as Text);
    }
    const range = document.createRange();
    const total = texts.reduce((s, t) => s + t.length, 0);
    let left = at === null ? total : at;

    if (texts.length === 0) {
      range.setStart(el, 0);
    } else {
      const hit = texts.find((t) => {
        if (left <= t.length) {
          return true;
        }
        left -= t.length;

        return false;
      }) ?? texts[texts.length - 1];

      range.setStart(hit, Math.min(left, hit.length));
    }
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, { blockId: id, at: offset ?? null, find: editableOf });
  await pause(page, 100);
};

/** Selects characters [from, to) of the first text node under `selector`. */
const selectIn = async (page: Page, selector: string, from: number, to: number): Promise<void> => {
  await page.locator(selector).first().click();
  await page.evaluate(({ sel, a, b }) => {
    const el = document.querySelector(sel);
    const walker = document.createTreeWalker(el ?? document.body, NodeFilter.SHOW_TEXT);
    const node = walker.nextNode();

    if (node === null) {
      throw new Error(`no text in ${sel}`);
    }
    const range = document.createRange();

    range.setStart(node, a);
    range.setEnd(node, b);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  }, { sel: selector, a: from, b: to });
  await pause(page, 100);
};

const ownEditable = (id: string): string => `[data-blok-id="${id}"] [contenteditable="true"]`;

const savedBlocks = (page: Page): Promise<Saved[]> => page.evaluate(async () =>
  ((await window.blokInstance?.save())?.blocks ?? []) as never);

const until = async (page: Page, landed: (blocks: Saved[]) => boolean, timeout = 8000): Promise<void> => {
  await expect.poll(async () => landed(await savedBlocks(page)), { timeout }).toBe(true);
};

/**
 * Puts `flavours` on the browser clipboard through a real Cmd/Ctrl+C: a
 * one-shot capture listener fills the copy event before Blok sees it.
 */
const plant = async (page: Page, flavours: Clip): Promise<void> => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate((f) => {
    const w = window as unknown as { planted?: boolean };

    w.planted = false;
    window.addEventListener('copy', (event) => {
      Object.entries(f).forEach(([type, value]) => event.clipboardData?.setData(type, value));
      event.preventDefault();
      event.stopImmediatePropagation();
      w.planted = true;
    }, { capture: true, once: true });
  }, flavours);
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(() => page.evaluate(() => (window as unknown as { planted?: boolean }).planted)).toBe(true);
};

const realPaste = (page: Page): Promise<void> => page.keyboard.press('ControlOrMeta+v');
const realCut = (page: Page): Promise<void> => page.keyboard.press('ControlOrMeta+x');

/** Selects blocks through BlockSelection, as a keyboard or rubber-band selection leaves them. */
const selectBlocks = (page: Page, ids: string[]): Promise<void> => page.evaluate((list) => {
  const blok = window.blokInstance as unknown as {
    module: { blockManager: { getBlockById: (id: string) => unknown }; blockSelection: { selectBlock: (b: unknown) => void } };
  };

  for (const id of list) {
    blok.module.blockSelection.selectBlock(blok.module.blockManager.getBlockById(id));
  }
}, ids);

/** The Blok clipboard a block selection copy of `ids` writes (blocks.copy, the real serializer). */
const copyOf = (page: Page, ids: string[]): Promise<Clip> => page.evaluate((list) => {
  const store: Record<string, string> = {};
  const dt = new DataTransfer();
  const setData = dt.setData.bind(dt);

  dt.setData = (format: string, value: string): void => {
    store[format] = value;
    setData(format, value);
  };
  const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: dt });

  (window.blokInstance as unknown as { blocks: { copy: (e: ClipboardEvent, i: string[]) => void } }).blocks.copy(event, list);

  return store;
}, ids);

const text = (b: Saved | undefined): string => {
  const value = b?.data.text ?? b?.data.code;

  if (Array.isArray(value)) {
    return value.map(run => (typeof (run as { text?: unknown }).text === 'string' ? (run as { text: string }).text : '')).join('');
  }

  return typeof value === 'string' ? value : '';
};
const json = (snap: { saved: unknown }): string => JSON.stringify(snap.saved);
const has = (needle: string) => (b: Saved[]): boolean => JSON.stringify(b).includes(needle);

const stubUnfurl = async (page: Page): Promise<void> => {
  await page.route('**/__unfurl*', route => route.fulfill({
    json: { success: 1, link: 'https://example.com/a', meta: { title: 'Stubbed Title' } },
  }));
};

/** Page tools whose host maps urls to pages and grants every page. */
const PAGES = `(w) => ({ tools: {
  page: { class: w.defaultBlockTools.page.class, config: {
    href: (id) => location.origin + '/editor/page/' + id,
    pageIdFromHref: (href) => { const m = /\\/editor\\/page\\/([^/?#]+)/.exec(new URL(href, location.href).pathname); return m ? m[1] : null; },
    resolve: (id) => ({ title: 'Page ' + id }),
    open: () => undefined,
  } },
  'page-link': { class: w.BlokPageLink },
} })`;

const KIDS3 = (): Saved[] => [P('a', 'Alpha one'), P('b', 'Bravo two'), P('c', 'Charlie three')];

test.describe('undo exactness, CLIP part 3: drops (e2e)', () => {
  // As Notion: the drop shows the block line and fills nothing, so there is no step to undo.
  test('CLIP-55 URL dropped onto an empty bookmark card leaves it empty', async ({ page }) => {
    await stubUnfurl(page);
    await mount(page, [P('a', 'Alpha'), { id: 'bm', type: 'bookmark', data: { url: '' } }, P('out', 'outside')]);
    await expect(page.getByTestId('bookmark-empty')).toBeVisible();
    const before = await savedBlocks(page);

    await page.getByTestId('bookmark-empty').evaluate((el) => {
      const dt = new DataTransfer();

      dt.setData('text/uri-list', 'https://example.com/a');
      el.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    });
    await pause(page, 600);

    await expect(page.getByTestId('bookmark-empty')).toBeVisible();
    expect(await savedBlocks(page)).toEqual(before);
  });

  test('CLIP-56 image dropped onto the audio cover ink well (top)', async ({ page }) => {
    const mp3 = 'http://localhost:4444/test/playwright/fixtures/audio/sample.mp3';

    await mount(page, [P('a', 'Alpha'), { id: 'au', type: 'audio', data: { url: mp3, fileName: 'sample.mp3' } }, P('out', 'outside')]);
    const audio = page.locator('[data-blok-id="au"]');

    await expect(audio.locator('[data-role="audio-cover"]')).toBeVisible();
    const { after } = await expectExactUndoE2E(page, async () => {
      await audio.locator('[data-role="audio-cover"]').hover();
      await audio.locator('[data-role="audio-cover-change"]').click();
      const well = page.locator('[data-role="audio-cover-picker"] [data-role="ink-well"]');

      await expect(well).toBeVisible();
      await well.evaluate(async (el) => {
        const blob = await (await fetch('/test/playwright/fixtures/image/photo.jpg')).blob();
        const dt = new DataTransfer();

        dt.items.add(new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
        el.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt }));
        el.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
        el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      });
      await until(page, b => typeof b.find(x => x.id === 'au')?.data.coverUrl === 'string');
      await expect(page.locator('[data-role="audio-cover-picker"]')).toHaveCount(0);
    });

    expect(json(after)).toContain('coverUrl');
  });
});

test.describe('undo exactness, CLIP part 3: paste and cut over a block selection (e2e)', () => {
  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell']) {
    // RULES E36 (Notion): the paste lands after the selection, which stays.
    test(`CLIP-57 paste over selected blocks lands after them (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, KIDS3()));
      await plant(page, { 'text/plain': 'pasted' });
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'b');
        await selectBlocks(page, ['b', 'c']);
        await realPaste(page);
        await until(page, b => b.some(x => text(x) === 'pasted') && has('Bravo two')(b) && has('Charlie three')(b));
      });

      expect(json(after)).toMatch(/Charlie three.*"pasted"/);
    });
  }

  for (const ctx of ['toggle', 'callout', 'column', 'tab']) {
    test(`CLIP-58 paste over every selected child lands after them in the container (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('c1', 'first'), P('c2', 'second')]));
      await plant(page, { 'text/plain': 'x' });
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c1');
        await selectBlocks(page, ['c1', 'c2']);
        await realPaste(page);
        await until(page, b => b.some(x => text(x) === 'x' && x.parent === 'box') && has('"first"')(b) && has('"second"')(b));
      });

      expect(json(after)).toMatch(/"second".*"x"/);
    });
  }

  const DB = (parent?: string): Saved[] => [
    {
      id: 'db-1',
      type: 'database',
      ...(parent === undefined ? {} : { parent }),
      data: {
        title: 'Tasks',
        schema: [{ id: 'prop-title', name: 'Title', type: 'title', position: 'a0' }],
        views: [{ id: 'view-1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
        activeViewId: 'view-1',
      },
      content: ['row-1'],
    },
    { id: 'row-1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'prop-title': 'Card one' } } },
  ];

  for (const ctx of ['top', 'column']) {
    test(`CLIP-59 paste over a selected database lands after it (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('a', 'Alpha'), ...DB()]));
      await plant(page, { 'text/plain': 'pasted' });
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'a');
        await selectBlocks(page, ['db-1']);
        await realPaste(page);
        await until(page, b => b.some(x => text(x) === 'pasted'));
      });

      expect(json(after)).toContain('pasted');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab', 'table-cell']) {
    test(`CLIP-61 cut of selected blocks (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, KIDS3()));
      await plant(page, { 'text/plain': 'seed' });
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'b');
        await selectBlocks(page, ['b', 'c']);
        await realCut(page);
        await until(page, b => !has('Bravo two')(b) && !has('Charlie three')(b));
      });

      expect(json(after)).not.toContain('Bravo two');
    });
  }

  test('CLIP-62 cut of every block leaves one replacement block (top)', async ({ page }) => {
    await mount(page, KIDS3());
    await plant(page, { 'text/plain': 'seed' });
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'b');
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('ControlOrMeta+a');
      await realCut(page);
      await until(page, b => !has('Alpha one')(b) && !has('Charlie three')(b));
    });

    expect(json(after)).not.toContain('Alpha one');
  });

  for (const ctx of ['callout', 'toggle']) {
    test(`CLIP-63 cut of every child leaves a replacement inside the container (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('c1', 'first'), P('c2', 'second')]));
      await plant(page, { 'text/plain': 'seed' });
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c1');
        await selectBlocks(page, ['c1', 'c2']);
        await realCut(page);
        await until(page, b => !has('"first"')(b) && !has('"second"')(b));
      });

      expect(json(after)).not.toContain('second');
    });
  }
});

/** Cross-block text selection from a@3 to c@4, by mouse drag. */
const dragText = (page: Page): Promise<void> => dragBetweenCharacters(
  page,
  { editable: page.locator(ownEditable('a')).first(), offset: 3 },
  { editable: page.locator(ownEditable('c')).first(), offset: 4 }
);

test.describe('undo exactness, CLIP part 3: cross-block text selection (e2e)', () => {
  const variants: Array<{ name: string; clip: (page: Page) => Promise<Clip>; landed: string }> = [
    { name: 'inline text', clip: () => Promise.resolve({ 'text/plain': 'ZZ' }), landed: 'AlpZZlie three' },
    { name: 'two lines', clip: () => Promise.resolve({ 'text/plain': 'X1\nX2' }), landed: 'X2lie three' },
    { name: 'two html paragraphs', clip: () => Promise.resolve({ 'text/html': '<p>X1</p><p>X2</p>', 'text/plain': 'X1\nX2' }), landed: 'X2lie three' },
    { name: 'Blok data', clip: page => copyOf(page, ['out']), landed: 'Alplie three' },
  ];

  for (const v of variants) {
    test(`CLIP-60 paste over a cross-block text selection, ${v.name} (top)`, async ({ page }) => {
      await mount(page, inCtx('top', KIDS3()));
      await plant(page, await v.clip(page));
      const { after } = await expectExactUndoE2E(page, async () => {
        await dragText(page);
        await realPaste(page);
        await until(page, b => b.some(x => text(x).includes(v.landed)) && !b.some(x => x.id === 'b'));
      });

      expect(json(after)).toContain(v.landed);
    });
  }

  for (const ctx of ['toggle', 'callout']) {
    test(`CLIP-60 paste over a cross-block text selection, two html paragraphs (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, KIDS3()));
      await plant(page, { 'text/html': '<p>X1</p><p>X2</p>', 'text/plain': 'X1\nX2' });
      const { after } = await expectExactUndoE2E(page, async () => {
        await dragText(page);
        await realPaste(page);
        await until(page, b => b.some(x => text(x).includes('X2')) && !b.some(x => x.id === 'b'));
      });

      expect(json(after)).toContain('X2');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout']) {
    test(`CLIP-64 cut of a cross-block text selection (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, KIDS3()));
      await plant(page, { 'text/plain': 'seed' });
      const { after } = await expectExactUndoE2E(page, async () => {
        await dragText(page);
        await realCut(page);
        await until(page, b => b.some(x => text(x) === 'Alplie three') && !b.some(x => x.id === 'b'));
      });

      expect(json(after)).toContain('Alplie three');
    });
  }
});

test.describe('undo exactness, CLIP part 3: one host, the page title, code (e2e)', () => {
  for (const ctx of ['top', 'toggle', 'callout', 'table-cell', 'header-toggle']) {
    test(`CLIP-65 cut of text inside one block (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('h', 'Hello')]));
      await plant(page, { 'text/plain': 'seed' });
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectIn(page, ownEditable('h'), 1, 4);
        await realCut(page);
        await until(page, b => text(b.find(x => x.id === 'h')) === 'Ho');
      });

      expect(json(after)).toContain('"Ho"');
    });
  }

  const titled = async (page: Page): Promise<void> => {
    await mount(page, [P('b1', 'Body')], '() => ({ pageTitle: true })');
    await page.evaluate(async () => {
      await window.blokInstance?.title.set('TitleText', { record: false });
      window.blokInstance?.history.clear();
    });
    await pause(page);
  };
  const pageTitle = (page: Page): Promise<unknown> => page.evaluate(() =>
    (window.blokInstance as unknown as { module: { yjsManager: { getPageFields: () => Record<string, unknown> } } }).module.yjsManager.getPageFields().title);

  test('CLIP-66 cut of text in the page title (top)', async ({ page }) => {
    await titled(page);
    await plant(page, { 'text/plain': 'seed' });
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectIn(page, '[data-blok-testid="page-header-title"]', 5, 9);
      await realCut(page);
      await expect.poll(() => pageTitle(page)).toBe('TitleText'.slice(0, 5));
    });

    expect(JSON.stringify(after.model)).toContain('"Title"');
  });

  for (const [name, clip, want] of [
    ['two lines of text', { 'text/plain': 'a\nb' }, 'TitleTexta b'],
    ['Blok data', { 'application/x-blok': JSON.stringify([{ id: 's', tool: 'paragraph', data: { text: 'Blokky' } }]), 'text/plain': 'Blokky' }, 'TitleTextBlokky'],
  ] as const) {
    test(`CLIP-67 paste into the page title, ${name} (top)`, async ({ page }) => {
      await titled(page);
      await plant(page, clip);
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.getByTestId('page-header-title').click();
        await page.keyboard.press('End');
        await realPaste(page);
        await expect.poll(() => pageTitle(page)).toBe(want);
      });

      expect(JSON.stringify(after.model)).toContain(want);
    });
  }

  const CODE = (): Saved => ({ id: 'cd', type: 'code', data: { code: 'let x;', language: 'javascript' } });

  for (const ctx of ['top', 'callout', 'column']) {
    test(`CLIP-68 copied Blok blocks pasted into a code block insert their text (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [CODE()], [P('s1', 'First para'), P('s2', 'Second para')]));
      await plant(page, await copyOf(page, ['s1', 's2']));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'cd');
        await realPaste(page);
        await until(page, b => text(b.find(x => x.id === 'cd')).includes('Second para'));
      });

      expect(json(after)).toContain('let x;First para');
    });
  }

  for (const ctx of ['top', 'callout', 'column', 'toggle']) {
    test(`CLIP-69 plain text pasted into a code block (native paste) (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [CODE()]));
      await plant(page, { 'text/plain': 'x = 1\ny = 2' });
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'cd');
        await realPaste(page);
        await until(page, b => text(b.find(x => x.id === 'cd')).includes('y = 2'));
      });

      expect(json(after)).toContain('y = 2');
    });
  }
});

/** A fresh page whose paste pipeline chunk is held until `release`, or never loads. */
const freshPage = async (browser: Browser, mode: 'hold' | 'fail'): Promise<{ page: Page; release: () => void; close: () => Promise<void> }> => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const gate: { open: () => void } = { open: () => undefined };
  const held = new Promise<void>((resolve) => {
    gate.open = resolve;
  });

  // Two chunks are named engine-*; the paste one is the one with blocksFromHtml.
  await page.route('**/pure-chunks/engine-*.mjs', async (route) => {
    const response = await route.fetch();
    const body = await response.text();

    if (!body.includes('blocksFromHtml')) {
      await route.fulfill({ response, body });

      return;
    }
    if (mode === 'fail') {
      await route.abort();

      return;
    }
    await held;
    await route.fulfill({ response, body });
  });
  await gotoTestPage(page);

  return { page, release: gate.open, close: () => context.close() };
};

test.describe('undo exactness, CLIP part 3: the paste pipeline chunk (e2e)', () => {
  test('CLIP-70 paste made before the pipeline loaded lands at the original caret (top)', async ({ browser }) => {
    const { page, release, close } = await freshPage(browser, 'hold');

    try {
      await bootInPage(page, [P('a', 'Alpha'), P('b', 'Bravo'), P('out', 'outside')], '() => ({})', false);
      await plant(page, { 'text/plain': 'A1\nB1' });
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'a', 2);
        await realPaste(page);
        await pause(page, 200);
        await caretIn(page, 'b', 1);
        release();
        await until(page, b => b.some(x => text(x).startsWith('B1')));
      });

      expect(json(after)).toContain('AlA1');
    } finally {
      release();
      await close();
    }
  });

  test('CLIP-71 paste when the pipeline chunk fails to load lands as plain text (top)', async ({ browser }) => {
    const { page, close } = await freshPage(browser, 'fail');

    try {
      await bootInPage(page, [P('a', 'Alpha'), P('out', 'outside')], '() => ({})', false);
      await plant(page, { 'text/plain': 'a1\nb1' });
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'a');
        await realPaste(page);
        await until(page, b => text(b.find(x => x.id === 'a')).includes('b1'));
      });

      expect(json(after)).toContain('a1');
    } finally {
      await close();
    }
  });

  test('CLIP-72 host onBeforePaste rewrites the pasted HTML (top)', async ({ page }) => {
    await mount(page, [P('tgt', ''), P('out', 'outside')], `() => ({ onBeforePaste: (html) => html.replace('>a<', '>b<') })`);
    await plant(page, { 'text/html': '<p>a</p><p>c</p>', 'text/plain': 'a\nc' });
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'tgt');
      await realPaste(page);
      await until(page, b => b.some(x => text(x) === 'b') && b.some(x => text(x) === 'c'));
    });

    expect(json(after)).not.toContain('"a"');
  });
});

/** A 2x2 table `tbl` of paragraphs c00 'A1', c01 'B1', c10 'A2', c11 'B2', between root paragraphs. */
const TABLE = (): Saved[] => {
  const content = [
    [{ blocks: ['c00'], id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
    [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
  ];

  return [
    P('before', 'before'),
    { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content }, content: ['c00', 'c01', 'c10', 'c11'] },
    P('c00', 'A1', 'tbl'), P('c01', 'B1', 'tbl'), P('c10', 'A2', 'tbl'), P('c11', 'B2', 'tbl'),
    P('out', 'outside'),
  ];
};

/** Blok's own table-cell clipboard (table-cell-clipboard.ts buildClipboardHtml) around `cells`. */
const cellClip = (cells: unknown[][], plain: string): Clip => {
  const payload = { rows: cells.length, cols: (cells[0] ?? []).length, cells };
  const attr = JSON.stringify(payload).replace(/&/g, '&amp;').replace(/'/g, '&#39;');

  return { 'text/html': `<table data-blok-table-cells='${attr}'><tr><td>${plain}</td></tr></table>`, 'text/plain': plain };
};

const cellLoc = (page: Page, row: number, col: number): ReturnType<Page['locator']> =>
  page.locator(`[data-blok-table-cell-row="${row}"][data-blok-table-cell-col="${col}"]`);

test.describe('undo exactness, CLIP part 3: table grid paste and cut (e2e)', () => {
  test('CLIP-74 one text cell from a Blok cell copy pastes inline (table-cell)', async ({ page }) => {
    await mount(page, TABLE());
    await plant(page, cellClip([[{ blocks: [{ tool: 'paragraph', data: { text: 'XX' } }] }]], 'XX'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c01');
      await realPaste(page);
      await until(page, b => text(b.find(x => x.id === 'c01')) === 'B1XX');
    });

    expect(json(after)).toContain('B1XX');
  });

  test('CLIP-74 plain text with no html pastes inline into a cell (table-cell)', async ({ page }) => {
    await mount(page, TABLE());
    await plant(page, { 'text/plain': 'XX' });
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c01');
      await realPaste(page);
      await until(page, b => text(b.find(x => x.id === 'c01')) === 'B1XX');
    });

    expect(json(after)).toContain('B1XX');
  });

  test('CLIP-75 a 1x1 list payload at a caret mid-text lands after the caret paragraph (table-cell)', async ({ page }) => {
    await mount(page, [...TABLE().slice(0, 3), P('c01', 'HelloWorld', 'tbl'), ...TABLE().slice(4)]);
    await plant(page, cellClip([[{ blocks: [{ tool: 'list', data: { text: 'Item', style: 'unordered', depth: 0 } }] }]], 'Item'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c01', 5);
      await realPaste(page);
      await until(page, b => b.some(x => x.type === 'list' && text(x) === 'Item'));
    });

    // One block does not split the paragraph (table-subsystems.ts splitCaretParagraph wants two or more).
    expect(json(after)).toContain('"HelloWorld"');
  });

  test('CLIP-75 a 1x1 paragraph, list, paragraph run at a caret mid-text splits the paragraph (table-cell)', async ({ page }) => {
    await mount(page, [...TABLE().slice(0, 3), P('c01', 'HelloWorld', 'tbl'), ...TABLE().slice(4)]);
    await plant(page, cellClip([[{
      blocks: [
        { tool: 'paragraph', data: { text: 'P1' } },
        { tool: 'list', data: { text: 'Item', style: 'unordered', depth: 0 } },
        { tool: 'paragraph', data: { text: 'P2' } },
      ],
    }]], 'P1'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c01', 5);
      await realPaste(page);
      await until(page, b => b.some(x => x.type === 'list' && text(x) === 'Item') && b.some(x => text(x) === 'P2World'));
    });

    expect(json(after)).toContain('HelloP1');
  });

  test('CLIP-76 a 3x3 html table with a span and a colored cell overwrites and grows the grid (table-cell)', async ({ page }) => {
    await mount(page, TABLE());
    await plant(page, {
      'text/html': '<table><tr><td colspan="2">M1</td><td>N1</td></tr><tr><td style="background-color: rgb(255, 0, 0)">X2</td><td>Y2</td><td>Z2</td></tr><tr><td>X3</td><td>Y3</td><td>Z3</td></tr></table>',
      'text/plain': 'M1\t\tN1\nX2\tY2\tZ2\nX3\tY3\tZ3',
    });
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c11');
      await realPaste(page);
      await until(page, has('Z3'));
    });

    expect(json(after)).toContain('Z3');
  });

  test('CLIP-77 an html table with content around it pastes the content after the table (table-cell)', async ({ page }) => {
    await mount(page, TABLE());
    await plant(page, {
      'text/html': '<p>before it</p><table><tr><td>T1</td><td>T2</td></tr><tr><td>T3</td><td>T4</td></tr></table><p>after it</p>',
      'text/plain': 'before it\nT1\tT2\nT3\tT4\nafter it',
    });
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c00');
      await realPaste(page);
      await until(page, b => b.some(x => x.parent === undefined && text(x) === 'after it')
        && has('T4')(b)
        && !b.some(x => x.parent === undefined && x.type === 'paragraph' && text(x) === ''));
    });

    expect(json(after)).toContain('after it');
  });

  test('CLIP-78 a cell payload naming a page the host confirms after 1s (table-cell)', async ({ page }) => {
    const slow = PAGES.replace(`resolve: (id) => ({ title: 'Page ' + id })`, `resolve: (id) => new Promise(r => setTimeout(() => r({ title: 'Page ' + id }), 1000))`);

    await mount(page, TABLE(), slow);
    await plant(page, cellClip([[{ blocks: [{ tool: 'page-link', data: { pageId: 'p9' } }, { tool: 'paragraph', data: { text: 'After link' } }] }]], 'Page'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c01');
      await realPaste(page);
      await until(page, b => b.some(x => x.type === 'page-link') && b.some(x => text(x) === 'After link'));
    });

    expect(json(after)).toContain('"pageId":"p9"');
  });

  test('CLIP-79 cut of a cell selection clears the cells (table-cell)', async ({ page }) => {
    await mount(page, TABLE());
    await plant(page, { 'text/plain': 'seed' });
    const { after } = await expectExactUndoE2E(page, async () => {
      const a = await cellLoc(page, 0, 0).boundingBox();
      const b = await cellLoc(page, 1, 1).boundingBox();

      if (a === null || b === null) {
        throw new Error('cells have no box');
      }
      await page.mouse.move(a.x + a.width * 0.3, a.y + a.height * 0.7);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.6, { steps: 10 });
      await page.mouse.up();
      await expect(page.locator('[data-blok-table-cell-selected]')).not.toHaveCount(0);
      await realCut(page);
      await until(page, x => !has('"A1"')(x) && !has('"B2"')(x));
    });

    expect(json(after)).not.toContain('"B2"');
  });
});

const SCHEMA = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-notes', name: 'Notes', type: 'text', position: 'a1' },
  { id: 'p-amount', name: 'Amount', type: 'number', position: 'a2' },
  {
    id: 'p-stage',
    name: 'Stage',
    type: 'select',
    position: 'a3',
    config: { options: [{ id: 'o-idea', label: 'Idea', position: 'a0' }, { id: 'o-build', label: 'Build', position: 'a1' }] },
  },
];

/** A table-view database `dbid` with rows `<prefix>1..3`. */
const GRID_DB = (dbid: string, prefix: string, parent?: string): Saved[] => [
  {
    id: dbid,
    type: 'database',
    ...(parent === undefined ? {} : { parent }),
    data: {
      schema: SCHEMA,
      views: [{ id: `${dbid}-v`, name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: `${dbid}-v`,
    },
    content: [`${prefix}1`, `${prefix}2`, `${prefix}3`],
  },
  { id: `${prefix}1`, type: 'database-row', parent: dbid, data: { position: 'a0', properties: { 'p-title': 'Alpha', 'p-notes': 'short', 'p-amount': 1200, 'p-stage': 'o-idea' } } },
  { id: `${prefix}2`, type: 'database-row', parent: dbid, data: { position: 'a1', properties: { 'p-title': 'Bravo', 'p-amount': 35.5 } } },
  { id: `${prefix}3`, type: 'database-row', parent: dbid, data: { position: 'a2', properties: { 'p-title': 'Charlie' } } },
];

const dbCell = (page: Page, rowId: string, propertyId: string): ReturnType<Page['locator']> =>
  page.locator(`[data-blok-database-table-row][data-row-id="${rowId}"] [role="gridcell"][data-property-id="${propertyId}"]`);

const selectDbCell = async (page: Page, rowId: string, propertyId: string): Promise<void> => {
  await dbCell(page, rowId, propertyId).click();
  if (await page.locator('[data-blok-database-cell-editor]').count() > 0) {
    await page.keyboard.press('Escape');
  }
};

test.describe('undo exactness, CLIP part 3: database table grid paste (e2e)', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
  });

  test('CLIP-80 paste a 2x3 block of cells over a selected range (top)', async ({ page }) => {
    await mount(page, [...GRID_DB('db-1', 'r'), P('out', 'outside')]);
    await plant(page, { 'text/plain': 'n1\t5\tBuild\nn2\t6\tIdea' });
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectDbCell(page, 'r1', 'p-notes');
      await page.keyboard.press('Shift+ArrowDown');
      await page.keyboard.press('Shift+ArrowRight');
      await realPaste(page);
      await until(page, b => has('"n2"')(b) && has('"p-amount":6')(b));
    });

    expect(json(after)).toContain('"n2"');
  });

  test('CLIP-80 paste three lines into the last row adds rows (top)', async ({ page }) => {
    await mount(page, [...GRID_DB('db-1', 'r'), P('out', 'outside')]);
    await plant(page, { 'text/plain': 'x1\nx2\nx3' });
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectDbCell(page, 'r3', 'p-notes');
      await realPaste(page);
      await until(page, b => b.filter(x => x.type === 'database-row').length === 5 && has('"x3"')(b));
    });

    expect(json(after)).toContain('"x3"');
  });

  test('CLIP-80 paste a table with a header row and no cell selected adds rows (top)', async ({ page }) => {
    await mount(page, [...GRID_DB('db-1', 'r'), P('out', 'outside')]);
    await plant(page, {
      'text/html': '<table><tr><th>Name</th><th>Stage</th></tr><tr><td>Delta</td><td>Build</td></tr><tr><td>Echo</td><td>Idea</td></tr></table>',
      'text/plain': 'Name\tStage\nDelta\tBuild\nEcho\tIdea',
    });
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.getByRole('grid').focus();
      await realPaste(page);
      await until(page, b => has('"Echo"')(b));
    });

    expect(json(after)).toContain('"Echo"');
  });

  test('CLIP-80 paste a block of cells in a database inside a row page (database-row-page)', async ({ page }) => {
    const outer: Saved[] = [
      {
        id: 'db-o',
        type: 'database',
        data: {
          title: 'Outer',
          schema: [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }],
          views: [{ id: 'db-o-v', name: 'Board', type: 'board', position: 'a0', sorts: [], filters: [], visibleProperties: ['p-title'] }],
          activeViewId: 'db-o-v',
        },
        content: ['row-1'],
      },
      { id: 'row-1', type: 'database-row', parent: 'db-o', data: { position: 'a0', properties: { 'p-title': 'Row page' } }, content: ['db-1'] },
      ...GRID_DB('db-1', 'r', 'row-1'),
      P('out', 'outside'),
    ];

    try {
      await mount(page, outer, `(w) => { history.replaceState(null, '', location.pathname + location.search + '#row-1?full'); return {}; }`);
      await plant(page, { 'text/plain': 'n1\t5\nn2\t6' });
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectDbCell(page, 'r1', 'p-notes');
        await page.keyboard.press('Shift+ArrowDown');
        await realPaste(page);
        await until(page, b => has('"n2"')(b) && has('"p-amount":6')(b));
      });

      expect(json(after)).toContain('"n2"');
    } finally {
      await page.evaluate(() => history.replaceState(null, '', location.pathname + location.search)).catch(() => undefined);
    }
  });
});

test.describe('undo exactness, CLIP part 3: block drag (e2e)', () => {
  const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';

  for (const edge of ['top', 'bottom'] as const) {
    test(`CLIP-81 drag a block by its handle to another block's ${edge} edge (top)`, async ({ page }) => {
      await mount(page, [P('a', 'one'), P('b', 'two'), P('c', 'three'), P('out', 'outside')]);
      const ids = (): Promise<string[]> => savedBlocks(page).then(b => b.map(x => x.id ?? ''));
      const { after } = await expectExactUndoE2E(page, async () => {
        const [moved, target] = edge === 'top' ? ['c', 'a'] : ['a', 'c'];
        const box = await page.locator(`[data-blok-id="${moved}"] [data-blok-element-content]`).first().boundingBox();

        if (box === null) {
          throw new Error(`no box for ${moved}`);
        }
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        const handle = await page.locator(HANDLE).boundingBox();
        const dest = await page.locator(`[data-blok-id="${target}"] [data-blok-element-content]`).first().boundingBox();

        if (handle === null || dest === null) {
          throw new Error('missing boxes for drag');
        }
        const y = edge === 'top' ? dest.y + 2 : dest.y + dest.height - 2;

        await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
        await page.mouse.down();
        for (let i = 1; i <= 8; i++) {
          await page.mouse.move(dest.x + dest.width / 2, handle.y + (y - handle.y) * i / 8);
        }
        await page.mouse.up();
        await expect.poll(ids).toEqual(edge === 'top' ? ['c', 'a', 'b', 'out'] : ['b', 'c', 'a', 'out']);
      });

      expect(json(after)).toContain('three');
    });
  }
});
