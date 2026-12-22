import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause, snapshotExact } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Undo exactness in Chromium, area CLIP part 4: pointer drag and drop of
 * blocks (CLIP-82..CLIP-102), native text drag and drop (CLIP-103, CLIP-104)
 * and a paste swallowed mid-drag (CLIP-105). Every drag is a real pointer
 * drag from the block's ⋮⋮ handle.
 */

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };
type Point = { x: number; y: number };

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const L = (id: string, text: string, parent?: string, content?: string[]): Saved =>
  ({ id, type: 'list', data: { text, style: 'unordered' }, ...(parent === undefined ? {} : { parent }), ...(content === undefined ? {} : { content }) });

const withParent = (blocks: Saved[], parent: string): Saved[] =>
  blocks.map(x => (x.parent === undefined ? { ...x, parent } : x));
const topIds = (blocks: Saved[]): string[] => blocks.filter(x => x.parent === undefined).map(x => x.id ?? '');

/** A container `box` holding `kids`, as one fixture slice. */
const CONTAINERS: Record<string, (kids: Saved[], open?: boolean) => Saved[]> = {
  toggle: (kids, open = true) => [
    { id: 'box', type: 'toggle', data: { text: 'Box title', isOpen: open }, content: topIds(kids) },
    ...withParent(kids, 'box'),
  ],
  'header-toggle': (kids, open = true) => [
    { id: 'box', type: 'header', data: { text: 'Box title', level: 2, isToggleable: true, isOpen: open }, content: topIds(kids) },
    ...withParent(kids, 'box'),
  ],
  callout: kids => [
    { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: topIds(kids) },
    ...withParent(kids, 'box'),
  ],
  tab: kids => [
    { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
    { id: 'box', type: 'tab', data: { title: 'Alpha tab' }, parent: 'tabs', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'tab2', type: 'tab', data: { title: 'Beta tab' }, parent: 'tabs', content: ['y'] },
    P('y', 'beta body', 'tab2'),
  ],
  column: kids => [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
  ],
};

/** p-before, the container with k1 and k2, then root p-mid, p-mid2, p-after. */
const kidsDoc = (ctx: string, open = true): Saved[] => [
  P('p-before', 'before'),
  ...CONTAINERS[ctx]([P('k1', 'kid one'), P('k2', 'kid two')], open),
  P('p-mid', 'outsider one'),
  P('p-mid2', 'outsider two'),
  P('p-after', 'after'),
];

const ownEditable = (id: string): string =>
  `[data-blok-id="${id}"] [contenteditable="true"]`;

/** Box of the block's own editable, or of its content row when it has none of its own. */
const boxOf = async (page: Page, id: string): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await page.evaluate((blockId) => {
    const holder = document.querySelector<HTMLElement>(`[data-blok-id="${blockId}"]`);
    const own = Array.from(holder?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])
      .find(el => el.closest('[data-blok-id]') === holder && el.getBoundingClientRect().height > 0);
    const el = own ?? holder?.querySelector<HTMLElement>(':scope > [data-blok-element-content]') ?? holder;
    const r = el?.getBoundingClientRect();

    return r === undefined ? null : { x: r.x, y: r.y, width: r.width, height: r.height };
  }, id);

  if (box === null) {
    throw new Error(`no box for ${id}`);
  }

  return box;
};

/** A point at fractions of a block's own box. */
const at = async (page: Page, id: string, xf: number, yf: number): Promise<Point> => {
  const b = await boxOf(page, id);

  return { x: b.x + b.width * xf, y: b.y + b.height * yf };
};

/** A point 20px past the right edge of a block's box (side-drop zone per 21c777af29). */
const rightOf = async (page: Page, id: string): Promise<Point> => {
  const b = await boxOf(page, id);

  return { x: b.x + b.width + 20, y: b.y + b.height * 0.5 };
};

/**
 * A point just inside the top or bottom edge of a block's holder. The holder
 * carries the block's gap as padding, so this is outside the side-drop band
 * (DRAG_CONFIG.sideBandRatio), and its half decides the drop edge.
 */
