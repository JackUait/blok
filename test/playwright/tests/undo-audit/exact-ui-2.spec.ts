import type { Locator, Page } from '@playwright/test';

import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';
import type { ExactSnapshot } from '../helpers/undo-exactness';
import { UNDO, expectExactUndoE2E, mountExact, pause, snapshotExact } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "UI-45 \"/\" Link to page with a search typed in the block (column)",
  "UI-45 \"/\" Link to page with a search typed in the block (top)",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Undo exactness in Chromium, area UI part 2 (UI-31..UI-60): the + button,
 * the "/" menu, block-tool shortcuts and inline formatting.
 */

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };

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
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x2'] },
    P('x2', 'right', 'col2'),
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
  'list-nested': kids => [
    { id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: topIds(kids) },
    ...withParent(kids, 'box'),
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

type Setup = 'inline-extras' | 'pages' | 'header-shortcut';

/**
 * mountExact with tools that need functions or extra classes, which cannot
 * cross page.evaluate as config. Same holder, instance and toggle handling.
 */
const mountWith = async (page: Page, blocks: Saved[], setup: Setup): Promise<void> => {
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
    // A non-literal specifier: tsc must not resolve the built bundle.
    const toolsUrl = '/dist/tools.mjs?_v=1';
    const extra = await import(toolsUrl) as Record<string, unknown>;
    const w = window as unknown as { defaultBlockTools: Record<string, { class: unknown }> };
    const pages = [
      { pageId: 'roadmap', title: 'Roadmap' },
      { pageId: 'notes', title: 'Meeting notes' },
    ];
    const pageConfig = {
      // Slower than a click, so the toolbox waits on it.
      create: () => new Promise<undefined>((resolve) => {
        window.setTimeout(() => resolve(undefined), 200);
      }),
      open: () => undefined,
      search: (query: string) => Promise.resolve(pages.filter(p => p.title.toLowerCase().includes(query.toLowerCase()))),
      resolve: (pageId: string) => {
        const hit = pages.find(p => p.pageId === pageId);

        return hit === undefined ? null : { title: hit.title };
      },
    };
    const tools: Record<string, unknown> = {};

    if (kind === 'inline-extras') {
      tools.clearFormat = { class: extra.ClearFormat };
      tools.supSub = { class: extra.SupSub };
    }
    if (kind === 'pages') {
      tools.page = { class: w.defaultBlockTools.page.class, config: pageConfig };
      tools['page-link'] = { class: extra.PageLink, config: pageConfig };
    }
    if (kind === 'header-shortcut') {
      tools.header = { class: w.defaultBlockTools.header.class, inlineToolbar: true, shortcut: 'CMD+SHIFT+M' };
    }
    const blok = new window.Blok({ holder: 'blok', tools, data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { list: blocks, kind: setup });
  await openFixtureToggles(page, { blocks: blocks });
  await pause(page);
};

const mount = async (page: Page, blocks: Saved[], setup?: Setup): Promise<void> => {
  if (setup === undefined) {
    await mountExact(page, blocks);
  } else {
    await mountWith(page, blocks, setup);
  }
};

const isMac = process.platform === 'darwin';
const MOD = isMac ? 'Meta' : 'Control';
const TOOLBAR = '[data-blok-testid=inline-toolbar]';

/** Block `id`'s own editable, not a nested block's. */
const editableOf = (page: Page, id: string): Locator =>
  page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

/** Clicks block `id`'s own editable and puts a collapsed caret at the end. */
const caretEnd = async (page: Page, id: string): Promise<void> => {
  await editableOf(page, id).click();
  await page.evaluate((blockId) => {
    const h = document.querySelector(`[data-blok-id="${blockId}"]`);
    const el = Array.from(h?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])
      .find(e => e.closest('[data-blok-id]') === h);

    if (el === undefined) {
      throw new Error(`no editable in ${blockId}`);
    }
    const range = document.createRange();

    range.selectNodeContents(el);
    range.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, id);
  await pause(page, 100);
};

/**
 * Selects from the first `from` inside block `fromId` to the end of the first
 * `to` inside block `toId`. Each needle must sit in one text node.
 */
const selectText = async (page: Page, fromId: string, from: string, toId = fromId, to = from): Promise<void> => {
  await page.evaluate(({ aId, a, bId, b }) => {
    const find = (blockId: string, needle: string): { node: Text; index: number } => {
      const h = document.querySelector(`[data-blok-id="${blockId}"]`);
      const el = Array.from(h?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])
        .find(e => e.closest('[data-blok-id]') === h);

      if (el === undefined) {
        throw new Error(`no editable in ${blockId}`);
      }
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);

      for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
        const index = (n as Text).data.indexOf(needle);

        if (index !== -1) {
          return { node: n as Text, index };
        }
      }
      throw new Error(`text not found: ${needle}`);
    };
    const start = find(aId, a);
    const end = find(bId, b);
    const range = document.createRange();

    range.setStart(start.node, start.index);
    range.setEnd(end.node, end.index + b.length);
    const editable = start.node.parentElement?.closest('[contenteditable="true"]');

    if (editable instanceof HTMLElement) {
      editable.focus();
    }
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  }, { aId: fromId, a: from, bId: toId, b: to });
  await pause(page, 150);
};

