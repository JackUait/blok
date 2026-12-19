import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { dragBetweenCharacters } from '../helpers/text-drag';
import { expectExactUndoE2E, mountExact, pause, snapshotExact } from '../helpers/undo-exactness';

/**
 * Undo exactness in Chromium, area KB part 3: cross-block text selections,
 * cuts, type-over and the database delete prompt (KB-69..KB-81), and the
 * browser runs of the jsdom reds in test/unit/undo-audit/exact-kb-3.test.ts.
 */

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const L = (id: string, text: string, extra: Record<string, unknown> = {}, parent?: string): Saved =>
  ({ id, type: 'list', data: { text, style: 'unordered', ...extra }, ...(parent === undefined ? {} : { parent }) });
const H = (id: string, text: string): Saved => ({ id, type: 'header', data: { text, level: 2 } });
const withKids = (block: Saved, kids: string[]): Saved => ({ ...block, content: kids });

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

const editable = (page: Page, id: string): ReturnType<Page['locator']> =>
  page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

/** Clicks block `id`'s own editable and puts a collapsed caret `offset` characters in, or at the end. */
const caretIn = async (page: Page, id: string, offset?: number): Promise<void> => {
  await editable(page, id).click();
  await page.evaluate(({ blockId, at }) => {
    const h = document.querySelector(`[data-blok-id="${blockId}"]`);
    const el = Array.from(h?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])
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

/** Cross-block text selection by mouse drag, from `fromId`@fromOffset to `toId`@toOffset. */
const dragText = (page: Page, fromId: string, fromOffset: number, toId: string, toOffset: number): Promise<void> =>
  dragBetweenCharacters(page, { editable: editable(page, fromId), offset: fromOffset }, { editable: editable(page, toId), offset: toOffset });

/** Block-selects `ids` through the selection module, with no text range and no focus left in a block. */
const selectBlocks = async (page: Page, ids: string[]): Promise<void> => {
  await page.evaluate((list) => {
    const mod = (window.blokInstance as unknown as {
      module: {
        blockManager: { getBlockById: (id: string) => unknown };
        blockSelection: { selectBlock: (b: unknown) => void };
      };
    }).module;

    (document.activeElement as HTMLElement | null)?.blur();
    window.getSelection()?.removeAllRanges();
    for (const id of list) {
      mod.blockSelection.selectBlock(mod.blockManager.getBlockById(id));
    }
  }, ids);
  await pause(page, 100);
};

/**
 * A cut, as a ClipboardEvent on the focused element. Headless Chromium does not
 * turn Cmd/Ctrl+X into a cut event; Blok's cut handler is the ClipboardEvent listener.
 */
const cut = (page: Page): Promise<void> => page.evaluate(() => {
  const transfer = new DataTransfer();

  (document.activeElement ?? document.body).dispatchEvent(
    new ClipboardEvent('cut', { bubbles: true, cancelable: true, clipboardData: transfer })
  );
});

/** Rectangle (rubber band) selection from the left margin, over blocks `fromId`..`toId`. */
const rectSelect = async (page: Page, fromId: string, toId: string): Promise<void> => {
  const from = await page.locator(`[data-blok-id="${fromId}"]`).boundingBox();
  const to = await page.locator(`[data-blok-id="${toId}"]`).boundingBox();

  if (!from || !to) {
    throw new Error('block has no box');
  }
  await page.mouse.move(10, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(10, to.y + to.height / 2, { steps: 10 });
  await page.mouse.up();
  await pause(page, 100);
};

const savedText = (after: { saved: unknown }): string => JSON.stringify(after.saved);
const savedIds = (after: { saved: unknown }): string[] => (after.saved as Saved[]).map(x => x.id ?? '');

const THREE = (parent?: string): Saved[] => [P('a', 'Alpha one', parent), P('b', 'Bravo two', parent), P('c', 'Charlie three', parent)];

const DB: Saved[] = [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v1',
    },
    content: ['r1'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { position: 'a0', title: 'Alpha', properties: { 'p-title': 'Alpha' } } },
  P('out', 'outside'),
];

test.describe('undo exactness, KB part 3 (Chromium)', () => {
  for (const ctx of ['top', 'toggle']) {
    test(`KB-69 Tab over a cross-block text selection nests the touched blocks (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx](THREE()));
      const { after } = await expectExactUndoE2E(page, async () => {
        await dragText(page, 'b', 2, 'c', 4);
        await page.keyboard.press('Tab');
      });

      expect((after.saved as Saved[]).find(x => x.id === 'b')?.parent).toBe('a');
    });
  }

  test('KB-69 Shift+Tab over a cross-block text selection of list items outdents them (top)', async ({ page }) => {
    await mountExact(page, [withKids(L('a', 'Alpha one'), ['b', 'c']), L('b', 'Bravo two', {}, 'a'), L('c', 'Charlie three', {}, 'a'), P('out', 'outside')] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await dragText(page, 'b', 2, 'c', 4);
      await page.keyboard.press('Shift+Tab');
    });

    expect((after.saved as Saved[]).find(x => x.id === 'b')?.parent).toBeUndefined();
  });

  test('KB-73 Backspace on a selected database, then Move to Trash (top)', async ({ page }) => {
    await mountExact(page, DB);
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectBlocks(page, ['db']);
      await page.keyboard.press('Backspace');
      await page.getByRole('alertdialog').getByRole('button', { name: 'Move to Trash' }).click();
    });

    expect(savedIds(after)).not.toContain('db');
  });

  // RULES K2 (8bd6ace2c7): a letter over a block selection does nothing and adds no undo step.
  for (const ctx of ['top', 'toggle', 'callout']) {
    test(`KB-74 typing a key over a block selection does nothing (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx](THREE()));
      const before = await page.evaluate(async () => await window.blokInstance?.save());

      await caretIn(page, 'b');
      await page.keyboard.press('Shift+ArrowDown');
      await page.keyboard.press('Shift+ArrowDown');
      await pause(page, 100);
      await page.keyboard.type('x');
      await pause(page, 100);

      const after = await page.evaluate(async () => await window.blokInstance?.save());

      expect(after?.blocks).toEqual(before?.blocks);
    });
  }

  test('KB-74 typing a key over a rectangle block selection does nothing (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top(THREE()));
    const before = await page.evaluate(async () => await window.blokInstance?.save());

    await rectSelect(page, 'b', 'c');
    await page.keyboard.type('x');
    await pause(page, 100);

    const after = await page.evaluate(async () => await window.blokInstance?.save());

    expect(after?.blocks).toEqual(before?.blocks);
  });

  for (const ctx of ['top', 'toggle', 'column']) {
    test(`KB-75 cut with blocks selected removes them (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx](THREE()));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectBlocks(page, ['b', 'c']);
        await cut(page);
      });

      expect(savedIds(after)).not.toContain('b');
    });
  }

  for (const ctx of ['top', 'toggle', 'table-cell']) {
    test(`KB-76 cut a word inside one block (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('a', 'hello world'), P('z', 'other')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'a');
        // A set range, not Shift+Arrow: in a table cell Shift+Arrow can grow into a cell selection.
        await page.evaluate(() => {
          const text = document.querySelector('[data-blok-id="a"] [contenteditable="true"]')?.firstChild;

          if (text === null || text === undefined) {
            throw new Error('no text in a');
          }
          window.getSelection()?.setBaseAndExtent(text, 6, text, 11);
        });
        await pause(page, 100);
        await cut(page);
      });

      expect(savedText(after)).toContain('hello ');
      expect(savedText(after)).not.toContain('world');
    });
  }

  for (const key of ['Backspace', 'Delete']) {
    for (const ctx of ['top', 'toggle', 'callout']) {
      test(`KB-77 ${key} over a cross-block text selection joins the ends (${ctx})`, async ({ page }) => {
        await mountExact(page, CONTAINERS[ctx](THREE()));
        const { after } = await expectExactUndoE2E(page, async () => {
          await dragText(page, 'a', 3, 'c', 4);
          await page.keyboard.press(key);
        });

        expect(savedText(after)).toContain('Alplie three');
      });
    }
  }

  test('KB-78 Enter over a cross-block text selection deletes then splits (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top(THREE()));
    const { after } = await expectExactUndoE2E(page, async () => {
      await dragText(page, 'a', 3, 'c', 4);
      await page.keyboard.press('Enter');
    });

    expect(savedText(after)).toContain('lie three');
    expect(savedIds(after)).not.toContain('b');
  });

  for (const ctx of ['top', 'toggle']) {
    test(`KB-79 typing a character over a cross-block text selection (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx](THREE()));
      const { after } = await expectExactUndoE2E(page, async () => {
        await dragText(page, 'a', 3, 'c', 4);
        await page.keyboard.type('X');
      });

      expect(savedText(after)).toContain('AlpXlie three');
    });
  }

  test('KB-80 Backspace over a selection ending in a heading (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([P('a', 'Alpha one'), H('h', 'Heading two')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await dragText(page, 'a', 3, 'h', 4);
      await page.keyboard.press('Backspace');
    });

    expect(savedText(after)).toContain('Alping two');
  });

  test('KB-80 Backspace over a selection starting in a list item (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([L('l', 'List item'), P('a', 'Alpha one')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await dragText(page, 'l', 3, 'a', 4);
      await page.keyboard.press('Backspace');
    });

    expect(savedText(after)).toContain('Lisa one');
  });

  test('KB-81 cut over a cross-block text selection (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top(THREE()));
    const { after } = await expectExactUndoE2E(page, async () => {
      await dragText(page, 'a', 3, 'c', 4);
      await cut(page);
    });

    expect(savedText(after)).toContain('Alplie three');
  });

  // Browser runs of the jsdom reds.

  test('KB-63 Shift+Tab on a flat-depth list item outdents it (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([L('a', 'A'), L('b', 'B', { depth: 1 }), L('c', 'C', { depth: 2 })]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'b', 0);
      await page.keyboard.press('Shift+Tab');
    });

    expect((after.saved as Saved[]).find(x => x.id === 'b')?.data.depth ?? 0).toBe(0);
  });

  test('KB-63 Tab on a flat-depth list item indents it (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([L('a', 'A'), L('b', 'B', { depth: 1 }), L('c', 'C', { depth: 1 })]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c', 0);
      await page.keyboard.press('Tab');
    });

    expect((after.saved as Saved[]).find(x => x.id === 'c')?.data.depth).toBe(2);
  });

  test('KB-67 Shift+Tab with a deep structural and a flat list item selected (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([
      withKids(L('a', 'A'), ['a2']),
      withKids(L('a2', 'A2', {}, 'a'), ['b']),
      L('b', 'B', {}, 'a2'),
      L('c', 'C', { depth: 1 }),
    ]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectBlocks(page, ['b', 'c']);
      await page.keyboard.press('Shift+Tab');
    });

    expect((after.saved as Saved[]).find(x => x.id === 'b')?.parent).toBe('a');
  });

  test('KB-67 Shift+Tab outdents two structural list children, one storing depth 1 (list-nested)', async ({ page }) => {
    await mountExact(page, CONTAINERS['list-nested']([withKids(L('a', 'A'), ['b']), L('b', 'B', {}, 'a'), L('c', 'C', { depth: 1 })]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectBlocks(page, ['b', 'c']);
      await page.keyboard.press('Shift+Tab');
    });

    expect((after.saved as Saved[]).find(x => x.id === 'b')?.parent).toBe('box');
  });

  test('KB-68 Tab with a list item and a paragraph selected (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([P('a', 'A'), L('b', 'B'), P('c', 'C')]));
    const { before, after } = await expectExactUndoE2E(page, async () => {
      await selectBlocks(page, ['b', 'c']);
      await page.keyboard.press('Tab');
    });

    expect(after.saved).not.toEqual(before.saved);
  });

  test('KB-68 Shift+Tab with a flat list item and a nested paragraph selected (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([withKids(P('a', 'A'), ['c']), P('c', 'C', 'a'), L('b', 'B', { depth: 1 })]));
    const { before, after } = await expectExactUndoE2E(page, async () => {
      await selectBlocks(page, ['c', 'b']);
      await page.keyboard.press('Shift+Tab');
    });

    expect(after.saved).not.toEqual(before.saved);
  });

  // A cell refuses a heading (table-restrictions.ts): the shortcut changes nothing.
  test('KB-82 Cmd+Opt+2 in a table-cell paragraph changes nothing and adds no step (table-cell)', async ({ page }) => {
    const combo = process.platform === 'darwin' ? 'Meta+Alt+Digit2' : 'Control+Shift+Digit2';

    await mountExact(page, CONTAINERS['table-cell']([P('a', 'text'), P('b', 'B')]));
    await caretIn(page, 'a', 2);
    const before = await snapshotExact(page);

    await page.keyboard.press(combo);
    await pause(page);

    expect(await snapshotExact(page)).toEqual(before);
    expect(await page.evaluate(() => window.blokInstance?.history.canUndo())).toBe(false);
  });
});
