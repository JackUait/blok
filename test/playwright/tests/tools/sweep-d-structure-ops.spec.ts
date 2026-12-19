import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * Pointer drags onto and next to a collapsed toggle: the dropped block lands
 * where the user sees it, stays visible, and one undo restores the document
 * with the toggle still collapsed. jsdom has no layout, so these need a browser.
 */

const HOLDER_ID = 'blok';
const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const UNDO = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';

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

const P = (id: string, parent?: string): Fixture[number] => ({
  id,
  type: 'paragraph',
  data: { text: `Paragraph ${id}` },
  ...(parent === undefined ? {} : { parent }),
});

const collapsedToggle = (id: string, parent?: string): Fixture => [
  { id, type: 'toggle', data: { text: `Toggle ${id}` }, content: [`${id}k`], ...(parent === undefined ? {} : { parent }) },
  P(`${id}k`, id),
];

const collapsedHeading = (id: string): Fixture => [
  { id, type: 'header', data: { text: `Heading ${id}`, level: 2, isToggleable: true }, content: [`${id}k`] },
  P(`${id}k`, id),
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
};

const save = async (page: Page): Promise<SavedBlock[]> =>
  await page.evaluate(async () => {
    const output = await window.blokInstance?.save();

    return (output?.blocks ?? []).map(block => ({
      id: block.id ?? '',
      type: block.type,
      parent: block.parent ?? null,
      content: block.content ?? [],
    }));
  });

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

/**
 * Real pointer drag of block `id` by its handle to the point `target` gives.
 * @param page - test page
 * @param id - block to drag
 * @param target - resolves the drop point
 * @param options - alt: hold Alt to duplicate; whileHovering: waits over the point before release
 */
const dragBlockTo = async (
  page: Page,
  id: string,
  target: () => Promise<{ x: number; y: number }>,
  options: { alt?: boolean; whileHovering?: () => Promise<void> } = {}
): Promise<{ indicatorId: string | null; edge: string | null }> => {
  const title = await boxOf(page, titleOf(id));

  await page.mouse.move(title.x + 10, title.y + title.height / 2);
  await expect(page.locator(HANDLE)).toBeVisible();

  const handle = await boxOf(page, HANDLE);
  const startX = handle.x + handle.width / 2;
  const startY = handle.y + handle.height / 2;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX, startY + 10, { steps: 3 });
  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true'
  );
  if (options.alt === true) {
    await page.keyboard.down('Alt');
  }

  const point = await target();

  await page.mouse.move(point.x, point.y, { steps: 15 });
  if (options.whileHovering !== undefined) {
    await options.whileHovering();
    await page.mouse.move(point.x + 1, point.y, { steps: 2 });
  }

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

  return indicator;
};

/** A point low on the block's own title row: its bottom drop edge. */
const lowOnTitle = (page: Page, id: string) => async (): Promise<{ x: number; y: number }> => {
  const content = await boxOf(page, `[data-blok-id="${id}"] [data-blok-element-content]`);

  return { x: content.x + content.width / 2, y: content.y + content.height - 2 };
};

/** A point high on the block's own title row: its top drop edge. */
const highOnTitle = (page: Page, id: string) => async (): Promise<{ x: number; y: number }> => {
  const row = await boxOf(page, titleOf(id));
  const content = await boxOf(page, `[data-blok-id="${id}"] [data-blok-element-content]`);

  return { x: content.x + content.width / 2, y: row.y + row.height * 0.2 };
};

/** One undo lands on `before`, with the toggle still collapsed and its child hidden. */
const expectUndoToCollapsed = async (page: Page, before: SavedBlock[], toggleId: string): Promise<void> => {
  await page.keyboard.press(UNDO);
  await expect.poll(async () => await save(page)).toEqual(before);
  expect(await openState(page, toggleId)).toBe('false');
  await expect(page.locator(`[data-blok-id="${toggleId}k"]`)).toBeHidden();
};