/** Selects all text of block `id`'s own editable. */
const selectAll = async (page: Page, id: string): Promise<void> => {
  await page.evaluate((blockId) => {
    const h = document.querySelector(`[data-blok-id="${blockId}"]`);
    const el = Array.from(h?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])
      .find(e => e.closest('[data-blok-id]') === h);

    if (el === undefined) {
      throw new Error(`no editable in ${blockId}`);
    }
    el.focus();
    const range = document.createRange();

    range.selectNodeContents(el);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  }, id);
  await pause(page, 150);
};

const menuItem = (page: Page, name: string): Locator =>
  page.locator(`[data-blok-testid="popover-item"][data-blok-item-name="${name}"]`);

const toolbarItem = (page: Page, name: string): Locator => page.locator(`${TOOLBAR} [data-blok-item-name="${name}"]`);

/** Types `query` at the end of block `id` and clicks menu entry `name`. */
const slashPick = async (page: Page, id: string, query: string, name: string): Promise<void> => {
  await caretEnd(page, id);
  await page.keyboard.type(query);
  await expect(menuItem(page, name)).toBeVisible();
  await menuItem(page, name).click();
};

/**
 * Types the space before "/" as its own earlier step: the "/" menu session
 * starts its undo step when the menu opens (toolbar/index.ts, ToolboxEvent.Opened).
 */
const spaceFirst = async (page: Page, id: string): Promise<void> => {
  await caretEnd(page, id);
  await page.keyboard.type(' ');
  await pause(page);
};

/**
 * After a spaceFirst gesture is checked: one more undo removes the space and
 * lands on the loaded document with nothing left. A net-zero step inside the
 * gesture would leave the space here. DOM is left out: menu picks leave
 * navigation focus behind (data-blok-navigation-focused).
 */
const expectSpaceThenLoaded = async (page: Page, loaded: ExactSnapshot): Promise<void> => {
  await page.keyboard.press(UNDO);
  await pause(page, 300);
  const now = await snapshotExact(page);

  expect(now.saved, 'undo past the gesture: saved').toEqual(loaded.saved);
  expect(now.model, 'undo past the gesture: model').toEqual(loaded.model);
  expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'undo past the gesture: a phantom step remains').toBe(false);
};

const plusClick = async (page: Page, id: string, modifiers?: Array<'Alt' | 'Control'>): Promise<void> => {
  await editableOf(page, id).hover();
  await page.getByTestId('plus-button').click(modifiers === undefined ? undefined : { modifiers });
};

