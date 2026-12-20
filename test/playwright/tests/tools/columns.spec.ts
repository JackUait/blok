import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';
import { savedAsHtml } from '../helpers/saved-as-html';
import { historyKeys } from '../helpers/history-keys';

const HOLDER_ID = 'blok';
const SETTINGS_BUTTON = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';

/**
 * Drag the block whose drag handle is `sourceHandle` onto the left/right edge
 * of `targetBlock`, in its vertical mid-band, to trigger a column (side) drop.
 */
const performSideDrop = async (
  page: Page,
  sourceHandle: ReturnType<Page['locator']>,
  targetBlock: ReturnType<Page['locator']>,
  side: 'left' | 'right'
): Promise<void> => {
  const sourceBox = await sourceHandle.boundingBox();
  // Side detection measures the visible content box, not the full-width holder
  // (the holder spans the editor gutters). Notion's side zones lie just outside
  // it: past the right edge, or more than 30px left of it.
  const targetBox = await targetBlock.locator('[data-blok-element-content]').first().boundingBox();

  if (!sourceBox || !targetBox) {
    throw new Error('missing bounding box for side drop');
  }

  const sourceX = sourceBox.x + sourceBox.width / 2;
  const sourceY = sourceBox.y + sourceBox.height / 2;
  const targetX = side === 'right' ? targetBox.x + targetBox.width + 10 : targetBox.x - 40;
  const targetY = targetBox.y + targetBox.height / 2;

  await page.mouse.move(sourceX, sourceY);
  await page.mouse.down();
  await page.mouse.move(targetX, targetY, { steps: 15 });

  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
    { timeout: 2000 }
  );

  await page.mouse.up();

  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true',
    { timeout: 2000 }
  );

  // The drop motion (ghost settle) finishes before assertions run.
  await page.waitForFunction(
    () => document.querySelector('[data-blok-testid="drag-preview"]') === null,
    { timeout: 2000 }
  );
};

/**
 * Drag the block whose handle is `sourceHandle` into the OUTER editor gutter —
 * the full-width margin to the left/right of the centered content row, beside an
 * existing column_list. The cursor lands well outside the content box, where the
 * full-width container holder (not a narrow column child) sits under the pointer,
 * exercising the same dropzone an empty editor exposes. Left → prepend a column,
 * right → append one.
 */
const performColumnListMarginDrop = async (
  page: Page,
  sourceHandle: ReturnType<Page['locator']>,
  side: 'left' | 'right'
): Promise<void> => {
  const sourceBox = await sourceHandle.boundingBox();
  // The column_list's block holder spans the full editor width; the columns row
  // is the narrower, centered content. Drop in the gutter between them.
  const listHolder = page.locator('[data-blok-element]:has([data-blok-columns])').first();
  const holderBox = await listHolder.boundingBox();
  const rowBox = await page.getByTestId('column-list').boundingBox();

  if (!sourceBox || !holderBox || !rowBox) {
    throw new Error('missing bounding box for margin drop');
  }

  const sourceX = sourceBox.x + sourceBox.width / 2;
  const sourceY = sourceBox.y + sourceBox.height / 2;
  // Notion's margin zones: 30..200px left of the row, or past its right edge.
  const targetX = side === 'left' ? rowBox.x - 60 : rowBox.x + rowBox.width + 40;
  const targetY = rowBox.y + rowBox.height / 2;

  await page.mouse.move(sourceX, sourceY);
  await page.mouse.down();
  await page.mouse.move(targetX, targetY, { steps: 15 });

  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
    { timeout: 2000 }
  );

  await page.mouse.up();

  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true',
    { timeout: 2000 }
  );

  // The drop motion (ghost settle) finishes before assertions run.
  await page.waitForFunction(
    () => document.querySelector('[data-blok-testid="drag-preview"]') === null,
    { timeout: 2000 }
  );
};

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const resetBlok = async (page: Page): Promise<void> => {
  await page.evaluate(async ({ holder }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');
    container.id = holder;
    document.body.appendChild(container);
  }, { holder: HOLDER_ID });
};

