import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';

/**
 * Pointer drags inside containers: tabs, table cells, nested columns, open
 * toggles, selections. The dropped block lands in the visible container the
 * user aimed at, never in a hidden tab or a collapsed toggle, and one undo
 * restores the document. jsdom has no layout, so these need a browser.
 */

const HOLDER_ID = 'blok';
const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const UNDO = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
const REDO = process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SavedBlock {
  id: string;
  type: string;
  parent: string | null;
  content: string[];
}

type Fixture = OutputData['blocks'];
type Point = { x: number; y: number };

/** Ids get a per-test prefix: toggle open state outlives a test on the shared page. */
const prefixed = (prefix: string, blocks: Fixture): Fixture => {
  const p = (id: string): string => `${prefix}${id}`;

  return blocks.map(block => ({
    ...block,
    id: p(String(block.id)),
    ...(block.parent === undefined ? {} : { parent: p(block.parent) }),
    ...(block.content === undefined ? {} : { content: block.content.map(p) }),
  }));
};

const P = (id: string, parent?: string, content?: string[]): Fixture[number] => ({
  id,
  type: 'paragraph',
  data: { text: `Paragraph ${id}` },
  ...(parent === undefined ? {} : { parent }),
  ...(content === undefined ? {} : { content }),
});

const collapsedToggle = (id: string, parent?: string): Fixture => [
  { id, type: 'toggle', data: { text: `Toggle ${id}` }, content: [`${id}k`], ...(parent === undefined ? {} : { parent }) },
  P(`${id}k`, id),
];

const TABS = (before: Fixture = [P('x')]): Fixture => [
  ...before,
  { id: 'tabs', type: 'tabs', data: {}, content: ['ta', 'tb'] },
  { id: 'ta', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ['a1'] },
  P('a1', 'ta'),
  { id: 'tb', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['b1', 'b2'] },
  P('b1', 'tb'),
  P('b2', 'tb'),
  P('z'),
];

const createBlok = async (page: Page, blocks: Fixture): Promise<void> => {
  await page.evaluate(async ({ holder, blokBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: blokBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blokBlocks: blocks });
  await openFixtureToggles(page, { blocks });
};

const save = async (page: Page, prefix: string): Promise<SavedBlock[]> =>
  await page.evaluate(async (pre) => {
    const output = await window.blokInstance?.save();
    const strip = (id: string): string => id.startsWith(pre) ? id.slice(pre.length) : id;

    return (output?.blocks ?? []).map(block => ({
      id: strip(block.id ?? ''),
      type: block.type,
      parent: block.parent === undefined ? null : strip(block.parent),
      content: (block.content ?? []).map(strip),
    }));
  }, prefix);

const byId = (saved: SavedBlock[], id: string): SavedBlock | undefined => saved.find(block => block.id === id);

const boxOf = async (page: Page, selector: string): Promise<Box> => {
  const box = await page.locator(selector).first().boundingBox();

  if (box === null) {
    throw new Error(`missing bounding box for ${selector}`);
  }

  return box;
};

const titleOf = (id: string): string => `[data-blok-id="${id}"] [contenteditable="true"]`;

const openState = (page: Page, id: string): Promise<string | null> =>
  page.locator(`[data-blok-id="${id}"] [data-blok-toggle-open]`).first().getAttribute('data-blok-toggle-open');

const tabPill = (page: Page, name: string): ReturnType<Page['getByRole']> =>
  page.getByRole('tab', { name, exact: true });

/** Grabs the handle the toolbar shows while the pointer rests at `hover`. */
const grabHandle = async (page: Page, hover: Point): Promise<Point> => {
  await page.mouse.move(hover.x, hover.y);
  await expect(page.locator(HANDLE)).toBeVisible();
  const handle = await boxOf(page, HANDLE);

  return { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
};

/**
 * Real pointer drag from the handle shown at `hover` to the point `target` gives.
 * @param page - test page
 * @param hover - where the pointer rests to show the wanted handle
 * @param target - resolves the drop point
 * @param options - alt: hold Alt to duplicate
 */
const dragFrom = async (
  page: Page,
  hover: Point,
  target: () => Promise<Point>,
  options: { alt?: boolean } = {}
): Promise<{ indicatorId: string | null; edge: string | null }> => {
  const start = await grabHandle(page, hover);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 10, { steps: 3 });
  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true'
  );
  if (options.alt === true) {
    await page.keyboard.down('Alt');
  }

  const point = await target();

  await page.mouse.move(point.x, point.y, { steps: 15 });

  const indicator = await page.evaluate(() => {
    const element = document.querySelector('[data-drop-indicator]');

    return {
      indicatorId: element?.getAttribute('data-blok-id') ?? null,
      edge: element?.getAttribute('data-drop-indicator') ?? null,
    };
  });

  await page.mouse.up();
  if (options.alt === true) {
    await page.keyboard.up('Alt');
  }
  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true'
  );
  await page.waitForFunction(() => document.querySelector('[data-blok-testid="drag-preview"]') === null);

  return indicator;
};