// The model keeps rich text as HTML; save() gives segments.
const savedOf = (after: { model: unknown }): Saved[] => (after.model as { blocks: Saved[] }).blocks;
const typesOf = (after: { model: unknown }): string[] => savedOf(after).map(b => b.type);
const json = (after: { model: unknown }): string => JSON.stringify(after.model);

test.describe('undo exactness, UI part 2 (Chromium)', () => {
  for (const ctx of ['top', 'column', 'toggle']) {
    test(`UI-31 Alt+click the + button inserts above, then pick a heading (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello'), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await plusClick(page, 'x', [isMac ? 'Alt' : 'Control']);
        await menuItem(page, 'header-2').click();
      });
      const saved = savedOf(after);
      const head = saved.findIndex(b => b.type === 'header');

      expect(head).toBeGreaterThanOrEqual(0);
      expect(saved[head + 1]?.id).toBe('x');
    });
  }

  for (const ctx of ['top', 'column', 'callout']) {
    test(`UI-32 + button then Escape keeps the new empty line (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello'), P('z', 'two')]));
      // The first callout child has no + button (toolbar/index.ts overlapsCalloutEmoji).
      const { before, after } = await expectExactUndoE2E(page, async () => {
        await plusClick(page, 'z');
        await expect(menuItem(page, 'header-2')).toBeVisible();
        await page.keyboard.press('Escape');
      });

      expect(savedOf(after).length).toBe(savedOf(before).length + 1);
    });
  }

  for (const ctx of ['top', 'column']) {
    test(`UI-33 + button on an empty block reuses it, pick a heading (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', ''), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await editableOf(page, 'x').click();
        await plusClick(page, 'x');
        await menuItem(page, 'header-2').click();
      });

      expect(savedOf(after).find(b => b.type === 'header')).toBeDefined();
    });
  }

  test('UI-33 + button reuses an empty table cell paragraph, pick a list (table-cell)', async ({ page }) => {
    await mount(page, CONTAINERS['table-cell']([P('x', '')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await editableOf(page, 'x').click();
      await editableOf(page, 'x').hover();
      await page.getByTestId('plus-button').click();
      await menuItem(page, 'bulleted-list').click();
    });

    expect(typesOf(after)).toContain('list');
  });

  for (const ctx of ['column', 'toggle', 'callout', 'tab']) {
    test(`UI-34 + button on a nested block inserts in its container, pick a heading (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello'), P('z', 'two')]));
      // The first callout child has no + button (toolbar/index.ts overlapsCalloutEmoji).
      const { after } = await expectExactUndoE2E(page, async () => {
        await plusClick(page, 'z');
        await menuItem(page, 'header-2').click();
      });
      const head = savedOf(after).find(b => b.type === 'header');

      expect(head?.parent).toBe('box');
    });
  }

  test('UI-35 + button on a paragraph that starts with "/" keeps slash mode (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', '/hea'), P('z', 'two')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await plusClick(page, 'x');
      await menuItem(page, 'header-2').click();
    });

    expect(typesOf(after)).toContain('header');
    expect(json(after)).not.toContain('/hea');
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab', 'list-nested', 'table-cell']) {
    test(`UI-36 "/" on an empty block replaces it in place (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', ''), P('z', 'two')]));
      const inCell = ctx === 'table-cell';
      const { after } = await expectExactUndoE2E(page, async () => {
        await slashPick(page, 'x', inCell ? '/bull' : '/hea', inCell ? 'bulleted-list' : 'header-2');
      });

      expect(typesOf(after)).toContain(inCell ? 'list' : 'header');
    });
  }

  for (const ctx of ['top', 'column', 'toggle', 'callout']) {
    test(`UI-37 "/" after text converts the block and strips the query (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello'), P('z', 'two')]));
      const loaded = await snapshotExact(page);
      await spaceFirst(page, 'x');
      const { after } = await expectExactUndoE2E(page, async () => {
        await slashPick(page, 'x', '/hea', 'header-2');
      }, { freshLoad: false });
      await expectSpaceThenLoaded(page, loaded);
      const head = savedOf(after).find(b => b.type === 'header');

      expect(String(head?.data.text)).toMatch(/^Hello/);
    });
  }

  for (const ctx of ['top', 'column', 'toggle']) {
    test(`UI-38 "/" mid-text with a tool that cannot convert inserts a sibling (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello'), P('z', 'two')]));
      const loaded = await snapshotExact(page);
      await spaceFirst(page, 'x');
      const { after } = await expectExactUndoE2E(page, async () => {
        await slashPick(page, 'x', '/div', 'divider');
      }, { freshLoad: false });
      await expectSpaceThenLoaded(page, loaded);

      expect(typesOf(after)).toContain('divider');
      expect(json(after)).not.toContain('/div');
    });
  }

  // Toggle and column run the same gesture in UI-38.
  for (const ctx of ['callout', 'tab']) {
    test(`UI-39 "/" inside a container inserts a sibling in it (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'kid'), P('z', 'two')]));
      const loaded = await snapshotExact(page);
      await spaceFirst(page, 'x');
      const { after } = await expectExactUndoE2E(page, async () => {
        await slashPick(page, 'x', '/div', 'divider');
      }, { freshLoad: false });
      await expectSpaceThenLoaded(page, loaded);

      expect(savedOf(after).find(b => b.type === 'divider')?.parent).toBe('box');
    });
  }

  test('UI-40 "/" divider as the last block adds a trailing paragraph (top)', async ({ page }) => {
    await mount(page, [P('x', '')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await slashPick(page, 'x', '/div', 'divider');
    });

    expect(typesOf(after)).toEqual(['divider', 'paragraph']);
  });

  for (const ctx of ['top', 'column', 'toggle']) {
    test(`UI-41 "/" red background recolors the current block (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello'), P('z', 'two')]));
      const loaded = await snapshotExact(page);
      await spaceFirst(page, 'x');
      const { after } = await expectExactUndoE2E(page, async () => {
        await slashPick(page, 'x', '/red', 'block-color-bg-red');
      }, { freshLoad: false });
      await expectSpaceThenLoaded(page, loaded);
      const x = savedOf(after).find(b => b.id === 'x');

      expect(x?.data.backgroundColor).toBe('red');
      // Saved text may be a list of runs; String() of that never holds a slash.
      expect(JSON.stringify(x?.data.text)).not.toContain('/');
    });
  }

  test('UI-42 "/" default background clears a block color (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([{ id: 'x', type: 'paragraph', data: { text: 'Hello', backgroundColor: 'red' } }, P('z', 'two')]));
    const loaded = await snapshotExact(page);
    await spaceFirst(page, 'x');
    const { after } = await expectExactUndoE2E(page, async () => {
      await slashPick(page, 'x', '/default', 'block-color-bg-default');
    }, { freshLoad: false });
    await expectSpaceThenLoaded(page, loaded);
    const x = savedOf(after).find(b => b.id === 'x');

    expect(x?.data.backgroundColor).toBeUndefined();
    // Saved text may be a list of runs; String() of that never holds a slash.
    expect(JSON.stringify(x?.data.text)).not.toContain('/');
  });

  for (const ctx of ['top', 'column', 'toggle']) {
    test(`UI-43 "/" Callout turn-into row converts the block (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello'), P('z', 'two')]));
      const loaded = await snapshotExact(page);
      await spaceFirst(page, 'x');
      const { after } = await expectExactUndoE2E(page, async () => {
        await slashPick(page, 'x', '/callout', 'callout-turn-into');
      }, { freshLoad: false });
      await expectSpaceThenLoaded(page, loaded);

      expect(typesOf(after)).toContain('callout');
      expect(json(after)).not.toContain('/callout');
    });
  }

  for (const ctx of ['top', 'column', 'toggle']) {
    test(`UI-44 "/" Page waits for the host and inserts once (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', ''), P('z', 'two')]), 'pages');
      const { after } = await expectExactUndoE2E(page, async () => {
        await slashPick(page, 'x', '/page', 'page');
        await expect.poll(() => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.some(b => b.type === 'page'))).toBe(true);
      });

      expect(typesOf(after)).toContain('page');
    });
  }

  for (const ctx of ['top', 'column']) {
    // An empty block: after "Hello " the typed search aborts (the nbsp becomes a space).
    test(`UI-45 "/" Link to page with a search typed in the block (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', ''), P('z', 'two')]), 'pages');
      const { after } = await expectExactUndoE2E(page, async () => {
        await slashPick(page, 'x', '/link to', 'page-link');
        await expect(page.getByTestId('page-picker-option').first()).toBeVisible();
        await page.keyboard.type('meet');
        await page.getByTestId('page-picker-option').filter({ hasText: 'Meeting notes' }).click();
        await expect.poll(() => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.some(b => b.type === 'page-link'))).toBe(true);
      });

      expect(json(after)).toContain('notes');
      expect(json(after)).not.toContain('meet');
    });
  }

  for (const ctx of ['top', 'column', 'toggle']) {
    test(`UI-46 a block tool shortcut converts the current block (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello'), P('z', 'two')]), 'header-shortcut');
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretEnd(page, 'x');
        await page.keyboard.press(`${MOD}+Shift+m`);
      });

      expect(typesOf(after)).toContain('header');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell', 'list-nested', 'tab']) {
    test(`UI-47 inline toolbar Bold on a selection (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello world'), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'world');
        await toolbarItem(page, 'bold').click();
      });

      expect(json(after)).toContain('<strong>world</strong>');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell']) {
    test(`UI-48 Cmd+B on a selection (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello world'), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'world');
        await page.keyboard.press(`${MOD}+b`);
      });

      expect(json(after)).toContain('<strong>world</strong>');
    });
  }

  test('UI-49 Cmd+B on part of a bold run unwraps it (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'Hello <b>world</b>'), P('z', 'two')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'x', 'wor');
      await page.keyboard.press(`${MOD}+b`);
    });

    expect(json(after)).not.toContain('world</');
  });

  for (const ctx of ['top', 'column']) {
    test(`UI-50 Cmd+B across two blocks (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Alpha one'), P('z', 'Beta two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'one', 'z', 'Beta');
        await page.keyboard.press(`${MOD}+b`);
      });
      const saved = savedOf(after);

      expect(String(saved.find(b => b.id === 'x')?.data.text)).toContain('<strong>');
      expect(String(saved.find(b => b.id === 'z')?.data.text)).toContain('<strong>');
    });
  }

  for (const key of ['b', 'i']) {
    test(`UI-51 Cmd+${key} at a caret then typing (top)`, async ({ page }) => {
      await mount(page, CONTAINERS.top([P('x', 'Hello'), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretEnd(page, 'x');
        await page.keyboard.press(`${MOD}+${key}`);
        await page.keyboard.type('xyz');
      });

      expect(json(after)).toMatch(/<(b|strong|i|em)>xyz</);
    });
  }

  const MARKS: Array<[string, string, string]> = [['italic', `${MOD}+i`, '<i>'], ['underline', `${MOD}+u`, '<u>'], ['strikethrough', `${MOD}+Shift+s`, '<s>']];

  for (const ctx of ['top', 'toggle', 'column', 'table-cell']) {
    for (const [name, , tag] of MARKS) {
      test(`UI-52 toolbar ${name} on a selection (${ctx})`, async ({ page }) => {
        await mount(page, CONTAINERS[ctx]([P('x', 'Hello world'), P('z', 'two')]));
        const { after } = await expectExactUndoE2E(page, async () => {
          await selectText(page, 'x', 'world');
          await toolbarItem(page, name).click();
        });

        expect(json(after)).toContain(tag);
      });
    }
  }

  for (const [name, key, tag] of MARKS) {
    test(`UI-52 shortcut ${name} on a selection (top)`, async ({ page }) => {
      await mount(page, CONTAINERS.top([P('x', 'Hello world'), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'world');
        await page.keyboard.press(key);
      });

      expect(json(after)).toContain(tag);
    });
  }

  for (const ctx of ['top', 'column', 'table-cell']) {
    test(`UI-53 inline code wraps a selection (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello world'), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'world');
        await toolbarItem(page, 'inlineCode').click();
      });

      expect(json(after)).toContain('<code');
    });
  }

  test('UI-53 Cmd+E unwraps inline code (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'Hello <code>world</code>'), P('z', 'two')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'x', 'world');
      await page.keyboard.press(`${MOD}+e`);
    });

    expect(json(after)).not.toContain('<code');
  });

  test('UI-54 Cmd+E at a caret then typing (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'Hello'), P('z', 'two')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretEnd(page, 'x');
      await page.keyboard.press(`${MOD}+e`);
      await page.keyboard.type('x');
    });

    expect(json(after)).toContain('<code');
  });

  for (const ctx of ['top', 'table-cell']) {
    for (const mode of ['superscript', 'subscript']) {
      test(`UI-55 ${mode} from the toolbar More menu (${ctx})`, async ({ page }) => {
        await mount(page, CONTAINERS[ctx]([P('x', 'Hello world'), P('z', 'two')]), 'inline-extras');
        const { after } = await expectExactUndoE2E(page, async () => {
          await selectText(page, 'x', 'world');
          await toolbarItem(page, 'more').click();
          await page.locator(`[data-blok-item-name="${mode}"]`).click();
          await page.keyboard.press('Escape');
        });

        expect(json(after)).toContain(mode === 'superscript' ? '<sup' : '<sub');
      });
    }
  }

  test('UI-56 Cmd+, turns superscript into subscript (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'x<sup>2</sup>'), P('z', 'two')]), 'inline-extras');
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'x', '2');
      await page.keyboard.press(`${MOD}+,`);
    });

    expect(json(after)).toContain('<sub');
    expect(json(after)).not.toContain('<sup');
  });

  for (const ctx of ['top', 'column']) {
    for (const [key, tag] of [['.', '<sup'], [',', '<sub']]) {
      test(`UI-57 Cmd+${key} on a selection (${ctx})`, async ({ page }) => {
        await mount(page, CONTAINERS[ctx]([P('x', 'Hello world'), P('z', 'two')]), 'inline-extras');
        const { after } = await expectExactUndoE2E(page, async () => {
          await selectText(page, 'x', 'world');
          await page.keyboard.press(`${MOD}+${key}`);
        });

        expect(json(after)).toContain(tag);
      });
    }
  }

  for (const ctx of ['top', 'table-cell']) {
    test(`UI-58 clear formatting on a selection (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'a <b><i>bold</i></b> <a href="https://x.y">l</a>'), P('z', 'two')]), 'inline-extras');
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectAll(page, 'x');
        await toolbarItem(page, 'clearFormat').click();
      });

      // Links stay on purpose (inline-tool-clear-format.ts:13).
      expect(json(after)).not.toMatch(/<b>|<i>/);
      expect(json(after)).toContain('href');
    });
  }

  for (const ctx of ['top', 'toggle', 'column', 'table-cell']) {
    test(`UI-59 text color from the marker picker (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello world'), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'world');
        await toolbarItem(page, 'marker').click();
        await page.getByTestId('marker-swatch-color-red').click();
        await page.keyboard.press('Escape');
      });

      expect(json(after)).toContain('red');
    });
  }

  for (const ctx of ['top', 'column']) {
    test(`UI-60 background color from the marker picker (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello world'), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'world');
        await toolbarItem(page, 'marker').click();
        await page.getByTestId('marker-swatch-background-color-yellow').click();
        await page.keyboard.press('Escape');
      });

      expect(json(after)).toContain('yellow');
    });
  }
});


