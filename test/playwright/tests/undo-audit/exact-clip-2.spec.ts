import type { Page } from '@playwright/test';

import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';
import { expectExactUndoE2E, pause } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "CLIP-42 link menu Bookmark pick after pasting into an empty paragraph (callout)",
  "CLIP-42 link menu Bookmark pick after pasting into an empty paragraph (column)",
  "CLIP-42 link menu Bookmark pick after pasting into an empty paragraph (toggle)",
  "CLIP-42 link menu Bookmark pick after pasting into an empty paragraph (top)",
  "CLIP-44 link menu Embed refused by the host check after 1s falls back to Bookmark (top)",
  "CLIP-45 link menu Embed on an image URL inserts an image block (callout)",
  "CLIP-45 link menu Embed on an image URL inserts an image block (top)",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Undo exactness in Chromium, area CLIP part 2: Blok clipboard shapes, link
 * paste and its menu, file paste and drop (CLIP-28..CLIP-54). Pastes are real
 * ClipboardEvents carrying a DataTransfer, dispatched on the block's own
 * editable, so Blok's paste handler does the whole write.
 */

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

/** `kids` in context `ctx`, then `extra` root blocks at the end. */
const inCtx = (ctx: string, kids: Saved[], extra: Saved[] = []): Saved[] => [...CONTAINERS[ctx](kids), ...extra];

/**
 * Mounts like mountExact. `setup` is the source of a function the page runs
 * to build extra config (tools with callbacks cannot cross the bridge).
 * The paste pipeline is loaded first, so the first paste takes its normal path.
 */
const mount = async (page: Page, blocks: Saved[], setup = '() => ({})'): Promise<void> => {
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ list, src }) => {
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
    const extra = ((0, eval)(`(${src})`) as (w: Window) => Record<string, unknown>)(window);
    const blok = new window.Blok({ holder: 'blok', ...extra, data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
    await (blok as unknown as { module: { paste: { load: () => Promise<void> } } }).module.paste.load();
  }, { list: blocks, src: setup });
  await openFixtureToggles(page, { blocks });
  await pause(page);
};

const editableOf = `(h) => Array.from(h?.querySelectorAll('[contenteditable="true"], [contenteditable="plaintext-only"]') ?? []).find(e => e.closest('[data-blok-id]') === h)`;

