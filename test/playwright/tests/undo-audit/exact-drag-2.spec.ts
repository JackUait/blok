import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Undo exactness in Chromium, drag part 2: an Alt-drag that springs a toggle
 * open or switches a tab on its way, and a list item dropped as the first
 * child of a container. Helpers are the ones from exact-clip-4.spec.ts.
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

test.describe('undo exactness, drag part 2 (e2e)', () => {
  for (const ctx of ['toggle', 'header-toggle']) {
    test(`DRAG2-1 Alt-drag onto a closed toggle copies into it, and it stays closed (${ctx})`, async ({ page }) => {
      await mountExact(page, kidsDoc(ctx, false));
      const { after } = await expectExactUndoE2E(page, async () => {
        const box = await page.locator('[data-blok-id="box"]').first().boundingBox();

        if (box === null) {
          throw new Error('no box for the toggle');
        }

        // Notion: the middle of a closed toggle is an onto drop; it never springs open.
        await drag(page, 'p-before', { x: box.x + box.width / 2, y: box.y + box.height / 2 }, { alt: true });
      });

      expect(blocksOf(after.saved).filter(b => textOf(b) === 'before')).toHaveLength(2);
      expect(blocksOf(after.saved).filter(b => textOf(b) === 'before' && b.parent === 'box')).toHaveLength(1);
    });
  }

  for (const ctx of ['toggle', 'header-toggle']) {
    test(`DRAG2-1b a plain drag onto a closed toggle moves into it, and it stays closed (${ctx})`, async ({ page }) => {
      await mountExact(page, kidsDoc(ctx, false));
      const { after } = await expectExactUndoE2E(page, async () => {
        const box = await page.locator('[data-blok-id="box"]').first().boundingBox();

        if (box === null) {
          throw new Error('no box for the toggle');
        }

        await drag(page, 'p-before', { x: box.x + box.width / 2, y: box.y + box.height / 2 });
      });

      expect(parentOf(after.saved, 'p-before')).toBe('box');
    });
  }

  test('DRAG2-1 Alt-drag onto a closed tab pill copies into that tab (tab)', async ({ page }) => {
    await mountExact(page, kidsDoc('tab'));
    const { after } = await expectExactUndoE2E(page, async () => {
      const pill = await page.locator('[data-blok-drop-into="tab2"]').first().boundingBox();

      if (pill === null) {
        throw new Error('no tab pill');
      }
      await drag(page, 'p-mid', { x: pill.x + pill.width / 2, y: pill.y + pill.height / 2 }, { alt: true });
    });

    expect(blocksOf(after.saved).filter(b => textOf(b) === 'outsider one' && b.parent === 'tab2')).toHaveLength(1);
  });

  for (const ctx of ['toggle', 'callout']) {
    test(`DRAG2-2 a root list item dropped as the first child of a container (${ctx})`, async ({ page }) => {
      await mountExact(page, [
        P('p-before', 'before'),
        ...CONTAINERS[ctx]([P('k1', 'kid one'), P('k2', 'kid two')]),
        L('l1', 'Lima'),
        P('p-after', 'after'),
      ]);
      const { after } = await expectExactUndoE2E(page, async () => {
        // The top of a callout's title line is the slot before the callout (Notion), so aim at its bottom.
        await drag(page, 'l1', await edgeOf(page, 'k1', ctx === 'callout' ? 'bottom' : 'top'));
      });

      expect(parentOf(after.saved, 'l1')).toBe('box');
      // A callout's first child is its title line, as Notion's own text is: the
      // first slot inside the card is after it.
      const anchor = ctx === 'callout' ? 'k1' : 'box';

      expect(order(after.saved).indexOf('l1')).toBe(order(after.saved).indexOf(anchor) + 1);
    });
  }

  test('DRAG2-2 a root list item dropped one step in under a paragraph (top)', async ({ page }) => {
    await mountExact(page, [P('p-before', 'before'), P('p-mid', 'middle'), L('l1', 'Lima'), P('p-after', 'after')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      const below = await edgeOf(page, 'p-before', 'bottom');

      await drag(page, 'l1', { x: await contentLeft(page) + Math.round(1.3 * INDENT_PER_LEVEL), y: below.y });
    });

    expect(order(after.saved).slice(0, 2)).toEqual(['p-before', 'l1']);
  });
});