test.describe('sweep D: drags next to a collapsed toggle', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('D-drag-onto-collapsed-toggle-bottom: a line dropped on a collapsed toggle\'s bottom edge lands after its hidden child, visible', async ({ page }) => {
    await createBlok(page, [P('x'), ...collapsedToggle('C'), P('z')]);
    const before = await save(page);

    await dragBlockTo(page, 'x', lowOnTitle(page, 'C'));
    const saved = await save(page);

    expect(saved.map(block => block.id)).toEqual(['C', 'Ck', 'x', 'z']);
    expect(saved.find(block => block.id === 'x')?.parent).toBeNull();
    await expect(page.locator('[data-blok-id="x"]')).toBeVisible();
    expect(await openState(page, 'C')).toBe('false');
    await expectUndoToCollapsed(page, before, 'C');
  });

  test('D-drag-onto-collapsed-heading-bottom: a line dropped on a collapsed toggle heading\'s bottom edge lands after its hidden child, visible', async ({ page }) => {
    await createBlok(page, [P('x'), ...collapsedHeading('H'), P('z')]);
    const before = await save(page);

    await dragBlockTo(page, 'x', lowOnTitle(page, 'H'));
    const saved = await save(page);

    expect(saved.map(block => block.id)).toEqual(['H', 'Hk', 'x', 'z']);
    expect(saved.find(block => block.id === 'x')?.parent).toBeNull();
    await expect(page.locator('[data-blok-id="x"]')).toBeVisible();
    await expectUndoToCollapsed(page, before, 'H');
  });

  test('D-drag-onto-top-of-block-after-collapsed-toggle: a line dropped on the top edge of the block after a collapsed toggle stays at root, visible', async ({ page }) => {
    await createBlok(page, [P('x'), ...collapsedToggle('C'), P('z')]);
    const before = await save(page);

    await dragBlockTo(page, 'x', highOnTitle(page, 'z'));
    const saved = await save(page);

    expect(saved.map(block => block.id)).toEqual(['C', 'Ck', 'x', 'z']);
    expect(saved.find(block => block.id === 'x')?.parent).toBeNull();
    await expect(page.locator('[data-blok-id="x"]')).toBeVisible();
    await expectUndoToCollapsed(page, before, 'C');
  });

  test('D-alt-duplicate-onto-collapsed-toggle-bottom: an Alt-drag copy dropped on a collapsed toggle\'s bottom edge is visible at root', async ({ page }) => {
    await createBlok(page, [P('x'), ...collapsedToggle('C'), P('z')]);
    const before = await save(page);

    await dragBlockTo(page, 'x', lowOnTitle(page, 'C'), { alt: true });
    const saved = await save(page);
    const copy = saved[3];

    expect(saved).toHaveLength(5);
    expect(saved.slice(0, 3).map(block => block.id)).toEqual(['x', 'C', 'Ck']);
    expect(copy.parent).toBeNull();
    expect(saved.find(block => block.id === 'C')?.content).toEqual(['Ck']);
    await expect(page.locator(`[data-blok-id="${copy.id}"]`)).toBeVisible();
    await expectUndoToCollapsed(page, before, 'C');
  });

  test('D-drag-onto-collapsed-toggle-in-callout: a callout line dropped on a collapsed toggle\'s bottom edge stays in the callout, visible', async ({ page }) => {
    await createBlok(page, [
      { id: 'co', type: 'callout', data: {}, content: ['a', 'x', 'C', 'z'] },
      P('a', 'co'),
      P('x', 'co'),
      ...collapsedToggle('C', 'co'),
      P('z', 'co'),
    ]);
    const before = await save(page);

    const indicator = await dragBlockTo(page, 'x', lowOnTitle(page, 'C'));
    const saved = await save(page);

    expect(indicator).toEqual({ indicatorId: 'C', edge: 'bottom' });
    expect(saved.find(block => block.id === 'co')?.content).toEqual(['a', 'C', 'x', 'z']);
    expect(saved.find(block => block.id === 'C')?.content).toEqual(['Ck']);
    await expect(page.locator('[data-blok-id="x"]')).toBeVisible();
    await expectUndoToCollapsed(page, before, 'C');
  });

  test('D-drag-root-line-onto-collapsed-toggle-in-callout: a root line dropped on a collapsed toggle\'s bottom edge in a callout lands in the callout after it, visible', async ({ page }) => {
    await createBlok(page, [
      P('y'),
      { id: 'co', type: 'callout', data: {}, content: ['a', 'C', 'z'] },
      P('a', 'co'),
      ...collapsedToggle('C', 'co'),
      P('z', 'co'),
    ]);
    const before = await save(page);

    const indicator = await dragBlockTo(page, 'y', lowOnTitle(page, 'C'));
    const saved = await save(page);

    expect(indicator).toEqual({ indicatorId: 'C', edge: 'bottom' });
    expect(saved.find(block => block.id === 'co')?.content).toEqual(['a', 'C', 'y', 'z']);
    expect(saved.find(block => block.id === 'C')?.content).toEqual(['Ck']);
    await expect(page.locator('[data-blok-id="y"]')).toBeVisible();
    await expectUndoToCollapsed(page, before, 'C');
  });

  test('D-drag-onto-collapsed-toggle-center: resting over a collapsed toggle does not spring-open it; dropping onto its center appends inside while staying collapsed', async ({ page }) => {
    await createBlok(page, [P('x'), ...collapsedToggle('C'), P('z')]);

    const middleOfTitle = async (): Promise<{ x: number; y: number }> => {
      const row = await boxOf(page, titleOf('C'));
      const content = await boxOf(page, '[data-blok-id="C"] [data-blok-element-content]');

      return { x: content.x + content.width / 2, y: row.y + row.height * 0.5 };
    };

    await dragBlockTo(page, 'x', middleOfTitle, {
      whileHovering: async () => {
        await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 600)));
        await expect(page.locator('[data-blok-id="C"] [data-blok-toggle-open]').first()).toHaveAttribute('data-blok-toggle-open', 'false');
      },
    });
    const saved = await save(page);

    expect(saved.find(block => block.id === 'C')?.content).toEqual(['Ck', 'x']);
    expect(await openState(page, 'C')).toBe('false');
    await expect(page.locator('[data-blok-id="x"]')).toBeHidden();
    await expect(page.locator('[data-blok-id="Ck"]')).toBeHidden();
  });
});