/** Clicks block `id`'s own editable and puts a collapsed caret `offset` characters in, or at the end. */
const caretIn = async (page: Page, id: string, offset?: number): Promise<void> => {
  await page.locator(`[data-blok-id="${id}"]`).locator('[contenteditable="true"], [contenteditable="plaintext-only"]').first().click();
  await page.evaluate(({ blockId, at, find }) => {
    const h = document.querySelector(`[data-blok-id="${blockId}"]`);
    // eslint-disable-next-line no-eval -- shared finder source
    const el = ((0, eval)(find) as (host: Element | null) => HTMLElement | undefined)(h);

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

/** Selects characters [from, to) of block `id`'s own editable. */
const selectText = async (page: Page, id: string, from: number, to: number): Promise<void> => {
  await caretIn(page, id, from);
  await page.evaluate(({ blockId, a, b, find }) => {
    const h = document.querySelector(`[data-blok-id="${blockId}"]`);
    // eslint-disable-next-line no-eval -- shared finder source
    const el = ((0, eval)(find) as (host: Element | null) => HTMLElement)(h);
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const spots: Array<[Text, number]> = [];
    let seen = 0;

    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      const t = n as Text;

      [a, b].forEach((want) => {
        if (want >= seen && want <= seen + t.length && spots.length < 2 && !(spots.length === 1 && want === a)) {
          spots.push([t, want - seen]);
        }
      });
      seen += t.length;
    }
    const range = document.createRange();

    range.setStart(spots[0][0], spots[0][1]);
    range.setEnd(spots[1][0], spots[1][1]);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  }, { blockId: id, a: from, b: to, find: editableOf });
  await pause(page, 100);
};

const savedBlocks = (page: Page): Promise<Saved[]> => page.evaluate(async () =>
  ((await window.blokInstance?.save())?.blocks ?? []) as never);

/** Waits until the saved document satisfies `landed`. */
const until = async (page: Page, landed: (blocks: Saved[]) => boolean, timeout = 8000): Promise<void> => {
  await expect.poll(async () => landed(await savedBlocks(page)), { timeout }).toBe(true);
};

/** Dispatches a paste of `clip` on the focused element (the caret's editable). */
const dispatchPaste = (page: Page, clip: Clip): Promise<void> => page.evaluate((data) => {
  const dt = new DataTransfer();

  for (const [type, value] of Object.entries(data)) {
    dt.setData(type, value);
  }
  (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
}, clip);

/** Caret in `id` (at `offset` or the end), paste `clip`, wait for `landed`. */
const pasteInto = async (page: Page, id: string, clip: Clip, landed: (blocks: Saved[]) => boolean, offset?: number): Promise<void> => {
  await caretIn(page, id, offset);
  await dispatchPaste(page, clip);
  await until(page, landed);
};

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

const blokClip = (entries: unknown[], plain = 'x'): Clip => ({ 'application/x-blok': JSON.stringify(entries), 'text/plain': plain });

/** A block's plain text: saved text is a string or a list of rich text runs. */
const text = (b: Saved | undefined): string => {
  const value = b?.data.text;

  if (Array.isArray(value)) {
    return value.map(run => (typeof (run as { text?: unknown }).text === 'string' ? (run as { text: string }).text : '')).join('');
  }

  return typeof value === 'string' ? value : '';
};
const json = (snap: { saved: unknown }): string => JSON.stringify(snap.saved);
const count = (hay: string, needle: string): number => hay.split(needle).length - 1;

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

/** A 2x2 table `stbl` whose cells hold paragraphs. */
const TABLE_SRC = (): Saved[] => {
  const content = [
    [{ blocks: ['sa'], id: 'k0', rowId: 'r0' }, { blocks: ['sb'], id: 'k1', rowId: 'r0' }],
    [{ blocks: ['sc'], id: 'k0', rowId: 'r1' }, { blocks: ['sd'], id: 'k1', rowId: 'r1' }],
  ];

  return [
    { id: 'stbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content }, content: ['sa', 'sb', 'sc', 'sd'] },
    P('sa', 'TA', 'stbl'), P('sb', 'TB', 'stbl'), P('sc', 'TC', 'stbl'), P('sd', 'TD', 'stbl'),
  ];
};

/** A database `db-1` with two rows; row-1 has a page body paragraph. */
const DB_SRC = (): Saved[] => [
  {
    id: 'db-1',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [
        { id: 'prop-title', name: 'Title', type: 'title', position: 'a0' },
        {
          id: 'prop-status',
          name: 'Status',
          type: 'select',
          position: 'a1',
          config: { options: [{ id: 'opt-todo', label: 'Todo', color: 'gray', position: 'a0' }, { id: 'opt-done', label: 'Done', color: 'green', position: 'a1' }] },
        },
      ],
      views: [{ id: 'view-1', name: 'Board', type: 'board', position: 'a0', groupBy: 'prop-status', sorts: [], filters: [], visibleProperties: ['prop-title'] }],
      activeViewId: 'view-1',
    },
    content: ['row-1', 'row-2'],
  },
  { id: 'row-1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'prop-title': 'Card one', 'prop-status': 'opt-todo' } }, content: ['row-1-body'] },
  P('row-1-body', 'Body text', 'row-1'),
  { id: 'row-2', type: 'database-row', parent: 'db-1', data: { position: 'a1', properties: { 'prop-title': 'Card two', 'prop-status': 'opt-done' } } },
];

test.describe('undo exactness, CLIP part 2: Blok clipboard shapes (e2e)', () => {
  // Inside a container child the paste does not split the block (base.ts:133 canSplitAtCaret); it inserts after it.
  for (const ctx of ['top', 'toggle', 'callout']) {
    test(`CLIP-28 flat blocks pasted mid-paragraph split the caret block (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('tgt', 'HelloWorld')]));
      const clip = blokClip([
        { id: 's1', tool: 'paragraph', data: { text: 'First' } },
        { id: 's2', tool: 'header', data: { text: 'Second', level: 3 } },
      ], 'First\n\n### Second');
      const { after } = await expectExactUndoE2E(page, async () => {
        await pasteInto(page, 'tgt', clip, b => b.some(x => x.type === 'header' && text(x).startsWith('Second')), 5);
      });

      expect(json(after)).toContain(ctx === 'top' ? 'SecondWorld' : 'Second');
    });
  }

  for (const ctx of ['top', 'callout', 'column', 'tab']) {
    test(`CLIP-29 copied toggle with a child pasted (${ctx})`, async ({ page }) => {
      const src: Saved[] = [{ id: 'src', type: 'toggle', data: { text: 'Copied toggle', isOpen: true }, content: ['srcc'] }, P('srcc', 'Copied kid', 'src')];

      await mount(page, inCtx(ctx, [P('tgt', 'Target')], src));
      const clip = await copyOf(page, ['src']);
      const { after } = await expectExactUndoE2E(page, async () => {
        await pasteInto(page, 'tgt', clip, b => b.filter(x => text(x) === 'Copied kid').length === 2);
      });

      expect(count(json(after), 'Copied toggle')).toBe(2);
    });
  }

  for (const ctx of ['top', 'toggle']) {
    test(`CLIP-30 toggle copied closed re-closes after paste (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('tgt', 'Target')]));
      const clip = blokClip([
        { id: 't', tool: 'toggle', data: { text: 'Closed toggle' }, open: false, contentIds: ['c'] },
        { id: 'c', parentId: 't', tool: 'paragraph', data: { text: 'Hidden kid' } },
      ], 'Closed toggle');
      const { after } = await expectExactUndoE2E(page, async () => {
        await pasteInto(page, 'tgt', clip, b => b.some(x => text(x) === 'Hidden kid'));
      });

      // The view-state close ran: the pasted child is hidden.
      expect((after.dom as Array<{ text: string; hidden: boolean }>).find(h => h.text === 'Hidden kid')?.hidden).toBe(true);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    test(`CLIP-31 Blok table pasted into an empty paragraph (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('tgt', '')], TABLE_SRC()));
      const clip = await copyOf(page, ['stbl']);
      const { after } = await expectExactUndoE2E(page, async () => {
        await pasteInto(page, 'tgt', clip, b => b.filter(x => x.type === 'table').length === 2);
      });

      expect(count(json(after), '"TD"')).toBe(2);
    });
  }

  test('CLIP-31 Blok table pasted into a paragraph with text (top)', async ({ page }) => {
    await mount(page, inCtx('top', [P('tgt', 'Target')], TABLE_SRC()));
    const clip = await copyOf(page, ['stbl']);
    const { after } = await expectExactUndoE2E(page, async () => {
      await pasteInto(page, 'tgt', clip, b => b.filter(x => x.type === 'table').length === 2);
    });

    expect(count(json(after), '"TD"')).toBe(2);
  });

  for (const ctx of ['top', 'callout', 'column']) {
    test(`CLIP-32 Blok database with rows pasted (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('tgt', 'Target')], DB_SRC()));
      const clip = await copyOf(page, ['db-1']);
      const { after } = await expectExactUndoE2E(page, async () => {
        await pasteInto(page, 'tgt', clip, b => b.filter(x => x.type === 'database').length === 2 && b.filter(x => x.type === 'database-row').length === 4);
      });

      expect(count(json(after), 'Card two')).toBe(2);
    });
  }

  test('CLIP-33 lone database row pasted outside a database becomes its title paragraph (top)', async ({ page }) => {
    await mount(page, inCtx('top', [P('tgt', 'Target')]));
    const clip = blokClip([
      { id: 'r1', tool: 'database-row', title: 'Row A', data: { position: 'a0', properties: { 'prop-title': 'Row A' } }, contentIds: ['rb'] },
      { id: 'rb', parentId: 'r1', tool: 'paragraph', data: { text: 'Row body' } },
    ], 'Row A');
    const { after } = await expectExactUndoE2E(page, async () => {
      await pasteInto(page, 'tgt', clip, b => b.some(x => text(x) === 'Row body'));
    });

    expect(json(after)).toContain('Row A');
  });

  test('CLIP-35 Blok clipboard with an unknown tool pastes a stub (top)', async ({ page }) => {
    await mount(page, inCtx('top', [P('tgt', 'Target')]));
    const clip = blokClip([{ id: 'u', tool: 'unknownTool', data: { a: 1 } }]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await pasteInto(page, 'tgt', clip, b => b.length === 3);
    });

    expect(json(after)).toContain('unknownTool');
  });

  // insertOrStub (blok-data-handler.ts:731-753) turns a tool that throws while building into a stub.
  test('CLIP-35 Blok clipboard entry whose tool throws on render pastes a stub (top)', async ({ page }) => {
    await mount(page, inCtx('top', [P('tgt', 'Target')]), `() => ({ tools: { boom: class Boom {
      constructor() { throw new Error('boom'); }
      render() { return document.createElement('div'); }
      save() { return {}; }
    } } })`);
    const clip = blokClip([{ id: 'bx', tool: 'boom', data: { v: 1 } }]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await pasteInto(page, 'tgt', clip, b => b.length === 3);
    });

    expect(json(after)).toContain('boom');
  });

  // Only the page tool declares copyAsLink (src/tools/page/index.ts:252), so the copied block is a page.
  test('CLIP-36 copied page block whose page is not in the document pastes as its link (top)', async ({ page }) => {
    await mount(page, inCtx('top', [P('tgt', 'Target')]), PAGES);
    const clip = blokClip([{ id: 'pg', tool: 'page', data: { pageId: 'p5' } }], 'Page');
    const { after } = await expectExactUndoE2E(page, async () => {
      await pasteInto(page, 'tgt', clip, b => b.length === 3);
    });

    expect(json(after)).toContain('/editor/page/p5');
  });
});