/** Where to rest to show a line's own handle: on its text. */
const onTitle = async (page: Page, id: string): Promise<Point> => {
  const title = await boxOf(page, titleOf(id));

  return { x: title.x + 10, y: title.y + title.height / 2 };
};

/** Where to rest to show a container's own handle: its holder's top edge, clear of its children. */
const onContainerTop = async (page: Page, id: string): Promise<Point> => {
  const box = await boxOf(page, `[data-blok-id="${id}"]`);

  return { x: box.x + box.width / 2, y: box.y + 2 };
};

const dragBlockTo = async (
  page: Page,
  id: string,
  target: () => Promise<Point>,
  options: { alt?: boolean } = {}
): Promise<{ indicatorId: string | null; edge: string | null }> => dragFrom(page, await onTitle(page, id), target, options);

/** A point low on the block's own title row: its bottom drop edge. */
const lowOnTitle = (page: Page, id: string) => async (): Promise<Point> => {
  const content = await boxOf(page, `[data-blok-id="${id}"] [data-blok-element-content]`);

  return { x: content.x + content.width / 2, y: content.y + content.height - 2 };
};

/** A point high on the block's own title row: its top drop edge. */
const highOnTitle = (page: Page, id: string) => async (): Promise<Point> => {
  const row = await boxOf(page, titleOf(id));
  const content = await boxOf(page, `[data-blok-id="${id}"] [data-blok-element-content]`);

  return { x: content.x + content.width / 2, y: row.y + row.height * 0.2 };
};