const createBlok = async (page: Page, data?: OutputData): Promise<void> => {
  await resetBlok(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(
    async ({ holder, initialData }) => {
      const blok = new window.Blok({ holder, ...(initialData ? { data: initialData } : {}) });
      window.blokInstance = blok;
      await blok.isReady;
    },
    { holder: HOLDER_ID, initialData: data ?? null }
  );
  await openFixtureToggles(page, data);
};

/** The save as the host gets it, for reloading: a reload must read segments, not converted HTML. */
const saveRaw = async (page: Page): Promise<OutputData> => {
  const saved = await page.evaluate(async () => window.blokInstance?.save());

  if (saved === undefined) {
    throw new Error('Blok instance not found');
  }

  return saved;
};

const saveBlok = async (page: Page): Promise<OutputData> => {
  return savedAsHtml(await page.evaluate(async () => {
    if (!window.blokInstance) {
      throw new Error('Blok instance not found');
    }
    return await window.blokInstance.save();
  }));
};

test.describe('Columns tool', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('@smoke inserts a 2-column layout and persists the nested tree', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'Left' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p2'] },
        { id: 'p2', type: 'paragraph', data: { text: 'Right' }, parent: 'c2' },
      ],
    });

    const list = page.getByTestId('column-list');
    await expect(list).toBeVisible();

    const columns = page.locator('[data-blok-column]');
    await expect(columns).toHaveCount(2);

    // Side by side: second column starts to the right of the first
    const [boxA, boxB] = await Promise.all([
      columns.nth(0).boundingBox(),
      columns.nth(1).boundingBox(),
    ]);

    expect(boxB?.x).toBeGreaterThan(boxA?.x ?? 0);

    const saved = await saveBlok(page);
    const types = saved.blocks.map(b => b.type);
    expect(types.includes('column_list')).toBe(true);
    expect(types.filter(t => t === 'column')).toHaveLength(2);
  });

  test('collapsing to one column auto-unwraps to root', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'Keep me' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p2'] },
        { id: 'p2', type: 'paragraph', data: { text: 'Remove me' }, parent: 'c2' },
      ],
    });

    await page.evaluate(async () => {
      if (!window.blokInstance) {
        return;
      }
      // delete() is index-based: resolve the column's flat index first
      const index = window.blokInstance.blocks.getBlockIndex('c2');
      await window.blokInstance.blocks.delete(index);
    });

    // The auto-unwrap inside removed() is fire-and-forget async. Wait until the
    // column_list wrapper block disappears from the flat block array.
    await page.waitForFunction(
      () => window.blokInstance !== undefined &&
        window.blokInstance.blocks.getBlockIndex('cl1') === undefined
    );

    const saved = await saveBlok(page);
    const types = saved.blocks.map(b => b.type);
    expect(types.includes('column_list')).toBe(false);
    expect(types.includes('column')).toBe(false);
    expect(saved.blocks.find(b => (b.data as { text?: string }).text === 'Keep me')?.parent).toBeUndefined();
  });

  test('stacks vertically on a narrow viewport', async ({ page }) => {
    await page.setViewportSize({ width: 480, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'Top' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p2'] },
        { id: 'p2', type: 'paragraph', data: { text: 'Bottom' }, parent: 'c2' },
      ],
    });

    const columns = page.locator('[data-blok-column]');
    const [boxA, boxB] = await Promise.all([
      columns.nth(0).boundingBox(),
      columns.nth(1).boundingBox(),
    ]);

    // Stacked: second column sits below the first
    expect(boxB?.y).toBeGreaterThan((boxA?.y ?? 0) + (boxA?.height ?? 0) - 1);
  });

  test('splits the available width evenly across equal columns', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2', 'c3'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'A' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p2'] },
        { id: 'p2', type: 'paragraph', data: { text: 'Much longer content in the middle column' }, parent: 'c2' },
        { id: 'c3', type: 'column', data: {}, parent: 'cl1', content: ['p3'] },
        { id: 'p3', type: 'paragraph', data: { text: 'C' }, parent: 'c3' },
      ],
    });

    const columns = page.locator('[data-blok-column]');

    await expect(columns).toHaveCount(3);

    const boxes = await columns.evaluateAll(els =>
      els.map(el => el.getBoundingClientRect().width)
    );

    // Equal columns share the row evenly regardless of content length.
    const [w1, w2, w3] = boxes;

    expect(Math.abs(w1 - w2)).toBeLessThan(2);
    expect(Math.abs(w2 - w3)).toBeLessThan(2);
  });

  test('renders a resize separator between each pair of columns', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2', 'c3'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'A' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p2'] },
        { id: 'p2', type: 'paragraph', data: { text: 'B' }, parent: 'c2' },
        { id: 'c3', type: 'column', data: {}, parent: 'cl1', content: ['p3'] },
        { id: 'p3', type: 'paragraph', data: { text: 'C' }, parent: 'c3' },
      ],
    });

    const resizers = page.getByTestId('column-resizer');

    // 3 columns -> 2 separators
    await expect(resizers).toHaveCount(2);
    await expect(resizers.first()).toHaveAttribute('role', 'separator');
    await expect(resizers.first()).toHaveAttribute('aria-orientation', 'vertical');
  });

  test('mid-resize the block under the pointer keeps its + and drag handle, as Notion', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'Left column' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p2'] },
        { id: 'p2', type: 'paragraph', data: { text: 'Right column' }, parent: 'c2' },
      ],
    });

    const box = await page.getByTestId('column-resizer').first().boundingBox();
    const left = await page.getByText('Left column').boundingBox();

    if (!box || !left) {
      throw new Error('resizer or left text not found');
    }

    const y = left.y + left.height / 2;
    const x = box.x + box.width / 2;

    await page.mouse.move(x, y - 60);
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) {
      await page.mouse.move(x - 25 * i, y, { steps: 3 });
    }

    const handle = page.locator(SETTINGS_BUTTON);

    await expect(handle).toBeVisible();

    const handleBox = await handle.boundingBox();

    expect(handleBox).not.toBeNull();
    // Beside "Left column": on its line, before its text.
    expect(Math.abs((handleBox?.y ?? 0) + (handleBox?.height ?? 0) / 2 - y)).toBeLessThan(12);
    expect(handleBox?.x ?? Infinity).toBeLessThan(left.x);

    await page.mouse.up();
  });

  test('mid-resize the + and drag handle show only while the pointer is beside the block, and go on release', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'Left column' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p2'] },
        { id: 'p2', type: 'paragraph', data: { text: 'Right column' }, parent: 'c2' },
      ],
    });

    const box = await page.getByTestId('column-resizer').first().boundingBox();
    const left = await page.getByText('Left column').boundingBox();

    if (!box || !left) {
      throw new Error('resizer or left text not found');
    }

    const y = left.y + left.height / 2;
    const x = box.x + box.width / 2;
    const handle = page.locator(SETTINGS_BUTTON);

    await page.mouse.move(x, y - 60);
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.down();
    await page.mouse.move(x - 100, y, { steps: 8 });
    await expect(handle).toBeVisible();

    // Out in the page margin, past the floor: Notion shows no controls there.
    await page.mouse.move(2, y, { steps: 10 });
    await expect(handle).toBeHidden();

    await page.mouse.move(x - 100, y, { steps: 10 });
    await expect(handle).toBeVisible();

    // Released on the resizer: the controls the drag drove go.
    const moved = await page.getByTestId('column-resizer').first().boundingBox();

    await page.mouse.move((moved?.x ?? 0) + (moved?.width ?? 0) / 2, y, { steps: 2 });
    await page.mouse.up();
    await expect(handle).toBeHidden();
  });

  test('on the separator at rest the next column shows its + and drag handle, and the separator keeps the press, as Notion', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'Left column' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p2'] },
        { id: 'p2', type: 'paragraph', data: { text: 'Right column' }, parent: 'c2' },
      ],
    });

    const resizer = page.getByTestId('column-resizer').first();
    const box = await resizer.boundingBox();
    const right = await page.getByText('Right column').boundingBox();

    if (!box || !right) {
      throw new Error('resizer or right text not found');
    }

    const y = right.y + right.height / 2;
    const x = box.x + box.width / 2;
    const handle = page.locator(SETTINGS_BUTTON);

    await page.mouse.move(x, y - 60);
    await page.mouse.move(x, y, { steps: 5 });

    await expect(handle).toBeVisible();

    const handleBox = await handle.boundingBox();

    // Beside "Right column": on its line, before its text.
    expect(Math.abs((handleBox?.y ?? 0) + (handleBox?.height ?? 0) / 2 - y)).toBeLessThan(12);
    expect(handleBox?.x ?? Infinity).toBeLessThan(right.x);
    // The separator stays on top, so the press still resizes.
    expect(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('[data-blok-testid="column-resizer"]') !== null, [x, y])).toBe(true);

    await page.mouse.down();
    await page.mouse.move(x - 100, y, { steps: 8 });
    await page.mouse.up();

    const moved = await resizer.boundingBox();

    if (!moved) {
      throw new Error('resizer not found');
    }

    expect(moved.x).toBeLessThan(box.x - 50);

    await page.mouse.move(moved.x + moved.width / 2, y, { steps: 3 });
    await page.mouse.dblclick(moved.x + moved.width / 2, y);

    const widths = await page.locator('[data-blok-column]').evaluateAll(els => els.map(el => el.getBoundingClientRect().width));

    expect(Math.abs(widths[0] - widths[1])).toBeLessThan(2);
  });

  test('the next column\'s drag handle still opens its menu when reached from its text', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'Left column' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p2'] },
        { id: 'p2', type: 'paragraph', data: { text: 'Right column' }, parent: 'c2' },
      ],
    });

    const right = await page.getByText('Right column').boundingBox();

    if (!right) {
      throw new Error('right text not found');
    }

    const y = right.y + right.height / 2;
    const handle = page.locator(SETTINGS_BUTTON);

    await page.mouse.move(right.x + 20, y, { steps: 3 });
    await expect(handle).toBeVisible();

    const handleBox = await handle.boundingBox();

    if (!handleBox) {
      throw new Error('handle not laid out');
    }

    // On the way to the handle the pointer crosses the separator: the handle must stay clickable.
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2, { steps: 10 });
    await page.mouse.click(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);

    await expect(page.locator('[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]')).toBeVisible();
  });

  test('a double-click on the separator just after a resize still evens the columns', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'Left column' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p2'] },
        { id: 'p2', type: 'paragraph', data: { text: 'Right column' }, parent: 'c2' },
      ],
    });

    const resizer = page.getByTestId('column-resizer').first();
    const left = await page.getByText('Left column').boundingBox();
    const start = await resizer.boundingBox();

    if (!left || !start) {
      throw new Error('resizer or left text not found');
    }

    const y = left.y + left.height / 2;

    await page.mouse.move(start.x + start.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(start.x + start.width / 2 - 100, y, { steps: 8 });
    await page.mouse.up();

    const moved = await resizer.boundingBox();

    if (!moved) {
      throw new Error('resizer not found');
    }

    await page.mouse.dblclick(moved.x + moved.width / 2, y);

    const widths = await page.locator('[data-blok-column]').evaluateAll(els => els.map(el => el.getBoundingClientRect().width));

    expect(Math.abs(widths[0] - widths[1])).toBeLessThan(2);
  });

  test('dragging a separator resizes the columns and persists across reload', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'Left' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p2'] },
        { id: 'p2', type: 'paragraph', data: { text: 'Right' }, parent: 'c2' },
      ],
    });

    const columns = page.locator('[data-blok-column]');
    const widthsBefore = await columns.evaluateAll(els =>
      els.map(el => el.getBoundingClientRect().width)
    );

    // Equal to start
    expect(Math.abs(widthsBefore[0] - widthsBefore[1])).toBeLessThan(2);

    const resizer = page.getByTestId('column-resizer').first();
    const box = await resizer.boundingBox();

    if (!box) {
      throw new Error('resizer not found');
    }

    const centerY = box.y + box.height / 2;
    const startX = box.x + box.width / 2;

    await page.mouse.move(startX, centerY);
    await page.mouse.down();
    await page.mouse.move(startX + 120, centerY, { steps: 8 });
    await page.mouse.up();

    const widthsAfter = await columns.evaluateAll(els =>
      els.map(el => el.getBoundingClientRect().width)
    );

    // Left column grew, right column shrank by roughly the drag distance
    expect(widthsAfter[0]).toBeGreaterThan(widthsBefore[0] + 80);
    expect(widthsAfter[1]).toBeLessThan(widthsBefore[1] - 80);

    // The resized ratio persists into the saved output
    const saved = await saveBlok(page);
    const leftColumn = saved.blocks.find(b => b.id === 'c1');
    expect((leftColumn?.data as { widthRatio?: number }).widthRatio).toBeGreaterThan(1);

    // Reloading the saved tree restores the uneven widths
    await createBlok(page, await saveRaw(page));

    const reloaded = page.locator('[data-blok-column]');
    const widthsReloaded = await reloaded.evaluateAll(els =>
      els.map(el => el.getBoundingClientRect().width)
    );

    expect(widthsReloaded[0]).toBeGreaterThan(widthsReloaded[1] + 80);
  });

  test('dragging a separator stops a column at Notion\'s 1/16 of a two-column list', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'Left' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p2'] },
        { id: 'p2', type: 'paragraph', data: { text: 'Right' }, parent: 'c2' },
      ],
    });

    const columns = page.locator('[data-blok-column]');

    const resizer = page.getByTestId('column-resizer').first();
    const box = await resizer.boundingBox();

    if (!box) {
      throw new Error('resizer not found');
    }

    const centerY = box.y + box.height / 2;
    const startX = box.x + box.width / 2;

    // Drag the separator hard left, far past the floor.
    await page.mouse.move(startX, centerY);
    await page.mouse.down();
    await page.mouse.move(startX - 600, centerY, { steps: 12 });
    await page.mouse.up();

    const widthsAfter = await columns.evaluateAll(els =>
      els.map(el => el.getBoundingClientRect().width)
    );

    // Notion: a column never goes below 1/(8 x columns) of the list.
    expect(widthsAfter[0]).toBeCloseTo((widthsAfter[0] + widthsAfter[1]) / 16, 0);
  });

  test('a column with long content can still be shrunk past its min-content width', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'Supercalifragilisticexpialidocious' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p2'] },
        { id: 'p2', type: 'paragraph', data: { text: 'Right' }, parent: 'c2' },
      ],
    });

    const columns = page.locator('[data-blok-column]');

    const resizer = page.getByTestId('column-resizer').first();
    const box = await resizer.boundingBox();

    if (!box) {
      throw new Error('resizer not found');
    }

    const centerY = box.y + box.height / 2;
    const startX = box.x + box.width / 2;

    // Drag the separator hard left, past where the long word would otherwise
    // floor the column at its min-content width.
    await page.mouse.move(startX, centerY);
    await page.mouse.down();
    await page.mouse.move(startX - 600, centerY, { steps: 12 });
    await page.mouse.up();

    const widthsAfter = await columns.evaluateAll(els =>
      els.map(el => el.getBoundingClientRect().width)
    );

    // The long word does not hold the column open — it shrinks well below it.
    expect(widthsAfter[0]).toBeLessThan(60);
  });

  test('drag-beside a top-level block creates a 2-column layout and persists', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'p1', type: 'paragraph', data: { text: 'Left para' } },
        { id: 'p2', type: 'paragraph', data: { text: 'Right para' } },
      ],
    });

    // Drag "Right para" onto the right edge of "Left para" → [Left, Right] columns.
    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Right para' });

    await source.click();
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();

    const target = page.getByTestId('block-wrapper').filter({ hasText: 'Left para' });
    await performSideDrop(page, handle, target, 'right');

    const columns = page.locator('[data-blok-column]');
    await expect(columns).toHaveCount(2);
    await expect(page.getByTestId('column-list')).toBeVisible();

    const saved = await saveBlok(page);
    const list = saved.blocks.find(b => b.type === 'column_list');
    expect(list).toBeDefined();
    expect(saved.blocks.filter(b => b.type === 'column')).toHaveLength(2);
    // both paragraphs now live inside columns (have a parent)
    expect(saved.blocks.find(b => b.id === 'p1')?.parent).toBeDefined();
    expect(saved.blocks.find(b => b.id === 'p2')?.parent).toBeDefined();

    // Reload round-trips the layout
    await createBlok(page, await saveRaw(page));
    await expect(page.locator('[data-blok-column]')).toHaveCount(2);
    await expect(page.getByText('Left para')).toBeVisible();
    await expect(page.getByText('Right para')).toBeVisible();
  });

  for (const container of ['toggle', 'callout'] as const) {
    test(`drag-beside a block inside a ${container} creates a 2-column layout inside that ${container}`, async ({ page }) => {
      await page.setViewportSize({ width: 1024, height: 800 });
      await createBlok(page, {
        blocks: [
          container === 'toggle'
            ? { id: 'box', type: 'toggle', data: { text: 'Box', isOpen: true }, content: ['inner', 'after'] }
            : { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['inner', 'after'] },
          { id: 'inner', type: 'paragraph', data: { text: 'Inner para' }, parent: 'box' },
          { id: 'after', type: 'paragraph', data: { text: 'After para' }, parent: 'box' },
          { id: 'src', type: 'paragraph', data: { text: 'Dragged para' } },
        ],
      });

      const source = page.getByTestId('block-wrapper').filter({ hasText: 'Dragged para' }).last();

      await source.click();
      await source.hover();
      const handle = page.locator(SETTINGS_BUTTON);
      await expect(handle).toBeVisible();

      const target = page.getByTestId('block-wrapper').filter({ hasText: 'Inner para' }).last();
      await performSideDrop(page, handle, target, 'right');

      await expect(page.locator('[data-blok-column]')).toHaveCount(2);

      const saved = await saveBlok(page);
      const list = saved.blocks.find(b => b.type === 'column_list');

      expect(list?.parent).toBe('box');
      expect(saved.blocks.find(b => b.id === 'box')?.content).toEqual([list?.id, 'after']);
      expect((list?.content ?? []).map(id => saved.blocks.find(b => b.id === id)?.content)).toEqual([['inner'], ['src']]);

      await createBlok(page, await saveRaw(page));
      await expect(page.locator('[data-blok-column]')).toHaveCount(2);
      await expect(page.getByText('Dragged para')).toBeVisible();
    });
  }

  test('drag-beside makes the row at once, with no motion, and the ghost is gone', async ({ page }) => {
    // Linux WebKit 26.6 (Playwright 1.63) reports reduced motion by default,
    // which correctly skips the animation this test asserts.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'p1', type: 'paragraph', data: { text: 'Left para' } },
        { id: 'p2', type: 'paragraph', data: { text: 'Right para' } },
      ],
    });

    // The animating attribute lives for ~200ms — record its appearance with an
    // observer installed BEFORE the drop, instead of racing an assertion.
    await page.evaluate(() => {
      const seen = { animatingAttr: false };

      (window as unknown as { __dropAnimSeen: typeof seen }).__dropAnimSeen = seen;
      const observer = new MutationObserver(() => {
        if (document.querySelector('[data-blok-column-drop-animating]') !== null) {
          seen.animatingAttr = true;
        }
      });

      observer.observe(document.body, {
        subtree: true,
        attributes: true,
        attributeFilter: ['data-blok-column-drop-animating'],
      });
    });

    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Right para' });
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();

    const target = page.getByTestId('block-wrapper').filter({ hasText: 'Left para' });
    await performSideDrop(page, handle, target, 'right');

    // Notion plays no motion for a new row: the marker never appears...
    expect(
      await page.evaluate(
        () => (window as unknown as { __dropAnimSeen: { animatingAttr: boolean } }).__dropAnimSeen.animatingAttr
      )
    ).toBe(false);

    // ...no inline transition is left behind, and the grows sit on the even split.
    await expect(page.locator('[data-blok-column-drop-animating]')).toHaveCount(0);
    await expect.poll(async () =>
      page.evaluate(() =>
        Array.from(document.querySelector('[data-blok-columns]')?.children ?? [])
          .filter(child => child.hasAttribute('data-blok-element'))
          .map(holder => ({
            transition: (holder as HTMLElement).style.transition,
            flexGrow: (holder as HTMLElement).style.flexGrow,
          }))
      )
    ).toEqual([
      { transition: '', flexGrow: '1' },
      { transition: '', flexGrow: '1' },
    ]);

    // The ghost is gone with the drop.
    await expect(page.getByTestId('drag-preview')).toHaveCount(0);

    // The animation never corrupted the saved tree.
    const saved = await saveBlok(page);

    expect(saved.blocks.filter(b => b.type === 'column')).toHaveLength(2);
  });

  test('drag-beside a block already in a column adds a third column', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a'] },
        { id: 'a', type: 'paragraph', data: { text: 'Col A' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b'] },
        { id: 'b', type: 'paragraph', data: { text: 'Col B' }, parent: 'c2' },
        { id: 'newcomer', type: 'paragraph', data: { text: 'Newcomer' } },
      ],
    });

    await expect(page.locator('[data-blok-column]')).toHaveCount(2);

    // Drag the root "Newcomer" onto the right edge of "Col B" (inside column c2).
    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Newcomer' });
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();

    // .last() = the innermost wrapper (the paragraph), since the column_list and
    // column wrappers also contain this text.
    const target = page.getByTestId('block-wrapper').filter({ hasText: 'Col B' }).last();
    await performSideDrop(page, handle, target, 'right');

    await expect(page.locator('[data-blok-column]')).toHaveCount(3);

    const saved = await saveBlok(page);
    expect(saved.blocks.filter(b => b.type === 'column')).toHaveLength(3);
    // Newcomer is now inside a column
    expect(saved.blocks.find(b => b.id === 'newcomer')?.parent).toBeDefined();
  });

  // Regression: dragging the SOLE block out of a column to create a new column
  // (the side-drop path: handleColumnDrop -> addColumnToList) emptied the source
  // column but never re-seeded it. The result was a dead, uninteractable empty
  // column. A column is never legitimately empty — emptying it by a side-drop
  // must re-seed it with a fresh empty paragraph, like a freshly created column.
  test('drag-beside the sole block of a column deletes the emptied source column', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a'] },
        { id: 'a', type: 'paragraph', data: { text: 'Col A' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b'] },
        { id: 'b', type: 'paragraph', data: { text: 'Col B' }, parent: 'c2' },
      ],
    });

    await expect(page.locator('[data-blok-column]')).toHaveCount(2);

    // Drag "Col A" (the SOLE child of column c1) onto the right edge of "Col B"
    // (in column c2) → "Col A" gets its own column, emptying c1.
    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Col A' }).last();
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();

    const target = page.getByTestId('block-wrapper').filter({ hasText: 'Col B' }).last();
    await performSideDrop(page, handle, target, 'right');

    // c1 emptied, so it deletes itself: the count returns to two columns ("Col B"
    // and the new "Col A" column) instead of leaving a dead third box.
    await expect(page.locator('[data-blok-column]')).toHaveCount(2);

    const saved = await saveBlok(page);
    // c1 is gone from the tree entirely; "Col A" lives in a new column, not c1.
    expect(saved.blocks.find(b => b.id === 'c1')).toBeUndefined();
    expect(saved.blocks.find(b => b.id === 'a')?.parent).not.toBe('c1');
    expect(saved.blocks.find(b => b.id === 'a')?.parent).toBeDefined();
    // "Col B" stays put in c2; the list is intact with two columns.
    expect(saved.blocks.find(b => b.id === 'b')?.parent).toBe('c2');
    expect(saved.blocks.filter(b => b.type === 'column')).toHaveLength(2);
  });

  // Regression (reported via screen recording): create columns by dragging a
  // root block beside another (handleColumnDrop -> wrapInNewColumnList), THEN
  // drag that block back OUT to root. The block leaves, emptying its column. The
  // column was created with noSeed:true (the wrap fills it explicitly), and that
  // flag used to persist forever — so the later emptying refused to re-seed,
  // leaving a dead, ZERO-HEIGHT, uninteractable column. noSeed must be a one-shot
  // creation hint: once spent, an emptied column re-seeds an interactive empty
  // paragraph, exactly like a column that was never wrapped.
  test('a column emptied by a drag-out deletes itself, collapsing a 2-column list back to plain blocks', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'para', type: 'paragraph', data: { text: 'Intro keeper' } },
        { id: 'mid', type: 'paragraph', data: { text: 'Middle block' } },
        { id: 'hdr', type: 'paragraph', data: { text: 'Header Levels' } },
      ],
    });

    const handle = page.locator(SETTINGS_BUTTON);

    // Drag "Header Levels" onto the right edge of "Intro keeper" -> 2 columns.
    await page.getByTestId('block-wrapper').filter({ hasText: 'Header Levels' }).hover();
    await expect(handle).toBeVisible();
    await performSideDrop(
      page,
      handle,
      page.getByTestId('block-wrapper').filter({ hasText: 'Intro keeper' }),
      'right'
    );

    await expect(page.locator('[data-blok-column]')).toHaveCount(2);

    // Drag "Header Levels" back OUT — drop it below "Middle block" at root.
    await page.getByTestId('block-wrapper').filter({ hasText: 'Header Levels' }).last().hover();
    await expect(handle).toBeVisible();
    const sourceBox = await handle.boundingBox();
    const midContent = await page.getByTestId('block-wrapper').filter({ hasText: 'Middle block' })
      .locator('[data-blok-element-content]').first().boundingBox();

    if (!sourceBox || !midContent) {
      throw new Error('missing bounding box for drag-out');
    }

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(midContent.x + midContent.width / 2, midContent.y + midContent.height - 3, { steps: 15 });
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
      { timeout: 2000 }
    );
    await page.mouse.up();
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true',
      { timeout: 2000 }
    );

    // The drop motion (ghost settle) finishes before assertions run.
    await page.waitForFunction(
      () => document.querySelector('[data-blok-testid="drag-preview"]') === null,
      { timeout: 2000 }
    );

    // Dragging "Header Levels" out empties its column, so that column deletes
    // itself. That leaves the list with a single survivor ("Intro keeper"), which
    // collapses the column_list entirely — no dead, uninteractable box remains.
    await expect(page.locator('[data-blok-column]')).toHaveCount(0);
    await expect(page.locator('[data-blok-columns]')).toHaveCount(0);

    // The blocks survive as plain root-level paragraphs — nothing is orphaned and
    // no column / column_list lingers in the saved tree.
    const saved = await saveBlok(page);
    const columnish = saved.blocks.filter(b => b.type === 'column' || b.type === 'column_list');
    expect(columnish).toHaveLength(0);

    const texts = saved.blocks
      .filter(b => b.type === 'paragraph')
      .map(b => (b.data as { text?: string }).text);
    expect(texts).toEqual(expect.arrayContaining(['Intro keeper', 'Middle block', 'Header Levels']));

    // The promoted survivor is genuinely at root (no stale parent pointer).
    const intro = saved.blocks.find(
      b => b.type === 'paragraph' && (b.data as { text?: string }).text === 'Intro keeper'
    );
    expect(intro?.parent ?? null).toBeNull();
  });

  // Regression (reported via screen recording): create columns by dragging a
  // block beside a sibling (handleColumnDrop -> wrapInNewColumnList), THEN undo.
  // The block array restores perfectly, but the promoted holders used to be left
  // at the DOM position they occupied INSIDE the now-removed column_list — so the
  // model said one order while the user saw another (here: the "Ordered" header
  // stranded ahead of the list items it should follow). blocksStore.move() can't
  // repair this because the array index already matches; the DOM order must be
  // re-asserted against the array after the teardown.
  //
  // Covered on BOTH drop sides, asserting BOTH the saved model AND the live DOM
  // order, so no variant of this model-vs-DOM divergence can slip back in.
  for (const side of ['left', 'right'] as const) {
    test(`undo of a drag-beside column creation (${side}) keeps the moved block in its original DOM slot`, async ({ page }) => {
      const ORIGINAL = ['h1', 'i1', 'i2', 'i3', 'h2', 'o1', 'o2', 'o3'];

      const domOrder = (): Promise<(string | null)[]> => page.evaluate(() =>
        Array.from(document.querySelectorAll('[data-blok-testid="block-wrapper"]'))
          .filter(el => el.closest('[data-blok-column]') === null)
          .map(el => el.getAttribute('data-blok-id'))
      );

      await page.setViewportSize({ width: 1024, height: 800 });
      await createBlok(page, {
        blocks: [
          { id: 'h1', type: 'header', data: { text: 'Unordered', level: 2 } },
          { id: 'i1', type: 'list', data: { text: 'First item', style: 'unordered' } },
          { id: 'i2', type: 'list', data: { text: 'Second item', style: 'unordered' } },
          { id: 'i3', type: 'list', data: { text: 'Third item', style: 'unordered' } },
          { id: 'h2', type: 'header', data: { text: 'Ordered', level: 2 } },
          { id: 'o1', type: 'list', data: { text: 'First step', style: 'ordered' } },
          { id: 'o2', type: 'list', data: { text: 'Second step', style: 'ordered' } },
          { id: 'o3', type: 'list', data: { text: 'Third step', style: 'ordered' } },
        ],
      });

      // Drag the "Ordered" header onto an edge of "Second item" -> 2 columns,
      // matching the reported gesture (a header dragged out of its slot into a
      // column beside a list item).
      const handle = page.locator(SETTINGS_BUTTON);

      await page.locator('[data-blok-id="h2"]').hover();
      await expect(handle).toBeVisible();
      await performSideDrop(page, handle, page.locator('[data-blok-id="i2"]'), side);

      await expect(page.locator('[data-blok-column]')).toHaveCount(2);

      // Undo -> back to plain blocks in the original order (model AND DOM).
      await page.keyboard.press((await historyKeys(page)).undo);
      await page.waitForFunction(
        () => window.blokInstance !== undefined &&
          window.blokInstance.blocks.getBlockIndex('h2') !== undefined &&
          document.querySelector('[data-blok-columns]') === null,
        { timeout: 2000 }
      );

      const afterUndo = await saveBlok(page);

      expect(afterUndo.blocks.filter(b => b.type === 'column' || b.type === 'column_list')).toHaveLength(0);
      expect(afterUndo.blocks.find(b => b.id === 'h2')?.parent ?? null).toBeNull();
      expect(afterUndo.blocks.map(b => b.id)).toEqual(ORIGINAL);
      expect(await domOrder()).toEqual(ORIGINAL);

      // Redo immediately after the undo must rebuild BOTH columns. Regression:
      // the undo/redo keydown guard shared ONE timestamp across undo + redo, so a
      // redo landing within 50ms of the undo (faster than a human, but routine
      // back-to-back) was swallowed by the double-fire debounce and silently did
      // nothing — the columns never came back. The guard is now keyed per action,
      // so a distinct redo right after an undo always fires.
      await page.keyboard.press((await historyKeys(page)).redo);
      await page.waitForFunction(
        () => document.querySelector('[data-blok-columns]') !== null,
        { timeout: 2000 }
      );

      await expect(page.locator('[data-blok-column]')).toHaveCount(2);

      const afterRedo = await saveBlok(page);

      expect(afterRedo.blocks.filter(b => b.type === 'column')).toHaveLength(2);
      expect(afterRedo.blocks.filter(b => b.type === 'column_list')).toHaveLength(1);
      expect(afterRedo.blocks.find(b => b.id === 'h2')?.parent ?? null).not.toBeNull();
    });
  }

  test('dropping in the far-left editor margin beside existing columns prepends a new column', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a'] },
        { id: 'a', type: 'paragraph', data: { text: 'Col A' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b'] },
        { id: 'b', type: 'paragraph', data: { text: 'Col B' }, parent: 'c2' },
        { id: 'newcomer', type: 'paragraph', data: { text: 'Newcomer' } },
      ],
    });

    await expect(page.locator('[data-blok-column]')).toHaveCount(2);

    // Drag "Newcomer" deep into the LEFT editor gutter — far outside any column's
    // content, where the cursor resolves to the full-width column_list holder.
    // This is the bug: once columns exist, that outer margin used to stop acting
    // as a new-column dropzone. It must prepend a column at the row's START.
    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Newcomer' });
    await source.hover();
    await expect(page.locator(SETTINGS_BUTTON)).toBeVisible();
    await performColumnListMarginDrop(page, page.locator(SETTINGS_BUTTON), 'left');

    await expect(page.locator('[data-blok-column]')).toHaveCount(3);

    // The new column is the FIRST direct child of the row (prepended), and holds
    // the dropped block.
    const firstColumnText = await page.evaluate(() => {
      const first = document.querySelector('[data-blok-columns] > [data-blok-element]');

      return first?.textContent ?? '';
    });
    expect(firstColumnText).toContain('Newcomer');

    const saved = await saveBlok(page);
    expect(saved.blocks.filter(b => b.type === 'column')).toHaveLength(3);
    expect(saved.blocks.find(b => b.id === 'newcomer')?.parent).toBeDefined();
  });

  test('dropping in the far-right editor margin beside existing columns appends a new column', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a'] },
        { id: 'a', type: 'paragraph', data: { text: 'Col A' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b'] },
        { id: 'b', type: 'paragraph', data: { text: 'Col B' }, parent: 'c2' },
        { id: 'newcomer', type: 'paragraph', data: { text: 'Newcomer' } },
      ],
    });

    await expect(page.locator('[data-blok-column]')).toHaveCount(2);

    // Drop in the RIGHT editor gutter → append a column at the row's END.
    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Newcomer' });
    await source.hover();
    await expect(page.locator(SETTINGS_BUTTON)).toBeVisible();
    await performColumnListMarginDrop(page, page.locator(SETTINGS_BUTTON), 'right');

    await expect(page.locator('[data-blok-column]')).toHaveCount(3);

    // The new column is the LAST direct child of the row (appended).
    const lastColumnText = await page.evaluate(() => {
      const columns = document.querySelectorAll('[data-blok-columns] > [data-blok-element]');

      return columns[columns.length - 1]?.textContent ?? '';
    });
    expect(lastColumnText).toContain('Newcomer');

    const saved = await saveBlok(page);
    expect(saved.blocks.filter(b => b.type === 'column')).toHaveLength(3);
    expect(saved.blocks.find(b => b.id === 'newcomer')?.parent).toBeDefined();
  });

  test('drag-beside adds a third AND fourth column as direct siblings in the row, never nested inside a column', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a'] },
        { id: 'a', type: 'paragraph', data: { text: 'Col A' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b'] },
        { id: 'b', type: 'paragraph', data: { text: 'Col B' }, parent: 'c2' },
        { id: 'third', type: 'paragraph', data: { text: 'Third' } },
        { id: 'fourth', type: 'paragraph', data: { text: 'Fourth' } },
      ],
    });

    // The number of column wrappers mounted as DIRECT children of the columns
    // row. The LIVE DOM is the source of truth here: the saved model can report
    // the right column count while the holders are physically nested INSIDE a
    // sibling column — the divergence that let the original bug ship. A nested
    // column is not a direct row child, so this count stays behind the model.
    const directRowColumns = (): Promise<number> =>
      page.evaluate(() =>
        // Direct-child block holders of the row only — a column nested inside a
        // sibling column is a DESCENDANT, not a direct child, so it does not
        // count here even though it still renders a [data-blok-column] wrapper.
        document.querySelectorAll('[data-blok-columns] > [data-blok-element]').length
      );

    await expect(page.locator('[data-blok-column]')).toHaveCount(2);
    expect(await directRowColumns()).toBe(2);

    // Add a THIRD column by dropping a root block on the right edge of Col B.
    const handle = page.locator(SETTINGS_BUTTON);
    const third = page.getByTestId('block-wrapper').filter({ hasText: 'Third' });

    await third.hover();
    await expect(handle).toBeVisible();
    await performSideDrop(
      page,
      handle,
      page.getByTestId('block-wrapper').filter({ hasText: 'Col B' }).last(),
      'right'
    );

    await expect(page.locator('[data-blok-column]')).toHaveCount(3);
    // REGRESSION: the new column must be a DIRECT child of the row, not nested
    // inside Col A. Before the fix this stayed at 2 (the third column's holder
    // was stranded inside the first column's container).
    expect(await directRowColumns()).toBe(3);
    // The old columns shrink for 200ms; measure the next target once they settle.
    await expect(page.locator('[data-blok-column-drop-animating]')).toHaveCount(0);

    // Add a FOURTH column the same way. This only works if the third column is a
    // real last-column sibling in the DOM — the right-edge side-drop detector is
    // DOM-driven (isLastColumnChild walks holder siblings), so a nested third
    // column makes the fourth drop fall back to stacking INTO a column instead.
    const fourth = page.getByTestId('block-wrapper').filter({ hasText: 'Fourth' });

    await fourth.hover();
    await expect(handle).toBeVisible();
    await performSideDrop(
      page,
      handle,
      page.getByTestId('block-wrapper').filter({ hasText: 'Third' }).last(),
      'right'
    );

    await expect(page.locator('[data-blok-column]')).toHaveCount(4);
    expect(await directRowColumns()).toBe(4);

    // The saved model agrees: four columns, each dragged block now parented.
    const saved = await saveBlok(page);
    expect(saved.blocks.filter(b => b.type === 'column')).toHaveLength(4);
    expect(saved.blocks.find(b => b.id === 'third')?.parent).toBeDefined();
    expect(saved.blocks.find(b => b.id === 'fourth')?.parent).toBeDefined();
  });

  test('drag-beside rebuilds a resize handle between every adjacent column pair', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a'] },
        { id: 'a', type: 'paragraph', data: { text: 'Col A' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b'] },
        { id: 'b', type: 'paragraph', data: { text: 'Col B' }, parent: 'c2' },
        { id: 'third', type: 'paragraph', data: { text: 'Third' } },
        { id: 'fourth', type: 'paragraph', data: { text: 'Fourth' } },
      ],
    });

    const resizers = page.getByTestId('column-resizer');
    const handle = page.locator(SETTINGS_BUTTON);

    // Baseline: 2 columns -> 1 separator.
    await expect(page.locator('[data-blok-column]')).toHaveCount(2);
    await expect(resizers).toHaveCount(1);

    // Add a THIRD column by dropping a root block on the right edge of Col B.
    await page.getByTestId('block-wrapper').filter({ hasText: 'Third' }).hover();
    await expect(handle).toBeVisible();
    await performSideDrop(
      page,
      handle,
      page.getByTestId('block-wrapper').filter({ hasText: 'Col B' }).last(),
      'right'
    );

    await expect(page.locator('[data-blok-column]')).toHaveCount(3);
    // REGRESSION: drag-beside reparents but never re-rendered the column_list,
    // so the new column got NO separator. 3 columns must have 2 separators.
    await expect(resizers).toHaveCount(2);
    // The old columns shrink for 200ms; measure the next target once they settle.
    await expect(page.locator('[data-blok-column-drop-animating]')).toHaveCount(0);

    // Add a FOURTH column the same way.
    await page.getByTestId('block-wrapper').filter({ hasText: 'Fourth' }).hover();
    await expect(handle).toBeVisible();
    await performSideDrop(
      page,
      handle,
      page.getByTestId('block-wrapper').filter({ hasText: 'Third' }).last(),
      'right'
    );

    await expect(page.locator('[data-blok-column]')).toHaveCount(4);
    // 4 columns must have 3 separators, one between each adjacent pair.
    await expect(resizers).toHaveCount(3);

    // Every separator sits BETWEEN two column holders (never at an edge), so the
    // row alternates column, resizer, column, resizer, ... A handle stranded at
    // the start/end would mean a pairing bug.
    const rowChildClasses = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-blok-columns] > *')).map(el => {
        if (el.hasAttribute('data-blok-column-resizer')) {
          return 'resizer';
        }

        const isColumn = el.hasAttribute('data-blok-column') || el.querySelector('[data-blok-column]') !== null;

        return isColumn ? 'column' : 'other';
      })
    );

    expect(rowChildClasses).toEqual(['column', 'resizer', 'column', 'resizer', 'column', 'resizer', 'column']);
  });

  test('drag-beside that wraps two root blocks builds a resize handle between the pair', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'one', type: 'paragraph', data: { text: 'One' } },
        { id: 'two', type: 'paragraph', data: { text: 'Two' } },
      ],
    });

    const handle = page.locator(SETTINGS_BUTTON);

    // Drop "Two" on the right edge of "One" to wrap both in a fresh column_list.
    await page.getByTestId('block-wrapper').filter({ hasText: 'Two' }).hover();
    await expect(handle).toBeVisible();
    await performSideDrop(
      page,
      handle,
      page.getByTestId('block-wrapper').filter({ hasText: 'One' }).last(),
      'right'
    );

    await expect(page.locator('[data-blok-column]')).toHaveCount(2);
    // REGRESSION: a from-scratch drag-beside wrap rendered the column_list before
    // its columns existed (noSeed), so no separator was ever built. 2 columns
    // must have 1 separator.
    await expect(page.getByTestId('column-resizer')).toHaveCount(1);
  });

  test('adding a column re-splits the row evenly even after a prior resize', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a'] },
        { id: 'a', type: 'paragraph', data: { text: 'Col A' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b'] },
        { id: 'b', type: 'paragraph', data: { text: 'Col B' }, parent: 'c2' },
        { id: 'newcomer', type: 'paragraph', data: { text: 'Newcomer' } },
      ],
    });

    // Make the two columns uneven by dragging the separator right.
    const resizer = page.getByTestId('column-resizer').first();
    const box = await resizer.boundingBox();

    if (!box) {
      throw new Error('resizer not found');
    }

    const centerY = box.y + box.height / 2;
    const startX = box.x + box.width / 2;

    await page.mouse.move(startX, centerY);
    await page.mouse.down();
    await page.mouse.move(startX + 140, centerY, { steps: 8 });
    await page.mouse.up();

    const columns = page.locator('[data-blok-column]');
    const unevenWidths = await columns.evaluateAll(els =>
      els.map(el => el.getBoundingClientRect().width)
    );

    // Precondition: the resize made them genuinely uneven.
    expect(Math.abs(unevenWidths[0] - unevenWidths[1])).toBeGreaterThan(80);

    // Now drag a root block beside Col B to add a third column.
    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Newcomer' });
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();

    const target = page.getByTestId('block-wrapper').filter({ hasText: 'Col B' }).last();
    await performSideDrop(page, handle, target, 'right');

    await expect(columns).toHaveCount(3);

    // All three columns are now even again. Poll: the new column plays a
    // 200ms enter animation (flex-grow 0 → 1), so widths settle only after it
    // finishes. Polling also stays robust under prefers-reduced-motion, where
    // animationend never fires.
    await expect
      .poll(async () => {
        const evenWidths = await columns.evaluateAll(els =>
          els.map(el => el.getBoundingClientRect().width)
        );

        return Math.max(...evenWidths) - Math.min(...evenWidths);
      })
      .toBeLessThan(8);

    // The even split persists: no column keeps a custom widthRatio.
    const saved = await saveBlok(page);
    const withRatio = saved.blocks.filter(
      b => b.type === 'column' && (b.data as { widthRatio?: number }).widthRatio !== undefined
    );

    expect(withRatio).toHaveLength(0);

    // The shared document drops it too, after the drop glide, or other tabs keep the old widths.
    const docRatios = await page.evaluate(() =>
      (window.blokInstance as unknown as {
        module: { yjsManager: { toJSON: () => Array<{ type: string; data?: { widthRatio?: number } }> } };
      }).module.yjsManager.toJSON()
        .filter(b => b.type === 'column')
        .map(b => b.data?.widthRatio)
    );

    expect(docRatios).toEqual([undefined, undefined, undefined]);
  });

  test('side-drop indicator spans the column row (USER 2026-12-15)', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        // Short column: a single line.
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['short'] },
        { id: 'short', type: 'paragraph', data: { text: 'Short' }, parent: 'c1' },
        // Tall column: several blocks, so the row is much taller than 'short'.
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['t1', 't2', 't3', 't4'] },
        { id: 't1', type: 'paragraph', data: { text: 'Tall line one' }, parent: 'c2' },
        { id: 't2', type: 'paragraph', data: { text: 'Tall line two' }, parent: 'c2' },
        { id: 't3', type: 'paragraph', data: { text: 'Tall line three' }, parent: 'c2' },
        { id: 't4', type: 'paragraph', data: { text: 'Tall line four' }, parent: 'c2' },
        { id: 'newcomer', type: 'paragraph', data: { text: 'Newcomer' } },
      ],
    });

    const rowHeight = await page.getByTestId('column-list').first().evaluate(
      el => el.getBoundingClientRect().height
    );
    const shortHolder = page.getByTestId('block-wrapper').filter({ hasText: 'Short' }).last();
    const shortBox = await shortHolder.boundingBox();
    const contentBox = await shortHolder.locator('[data-blok-element-content]').first().boundingBox();

    if (!shortBox || !contentBox) {
      throw new Error('missing bounding box');
    }

    // The row is meaningfully taller than the short block (precondition).
    expect(rowHeight).toBeGreaterThan(shortBox.height + 40);

    // Drag the root "Newcomer" just left of the short first column (Notion's
    // side zone is outside the block), then inspect the live indicator.
    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Newcomer' });
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();
    const sourceBox = await handle.boundingBox();

    if (!sourceBox) {
      throw new Error('missing handle box');
    }

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(contentBox.x - 40, shortBox.y + shortBox.height / 2, { steps: 15 });

    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
      { timeout: 2000 }
    );

    // The short block's holder carries the left-side indicator, and its ::before
    // bar spans the column row.
    const indicator = await shortHolder.evaluate(el => {
      const before = getComputedStyle(el, '::before');

      return {
        edge: el.getAttribute('data-drop-indicator'),
        beforeHeight: parseFloat(before.height),
      };
    });

    await page.mouse.up();

    expect(indicator.edge).toBe('left');
    // As tall as the row, no overhang, like Notion's (56eeb6fdd5, USER 2026-12-15).
    expect(Math.abs(indicator.beforeHeight - rowHeight)).toBeLessThan(8);
  });

  test('dropping a block on the inter-column gutter inserts a new column between the two columns', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a'] },
        { id: 'a', type: 'paragraph', data: { text: 'Col A' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b'] },
        { id: 'b', type: 'paragraph', data: { text: 'Col B' }, parent: 'c2' },
        { id: 'newcomer', type: 'paragraph', data: { text: 'Newcomer' } },
      ],
    });

    const columns = page.locator('[data-blok-column]');
    await expect(columns).toHaveCount(2);

    // Drop "Newcomer" squarely on the resize separator dividing the two columns —
    // the natural "between columns" gesture.
    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Newcomer' });
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();
    const sourceBox = await handle.boundingBox();

    const resizer = page.getByTestId('column-resizer').first();
    const gutterBox = await resizer.boundingBox();

    if (!sourceBox || !gutterBox) {
      throw new Error('missing bounding box for gutter drop');
    }

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    // Notion's between-column strip lies past the left column and before the right column's 27px line band.
    await page.mouse.move(gutterBox.x + 8, gutterBox.y + gutterBox.height / 2, { steps: 15 });
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
      { timeout: 2000 }
    );
    await page.mouse.up();
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true',
      { timeout: 2000 }
    );

    // The drop motion (ghost settle) finishes before assertions run.
    await page.waitForFunction(
      () => document.querySelector('[data-blok-testid="drag-preview"]') === null,
      { timeout: 2000 }
    );

    await expect(columns).toHaveCount(3);

    // REGRESSION: the new column must be DOM-mounted as a sibling of c1/c2 inside
    // the column row — NOT physically nested inside the left column. The saved
    // model can read "between" while the holder is actually mounted inside c1
    // (the flat-index insert anchors on the nested predecessor and the reparent
    // re-mount is then skipped), which renders the block INSIDE the left column.
    // Assert the live DOM, not just save().
    const domColumnOrder = await page.evaluate(() => {
      const row = document.querySelector('[data-blok-columns]');

      if (!row) {
        return null;
      }

      // Direct-child column holders only (skip the resize separators).
      return Array.from(row.children)
        .filter((el): el is HTMLElement => el instanceof HTMLElement && el.matches('[data-blok-element]'))
        .map((holder): string => {
          const text = holder.textContent ?? '';

          if (text.includes('Col A')) {
            return 'c1';
          }

          if (text.includes('Col B')) {
            return 'c2';
          }

          return text.includes('Newcomer') ? 'new' : '?';
        });
    });

    expect(domColumnOrder).toEqual(['c1', 'new', 'c2']);

    // The new column lands BETWEEN the originals in the saved model too: column
    // document order is [c1, <new>, c2], Newcomer the sole child of the middle.
    const saved = await saveBlok(page);
    const columnOrder = saved.blocks.filter(b => b.type === 'column').map(b => b.id);
    const newcomerParent = saved.blocks.find(b => b.id === 'newcomer')?.parent;

    expect(columnOrder).toHaveLength(3);
    expect(newcomerParent).toBe(columnOrder[1]);
    expect(columnOrder[0]).toBe('c1');
    expect(columnOrder[2]).toBe('c2');
  });

  test('dropping at a non-outer column edge stacks into that column (between-insertion is gutter-only)', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'desc', type: 'paragraph', data: { text: 'Description root' } },
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a'] },
        { id: 'a', type: 'paragraph', data: { text: 'Col A' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b'] },
        { id: 'b', type: 'paragraph', data: { text: 'Col B' }, parent: 'c2' },
      ],
    });

    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Description root' });
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();
    const sourceBox = await handle.boundingBox();

    // Right edge of Col A's content box — an INNER edge (between A and B). This is
    // NOT an outer edge of the row, so it no longer creates a column; it stacks
    // INTO Col A. A new column between A and B is reachable only via the gutter
    // separator (covered by the gutter test). This removes the horizontal/vertical
    // indicator flip the user reported as "two drop lines".
    const aContent = await page.getByTestId('block-wrapper').filter({ hasText: 'Col A' }).last()
      .locator('[data-blok-element-content]').first().boundingBox();

    if (!sourceBox || !aContent) {
      throw new Error('missing bounding box');
    }

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(aContent.x + aContent.width - 4, aContent.y + aContent.height / 2, { steps: 18 });
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
      { timeout: 2000 }
    );
    await page.mouse.up();
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true',
      { timeout: 2000 }
    );

    // The drop motion (ghost settle) finishes before assertions run.
    await page.waitForFunction(
      () => document.querySelector('[data-blok-testid="drag-preview"]') === null,
      { timeout: 2000 }
    );

    const saved = await saveBlok(page);
    const columnOrder = saved.blocks.filter(b => b.type === 'column').map(b => b.id);
    const descParent = saved.blocks.find(b => b.id === 'desc')?.parent;

    // NO new column — still exactly two; the source stacked INTO column A (c1).
    expect(columnOrder).toEqual(['c1', 'c2']);
    expect(descParent).toBe('c1');

    // LIVE DOM: "Description root" is mounted inside the FIRST column (index 0).
    const membership = await domColumnMembership(page);
    expect(membership['Description root']).toBe(0);
  });

  test('puts the between-columns bar 4px left of the next column block box, as Notion does', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a'] },
        { id: 'a', type: 'paragraph', data: { text: 'Col A' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b'] },
        { id: 'b', type: 'paragraph', data: { text: 'Col B' }, parent: 'c2' },
        { id: 'newcomer', type: 'paragraph', data: { text: 'Newcomer' } },
      ],
    });

    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Newcomer' });
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();
    const sourceBox = await handle.boundingBox();

    const resizer = page.getByTestId('column-resizer').first();
    const gutterBox = await resizer.boundingBox();

    if (!sourceBox || !gutterBox) {
      throw new Error('missing bounding box');
    }

    const stripX = gutterBox.x + 8;

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(stripX, gutterBox.y + gutterBox.height / 2, { steps: 15 });
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
      { timeout: 2000 }
    );

    // Notion: the bar is 4px wide and ends 4px before the next column's block
    // box, which is 6px out of its content box.
    const bar = await page.evaluate(() => {
      const el = document.querySelector('[data-drop-indicator="left"]');
      const content = el?.querySelector('[data-blok-element-content]');

      if (!(el instanceof HTMLElement) || !(content instanceof HTMLElement)) {
        return null;
      }

      const probe = document.createElement('div');
      const before = getComputedStyle(el, '::before');

      probe.style.cssText = `position:absolute;left:${before.left};width:${before.width};top:0;height:1px;transform:${before.transform}`;
      el.appendChild(probe);

      const right = probe.getBoundingClientRect().right;

      probe.remove();

      return { right, nextLeft: content.getBoundingClientRect().left };
    });

    await page.mouse.up();

    // Notion: the bar is 4px wide and its outer edge sits 8px left of the next
    // column's content box (right edge 4px left of content).
    expect(bar).not.toBeNull();
    expect(Math.abs((bar?.nextLeft ?? 0) - 4 - (bar?.right ?? 0))).toBeLessThan(1);
  });

  test('the between-column indicator stays on ONE anchor while the cursor is on the gutter (no flicker)', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a'] },
        { id: 'a', type: 'paragraph', data: { text: 'Col A' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b'] },
        { id: 'b', type: 'paragraph', data: { text: 'Col B' }, parent: 'c2' },
        { id: 'newcomer', type: 'paragraph', data: { text: 'Newcomer' } },
      ],
    });

    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Newcomer' });
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();
    const sourceBox = await handle.boundingBox();

    const resizer = page.getByTestId('column-resizer').first();
    const gutterBox = await resizer.boundingBox();

    if (!sourceBox || !gutterBox) {
      throw new Error('missing bounding box');
    }

    const midY = gutterBox.y + gutterBox.height / 2;

    // Sample the single drop indicator: its count and the left edge of the holder
    // it sits on (so two different anchors would report different positions).
    const sampleIndicator = async (): Promise<{ count: number; left: number | null; edge: string | null }> =>
      page.evaluate(() => {
        const els = document.querySelectorAll('[data-drop-indicator]');
        const el = els[0] as HTMLElement | undefined;
        const rect = el?.getBoundingClientRect();

        return {
          count: els.length,
          left: rect ? Math.round(rect.left) : null,
          edge: el?.getAttribute('data-drop-indicator') ?? null,
        };
      });

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();

    // Near the LEFT edge of the between-column strip.
    await page.mouse.move(gutterBox.x + 4, midY, { steps: 10 });
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
      { timeout: 2000 }
    );
    const nearLeft = await sampleIndicator();

    // Near the RIGHT edge of the between-column strip (before the next column's 27px line band).
    await page.mouse.move(gutterBox.x + 14, midY, { steps: 10 });
    const nearRight = await sampleIndicator();

    await page.mouse.up();

    // While the cursor is on the gutter the between-column insertion is a single,
    // stable vertical line: one indicator, same 'left' edge, same anchor position
    // (within a px) — the line doesn't jump as the cursor moves across the gutter.
    expect(nearLeft.count).toBe(1);
    expect(nearRight.count).toBe(1);
    expect(nearLeft.edge).toBe('left');
    expect(nearRight.edge).toBe('left');
    expect(Math.abs((nearLeft.left ?? 0) - (nearRight.left ?? 0))).toBeLessThan(2);
  });

  test('hides the resize handle during a block drag so only ONE indicator shows in the gutter', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a'] },
        { id: 'a', type: 'paragraph', data: { text: 'Col A' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b'] },
        { id: 'b', type: 'paragraph', data: { text: 'Col B' }, parent: 'c2' },
        { id: 'newcomer', type: 'paragraph', data: { text: 'Newcomer' } },
      ],
    });

    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Newcomer' });
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();
    const sourceBox = await handle.boundingBox();

    const resizer = page.getByTestId('column-resizer').first();
    const gutterBox = await resizer.boundingBox();

    if (!sourceBox || !gutterBox) {
      throw new Error('missing bounding box for gutter drag');
    }

    // Drag onto the gutter and pause mid-drag to inspect what's drawn there.
    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(gutterBox.x + gutterBox.width / 2, gutterBox.y + gutterBox.height / 2, { steps: 18 });
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
      { timeout: 2000 }
    );

    const drawn = await page.evaluate(() => {
      const indicators = document.querySelectorAll('[data-drop-indicator]').length;
      const handleOpacities = Array.from(document.querySelectorAll('[data-blok-column-resizer]'))
        .map(el => getComputedStyle(el, '::before').opacity);

      return { indicators, handleOpacities };
    });

    await page.mouse.up();

    // Exactly one drop indicator, and NO resize handle is revealed during the drag —
    // otherwise the gray handle bar reads as a second drop target beside the blue one.
    expect(drawn.indicators).toBe(1);
    expect(drawn.handleOpacities.every(o => o === '0')).toBe(true);
  });

  test('dragging a column child to a root position moves it out of the column', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'top', type: 'paragraph', data: { text: 'Top root' } },
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a1', 'a2'] },
        { id: 'a1', type: 'paragraph', data: { text: 'A one' }, parent: 'c1' },
        { id: 'a2', type: 'paragraph', data: { text: 'A two' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b1'] },
        { id: 'b1', type: 'paragraph', data: { text: 'B one' }, parent: 'c2' },
      ],
    });

    // Drag "A two" (inside column c1) to the bottom edge of the root "Top root".
    // .last() = the innermost wrapper (the paragraph itself).
    const source = page.getByTestId('block-wrapper').filter({ hasText: 'A two' }).last();
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();

    const sourceBox = await handle.boundingBox();
    const target = page.getByTestId('block-wrapper').filter({ hasText: 'Top root' });
    const targetBox = await target.boundingBox();

    if (!sourceBox || !targetBox) {
      throw new Error('missing bounding box');
    }

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    // Drop at the bottom edge (vertical drop) of the root block, horizontal center
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height - 1, { steps: 15 });
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
      { timeout: 2000 }
    );
    await page.mouse.up();
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true',
      { timeout: 2000 }
    );

    // The drop motion (ghost settle) finishes before assertions run.
    await page.waitForFunction(
      () => document.querySelector('[data-blok-testid="drag-preview"]') === null,
      { timeout: 2000 }
    );

    const saved = await saveBlok(page);
    // A two left the column → now at root (no parent), c1 keeps A one
    expect(saved.blocks.find(b => b.id === 'a2')?.parent).toBeUndefined();
    expect(saved.blocks.find(b => b.id === 'a1')?.parent).toBe('c1');

    // LIVE DOM: A two's holder must physically leave the column and sit at the
    // workingArea root — not stay stranded inside the column (model-vs-DOM
    // divergence). A one stays in the first column.
    const aTwoAtRoot = await page.evaluate(() => {
      const holders = Array.from(document.querySelectorAll('[data-blok-element]'));
      const aTwo = holders.find(h => (h.textContent ?? '').includes('A two'));

      if (!(aTwo instanceof HTMLElement)) {
        return false;
      }

      return aTwo.closest('[data-blok-column]') === null;
    });
    expect(aTwoAtRoot).toBe(true);
    expect(await domColumnMembership(page)).not.toHaveProperty('A two');
  });

  test('dragging a column child into a root gap between two root blocks lands it at root, in order', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'head', type: 'paragraph', data: { text: 'Heading root' } },
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a1'] },
        { id: 'a1', type: 'paragraph', data: { text: 'A one' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b1'] },
        { id: 'b1', type: 'paragraph', data: { text: 'Movable b' }, parent: 'c2' },
        { id: 'tail', type: 'paragraph', data: { text: 'Tail root' } },
      ],
    });

    // Drag "Movable b" (in column c2) to the bottom edge of "Heading root" — the
    // root gap between the heading and the column_list, exactly as in the report.
    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Movable b' }).last();
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();
    const sourceBox = await handle.boundingBox();
    const target = page.getByTestId('block-wrapper').filter({ hasText: 'Heading root' });
    const targetBox = await target.boundingBox();

    if (!sourceBox || !targetBox) {
      throw new Error('missing bounding box');
    }

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height - 1, { steps: 18 });
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
      { timeout: 2000 }
    );
    await page.mouse.up();
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true',
      { timeout: 2000 }
    );

    // The drop motion (ghost settle) finishes before assertions run.
    await page.waitForFunction(
      () => document.querySelector('[data-blok-testid="drag-preview"]') === null,
      { timeout: 2000 }
    );

    const saved = await saveBlok(page);
    // Model: "Movable b" left c2 for root, emptying c2. c2 deletes itself, leaving
    // c1 as the sole column — which collapses the whole list, promoting "A one" to
    // root. Both blocks end up at root; no column / column_list survives.
    expect(saved.blocks.find(b => b.id === 'b1')?.parent).toBeUndefined();
    expect(saved.blocks.find(b => b.id === 'a1')?.parent ?? null).toBeNull();
    expect(saved.blocks.filter(b => b.type === 'column' || b.type === 'column_list')).toHaveLength(0);

    // LIVE DOM: both former column children are now direct workingArea children,
    // ordered head → moved "Movable b" → promoted "A one" → tail.
    const domRootOrder = await page.evaluate(() => {
      const workingArea = document.querySelector('[data-blok-redactor]');

      if (!(workingArea instanceof HTMLElement)) {
        return null;
      }

      return Array.from(workingArea.children)
        .filter((el): el is HTMLElement => el instanceof HTMLElement && el.matches('[data-blok-element]'))
        .map((holder): string => {
          const text = (holder.textContent ?? '').trim();
          if (text.startsWith('Heading root')) { return 'head'; }
          if (text.startsWith('Movable b')) { return 'moved'; }
          if (text.startsWith('Tail root')) { return 'tail'; }

          return text.includes('A one') ? 'aone' : '?';
        });
    });

    expect(domRootOrder).not.toBeNull();
    expect(domRootOrder).toEqual(['head', 'moved', 'aone', 'tail']);
    expect(await domColumnMembership(page)).toEqual({});
  });

  test('dropping over a column body center stacks the block inside that column (no new column)', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'desc', type: 'paragraph', data: { text: 'Intro root' } },
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a'] },
        { id: 'a', type: 'paragraph', data: { text: 'Plan stuff here' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b'] },
        { id: 'b', type: 'paragraph', data: { text: 'Build stuff here' }, parent: 'c2' },
      ],
    });

    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Intro root' });
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();
    const sourceBox = await handle.boundingBox();

    // Dead center of Col A's content body — the user's "drop into this column"
    // gesture. Only the narrow left/right edges create a new column; the body
    // center must ADD the block into Col A, not spawn a new column.
    const aContent = await page.getByTestId('block-wrapper').filter({ hasText: 'Plan stuff here' }).last()
      .locator('[data-blok-element-content]').first().boundingBox();

    if (!sourceBox || !aContent) {
      throw new Error('missing bounding box');
    }

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    // Horizontal center, vertical middle — squarely in the body, away from the
    // edge side-zones, so the block stacks into the column it was dropped on.
    await page.mouse.move(aContent.x + aContent.width / 2, aContent.y + aContent.height / 2, { steps: 18 });
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
      { timeout: 2000 }
    );
    await page.mouse.up();
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true',
      { timeout: 2000 }
    );

    // The drop motion (ghost settle) finishes before assertions run.
    await page.waitForFunction(
      () => document.querySelector('[data-blok-testid="drag-preview"]') === null,
      { timeout: 2000 }
    );

    const saved = await saveBlok(page);
    const columnOrder = saved.blocks.filter(b => b.type === 'column').map(b => b.id);
    const descParent = saved.blocks.find(b => b.id === 'desc')?.parent;

    // No new column — still exactly two; the source joined column c1 (the column
    // it was dropped on), it did NOT spawn a third column between A and B.
    expect(columnOrder).toEqual(['c1', 'c2']);
    expect(descParent).toBe('c1');

    // LIVE DOM: "Intro root" is mounted inside the FIRST column (index 0), beside
    // "Plan stuff here".
    const membership = await domColumnMembership(page);
    expect(membership['Intro root']).toBe(0);
    expect(membership['Plan stuff here']).toBe(0);
  });

  /**
   * Reports, for every block holder mounted inside a [data-blok-column] wrapper,
   * which enclosing column holder it lives in — keyed by the block's text. Proves
   * the LIVE DOM placement, not just the saved model (the divergence that let a
   * "model-correct, DOM-wrong" column bug pass every prior test).
   */
  const domColumnMembership = async (page: Page): Promise<Record<string, number>> => {
    return await page.evaluate(() => {
      const columnHolders = Array.from(document.querySelectorAll('[data-blok-columns] > [data-blok-element]'));
      const membership: Record<string, number> = {};

      document.querySelectorAll('[data-blok-column] [data-blok-element]').forEach((holder) => {
        const ownColumn = holder.closest('[data-blok-column]')?.closest('[data-blok-element]');

        if (!(ownColumn instanceof HTMLElement)) {
          return;
        }
        const columnIndex = columnHolders.indexOf(ownColumn);
        const text = (holder.textContent ?? '').trim();

        if (text.length > 0 && columnIndex !== -1) {
          membership[text] = columnIndex;
        }
      });

      return membership;
    });
  };

  test('dropping a root block on a column block edge stacks it inside that column (into a column)', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'top', type: 'paragraph', data: { text: 'Loner root' } },
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a1'] },
        { id: 'a1', type: 'paragraph', data: { text: 'A one' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b1'] },
        { id: 'b1', type: 'paragraph', data: { text: 'B one' }, parent: 'c2' },
      ],
    });

    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Loner root' });
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();
    const sourceBox = await handle.boundingBox();

    // The bottom edge of "B one" (last block in column c2). The thin top/bottom
    // reorder margin of a column block is the "stack inside this column" zone.
    const bContent = await page.getByTestId('block-wrapper').filter({ hasText: 'B one' }).last()
      .locator('[data-blok-element-content]').first().boundingBox();

    if (!sourceBox || !bContent) {
      throw new Error('missing bounding box');
    }

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(bContent.x + bContent.width / 2, bContent.y + bContent.height - 1, { steps: 18 });
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
      { timeout: 2000 }
    );
    await page.mouse.up();
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true',
      { timeout: 2000 }
    );

    // The drop motion (ghost settle) finishes before assertions run.
    await page.waitForFunction(
      () => document.querySelector('[data-blok-testid="drag-preview"]') === null,
      { timeout: 2000 }
    );

    const saved = await saveBlok(page);
    const columnOrder = saved.blocks.filter(b => b.type === 'column').map(b => b.id);

    // Still exactly two columns — the block joined c2, it did NOT create a third.
    expect(columnOrder).toEqual(['c1', 'c2']);
    expect(saved.blocks.find(b => b.id === 'top')?.parent).toBe('c2');
    expect(saved.blocks.find(b => b.id === 'b1')?.parent).toBe('c2');

    // LIVE DOM: "Loner root" is mounted inside the SECOND column (index 1), beside B one.
    const membership = await domColumnMembership(page);
    expect(membership['Loner root']).toBe(1);
    expect(membership['B one']).toBe(1);
  });

  test('dropping a root block into the empty space below a short column extends that column, as Notion does', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    // c1 holds two blocks (tall); c2 holds one (short). The column_list equalises
    // row height, so c2's holder stretches BELOW "B one". Notion reads that empty
    // space as the end of c2.
    await createBlok(page, {
      blocks: [
        { id: 'top', type: 'paragraph', data: { text: 'Loner root' } },
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a1', 'a2'] },
        { id: 'a1', type: 'paragraph', data: { text: 'A one' }, parent: 'c1' },
        { id: 'a2', type: 'paragraph', data: { text: 'A two — a longer second line so column one is clearly taller' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b1'] },
        { id: 'b1', type: 'paragraph', data: { text: 'B one' }, parent: 'c2' },
      ],
    });

    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Loner root' });
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();
    const sourceBox = await handle.boundingBox();

    // Second column holder rect, read via the DOM (a Playwright locator with a
    // `>` combinator would be a raw CSS selector — disallowed in these tests).
    const c2Holder = await page.evaluate(() => {
      const holders = Array.from(document.querySelectorAll('[data-blok-columns] > [data-blok-element]'));
      const rect = holders[1]?.getBoundingClientRect();

      return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
    });
    const b1Content = await page.getByTestId('block-wrapper').filter({ hasText: 'B one' }).last()
      .locator('[data-blok-element-content]').first().boundingBox();

    if (!sourceBox || !c2Holder || !b1Content) {
      throw new Error('missing bounding box');
    }

    // Aim at the horizontal center of c2, vertically in the EMPTY gap between the
    // bottom of "B one" and the bottom of the (stretched) column holder.
    const gapY = (b1Content.y + b1Content.height + c2Holder.y + c2Holder.height) / 2;
    const targetX = c2Holder.x + c2Holder.width / 2;

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetX, gapY, { steps: 18 });
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
      { timeout: 2000 }
    );

    // ONE drop indicator while hovering the empty gap — never a second anchor.
    expect(await page.locator('[data-drop-indicator]').count()).toBe(1);

    await page.mouse.up();
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true',
      { timeout: 2000 }
    );

    // The drop motion (ghost settle) finishes before assertions run.
    await page.waitForFunction(
      () => document.querySelector('[data-blok-testid="drag-preview"]') === null,
      { timeout: 2000 }
    );

    const saved = await saveBlok(page);
    const columnOrder = saved.blocks.filter(b => b.type === 'column').map(b => b.id);

    // Notion extends the short column: no new column, and the block lands at the
    // end of c2. The row's last 12px still drop below the whole layout.
    expect(columnOrder).toEqual(['c1', 'c2']);
    expect(saved.blocks.find(b => b.id === 'top')?.parent).toBe('c2');

    const membership = await domColumnMembership(page);
    expect(membership['Loner root']).toBe(1);
    expect(membership['B one']).toBe(1);
  });

  test('dropping on the separator in the empty gap below a short column drops it at ROOT below the columns (no new column, no nesting)', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    // c1 holds one block (short); c2 holds two (tall). The column_list equalises
    // row height, so the resize separator — which spans the FULL row — runs down
    // past the bottom of c1's only block, through c1's empty gap. A drop on that
    // lower strip lands in the "below the columns" dead zone: it must go to page
    // ROOT below the whole column_list — never insert a NEW column and never nest
    // into c1 (the reported "stuck in the first column" bug).
    await createBlok(page, {
      blocks: [
        { id: 'top', type: 'paragraph', data: { text: 'Loner root' } },
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a1'] },
        { id: 'a1', type: 'paragraph', data: { text: 'A one' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b1', 'b2'] },
        { id: 'b1', type: 'paragraph', data: { text: 'B one' }, parent: 'c2' },
        { id: 'b2', type: 'paragraph', data: { text: 'B two — a longer second line so column two is clearly taller' }, parent: 'c2' },
      ],
    });

    const source = page.getByTestId('block-wrapper').filter({ hasText: 'Loner root' });
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();
    const sourceBox = await handle.boundingBox();

    // The resize separator rect and c1's only block content bottom, read via the
    // DOM (a `>`-combinator locator would be a raw CSS selector, disallowed here).
    const resizer = await page.evaluate(() => {
      const rez = document.querySelector('[data-blok-column-resizer]');
      const rect = rez?.getBoundingClientRect();

      return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height, bottom: rect.bottom } : null;
    });
    const aContent = await page.getByTestId('block-wrapper').filter({ hasText: 'A one' }).last()
      .locator('[data-blok-element-content]').first().boundingBox();

    if (!sourceBox || !resizer || !aContent) {
      throw new Error('missing bounding box');
    }

    // Aim at the horizontal center of the separator, vertically in the gap BELOW
    // c1's block ("A one") but still within the (taller) row.
    const targetX = resizer.x + resizer.width / 2;
    const targetY = (aContent.y + aContent.height + resizer.bottom) / 2;

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetX, targetY, { steps: 18 });
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
      { timeout: 2000 }
    );

    // ONE horizontal drop indicator (stack into c1) — never a vertical new-column bar.
    expect(await page.locator('[data-drop-indicator]').count()).toBe(1);
    await expect(page.locator('[data-drop-indicator]').first()).toHaveAttribute('data-drop-indicator', 'bottom');

    await page.mouse.up();
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true',
      { timeout: 2000 }
    );

    // The drop motion (ghost settle) finishes before assertions run.
    await page.waitForFunction(
      () => document.querySelector('[data-blok-testid="drag-preview"]') === null,
      { timeout: 2000 }
    );

    const saved = await saveBlok(page);
    const columnOrder = saved.blocks.filter(b => b.type === 'column').map(b => b.id);

    // No new column, and the block did NOT join a column — it lands at page ROOT
    // below the whole column_list.
    expect(columnOrder).toEqual(['c1', 'c2']);
    expect(saved.blocks.find(b => b.id === 'top')?.parent ?? null).toBeNull();

    const rootIds = saved.blocks
      .filter(b => b.parent === undefined || b.parent === null)
      .map(b => b.id);
    expect(rootIds).toEqual(['cl1', 'top']);

    // LIVE DOM: "Loner root" is NOT inside any column; A one stays in the first.
    const membership = await domColumnMembership(page);
    expect(membership['Loner root']).toBeUndefined();
    expect(membership['A one']).toBe(0);
  });

  test('dragging a block from one column into another moves it across columns (column to column)', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['a1', 'a2'] },
        { id: 'a1', type: 'paragraph', data: { text: 'A one' }, parent: 'c1' },
        { id: 'a2', type: 'paragraph', data: { text: 'A two' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['b1'] },
        { id: 'b1', type: 'paragraph', data: { text: 'B one' }, parent: 'c2' },
      ],
    });

    // Drag "A two" (in column c1) onto the bottom edge of "B one" (in column c2).
    const source = page.getByTestId('block-wrapper').filter({ hasText: 'A two' }).last();
    await source.hover();
    const handle = page.locator(SETTINGS_BUTTON);
    await expect(handle).toBeVisible();
    const sourceBox = await handle.boundingBox();

    const bContent = await page.getByTestId('block-wrapper').filter({ hasText: 'B one' }).last()
      .locator('[data-blok-element-content]').first().boundingBox();

    if (!sourceBox || !bContent) {
      throw new Error('missing bounding box');
    }

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(bContent.x + bContent.width / 2, bContent.y + bContent.height - 1, { steps: 18 });
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
      { timeout: 2000 }
    );
    await page.mouse.up();
    await page.waitForFunction(
      () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true',
      { timeout: 2000 }
    );

    // The drop motion (ghost settle) finishes before assertions run.
    await page.waitForFunction(
      () => document.querySelector('[data-blok-testid="drag-preview"]') === null,
      { timeout: 2000 }
    );

    const saved = await saveBlok(page);
    const columnOrder = saved.blocks.filter(b => b.type === 'column').map(b => b.id);

    // Still two columns; A two left c1 and joined c2; A one stays in c1.
    expect(columnOrder).toEqual(['c1', 'c2']);
    expect(saved.blocks.find(b => b.id === 'a2')?.parent).toBe('c2');
    expect(saved.blocks.find(b => b.id === 'a1')?.parent).toBe('c1');

    // LIVE DOM: A two is now mounted in the SECOND column (index 1), A one stays first.
    const membership = await domColumnMembership(page);
    expect(membership['A two']).toBe(1);
    expect(membership['A one']).toBe(0);
    expect(membership['B one']).toBe(1);
  });

  test('focuses the FIRST column after creating columns from the slash menu', async ({ page }) => {
    await createBlok(page, {
      blocks: [{ id: 'p0', type: 'paragraph', data: { text: '' } }],
    });

    // Open the slash menu from the empty paragraph.
    await page.locator('[data-blok-interface=blok] [contenteditable]').first().focus();
    await page.keyboard.type('/');

    const popover = page.getByTestId('toolbox-popover');
    await expect(popover).toHaveAttribute('data-blok-popover-opened', 'true');

    // Pick the 3-column preset.
    await popover.locator('[data-blok-item-name="column_list-3"]').click();

    const columns = page.locator('[data-blok-column]');
    await expect(columns).toHaveCount(3);

    // The caret must land in the FIRST column. Each column's rendered() hook
    // seeds and self-focuses a paragraph asynchronously, so without the fix the
    // LAST column wins the focus race; assert the active element resolves into
    // column index 0.
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const cols = Array.from(document.querySelectorAll('[data-blok-column]'));
          const active = document.activeElement;

          return active === null ? -1 : cols.findIndex(col => col.contains(active));
        })
      )
      .toBe(0);
  });

  test('clicking the empty space below a short column appends a text block there', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1', 'p2', 'p3'] },
        { id: 'p1', type: 'paragraph', data: { text: 'Tall one' }, parent: 'c1' },
        { id: 'p2', type: 'paragraph', data: { text: 'Tall two' }, parent: 'c1' },
        { id: 'p3', type: 'paragraph', data: { text: 'Tall three' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p4'] },
        { id: 'p4', type: 'paragraph', data: { text: 'Short' }, parent: 'c2' },
      ],
    });

    const shortColumn = page.locator('[data-blok-column]').nth(1);
    const row = page.getByTestId('column-list');
    const columnBox = await shortColumn.boundingBox();
    const rowBox = await row.boundingBox();

    if (!columnBox || !rowBox) {
      throw new Error('missing bounding box for the column row');
    }

    // The dead space: inside the short column horizontally, near the bottom of
    // the row — below its only paragraph, which the tall column holds open.
    await page.mouse.click(columnBox.x + columnBox.width / 2, rowBox.y + rowBox.height - 6);

    // A new empty paragraph joins the short column and takes the caret.
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const columns = Array.from(document.querySelectorAll('[data-blok-column]'));
          const active = document.activeElement;

          return active === null ? -1 : columns.findIndex(column => column.contains(active));
        })
      )
      .toBe(1);

    await page.keyboard.type('Typed below');

    const saved = await saveBlok(page);
    const typed = saved.blocks.find(block => (block.data as { text?: string }).text === 'Typed below');

    expect(typed?.parent).toBe('c2');
    expect(saved.blocks.find(block => block.id === 'c2')?.content?.at(-1)).toBe(typed?.id);
  });

  test('clicking below a column that already ends in an empty paragraph focuses it instead of adding another', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await createBlok(page, {
      blocks: [
        { id: 'cl1', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl1', content: ['p1', 'p2', 'p3'] },
        { id: 'p1', type: 'paragraph', data: { text: 'Tall one' }, parent: 'c1' },
        { id: 'p2', type: 'paragraph', data: { text: 'Tall two' }, parent: 'c1' },
        { id: 'p3', type: 'paragraph', data: { text: 'Tall three' }, parent: 'c1' },
        { id: 'c2', type: 'column', data: {}, parent: 'cl1', content: ['p4', 'p5'] },
        { id: 'p4', type: 'paragraph', data: { text: 'Short' }, parent: 'c2' },
        { id: 'p5', type: 'paragraph', data: { text: '' }, parent: 'c2' },
      ],
    });

    const shortColumn = page.locator('[data-blok-column]').nth(1);
    const row = page.getByTestId('column-list');
    const columnBox = await shortColumn.boundingBox();
    const rowBox = await row.boundingBox();

    if (!columnBox || !rowBox) {
      throw new Error('missing bounding box for the column row');
    }

    await page.mouse.click(columnBox.x + columnBox.width / 2, rowBox.y + rowBox.height - 6);
    await page.keyboard.type('Reused');

    const saved = await saveBlok(page);
    const columnChildren = saved.blocks.find(block => block.id === 'c2')?.content ?? [];

    // The trailing empty paragraph took the text — no extra block was stacked.
    expect(columnChildren).toHaveLength(2);
    expect(saved.blocks.find(block => block.id === 'p5')?.data).toMatchObject({ text: 'Reused' });
  });
});