const URL_A = 'https://example.com/a';
const pickMenu = async (page: Page, type: string): Promise<void> => {
  await page.locator(`[data-blok-item-name="paste-menu-${type}"]`).click();
};
const hasLink = (id: string, url: string) => (b: Saved[]): boolean => JSON.stringify(b.find(x => x.id === id)?.data ?? {}).includes(url);
const linkBlock = (url: string) => (b: Saved[]): boolean => b.some(x => x.type === 'paragraph' && JSON.stringify(x.data).includes(url));

/** Opens the row `row-1` as a full page (row-page-takeover.ts reads the hash on load). */
const ROW_PAGE = `(w) => { history.replaceState(null, '', location.pathname + location.search + '#row-1?full'); return {}; }`;

test.describe('undo exactness, CLIP part 2: pages, rows and foreign flavours (e2e)', () => {
  test.afterEach(async ({ page }) => {
    await page.evaluate(() => history.replaceState(null, '', location.pathname + location.search)).catch(() => undefined);
  });

  // The row page body denies rows (database-row/index.ts childTools), so the row lands in the database.
  test('CLIP-34 copied row pasted in a row page body stays a row (database-row-page)', async ({ page }) => {
    await mount(page, [...DB_SRC(), P('out', 'outside')], ROW_PAGE);
    const clip = await copyOf(page, ['row-2']);
    const { after } = await expectExactUndoE2E(page, async () => {
      await pasteInto(page, 'row-1-body', clip, b => b.filter(x => x.type === 'database-row').length === 3);
    });

    expect(count(json(after), 'Card two')).toBe(2);
  });

  test('CLIP-33 lone database row pasted in a row page body (database-row-page)', async ({ page }) => {
    await mount(page, [...DB_SRC(), P('out', 'outside')], ROW_PAGE);
    const clip = blokClip([
      { id: 'r1', tool: 'database-row', title: 'Row A', data: { position: 'a0', properties: { 'prop-title': 'Row A' } }, contentIds: ['rb'] },
      { id: 'rb', parentId: 'r1', tool: 'paragraph', data: { text: 'Row body' } },
    ], 'Row A');
    const { after } = await expectExactUndoE2E(page, async () => {
      await pasteInto(page, 'row-1-body', clip, b => b.some(x => text(x) === 'Row body'));
    });

    expect(json(after)).toContain('Row A');
  });

  for (const ctx of ['top', 'toggle']) {
    test(`CLIP-37 cut a page block then paste it elsewhere (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('a', 'Alpha'), { id: 'pg', type: 'page', data: { pageId: 'p1' } }, P('tgt', 'Target')]), PAGES);
      const { after } = await expectExactUndoE2E(page, async () => {
        const cut = await page.evaluate(() => {
          const blok = window.blokInstance as unknown as {
            module: { blockManager: { getBlockById: (id: string) => unknown }; blockSelection: { selectBlock: (b: unknown) => void } };
          };

          blok.module.blockSelection.selectBlock(blok.module.blockManager.getBlockById('pg'));
          const store: Record<string, string> = {};
          const dt = new DataTransfer();
          const setData = dt.setData.bind(dt);

          dt.setData = (format: string, value: string): void => {
            store[format] = value;
            setData(format, value);
          };
          (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('cut', { bubbles: true, cancelable: true, clipboardData: dt }));

          return store;
        });

        await until(page, b => !b.some(x => x.id === 'pg'));
        await pause(page);
        await pasteInto(page, 'tgt', cut, b => b.some(x => x.type === 'page'));
      }, { steps: 2 });

      expect(json(after)).toContain('"pageId":"p1"');
      // Two real steps: one redo brings back only the cut.
      await page.evaluate(() => window.blokInstance?.history.redo());
      await pause(page);
      expect(await page.evaluate(() => window.blokInstance?.history.canRedo())).toBe(true);
      expect((await savedBlocks(page)).some(x => x.id === 'pg' || x.type === 'page')).toBe(false);
    });
  }

  test('CLIP-38 Blok paste whose page ids the host confirms after 1s (top)', async ({ page }) => {
    await mount(page, inCtx('top', [P('tgt', 'Target')]), PAGES.replace(`resolve: (id) => ({ title: 'Page ' + id })`, `resolve: (id) => new Promise(r => setTimeout(() => r({ title: 'Page ' + id }), 1000))`));
    const clip = blokClip([
      { id: 'pl', tool: 'page-link', data: { pageId: 'p9' } },
      { id: 'pp', tool: 'paragraph', data: { text: 'After link' } },
    ], 'Page');
    const { after } = await expectExactUndoE2E(page, async () => {
      await pasteInto(page, 'tgt', clip, b => b.some(x => x.type === 'page-link') && b.some(x => text(x) === 'After link'));
    });

    expect(json(after)).toContain('"pageId":"p9"');
  });

  const notion = (): string => {
    const NPAGE = 'n-page';
    const v = (id: string, type: string, t: string): unknown => ({
      blockId: id,
      blockSubtree: { __version__: 3, block: { [id]: { value: { id, version: 1, type, parent_id: NPAGE, parent_table: 'block', alive: true, properties: { title: [[t]] } } } } },
    });

    return JSON.stringify({ blocks: [v('n1', 'text', 'Notion one'), v('n2', 'sub_header', 'Notion head')], action: 'paste', wasContiguousSelection: true });
  };

  for (const ctx of ['top', 'callout']) {
    test(`CLIP-39 Notion blocks-v3 clipboard pasted (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('tgt', '')]));
      const clip = { 'text/_notion-blocks-v3-production': notion(), 'text/plain': 'Notion one\nNotion head', 'text/html': '<p>Notion one</p><h2>Notion head</h2>' };
      const { after } = await expectExactUndoE2E(page, async () => {
        await pasteInto(page, 'tgt', clip, b => b.some(x => x.type === 'header' && text(x) === 'Notion head'));
      });

      expect(json(after)).toContain('Notion one');
    });
  }
});

