import type { Page } from '@playwright/test';

import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "KB-87 Cmd+D on a selected database (top)",
  "KB-87 redo of Cmd+D on a selected database shows the copy as it was after the duplicate (top)",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Undo exactness in Chromium, area KB part 4: markdown shortcuts typed for real
 * from an empty block (KB-89..KB-104), "@" and ":" menus, the page title,
 * the bottom-zone click and table range clear (KB-105..KB-111), and the
 * browser runs of the jsdom reds in test/unit/undo-audit/exact-kb-4.test.ts.
 */

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const withParent = (blocks: Saved[], parent: string): Saved[] =>
  blocks.map(x => (x.parent === undefined ? { ...x, parent } : x));
const topIds = (blocks: Saved[]): string[] => blocks.filter(x => x.parent === undefined).map(x => x.id ?? '');

const DB_DATA = {
  title: 'Tasks',
  schema: [{ id: 'prop-title', name: 'Title', type: 'title', position: 'a0' }],
  views: [{ id: 'view-1', name: 'List', type: 'list', position: 'a0', sorts: [], filters: [], visibleProperties: ['prop-title'] }],
  activeViewId: 'view-1',
};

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
  'paragraph-nested': kids => [
    { ...P('box', 'Parent'), content: topIds(kids) },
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

/** Clicks block `id`'s own editable and puts a collapsed caret `offset` characters in, or at the end. */
const caretIn = async (page: Page, id: string, offset?: number): Promise<void> => {
  const holder = page.locator(`[data-blok-id="${id}"]`);
  const own = holder.locator('[contenteditable="true"], [contenteditable="plaintext-only"]').first();

  await own.click();
  await page.evaluate(({ blockId, at }) => {
    const h = document.querySelector(`[data-blok-id="${blockId}"]`);
    const el = Array.from(h?.querySelectorAll<HTMLElement>('[contenteditable="true"], [contenteditable="plaintext-only"]') ?? [])
      .find(e => e.closest('[data-blok-id]') === h);

    if (el === undefined) {
      throw new Error(`no editable in ${blockId}`);
    }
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
  }, { blockId: id, at: offset ?? null });
  await pause(page, 100);
};

const savedText = (after: { saved: unknown }): string => JSON.stringify(after.saved);
const typeOf = (after: { saved: unknown }, id: string): string | undefined =>
  (after.saved as Saved[]).find(x => x.id === id)?.type;
const isMac = process.platform === 'darwin';
const MOD = isMac ? 'Meta' : 'Control';

/** Block-selects `ids` through the selection module, with no caret left in a block. */
const selectBlocks = async (page: Page, ids: string[]): Promise<void> => {
  await page.evaluate((list) => {
    const blok = window.blokInstance as unknown as {
      module: {
        blockManager: { getBlockById: (id: string) => unknown };
        blockSelection: { selectBlock: (block: unknown) => void };
      };
    };

    (document.activeElement as HTMLElement | null)?.blur();
    window.getSelection()?.removeAllRanges();
    for (const id of list) {
      blok.module.blockSelection.selectBlock(blok.module.blockManager.getBlockById(id));
    }
  }, ids);
  await pause(page, 100);
};

test.describe('undo exactness, KB part 4 (Chromium)', () => {
  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell']) {
    test(`KB-89 "/" then Escape keeps the slash as one step (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', 'text'), P('c2', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c1');
        await page.keyboard.type(' ');
        await pause(page);
        await page.keyboard.press('/');
        await pause(page, 300);
        await page.keyboard.press('Escape');
        await pause(page, 300);
        await caretIn(page, 'c1');
      }, { steps: 2 });

      // The typed space is saved as a no-break space.
      expect(savedText(after)).toMatch(/text\s\//);
    });
  }

  // Typed for real from an empty block: the marker's typing is one step, the conversion another.
  const TYPED: Array<{ id: string; marker: string; type: string; ctx?: string; steps?: number }> = [
    { id: 'KB-90', marker: '# ', type: 'header' },
    { id: 'KB-90', marker: '### ', type: 'header', ctx: 'toggle' },
    { id: 'KB-91', marker: '>## ', type: 'header' },
    { id: 'KB-92', marker: '> ', type: 'toggle' },
    { id: 'KB-92', marker: '> ', type: 'toggle', ctx: 'column' },
    { id: 'KB-93', marker: '- ', type: 'list' },
    { id: 'KB-93', marker: '- ', type: 'list', ctx: 'table-cell' },
    { id: 'KB-94', marker: '5. ', type: 'list' },
    { id: 'KB-95', marker: '[x] ', type: 'list' },
    { id: 'KB-97', marker: '- ', type: 'list', ctx: 'paragraph-nested' },
    { id: 'KB-98', marker: '" ', type: 'quote' },
    { id: 'KB-99', marker: '```', type: 'code' },
    { id: 'KB-99', marker: '```', type: 'code', ctx: 'callout' },
    { id: 'KB-104', marker: '- ', type: 'list', ctx: 'table-cell' },
  ];

  for (const { id, marker, type, ctx = 'top', steps = 2 } of TYPED) {
    test(`${id} typing "${marker}" in an empty block makes a ${type} (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', ''), P('c2', 'two')]));
      await caretIn(page, 'c1');
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.type(marker);
      }, { steps });

      expect(typeOf(after, 'c1')).toBe(type);
    });
  }

  test('KB-96 typing "- " in an empty large quote makes a list (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([{ id: 'c1', type: 'quote', data: { text: '', size: 'large' } }, P('c2', 'two')]));
    await caretIn(page, 'c1');
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.keyboard.type('- ');
    }, { steps: 2 });

    expect(typeOf(after, 'c1')).toBe('list');
  });

  // Steps: "-", the em dash, the third "-" (the em dash step ends the typing run), the divider.
  for (const ctx of ['top', 'toggle', 'callout']) {
    test(`KB-100 typing "---" in an empty block makes a divider and a paragraph (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', ''), P('c2', 'two')]));
      await caretIn(page, 'c1');
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.type('---');
      }, { steps: 4 });

      expect(typeOf(after, 'c1')).toBe('divider');
    });
  }

  for (const ctx of ['top', 'table-cell']) {
    test(`KB-101 typing "Note --" makes an em dash (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', ''), P('c2', 'two')]));
      await caretIn(page, 'c1');
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.type('Note --');
      }, { steps: 2 });

      expect(savedText(after)).toContain('Note —');
    });
  }

  for (const ctx of ['top', 'list-nested']) {
    test(`KB-102 typing "x **b**" makes bold (${ctx})`, async ({ page }) => {
      const blocks = ctx === 'top'
        ? CONTAINERS.top([P('c1', ''), P('c2', 'two')])
        : [{ id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: ['c1'] }, P('c1', '', 'box'), P('out', 'outside')];

      await mountExact(page, blocks);
      await caretIn(page, 'c1');
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.type('x **b**');
      }, { steps: 2 });

      expect(savedText(after)).toContain('"bold":true');
    });
  }

  // "/" after a non-letter opens the "/" menu (blockEvents slashPressed): typing, "/", "/x.io)", the link.
  test('KB-103 typing [a](https://x.io) makes a link (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([P('c1', ''), P('c2', 'two')]));
    await caretIn(page, 'c1');
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.keyboard.type('see [a](https://x.io)');
    }, { steps: 4 });

    expect(savedText(after)).toContain('"href":"https://x.io"');
  });

  test('KB-103 typing [a](x.io) makes a link (table-cell)', async ({ page }) => {
    await mountExact(page, CONTAINERS['table-cell']([P('c1', ''), P('c2', 'two')]));
    await caretIn(page, 'c1');
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.keyboard.type('see [a](x.io)');
    }, { steps: 2 });

    expect(savedText(after)).toContain('"href":"x.io"');
  });

  for (const ctx of ['top', 'toggle', 'table-cell']) {
    test(`KB-105 typing ":smile:" inserts the emoji (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', ''), P('c2', 'two')]));
      await caretIn(page, 'c1');
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.type(':smile');
        // The commit needs the emoji data; the menu's highlight shows it has loaded.
        await expect(page.locator('[data-blok-id="c1"] [contenteditable="true"]').first()).toHaveAttribute('aria-activedescendant', /.+/);
        await page.keyboard.type(':');
      }, { steps: 2 });

      expect(savedText(after)).toContain('\u{1F604}');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout']) {
    test(`KB-106 Enter on the ":" menu inserts the highlighted emoji (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', ''), P('c2', 'two')]));
      await caretIn(page, 'c1');
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.type(':smi');
        await expect(page.locator('[data-blok-id="c1"] [contenteditable="true"]').first()).toHaveAttribute('aria-activedescendant', /.+/);
        await page.keyboard.press('Enter');
      }, { steps: 2 });

      expect(savedText(after)).not.toContain(':smi');
    });
  }

  /** mountExact with a page tool whose search/create are functions (they do not serialize). */
  const mountWithPages = async (page: Page, blocks: Saved[], createFromMention: boolean): Promise<void> => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    await page.evaluate(async ({ list, offerNew }) => {
      const w = window as unknown as {
        blokInstance?: { destroy?: () => Promise<void> | void };
        defaultBlockTools: Record<string, { class: unknown }>;
        Blok: new (c: unknown) => { isReady: Promise<void> };
      };

      if (w.blokInstance) {
        await w.blokInstance.destroy?.();
        w.blokInstance = undefined;
      }
      document.getElementById('blok')?.remove();
      window.localStorage.clear();
      const holder = document.createElement('div');

      holder.id = 'blok';
      document.body.appendChild(holder);
      const pages = [{ pageId: 'alice', title: 'Alice notes' }];
      let created = 0;
      const blok = new w.Blok({
        holder: 'blok',
        tools: {
          ...w.defaultBlockTools,
          page: {
            class: w.defaultBlockTools.page.class,
            config: {
              search: (query: string) => Promise.resolve(pages.filter(p => p.title.toLowerCase().includes(query.toLowerCase()))),
              createFromMention: offerNew,
              create: () => {
                created += 1;

                return { pageId: `created-${created}` };
              },
            },
          },
        },
        data: { blocks: list },
      });

      w.blokInstance = blok as never;
      await blok.isReady;
    }, { list: blocks, offerNew: createFromMention });
    await openFixtureToggles(page, { blocks });
    await pause(page);
  };

  for (const ctx of ['top', 'toggle', 'table-cell']) {
    test(`KB-107 "@Ali" then Enter inserts a page reference (${ctx})`, async ({ page }) => {
      await mountWithPages(page, CONTAINERS[ctx]([P('c1', 'See'), P('c2', 'two')]), false);
      await caretIn(page, 'c1');
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.type(' @Ali');
        await expect(page.getByTestId('page-picker-option')).toHaveCount(1);
        await page.keyboard.press('Enter');
        await expect(page.locator('[data-blok-id="c1"] [data-blok-page-id="alice"]')).toHaveCount(1);
      }, { steps: 2 });

      expect(savedText(after)).toContain('alice');
    });
  }

  test('KB-108 "@New" then New sub-page creates a page and mentions it (top)', async ({ page }) => {
    await mountWithPages(page, CONTAINERS.top([P('c1', 'See'), P('c2', 'two')]), true);
    await caretIn(page, 'c1');
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.keyboard.type(' @New');
      await expect(page.getByTestId('page-picker-new-sub-page')).toBeVisible();
      await page.keyboard.press('Enter');
      await expect(page.locator('[data-blok-id="c1"] [data-blok-page-id="created-1"]')).toHaveCount(1);
    }, { steps: 2 });

    expect(savedText(after)).toMatch(/created-1/);
  });

  test('KB-109 Enter in the page title splits it into a new first block (top)', async ({ page }) => {
    await mountExact(page, [P('b1', 'Body')] as never, { pageTitle: true });
    await page.evaluate(async () => {
      await window.blokInstance?.title.set('TitleTail', { record: false });
      window.blokInstance?.history.clear();
    });
    await pause(page);
    const title = page.getByTestId('page-header-title');

    await title.click();
    await page.keyboard.press('End');
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('ArrowLeft');
    }
    await pause(page, 300);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.keyboard.press('Enter');
    });

    expect(savedText(after)).toContain('Tail');
    expect(after.model).toEqual(expect.objectContaining({ page: expect.objectContaining({ title: 'Title' }) }));
  });

  test('KB-110 a click in the bottom zone under a heading appends a paragraph (top)', async ({ page }) => {
    await mountExact(page, [P('a', 'alpha'), { id: 'h', type: 'header', data: { text: 'Last', level: 2 } }] as never);
    const { before, after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-bottom-zone]').click();
    });

    expect((after.saved as Saved[]).length).toBe((before.saved as Saved[]).length + 1);
  });

  test('KB-111 Delete over a 2x2 cell range clears the four cells (table-cell)', async ({ page }) => {
    await mountExact(page, [P('a', 'alpha'), { id: 'tbl', type: 'table', data: { withHeadings: false, content: [['A1', 'B1'], ['A2', 'B2']] } }, P('out', 'outside')] as never);
    const cell = (r: number, c: number) => page.locator(`[data-blok-table-cell-row="${r}"][data-blok-table-cell-col="${c}"]`);
    const { after } = await expectExactUndoE2E(page, async () => {
      const a = await cell(0, 0).boundingBox();
      const b = await cell(1, 1).boundingBox();

      if (a === null || b === null) {
        throw new Error('cells have no box');
      }
      await page.mouse.move(a.x + a.width * 0.3, a.y + a.height * 0.7);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.6, { steps: 10 });
      await page.mouse.up();
      await expect(page.locator('[data-blok-table-cell-selected]')).not.toHaveCount(0);
      await page.keyboard.press('Delete');
    });

    // Match cell text, not the substring: random block ids can contain "B2".
    expect(savedText(after)).not.toMatch(/"text":"(A1|B1|A2|B2)"/);
  });

  // Browser runs of the jsdom reds.
  for (const shift of [false, true]) {
    test(`${shift ? 'KB-88 Cmd+Shift+D' : 'KB-87 Cmd+D'} on a selected database (top)`, async ({ page }) => {
      await mountExact(page, [
        P('a', 'alpha'),
        { id: 'db', type: 'database', data: DB_DATA, content: ['r1', 'r2'] },
        { id: 'r1', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { 'prop-title': 'Card one' } }, content: ['c1'] },
        P('c1', 'one', 'r1'),
        { id: 'r2', type: 'database-row', parent: 'db', data: { position: 'a1', properties: { 'prop-title': 'Card two' } } },
        P('out', 'outside'),
      ] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectBlocks(page, ['db']);
        await page.keyboard.press(shift ? `${MOD}+Shift+d` : `${MOD}+d`);
      }, { via: 'api' });

      expect(savedText(after)).toContain('Tasks (1)');
    });
  }
  // Isolates the redo layer of the test above from its navigation-focus attribute.
  test('KB-87 redo of Cmd+D on a selected database shows the copy as it was after the duplicate (top)', async ({ page }) => {
    await mountExact(page, [
      P('a', 'alpha'),
      { id: 'db', type: 'database', data: DB_DATA, content: ['r1', 'r2'] },
      { id: 'r1', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { 'prop-title': 'Card one' } }, content: ['c1'] },
      P('c1', 'one', 'r1'),
      { id: 'r2', type: 'database-row', parent: 'db', data: { position: 'a1', properties: { 'prop-title': 'Card two' } } },
      P('out', 'outside'),
    ] as never);
    await selectBlocks(page, ['db']);
    await page.keyboard.press(`${MOD}+d`);
    await pause(page);
    const shown = (): Promise<Array<{ id: string; text: string; hidden: boolean }>> => page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('#blok [data-blok-id]'))
        .filter(el => el.hasAttribute('data-blok-element'))
        .map(el => ({ id: el.getAttribute('data-blok-id') ?? '', text: (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 120), hidden: el.hidden === true })));
    const after = await shown();

    await page.evaluate(() => window.blokInstance?.history.undo());
    await pause(page, 300);
    await page.evaluate(() => window.blokInstance?.history.redo());
    await pause(page, 300);

    expect(await shown()).toEqual(after);
  });
});