/*
 * Notion r6 item 5: neither a column list nor a column has a ⋮⋮. Over a
 * column's empty area no ⋮⋮ shows, and a press there starts a box selection.
 * Notion's box selection there takes the whole column list; Blok selects the
 * list's blocks, since a column list is not a selection unit (open user question Q1).
 */
test.describe('column list empty area', () => {
  const DOC: OutputData = {
    blocks: [
      { id: 'pa', type: 'paragraph', data: { text: 'Alpha paragraph' } },
      { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
      { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['l1', 'l2', 'l3'] },
      { id: 'l1', type: 'paragraph', data: { text: 'Left one' }, parent: 'c1' },
      { id: 'l2', type: 'paragraph', data: { text: 'Left two' }, parent: 'c1' },
      { id: 'l3', type: 'paragraph', data: { text: 'Left three' }, parent: 'c1' },
      { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r1'] },
      { id: 'r1', type: 'paragraph', data: { text: 'Right one' }, parent: 'c2' },
      { id: 'pz', type: 'paragraph', data: { text: 'Last paragraph' } },
    ],
  };

  const boxOf = async (page: Page, id: string): Promise<{ x: number; y: number; width: number; height: number }> => {
    const box = await page.locator(`[data-blok-id="${id}"]`).boundingBox();

    if (box === null) {
      throw new Error(`missing box for ${id}`);
    }

    return box;
  };

  const selected = (page: Page): Promise<string[]> => page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map(el => el.getAttribute('data-blok-id') ?? ''));

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await gotoTestPage(page);
    await createBlok(page, DOC);
  });

  test('shows no ⋮⋮ over a column\'s empty area', async ({ page }) => {
    const l3 = await boxOf(page, 'l3');
    const c2 = await boxOf(page, 'c2');
    const handle = page.locator(SETTINGS_BUTTON);

    await page.mouse.move(l3.x + 40, l3.y + l3.height / 2, { steps: 4 });
    await expect(handle).toBeVisible();

    await page.mouse.move(c2.x + c2.width / 2, l3.y + l3.height / 2, { steps: 4 });
    await expect(handle).toBeHidden();
  });

  test('a press in a column\'s empty area draws the box selection and takes the list\'s blocks', async ({ page }) => {
    const l3 = await boxOf(page, 'l3');
    const c2 = await boxOf(page, 'c2');
    const x = c2.x + c2.width / 2;
    const y = l3.y + l3.height / 2;

    await page.mouse.move(x, y, { steps: 3 });
    await page.mouse.down();
    await page.mouse.move(x, y + 15, { steps: 6 });

    await expect(page.getByTestId('overlay-rectangle')).toBeVisible();
    await expect.poll(() => selected(page)).toEqual(['l1', 'l2', 'l3', 'r1']);
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');

    // Released in the empty area: the selection stays and no paragraph is added.
    await page.mouse.up();
    await expect.poll(() => selected(page)).toEqual(['l1', 'l2', 'l3', 'r1']);
    await expect(page.locator('[data-blok-id="c2"] [data-blok-element]')).toHaveCount(1);
  });

  test('a box selection from the list\'s top padding over the left column takes only the blocks it crosses', async ({ page }) => {
    const cl = await boxOf(page, 'cl');
    const l1 = await boxOf(page, 'l1');
    const l2 = await boxOf(page, 'l2');
    const x = l1.x + 100;

    await page.mouse.move(x, cl.y + 2, { steps: 3 });
    await page.mouse.down();
    await page.mouse.move(x, l2.y + l2.height / 2, { steps: 6 });

    await expect(page.getByTestId('overlay-rectangle')).toBeVisible();
    await expect.poll(() => selected(page)).toEqual(['l1', 'l2']);

    await page.mouse.up();
  });
});