const centreOf = (locator: ReturnType<Page['locator']>) => async (): Promise<Point> => {
  const box = await locator.boundingBox();

  if (box === null) {
    throw new Error('missing bounding box');
  }

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const canUndo = (page: Page): Promise<boolean> =>
  page.evaluate(() => (window.blokInstance as unknown as { history: { canUndo: () => boolean } }).history.canUndo());

/** Setup (a tab click, opening toggles) must leave nothing to undo. */
const savedFresh = async (page: Page, prefix: string): Promise<SavedBlock[]> => {
  expect(await canUndo(page), 'setup left an undo step').toBe(false);

  return await save(page, prefix);
};

/**
 * One undo lands on `before` with nothing left to undo; one redo lands on `after`.
 * `check` runs after each, for state save() does not hold (open toggles).
 */
const undoRedo = async (
  page: Page,
  prefix: string,
  before: SavedBlock[],
  after: SavedBlock[],
  check: (when: string) => Promise<void> = async () => undefined
): Promise<void> => {
  await page.keyboard.press(UNDO);
  await expect.poll(async () => await save(page, prefix)).toEqual(before);
  expect(await canUndo(page), 'the change took more than one undo step').toBe(false);
  await check('undo');
  await page.keyboard.press(REDO);
  await expect.poll(async () => await save(page, prefix)).toEqual(after);
  await check('redo');
};

/** A collapsed toggle stays collapsed, its child hidden. */
const staysCollapsed = (page: Page, id: string) => async (when: string): Promise<void> => {
  expect(await openState(page, id), `${when} opened the collapsed toggle`).toBe('false');
  await expect(page.locator(`[data-blok-id="${id}k"]`)).toBeHidden();
};

const holder = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-blok-id="${id}"]`);

test.describe('sweep G5: drags inside containers', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('G5-14: a line dropped on a hidden tab\'s label goes into that tab and stays visible; one undo restores it with the same tab open', async ({ page }) => {
    const pre = 'g514-';

    await createBlok(page, prefixed(pre, TABS()));
    await tabPill(page, 'Beta').click();
    await expect(holder(page, `${pre}b1`)).toBeVisible();
    await expect(holder(page, `${pre}a1`)).toBeHidden();
    const before = await savedFresh(page, pre);

    await dragBlockTo(page, `${pre}x`, centreOf(tabPill(page, 'Alpha')));
    const saved = await save(page, pre);

    expect(byId(saved, 'x')?.parent, 'the line went into the tab it was dropped on').toBe('ta');
    await expect(holder(page, `${pre}x`)).toBeVisible();
    await expect(tabPill(page, 'Alpha')).toHaveAttribute('aria-selected', 'true');

    await undoRedo(page, pre, before, saved);
    await expect(holder(page, `${pre}x`)).toBeVisible();
  });

  test('G5-14b: a line dropped on the top edge of the open tab\'s first line lands in that tab, visible', async ({ page }) => {
    const pre = 'g514b-';

    await createBlok(page, prefixed(pre, TABS()));
    await tabPill(page, 'Beta').click();
    await expect(holder(page, `${pre}b1`)).toBeVisible();
    const before = await savedFresh(page, pre);

    await dragBlockTo(page, `${pre}x`, highOnTitle(page, `${pre}b1`));
    const saved = await save(page, pre);

    expect(byId(saved, 'tb')?.content).toEqual(['x', 'b1', 'b2']);
    expect(byId(saved, 'ta')?.content).toEqual(['a1']);
    await expect(holder(page, `${pre}x`)).toBeVisible();
    await expect(tabPill(page, 'Beta')).toHaveAttribute('aria-selected', 'true');

    await undoRedo(page, pre, before, saved);
    await expect(tabPill(page, 'Beta')).toHaveAttribute('aria-selected', 'true');
    await expect(holder(page, `${pre}b1`)).toBeVisible();
  });

  test('G5-15: a line dropped between two lines of the open tab lands between them, visible', async ({ page }) => {
    const pre = 'g515-';

    await createBlok(page, prefixed(pre, TABS()));
    await tabPill(page, 'Beta').click();
    await expect(holder(page, `${pre}b1`)).toBeVisible();
    const before = await savedFresh(page, pre);

    await dragBlockTo(page, `${pre}x`, lowOnTitle(page, `${pre}b1`));
    const saved = await save(page, pre);

    expect(byId(saved, 'tb')?.content).toEqual(['b1', 'x', 'b2']);
    expect(byId(saved, 'ta')?.content).toEqual(['a1']);
    await expect(holder(page, `${pre}x`)).toBeVisible();
    await expect(tabPill(page, 'Beta')).toHaveAttribute('aria-selected', 'true');

    await undoRedo(page, pre, before, saved);
    await expect(tabPill(page, 'Beta')).toHaveAttribute('aria-selected', 'true');
  });

  test('G5-16: the handle over a table cell line drags the whole table, so no cell line leaves alone and nothing is lost', async ({ page }) => {
    const pre = 'g516-';

    await createBlok(page, prefixed(pre, [
      P('pre'),
      {
        id: 'tbl',
        type: 'table',
        data: { withHeadings: false, content: [[{ blocks: [`${pre}cx`, `${pre}cy`] }, { blocks: [`${pre}cq`] }]] },
        content: ['cx', 'cy', 'cq'],
      },
      P('cx', 'tbl'),
      P('cy', 'tbl'),
      P('cq', 'tbl'),
      P('z'),
    ]));
    const before = await savedFresh(page, pre);

    await dragFrom(page, await onTitle(page, `${pre}cy`), lowOnTitle(page, `${pre}z`));
    const saved = await save(page, pre);

    expect(saved.map(block => block.id).filter(id => !id.startsWith('c'))).toEqual(['pre', 'z', 'tbl']);
    expect(byId(saved, 'cy')?.parent).toBe('tbl');
    expect(byId(saved, 'tbl')?.content).toEqual(['cx', 'cy', 'cq']);
    await expect(holder(page, `${pre}cy`)).toBeVisible();

    await undoRedo(page, pre, before, saved);
  });

  test('G5-17: a root line dropped on a table cell line lands next to the table, never inside the cell', async ({ page }) => {
    const pre = 'g517-';

    await createBlok(page, prefixed(pre, [
      P('x'),
      {
        id: 'tbl',
        type: 'table',
        data: { withHeadings: false, content: [[{ blocks: [`${pre}cx`] }], [{ blocks: [`${pre}cq`] }]] },
        content: ['cx', 'cq'],
      },
      P('cx', 'tbl'),
      P('cq', 'tbl'),
      P('z'),
    ]));
    const before = await savedFresh(page, pre);

    await dragBlockTo(page, `${pre}x`, lowOnTitle(page, `${pre}cq`));
    const saved = await save(page, pre);
    const rootBlocks = saved.filter(block => block.parent === null);

    expect(rootBlocks.map(block => block.type), 'the line landed beside the table in a column layout').toEqual(['column_list', 'paragraph']);
    expect(rootBlocks[1]?.id).toBe('z');
    expect(byId(saved, 'tbl')?.content).toEqual(['cx', 'cq']);
    expect(byId(saved, 'x')?.parent).not.toBe('tbl');
    await expect(holder(page, `${pre}x`)).toBeVisible();
    expect(await holder(page, `${pre}x`).evaluate(el => el.closest('[data-blok-table-cell-blocks]') === null)).toBe(true);

    await undoRedo(page, pre, before, saved);
  });

  test('G5-18: a line dropped on the bottom edge of a collapsed toggle that ends an open toggle lands after it inside the open toggle, visible', async ({ page }) => {
    const pre = 'g518-';

    await createBlok(page, prefixed(pre, [
      P('x'),
      { id: 'o', type: 'toggle', data: { text: 'Open', isOpen: true }, content: ['o1', 'C'] },
      P('o1', 'o'),
      ...collapsedToggle('C', 'o'),
      P('z'),
    ]));
    await expect(holder(page, `${pre}o1`)).toBeVisible();
    const before = await savedFresh(page, pre);

    await dragBlockTo(page, `${pre}x`, lowOnTitle(page, `${pre}C`));
    const saved = await save(page, pre);

    expect(byId(saved, 'C')?.content, 'the line did not go into the collapsed toggle').toEqual(['Ck']);
    expect(byId(saved, 'x')?.parent).toBe('o');
    expect(byId(saved, 'o')?.content).toEqual(['o1', 'C', 'x']);
    await expect(holder(page, `${pre}x`)).toBeVisible();
    expect(await openState(page, `${pre}C`)).toBe('false');

    await undoRedo(page, pre, before, saved, staysCollapsed(page, `${pre}C`));
  });

  test('G5-19: a callout holding a collapsed toggle dragged into a column keeps the toggle collapsed and its child inside', async ({ page }) => {
    const pre = 'g519-';

    await createBlok(page, prefixed(pre, [
      { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2'] },
      { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['l'] },
      P('l', 'k1'),
      { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
      P('r', 'k2'),
      P('mid'),
      { id: 'co', type: 'callout', data: {}, content: ['t'] },
      ...collapsedToggle('t', 'co'),
      P('z'),
    ]));
    const before = await savedFresh(page, pre);

    await dragFrom(page, await onContainerTop(page, `${pre}co`), lowOnTitle(page, `${pre}l`));
    const saved = await save(page, pre);

    expect(byId(saved, 'k1')?.content).toEqual(['l', 'co']);
    expect(byId(saved, 'co')?.content).toEqual(['t']);
    expect(byId(saved, 't')?.content).toEqual(['tk']);
    await expect(holder(page, `${pre}co`)).toBeVisible();
    expect(await openState(page, `${pre}t`)).toBe('false');
    await expect(holder(page, `${pre}tk`)).toBeHidden();

    await undoRedo(page, pre, before, saved, staysCollapsed(page, `${pre}t`));
  });

  test('G5-20: a block selection holding a parent and its own child drags as one, the child still under its parent', async ({ page }) => {
    const pre = 'g520-';

    await createBlok(page, prefixed(pre, [
      P('x'),
      P('p', undefined, ['pk']),
      P('pk', 'p'),
      P('z'),
    ]));
    const before = await savedFresh(page, pre);

    await page.evaluate((ids) => {
      const blok = window.blokInstance as unknown as {
        module: { blockSelection: { selectBlock: (b: unknown) => void }; blockManager: { getBlockById: (id: string) => unknown } };
      };

      for (const id of ids) {
        blok.module.blockSelection.selectBlock(blok.module.blockManager.getBlockById(id));
      }
    }, [`${pre}p`, `${pre}pk`]);
    await expect(holder(page, `${pre}pk`)).toHaveAttribute('data-blok-selected', 'true');

    await dragFrom(page, await onTitle(page, `${pre}p`), lowOnTitle(page, `${pre}z`));
    const saved = await save(page, pre);

    expect(saved.map(block => block.id)).toEqual(['x', 'z', 'p', 'pk']);
    expect(byId(saved, 'pk')?.parent).toBe('p');
    expect(byId(saved, 'p')?.parent).toBeNull();
    await expect(holder(page, `${pre}pk`)).toBeVisible();

    await undoRedo(page, pre, before, saved);
  });

  test('G5-21: a line dropped on the bottom edge of a collapsed toggle that ends the document lands after its hidden child, at root, visible', async ({ page }) => {
    const pre = 'g521-';

    await createBlok(page, prefixed(pre, [P('x'), P('a'), ...collapsedToggle('C')]));
    const before = await savedFresh(page, pre);

    await dragBlockTo(page, `${pre}x`, lowOnTitle(page, `${pre}C`));
    const saved = await save(page, pre);

    expect(saved.map(block => block.id)).toEqual(['a', 'C', 'Ck', 'x']);
    expect(byId(saved, 'x')?.parent).toBeNull();
    await expect(holder(page, `${pre}x`)).toBeVisible();
    expect(await openState(page, `${pre}C`)).toBe('false');

    await undoRedo(page, pre, before, saved, staysCollapsed(page, `${pre}C`));
  });

  test('G5-22: a line dropped into a column of columns inside a callout lands in that column, visible', async ({ page }) => {
    const pre = 'g522-';

    await createBlok(page, prefixed(pre, [
      P('x'),
      { id: 'co', type: 'callout', data: {}, content: ['cl'] },
      { id: 'cl', type: 'column_list', data: {}, parent: 'co', content: ['k1', 'k2'] },
      { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['l'] },
      P('l', 'k1'),
      { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
      P('r', 'k2'),
      P('z'),
    ]));
    const before = await savedFresh(page, pre);

    await dragBlockTo(page, `${pre}x`, lowOnTitle(page, `${pre}r`));
    const saved = await save(page, pre);

    expect(byId(saved, 'k2')?.content).toEqual(['r', 'x']);
    expect(byId(saved, 'k1')?.content).toEqual(['l']);
    expect(byId(saved, 'co')?.content).toEqual(['cl']);
    await expect(holder(page, `${pre}x`)).toBeVisible();

    await undoRedo(page, pre, before, saved);
  });

  test('G5-23: dragging the only line of a column out keeps every line and undoes in one step', async ({ page }) => {
    const pre = 'g523-';

    await createBlok(page, prefixed(pre, [
      { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2'] },
      { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['l'] },
      P('l', 'k1'),
      { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
      P('r', 'k2'),
      P('z'),
    ]));
    const before = await savedFresh(page, pre);

    await dragBlockTo(page, `${pre}l`, lowOnTitle(page, `${pre}z`));
    const saved = await save(page, pre);

    expect(byId(saved, 'l')?.parent).toBeNull();
    expect(saved.map(block => block.id)).toEqual(expect.arrayContaining(['l', 'r', 'z']));
    expect(saved.map(block => block.id).indexOf('l')).toBeGreaterThan(saved.map(block => block.id).indexOf('z'));
    await expect(holder(page, `${pre}l`)).toBeVisible();
    await expect(holder(page, `${pre}r`)).toBeVisible();

    await undoRedo(page, pre, before, saved);
    await expect(holder(page, `${pre}l`)).toBeVisible();
  });

  test('G5-24: an Alt-drag copy dropped between two lines of the open tab lands there, visible; one undo removes it', async ({ page }) => {
    const pre = 'g524-';

    await createBlok(page, prefixed(pre, TABS()));
    await tabPill(page, 'Beta').click();
    await expect(holder(page, `${pre}b1`)).toBeVisible();
    const before = await savedFresh(page, pre);

    await dragBlockTo(page, `${pre}x`, lowOnTitle(page, `${pre}b1`), { alt: true });
    const saved = await save(page, pre);
    const tb = byId(saved, 'tb')?.content ?? [];

    expect(tb).toHaveLength(3);
    expect([tb[0], tb[2]]).toEqual(['b1', 'b2']);
    expect(byId(saved, 'x')?.parent).toBeNull();
    await expect(holder(page, tb[1])).toBeVisible();
    expect(byId(saved, 'ta')?.content).toEqual(['a1']);

    await undoRedo(page, pre, before, saved);
    await expect(tabPill(page, 'Beta')).toHaveAttribute('aria-selected', 'true');
  });
});