const edgeOf = async (page: Page, id: string, edge: 'top' | 'bottom', xf = 0.5): Promise<Point> => {
  const b = await boxOf(page, id);
  const r = await page.locator(`[data-blok-id="${id}"]`).boundingBox();

  if (r === null) {
    throw new Error(`no holder for ${id}`);
  }

  return { x: b.x + b.width * xf, y: edge === 'top' ? r.y + 2 : r.y + r.height - 2 };
};

/** Left edge of the editor's root content column. List depth steps count from here. */
const contentLeft = (page: Page): Promise<number> =>
  page.evaluate(() => document.querySelector('[data-blok-element-content]')?.getBoundingClientRect().left ?? 0);
const INDENT_PER_LEVEL = 27;

/** Hovers the block and returns the centre of the handle the toolbar shows. */
const handleOf = async (page: Page, id: string, hover?: Point): Promise<Point> => {
  const p = hover ?? await at(page, id, 0.5, 0.5);

  await page.mouse.move(p.x, p.y);
  const handle = page.locator(HANDLE);

  await expect(handle).toBeVisible();
  // Wait until the toolbar is on this block. A container's handle can sit
  // inside its first child's rect, so geometry alone picks the container.
  await page.waitForFunction(
    (blockId) => (window.blokInstance as unknown as { module: { toolbar: { hoveredBlock: { id: string } | null } } })
      .module.toolbar.hoveredBlock?.id === blockId,
    id,
    { timeout: 2000 }
  );
  const box = await handle.boundingBox();

  if (box === null) {
    throw new Error('no handle box');
  }

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const dragging = (page: Page, on: boolean): Promise<unknown> => page.waitForFunction(
  (want) => (document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true') === want,
  on,
  { timeout: 3000 }
);

interface DragOptions {
  /** Hover point used to bring up the source's handle. */
  hover?: Point;
  /** Points to pass through (with a dwell) before the drop point. */
  via?: Array<{ point: Point; dwellMs?: number }>;
  /** Hold Alt for a duplicate. */
  alt?: boolean;
  /** Runs while the drag is live, just before release. */
  beforeUp?: () => Promise<void>;
}

/** A real pointer drag from `sourceId`'s handle to `to`. */
const drag = async (page: Page, sourceId: string, to: Point, opts: DragOptions = {}): Promise<void> => {
  const from = await handleOf(page, sourceId, opts.hover);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (const { point, dwellMs } of opts.via ?? []) {
    await page.mouse.move(point.x, point.y, { steps: 12 });
    if (dwellMs !== undefined) {
      await pause(page, dwellMs);
    }
  }
  await page.mouse.move(to.x, to.y, { steps: 18 });
  await dragging(page, true);
  if (opts.alt === true) {
    await page.keyboard.down('Alt');
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-duplicating') === 'true',
      undefined,
      { timeout: 2000 }
    );
  }
  await opts.beforeUp?.();
  await page.mouse.up();
  if (opts.alt === true) {
    await page.keyboard.up('Alt');
  }
  await dragging(page, false);
  await page.waitForFunction(() => document.querySelector('[data-blok-testid="drag-preview"]') === null, undefined, { timeout: 2000 });
};

/** Selects blocks through the blockSelection module, as drag-drop.spec does. */
const selectBlocks = async (page: Page, ids: string[]): Promise<void> => {
  await page.evaluate((blockIds) => {
    const bs = (window.blokInstance as unknown as { module: { blockSelection: { selectBlockByIndex: (i: number) => void } } }).module.blockSelection;

    for (const id of blockIds) {
      const index = window.blokInstance?.blocks.getBlockIndex(id);

      if (index === undefined) {
        throw new Error(`no block ${id}`);
      }
      bs.selectBlockByIndex(index);
    }
  }, ids);
};

type SavedBlock = { id?: string; type: string; parent?: string; data: Record<string, unknown> };
const blocksOf = (saved: unknown): SavedBlock[] => saved as SavedBlock[];
/** A block's plain text: saved text is a string or a list of rich text runs. */
const textOf = (b: SavedBlock): string => {
  const value = b.data.text;

  if (Array.isArray(value)) {
    return value.map(run => (typeof (run as { text?: unknown }).text === 'string' ? (run as { text: string }).text : '')).join('');
  }

  return typeof value === 'string' ? value : '';
};
const parentOf = (saved: unknown, id: string): string | null => blocksOf(saved).find(b => b.id === id)?.parent ?? null;
const order = (saved: unknown): string[] => blocksOf(saved).map(b => b.id ?? '');
const typeCount = (saved: unknown, type: string): number => blocksOf(saved).filter(b => b.type === type).length;

test.describe('undo exactness, CLIP part 4: block drag and drop (e2e)', () => {
  test('CLIP-82 multi-block drag to a new place at root (top)', async ({ page }) => {
    await mountExact(page, kidsDoc('toggle'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectBlocks(page, ['p-mid', 'p-mid2']);
      await drag(page, 'p-mid', await at(page, 'p-before', 0.5, 0.1));
    });

    expect(order(after.saved).slice(0, 3)).toEqual(['p-mid', 'p-mid2', 'p-before']);
  });

  for (const ctx of ['toggle', 'header-toggle']) {
    test(`CLIP-83 drag a block onto the bottom half of an open container title (${ctx})`, async ({ page }) => {
      await mountExact(page, kidsDoc(ctx));
      const { after } = await expectExactUndoE2E(page, async () => {
        // Its title, not its box: a toggle's box ends under its last row, where the slot after it wins (Notion).
        await drag(page, 'p-mid', await at(page, 'box', 0.5, 0.75));
      });

      expect(parentOf(after.saved, 'p-mid')).toBe('box');
    });
  }

  test('CLIP-84 drag a block between callout children (callout)', async ({ page }) => {
    await mountExact(page, kidsDoc('callout'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await drag(page, 'p-mid', await at(page, 'k2', 0.5, 0.1));
    });

    expect(parentOf(after.saved, 'p-mid')).toBe('box');
  });

  test('CLIP-85 multi-block drag into a toggle (toggle)', async ({ page }) => {
    await mountExact(page, kidsDoc('toggle'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectBlocks(page, ['p-mid', 'p-mid2']);
      await drag(page, 'p-mid', await at(page, 'k2', 0.5, 0.1));
    });

    expect(parentOf(after.saved, 'p-mid2')).toBe('box');
  });

  for (const ctx of ['toggle', 'callout', 'header-toggle']) {
    test(`CLIP-86 drag a child out onto a root paragraph (${ctx})`, async ({ page }) => {
      await mountExact(page, kidsDoc(ctx));
      // Hovering a callout's first child brings up the callout's own handle.
      const source = ctx === 'callout' ? 'k2' : 'k1';
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, source, await at(page, 'p-after', 0.5, 0.85));
      });

      expect(parentOf(after.saved, source)).toBeNull();
    });
  }

  for (const ctx of ['toggle', 'header-toggle']) {
    test(`CLIP-86 child escapes over its own container title's top edge (${ctx})`, async ({ page }) => {
      await mountExact(page, kidsDoc(ctx));
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, 'k2', await at(page, 'box', 0.5, 0.1));
      });

      expect(parentOf(after.saved, 'k2')).toBeNull();
    });
  }

  test('CLIP-87 drop on the bottom edge of a collapsed toggle becomes its sibling (toggle)', async ({ page }) => {
    await mountExact(page, kidsDoc('toggle', false));
    // p-mid already sits right after the closed toggle, so p-after is the one that moves.
    const { after } = await expectExactUndoE2E(page, async () => {
      await drag(page, 'p-after', await edgeOf(page, 'box', 'bottom'));
    });

    expect(order(after.saved).slice(0, 5)).toEqual(['p-before', 'box', 'k1', 'k2', 'p-after']);
    expect(parentOf(after.saved, 'p-after')).toBeNull();
  });

  for (const ctx of ['toggle', 'header-toggle']) {
    test(`CLIP-88 dropping onto a closed toggle appends inside while staying closed (${ctx})`, async ({ page }) => {
      await mountExact(page, kidsDoc(ctx, false));
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, 'p-before', await at(page, 'box', 0.5, 0.5));
      });

      expect(parentOf(after.saved, 'p-before')).toBe('box');
    });
  }

  test('CLIP-89 drag a list item one level in under the item above (list-nested)', async ({ page }) => {
    await mountExact(page, [
      P('p-before', 'before'),
      L('a', 'Alpha', undefined, ['b']),
      L('b', 'Bravo', 'a'),
      L('c', 'Charlie'),
      L('d', 'Delta'),
      P('p-after', 'after'),
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      const b = await edgeOf(page, 'b', 'bottom');

      // b sits at depth 1; one more step is depth 2.
      await drag(page, 'd', { x: await contentLeft(page) + Math.round(2.3 * INDENT_PER_LEVEL), y: b.y });
    });

    expect(parentOf(after.saved, 'd')).not.toBeNull();
  });

  test('CLIP-89 drag a nested list item out to the root (top)', async ({ page }) => {
    await mountExact(page, [
      P('p-before', 'before'),
      L('a', 'Alpha', undefined, ['b']),
      L('b', 'Bravo', 'a'),
      L('c', 'Charlie'),
      P('p-after', 'after'),
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      const c = await edgeOf(page, 'c', 'bottom');

      await drag(page, 'b', { x: await contentLeft(page) + 4, y: c.y });
    });

    expect(parentOf(after.saved, 'b')).toBeNull();
  });

  test('CLIP-89 drag a list item to a new depth inside a toggle (toggle)', async ({ page }) => {
    await mountExact(page, [
      P('p-before', 'before'),
      { id: 'box', type: 'toggle', data: { text: 'Box title', isOpen: true }, content: ['a', 'c'] },
      L('a', 'Alpha', 'box'),
      L('c', 'Charlie', 'box'),
      P('p-after', 'after'),
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      const aBox = await boxOf(page, 'a');

      await drag(page, 'c', { x: aBox.x + 60, y: aBox.y + aBox.height - 2 }, { hover: await at(page, 'c', 0.5, 0.5) });
    });

    expect(parentOf(after.saved, 'c')).toBe('a');
  });

  test('CLIP-90 drag a paragraph indented under a list item nests it (top)', async ({ page }) => {
    await mountExact(page, [P('p-before', 'before'), L('a', 'Alpha'), P('b', 'Bravo'), P('c', 'Charlie')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      const a = await edgeOf(page, 'a', 'bottom');

      // A paragraph follows the row, so its child line is raised (Notion) and its last 3px are the root line's.
      await drag(page, 'c', { x: await contentLeft(page) + Math.round(1.3 * INDENT_PER_LEVEL), y: a.y - 4 });
    });

    expect(parentOf(after.saved, 'c')).toBe('a');
  });

  test('CLIP-90 drag a paragraph indented under a paragraph stays at root (top)', async ({ page }) => {
    await mountExact(page, [P('a', 'Alpha'), P('b', 'Bravo'), P('c', 'Charlie'), P('d', 'Delta')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      const a = await boxOf(page, 'a');

      await drag(page, 'd', { x: a.x + 27 + 4, y: a.y + a.height * 0.85 });
    });

    expect(order(after.saved)).toEqual(['a', 'd', 'b', 'c']);
  });

  test('CLIP-91 drag a list item with a nested child below a paragraph (list-nested)', async ({ page }) => {
    await mountExact(page, [
      P('p-before', 'before'),
      L('x', 'Ex', undefined, ['xc']),
      L('xc', 'Ex child', 'x'),
      P('b', 'Bravo'),
      P('p-after', 'after'),
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      const b = await edgeOf(page, 'b', 'bottom');

      // At the root depth, so x lands beside b and not under it.
      await drag(page, 'x', { x: await contentLeft(page) + 4, y: b.y });
    });

    expect(order(after.saved)).toEqual(['p-before', 'b', 'x', 'xc', 'p-after']);
  });

  test('CLIP-92 drag a callout with two children below a root paragraph (top)', async ({ page }) => {
    await mountExact(page, kidsDoc('callout'));
    const { after } = await expectExactUndoE2E(page, async () => {
      const k1 = await boxOf(page, 'k1');
      const content = await page.locator('[data-blok-id="box"]').locator('[data-blok-element-content]').first().boundingBox();

      if (content === null) {
        throw new Error('no callout box');
      }
      // Hover the callout's own padding above its first child.
      await drag(page, 'box', await at(page, 'p-after', 0.5, 0.85), { hover: { x: k1.x + k1.width / 2, y: content.y + 3 } });
    });

    expect(order(after.saved).slice(-4)).toEqual(['p-after', 'box', 'k1', 'k2']);
  });

  test('CLIP-92 drag a toggle with two children into another toggle (toggle)', async ({ page }) => {
    await mountExact(page, [
      P('p-before', 'before'),
      { id: 'dest', type: 'toggle', data: { text: 'Dest title', isOpen: true }, content: ['d1'] },
      P('d1', 'dest kid', 'dest'),
      ...CONTAINERS.toggle([P('k1', 'kid one'), P('k2', 'kid two')]),
      P('p-after', 'after'),
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await drag(page, 'box', await at(page, 'd1', 0.5, 0.1));
    });

    expect(parentOf(after.saved, 'box')).toBe('dest');
  });

  test('CLIP-92 drag a tabs block with its tabs below a root paragraph (tab)', async ({ page }) => {
    await mountExact(page, kidsDoc('tab'));
    const { after } = await expectExactUndoE2E(page, async () => {
      const pill = page.locator('[data-blok-drop-into="box"]').first();
      const pb = await pill.boundingBox();

      if (pb === null) {
        throw new Error('no tab pill');
      }
      await drag(page, 'tabs', await at(page, 'p-after', 0.5, 0.85), { hover: { x: pb.x + pb.width / 2, y: pb.y + pb.height / 2 } });
    });

    expect(order(after.saved).indexOf('tabs')).toBeGreaterThan(order(after.saved).indexOf('p-after'));
  });

  const tableDoc = (): Saved[] => {
    const content = [
      [{ blocks: ['c00'], id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
      [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
    ];

    return [
      P('p-before', 'before'),
      { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content }, content: ['c00', 'c01', 'c10', 'c11'] },
      P('c00', 'A1', 'tbl'),
      P('c01', 'B1', 'tbl'),
      P('c10', 'A2', 'tbl'),
      P('c11', 'B2', 'tbl'),
      P('p-mid', 'outsider one'),
      P('p-after', 'after'),
    ];
  };

  // A drop from outside a cell goes beside the table in a column_list, never into the cell (21c777af29).
  test('CLIP-93 drag a root paragraph onto a table cell lands beside the table (table-cell)', async ({ page }) => {
    await mountExact(page, tableDoc());
    const { after } = await expectExactUndoE2E(page, async () => {
      await drag(page, 'p-mid', await edgeOf(page, 'c00', 'top'));
    });

    expect(parentOf(after.saved, 'p-mid')).not.toBe('tbl');
    expect(typeCount(after.saved, 'column_list')).toBe(1);
  });

  // A cell block has no handle of its own: hovering it brings up the table's (toolbar resolveTableCellBlock).

  const twoColumns = (left: string[], right: string[]): Saved[] => [
    P('p-before', 'before'),
    { id: 'row', type: 'column_list', data: {}, content: ['col1', 'col2'] },
    { id: 'col1', type: 'column', data: {}, parent: 'row', content: left },
    ...left.map(id => P(id, `left ${id}`, 'col1')),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: right },
    ...right.map(id => P(id, `right ${id}`, 'col2')),
    P('p-mid', 'outsider one'),
    P('p-after', 'after'),
  ];

  test('CLIP-94 drag a block from column 1 onto a block in column 2 (column)', async ({ page }) => {
    await mountExact(page, twoColumns(['l1', 'l2'], ['r1', 'r2']));
    const { after } = await expectExactUndoE2E(page, async () => {
      await drag(page, 'l2', await at(page, 'r2', 0.5, 0.1));
    });

    expect(parentOf(after.saved, 'l2')).toBe('col2');
  });

  test('CLIP-95 drag the last block out of a column below the column list (column)', async ({ page }) => {
    await mountExact(page, twoColumns(['l1'], ['r1']));
    const { after } = await expectExactUndoE2E(page, async () => {
      await drag(page, 'l1', await at(page, 'p-mid', 0.5, 0.85));
    });

    expect(parentOf(after.saved, 'l1')).toBeNull();
  });

  for (const ctx of ['top', 'toggle', 'callout', 'tab']) {
    test(`CLIP-96 side drop on a block wraps both in a new column list (${ctx})`, async ({ page }) => {
      const doc = ctx === 'top'
        ? [P('p-before', 'before'), P('p2', 'target'), P('p-mid', 'outsider one'), P('p-after', 'after')]
        : [P('p-before', 'before'), ...CONTAINERS[ctx]([P('p2', 'target'), P('p-mid', 'outsider one')]), P('p-after', 'after')];

      await mountExact(page, doc);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, 'p-mid', await rightOf(page, 'p2'));
      });

      expect(typeCount(after.saved, 'column_list')).toBe(1);
    });
  }

  test('CLIP-97 side drop beside a column child adds a column (column)', async ({ page }) => {
    await mountExact(page, twoColumns(['l1', 'l2'], ['r1']));
    const { after } = await expectExactUndoE2E(page, async () => {
      await drag(page, 'p-mid', await rightOf(page, 'r1'));
    });

    expect(typeCount(after.saved, 'column')).toBe(3);
  });

  test('CLIP-98 side drop that empties the source column (column)', async ({ page }) => {
    await mountExact(page, twoColumns(['l1'], ['r1', 'r2']));
    const { after } = await expectExactUndoE2E(page, async () => {
      await drag(page, 'l1', await rightOf(page, 'r1'));
    });

    expect(parentOf(after.saved, 'l1')).not.toBe('col1');
  });

  for (const ctx of ['callout', 'toggle']) {
    test(`CLIP-99 side drop inside a container makes a column list there (${ctx})`, async ({ page }) => {
      await mountExact(page, kidsDoc(ctx));
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, 'k2', await rightOf(page, 'k1'));
      });

      expect(blocksOf(after.saved).find(b => b.type === 'column_list')?.parent).toBe('box');
    });
  }

  test('CLIP-100 drop onto a closed tab pill appends to that tab (tab)', async ({ page }) => {
    await mountExact(page, kidsDoc('tab'));
    const { after } = await expectExactUndoE2E(page, async () => {
      const pill = await page.locator('[data-blok-drop-into="tab2"]').first().boundingBox();

      if (pill === null) {
        throw new Error('no tab pill');
      }
      await drag(page, 'p-mid', { x: pill.x + pill.width / 2, y: pill.y + pill.height / 2 });
    });

    expect(parentOf(after.saved, 'p-mid')).toBe('tab2');
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    test(`CLIP-101 Alt-drag duplicates a block (${ctx})`, async ({ page }) => {
      // The top case drags between root blocks; any container fixture has them.
      await mountExact(page, kidsDoc(ctx === 'top' ? 'toggle' : ctx));
      const target = ctx === 'top' ? 'p-before' : 'k1';
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, 'p-mid', await at(page, target, 0.5, 0.85), { alt: true });
      });

      expect(blocksOf(after.saved).filter(b => textOf(b) === 'outsider one')).toHaveLength(2);
    });
  }

  test('CLIP-101 Alt-drag duplicates two selected blocks (top)', async ({ page }) => {
    await mountExact(page, kidsDoc('toggle'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectBlocks(page, ['p-mid', 'p-mid2']);
      await drag(page, 'p-mid', await at(page, 'p-before', 0.5, 0.1), { alt: true });
    });

    expect(blocksOf(after.saved).filter(b => textOf(b) === 'outsider two')).toHaveLength(2);
  });

  test('CLIP-102 Alt-drag duplicates a database as a numbered copy (top)', async ({ page }) => {
    await mountExact(page, [
      P('p-before', 'before'),
      {
        id: 'db-1',
        type: 'database',
        data: {
          title: 'Tasks',
          schema: [{ id: 'prop-title', name: 'Title', type: 'title', position: 'a0' }],
          views: [{ id: 'view-1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['prop-title'] }],
          activeViewId: 'view-1',
        },
        content: ['row-1'],
      },
      { id: 'row-1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'prop-title': 'Card one' } } },
      P('p-after', 'after'),
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      const title = await page.locator('[data-blok-id="db-1"]').getByText('Tasks', { exact: true }).first().boundingBox();

      if (title === null) {
        throw new Error('no database title');
      }
      await drag(page, 'db-1', await at(page, 'p-after', 0.5, 0.85), { alt: true, hover: { x: title.x + title.width / 2, y: title.y + title.height / 2 } });
    });

    expect(typeCount(after.saved, 'database')).toBe(2);
  });

  test('CLIP-102 Alt-drag into a collapsed toggle hides the copy (toggle)', async ({ page }) => {
    await mountExact(page, kidsDoc('toggle', false));
    const { after } = await expectExactUndoE2E(page, async () => {
      // Fast, so the closed toggle does not spring open.
      await drag(page, 'p-mid', await at(page, 'box', 0.5, 0.85), { alt: true });
    });

    expect(blocksOf(after.saved).filter(b => textOf(b) === 'outsider one')).toHaveLength(2);
  });
});

/** Selects characters [from, to) of block `id`'s own editable text with the mouse-free Selection API. */
const selectText = async (page: Page, id: string, from: number, to: number): Promise<void> => {
  await page.locator(ownEditable(id)).first().click();
  await page.evaluate(({ blockId, a, b }) => {
    const holder = document.querySelector(`[data-blok-id="${blockId}"]`);
    const el = Array.from(holder?.querySelectorAll('[contenteditable="true"]') ?? []).find(e => e.closest('[data-blok-id]') === holder);
    const text = el?.firstChild;

    if (!(text instanceof Text)) {
      throw new Error('no text node');
    }
    const range = document.createRange();

    range.setStart(text, a);
    range.setEnd(text, b);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, { blockId: id, a: from, b: to });
};

/** Box of the selected text in the page. */
const selectionBox = (page: Page): Promise<{ x: number; y: number; width: number; height: number }> => page.evaluate(() => {
  const r = window.getSelection()?.getRangeAt(0).getBoundingClientRect();

  if (r === undefined) {
    throw new Error('no selection');
  }

  return { x: r.x, y: r.y, width: r.width, height: r.height };
});

/** A native text drag: press on the selection, move, release at `to`. */
const nativeDrag = async (page: Page, from: Point, to: Point, holdMs = 0): Promise<void> => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  // Chromium starts a drag of selected text only after the press is held; a quick move selects text instead.
  if (holdMs > 0) {
    await pause(page, holdMs);
  }
  await page.mouse.move(from.x + 5, from.y + 5, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
};

test.describe('undo exactness, CLIP part 4: native text drag and drop (e2e)', () => {
  const textDocs: Record<string, Saved[]> = {
    top: [P('a', 'alpha bravo'), P('b', 'charlie'), P('p-after', 'after')],
    toggle: [{ id: 'box', type: 'toggle', data: { text: 'Box title', isOpen: true }, content: ['a', 'b'] }, P('a', 'alpha bravo', 'box'), P('b', 'charlie', 'box'), P('p-after', 'after')],
    'table-cell': [
      { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['a'], id: 'k0', rowId: 'r0' }, { blocks: ['b'], id: 'k1', rowId: 'r0' }]] }, content: ['a', 'b'] },
      P('a', 'alpha bravo', 'tbl'),
      P('b', 'charlie', 'tbl'),
      P('p-after', 'after'),
    ],
  };

  for (const ctx of ['top', 'toggle', 'table-cell']) {
    test(`CLIP-103 native drag of selected text into another block (${ctx})`, async ({ page }) => {
      await mountExact(page, textDocs[ctx]);
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'a', 6, 11);
        const sel = await selectionBox(page);

        // The table's full screen button covers the right end of its last cell.
        await nativeDrag(page, { x: sel.x + sel.width / 2, y: sel.y + sel.height / 2 }, await at(page, 'b', ctx === 'table-cell' ? 0.6 : 0.95, 0.5), 450);
      });

      expect(JSON.stringify(after.saved)).toContain('charlie');
      expect(JSON.stringify(after.saved)).toMatch(/charlie ?bravo/);
    });

    test(`CLIP-103 native drag of selected text later in the same block (${ctx})`, async ({ page }) => {
      await mountExact(page, textDocs[ctx]);
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'a', 0, 5);
        const sel = await selectionBox(page);

        await nativeDrag(page, { x: sel.x + sel.width / 2, y: sel.y + sel.height / 2 }, await at(page, 'a', 0.95, 0.5), 450);
      });

      expect(JSON.stringify(after.saved)).toMatch(/bravo ?alpha/);
    });
  }

  test('CLIP-103 a quick drag from selected text in a cell selects cells and moves no text (table-cell)', async ({ page }) => {
    // On Linux, Chrome starts a native text drag on the first move, so the cell drag never begins.
    test.skip(process.platform === 'linux', 'Linux Chrome starts a native text drag on the first move (CI: 1 of 2 cells selected)');
    await mountExact(page, textDocs['table-cell']);
    const before = JSON.stringify((await page.evaluate(() => window.blokInstance?.save()))?.blocks);

    await selectText(page, 'a', 6, 11);
    const sel = await selectionBox(page);

    await nativeDrag(page, { x: sel.x + sel.width / 2, y: sel.y + sel.height / 2 }, await at(page, 'b', 0.95, 0.5));
    await pause(page);

    await expect(page.locator('[data-blok-id="tbl"] [data-blok-table-cell-selected]')).toHaveCount(2);
    expect(JSON.stringify((await page.evaluate(() => window.blokInstance?.save()))?.blocks)).toBe(before);
  });

  test('CLIP-104 text dragged in from outside the editor inserts nothing and leaves no undo step, as Notion (top)', async ({ page }) => {
    await mountExact(page, [P('a', 'alpha'), P('b', 'charlie')]);
    await page.evaluate(() => {
      const src = document.createElement('div');

      src.setAttribute('data-blok-testid', 'outside-src');
      src.draggable = true;
      src.textContent = 'OUTSIDE';
      src.style.cssText = 'position:fixed;left:8px;bottom:8px;padding:8px;background:#eee;z-index:9999';
      src.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('text/plain', 'dropped');
        e.dataTransfer?.setData('text/html', '<b>dropped</b>');
      });
      document.body.appendChild(src);
    });
    const before = await snapshotExact(page);
    const src = await page.getByTestId('outside-src').boundingBox();

    if (src === null) {
      throw new Error('no outside source');
    }
    await page.evaluate(() => {
      document.addEventListener('drop', () => document.body.setAttribute('data-drop-seen', ''), { capture: true, once: true });
    });
    await nativeDrag(page, { x: src.x + src.width / 2, y: src.y + src.height / 2 }, await at(page, 'b', 0.95, 0.5));
    await pause(page);

    // The drop itself must reach the editor, or the test proves nothing.
    expect(await page.evaluate(() => document.body.hasAttribute('data-drop-seen'))).toBe(true);
    expect(await snapshotExact(page)).toEqual(before);
    expect(await page.evaluate(() => window.blokInstance?.history.canUndo())).toBe(false);
  });

  test('CLIP-105 paste during a block drag is swallowed; one undo reverts the drop (top)', async ({ page }) => {
    await mountExact(page, [P('p-before', 'before'), P('p-mid', 'outsider one'), P('p-mid2', 'outsider two'), P('p-after', 'after')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await drag(page, 'p-mid', await at(page, 'p-after', 0.5, 0.85), {
        beforeUp: async () => {
          await page.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
          await page.evaluate(() => {
            const dt = new DataTransfer();

            dt.setData('text/plain', 'PASTED');
            const target = document.querySelector('[data-blok-id="p-mid2"] [contenteditable="true"]') ?? document.body;

            target.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
          });
        },
      });
    });

    expect(JSON.stringify(after.saved)).not.toContain('PASTED');
    expect(order(after.saved)).toEqual(['p-before', 'p-mid2', 'p-after', 'p-mid']);
  });
});