test.describe('undo exactness, CLIP part 2: link paste and its menu (e2e)', () => {
  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab']) {
    test(`CLIP-40 bare URL pasted into an empty paragraph (${ctx})`, async ({ page }) => {
      await stubUnfurl(page);
      await mount(page, inCtx(ctx, [P('tgt', '')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await pasteInto(page, 'tgt', { 'text/plain': URL_A }, linkBlock(URL_A));
      });

      expect(json(after)).toContain(URL_A);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'table-cell']) {
    test(`CLIP-41 bare URL pasted into a paragraph with text (${ctx})`, async ({ page }) => {
      await stubUnfurl(page);
      await mount(page, inCtx(ctx, [P('tgt', 'see ')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await pasteInto(page, 'tgt', { 'text/plain': URL_A }, hasLink('tgt', URL_A));
      });

      expect(json(after)).toContain(URL_A);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    test(`CLIP-42 link menu Bookmark pick after pasting into an empty paragraph (${ctx})`, async ({ page }) => {
      await stubUnfurl(page);
      await mount(page, inCtx(ctx, [P('tgt', '')]));
      // The paste itself is its own exact step (CLIP-40/41); the pick is checked alone.
      await pasteInto(page, 'tgt', { 'text/plain': URL_A }, linkBlock(URL_A));
      await pause(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        await pickMenu(page, 'bookmark');
        await until(page, b => b.some(x => x.type === 'bookmark' && x.data.title === 'Stubbed Title'));
      }, { freshLoad: false });

      expect(json(after)).toContain('Stubbed Title');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout']) {
    test(`CLIP-43 link menu Bookmark pick after pasting into a paragraph with text (${ctx})`, async ({ page }) => {
      await stubUnfurl(page);
      await mount(page, inCtx(ctx, [P('tgt', 'see ')]));
      // The paste itself is its own exact step (CLIP-40/41); the pick is checked alone.
      await pasteInto(page, 'tgt', { 'text/plain': URL_A }, hasLink('tgt', URL_A));
      await pause(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        await pickMenu(page, 'bookmark');
        await until(page, b => b.some(x => x.type === 'bookmark' && x.data.title === 'Stubbed Title'));
      }, { freshLoad: false });

      expect(json(after)).toContain('Stubbed Title');
    });
  }

  test('CLIP-44 link menu Embed refused by the host check after 1s falls back to Bookmark (top)', async ({ page }) => {
    await stubUnfurl(page);
    await mount(page, inCtx('top', [P('tgt', '')]), `() => ({ linkPaste: { allowGenericEmbed: true, checkEmbed: () => new Promise(r => setTimeout(() => r({ verdict: 'blocked' }), 1000)) } })`);
    // The paste itself is its own exact step (CLIP-40/41); the pick is checked alone.
    await pasteInto(page, 'tgt', { 'text/plain': URL_A }, linkBlock(URL_A));
    await pause(page);
    const { after } = await expectExactUndoE2E(page, async () => {
      await pickMenu(page, 'embed');
      await until(page, b => b.some(x => x.type === 'bookmark' && x.data.title === 'Stubbed Title'));
    }, { freshLoad: false });

    expect(json(after)).toContain('Stubbed Title');
  });

  const PNG = 'http://localhost:4444/test/playwright/fixtures/image/shot.png';

  for (const ctx of ['top', 'callout']) {
    test(`CLIP-45 link menu Embed on an image URL inserts an image block (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('tgt', '')]));
      // The paste itself is its own exact step (CLIP-40/41); the pick is checked alone.
      await pasteInto(page, 'tgt', { 'text/plain': PNG }, linkBlock(PNG));
      await pause(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        await pickMenu(page, 'embed');
        await until(page, b => b.some(x => x.type === 'image' && x.data.url === PNG));
      }, { freshLoad: false });

      expect(json(after)).toContain('"type":"image"');
    });
  }

  for (const ctx of ['top', 'toggle']) {
    test(`CLIP-46 link menu Mention swaps a pasted page link for a page reference (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('tgt', '')]), PAGES);
      const pageUrl = await page.evaluate(() => `${location.origin}/editor/page/p1`);
      // The paste itself is its own exact step (CLIP-40/41); the pick is checked alone.
      await pasteInto(page, 'tgt', { 'text/plain': pageUrl }, linkBlock(pageUrl));
      await pause(page);
      const { after } = await expectExactUndoE2E(page, async () => {
        await pickMenu(page, 'mention');
        // Saved rich text keeps a mention as a page segment, not as markup.
        await until(page, b => !JSON.stringify(b).includes(pageUrl));
      }, { freshLoad: false });

      expect(json(after)).toContain('p1');
    });
  }

  test('CLIP-47 link menu Plain pick keeps the link and adds no step (top)', async ({ page }) => {
    await stubUnfurl(page);
    await mount(page, inCtx('top', [P('tgt', '')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await pasteInto(page, 'tgt', { 'text/plain': URL_A }, linkBlock(URL_A));
      await pause(page);
      await pickMenu(page, 'plain');
    });

    expect(json(after)).toContain(URL_A);
  });

  test('CLIP-47 link menu Escape keeps the link and adds no step (top)', async ({ page }) => {
    await stubUnfurl(page);
    await mount(page, inCtx('top', [P('tgt', '')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await pasteInto(page, 'tgt', { 'text/plain': URL_A }, linkBlock(URL_A));
      await pause(page);
      await page.keyboard.press('Escape');
    });

    expect(json(after)).toContain(URL_A);
  });

  for (const ctx of ['top', 'toggle', 'table-cell']) {
    test(`CLIP-48 URL pasted over selected text links the selection (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('tgt', 'click here')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'tgt', 6, 10);
        await dispatchPaste(page, { 'text/plain': 'https://x.io/' });
        await until(page, hasLink('tgt', 'https://x.io/'));
      });

      expect(json(after)).toContain('x.io');
    });
  }

  test('CLIP-48 URL pasted over text inside a link re-points that link (top)', async ({ page }) => {
    await mount(page, inCtx('top', [P('tgt', 'click <a href="https://old.io/">here</a>')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'tgt', 7, 9);
      await dispatchPaste(page, { 'text/plain': 'https://x.io/' });
      await until(page, hasLink('tgt', 'https://x.io/'));
    });

    expect(json(after)).not.toContain('old.io');
  });

  const SWATCH = `(w) => ({ tools: { swatch: class Swatch {
    static get pasteConfig() { return { patterns: { hex: /^#[0-9a-f]{6}$/ } }; }
    constructor({ data }) { this.data = data && data.hex ? data : { hex: '' }; }
    render() { this.el = document.createElement('div'); this.el.textContent = this.data.hex; return this.el; }
    onPaste(event) { this.data = { hex: event.detail.data }; this.el.textContent = this.data.hex; }
    save() { return this.data; }
  } } })`;

  test('CLIP-49 non-URL tool pattern pasted inserts the pattern block (top)', async ({ page }) => {
    await mount(page, inCtx('top', [P('tgt', '')]), SWATCH);
    const { after } = await expectExactUndoE2E(page, async () => {
      await pasteInto(page, 'tgt', { 'text/plain': '#aabbcc' }, b => b.some(x => x.type === 'swatch' && x.data.hex === '#aabbcc'));
    });

    expect(json(after)).toContain('#aabbcc');
  });
});

const SHOT = 'http://localhost:4444/test/playwright/fixtures/image/shot.png';
/** Image tool whose uploader answers at once with `SHOT?<file name>`. */
const UPLOADS = `(w) => ({ tools: { image: { class: w.defaultBlockTools.image.class, config: { uploader: {
  uploadByFile: (f) => Promise.resolve({ url: '${SHOT}?' + f.name, fileName: f.name }),
} } } } })`;

/** Same, but each upload answers 1500ms later: past the capture window. */
const SLOW_UPLOADS = UPLOADS.replace('Promise.resolve(', 'new Promise(r => setTimeout(r, 1500)).then(() => (').replace('fileName: f.name }),', 'fileName: f.name })),');

/** A DataTransfer in the page holding real PNG files named `names`, then `send` dispatches it on `selector`. */
const sendFiles = (page: Page, selector: string, names: string[], kind: 'paste' | 'drop'): Promise<void> => page.evaluate(async ({ sel, list, url, how }) => {
  const bytes = await (await fetch(url)).blob();
  const dt = new DataTransfer();

  for (const name of list) {
    dt.items.add(new File([bytes], name, { type: 'image/png' }));
  }
  const target = document.querySelector(sel);

  if (target === null) {
    throw new Error(`no ${sel}`);
  }
  if (how === 'paste') {
    target.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
  } else {
    target.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt }));
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }
}, { sel: selector, list: names, url: SHOT, how: kind });

const uploaded = (names: string[]) => (b: Saved[]): boolean =>
  names.every(n => b.some(x => x.type === 'image' && x.data.url === `${SHOT}?${n}`));

/** The block's own editable, as a selector. */
const ownEditable = (id: string): string => `[data-blok-id="${id}"] [contenteditable="true"]`;

test.describe('undo exactness, CLIP part 2: files pasted and dropped (e2e)', () => {
  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    test(`CLIP-50 image file pasted into an empty paragraph (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('tgt', '')]), UPLOADS);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'tgt');
        await sendFiles(page, ownEditable('tgt'), ['a.png'], 'paste');
        await until(page, uploaded(['a.png']));
      });

      expect(json(after)).toContain('a.png');
    });
  }

  for (const ctx of ['top', 'callout']) {
    test(`CLIP-51 two image files pasted at once (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('tgt', '')]), UPLOADS);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'tgt');
        await sendFiles(page, ownEditable('tgt'), ['a.png', 'b.png'], 'paste');
        await until(page, uploaded(['a.png', 'b.png']));
      });

      expect(json(after)).toContain('b.png');
    });
  }

  test('CLIP-52 image file pasted on a filled image block replaces it (top)', async ({ page }) => {
    await mount(page, inCtx('top', [{ id: 'img', type: 'image', data: { url: `${SHOT}?old.png`, caption: 'Old caption' } }, P('tgt', 'Target')]), UPLOADS);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-id="img"] img').first().click();
      await sendFiles(page, '[data-blok-id="img"] [data-blok-element-content]', ['new.png'], 'paste');
      await until(page, uploaded(['new.png']));
    });

    expect(json(after)).not.toContain('old.png');
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell']) {
    test(`CLIP-53 image file dropped from the OS onto an empty paragraph (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('tgt', '')]), UPLOADS);
      const { after } = await expectExactUndoE2E(page, async () => {
        await sendFiles(page, ownEditable('tgt'), ['d.png'], 'drop');
        await until(page, uploaded(['d.png']));
      });

      expect(json(after)).toContain('d.png');
    });
  }

  test('CLIP-53 image file dropped from the OS onto a paragraph with text (top)', async ({ page }) => {
    await mount(page, inCtx('top', [P('tgt', 'Target')]), UPLOADS);
    const { after } = await expectExactUndoE2E(page, async () => {
      await sendFiles(page, ownEditable('tgt'), ['d.png'], 'drop');
      await until(page, uploaded(['d.png']));
    });

    expect(json(after)).toContain('d.png');
  });

  for (const ctx of ['top', 'callout', 'column']) {
    test(`CLIP-54 image file dropped on an empty image block's card (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [{ id: 'img', type: 'image', data: {} }]), UPLOADS);
      const { after } = await expectExactUndoE2E(page, async () => {
        await sendFiles(page, '[data-blok-id="img"] [data-blok-media-empty-state] [role="group"]', ['e.png'], 'drop');
        await until(page, uploaded(['e.png']));
      });

      expect(json(after)).toContain('e.png');
    });
  }

  test('CLIP-50 image file pasted, upload answers after 1.5s (top)', async ({ page }) => {
    await mount(page, inCtx('top', [P('tgt', '')]), SLOW_UPLOADS);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'tgt');
      await sendFiles(page, ownEditable('tgt'), ['a.png'], 'paste');
      await until(page, uploaded(['a.png']));
    });

    expect(json(after)).toContain('a.png');
  });

  test('CLIP-51 two image files pasted, uploads answer after 1.5s (top)', async ({ page }) => {
    await mount(page, inCtx('top', [P('tgt', '')]), SLOW_UPLOADS);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'tgt');
      await sendFiles(page, ownEditable('tgt'), ['a.png', 'b.png'], 'paste');
      await until(page, uploaded(['a.png', 'b.png']));
    });

    expect(json(after)).toContain('b.png');
  });

  test("CLIP-54 image file dropped on an empty image block's card, upload answers after 1.5s (top)", async ({ page }) => {
    await mount(page, inCtx('top', [{ id: 'img', type: 'image', data: {} }]), SLOW_UPLOADS);
    const { after } = await expectExactUndoE2E(page, async () => {
      await sendFiles(page, '[data-blok-id="img"] [data-blok-media-empty-state] [role="group"]', ['e.png'], 'drop');
      await until(page, uploaded(['e.png']));
    });

    expect(json(after)).toContain('e.png');
  });
});
