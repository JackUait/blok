import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * Sweep G3 rows jsdom cannot show: the caret, select-all and pointer drags in
 * a database row page whose body holds comment threads, and drags onto a page
 * block, which takes no children.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

type Mode = 'side' | 'center' | 'full';

interface SavedBlock {
  id: string;
  type: string;
  parent: string | null;
  content: string[];
}

const P = (id: string, text: string, parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const comment = (id: string, createdAt = 1): OutputBlockData =>
  ({ id, type: 'database-comment', parent: 'r1', data: { text: `comment ${id}`, createdAt } });

const rowPage = (mode: Mode, body: OutputBlockData[]): OutputBlockData[] => [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'], openPagesIn: mode }],
      activeViewId: 'v',
    },
    content: ['r1'],
  },
  {
    id: 'r1',
    type: 'database-row',
    parent: 'db',
    data: { properties: { t: 'Row' }, position: 'a0' },
    content: body.filter(block => block.parent === 'r1').map(block => String(block.id)),
  },
  ...body,
  P('out', 'outside'),
];

const createBlok = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async ({ holder, initialBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: initialBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialBlocks: blocks });
};

const save = async (page: Page): Promise<SavedBlock[]> =>
  await page.evaluate(async () => ((await window.blokInstance?.save())?.blocks ?? []).map(block => ({
    id: block.id ?? '',
    type: block.type,
    parent: block.parent ?? null,
    content: block.content ?? [],
  })));

const lineOf = (page: Page, id: string): ReturnType<Page['locator']> =>
  page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

const openRow = async (page: Page, mode: Mode): Promise<void> => {
  await page.locator('[data-row-id="r1"] [data-blok-database-table-open]').first().dispatchEvent('click');
  await expect(page.locator(`[data-blok-database-drawer][data-peek-mode="${mode}"]`)).toBeVisible();
  await expect(lineOf(page, 'b1')).toBeVisible();
  // Boxes read mid-slide are off where the peek stops.
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
};

const caretBlock = (page: Page): Promise<string | null> => page.evaluate(() => {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;
});

const boxOf = async (page: Page, selector: string): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await page.locator(selector).first().boundingBox();

  if (box === null) {
    throw new Error(`missing bounding box for ${selector}`);
  }

  return box;
};

/** Real pointer drag of block `id` by its handle to a point low on block `onto`'s own line. */
const dragLowOnto = async (page: Page, id: string, onto: string, editableOnto = true): Promise<void> => {
  const title = await boxOf(page, `[data-blok-id="${id}"] [contenteditable="true"]`);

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
  const row = await boxOf(page, editableOnto ? `[data-blok-id="${onto}"] [contenteditable="true"]` : `[data-blok-id="${onto}"] [data-blok-element-content]`);
  const content = await boxOf(page, `[data-blok-id="${onto}"] [data-blok-element-content]`);

  await page.mouse.move(content.x + content.width / 2, row.y + row.height * 0.8, { steps: 15 });
  await page.mouse.up();
  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true'
  );
};

test.describe('sweep G3: row page comments and blocks that take no children', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  const arrowDownFromLastLine = async (page: Page, mode: Mode): Promise<void> => {
    await createBlok(page, rowPage(mode, [P('b1', 'one', 'r1'), P('b2', 'two', 'r1'), comment('c1')]));
    await openRow(page, mode);

    await lineOf(page, 'b2').click();
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowDown');
  };

  test('G3-pw-5d-center: ArrowDown on the last body line keeps the caret in the modal row page', async ({ page }) => {
    await arrowDownFromLastLine(page, 'center');

    expect(await caretBlock(page), 'the caret left the modal peek for the line behind it').not.toBe('out');
    expect(await caretBlock(page)).not.toBe('c1');
  });

  test('G3-pw-5d-full: ArrowDown on the last body line keeps the caret in the full row page', async ({ page }) => {
    await arrowDownFromLastLine(page, 'full');

    await expect(lineOf(page, 'out')).toBeHidden();
    expect(await caretBlock(page), 'the caret went into a line the full page hides').not.toBe('out');
    expect(await caretBlock(page)).not.toBe('c1');
  });

  test('G3-pw-5d-side: ArrowDown on the last body line keeps the caret in the side peek (lab 2 card 15)', async ({ page }) => {
    await arrowDownFromLastLine(page, 'side');

    expect(await caretBlock(page), 'the caret left the side peek for the line beside it').toBe('b2');
  });

  for (const mode of ['center', 'side'] as const) {
    test(`G3-pw-5d-${mode}-divider: ArrowDown past a divider that ends the body keeps the caret in the row page`, async ({ page }) => {
      await createBlok(page, rowPage(mode, [P('b1', 'one', 'r1'), { id: 'd1', type: 'divider', parent: 'r1', data: {} }]));
      await openRow(page, mode);

      await lineOf(page, 'b1').click();
      await page.keyboard.press('End');
      await page.keyboard.press('ArrowDown');

      expect(await caretBlock(page), 'the caret left the row page for the line behind it').toBe('b1');
      await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(0);
    });
  }

  test('G3-pw-7: select all in a side peek then Backspace keeps the comment threads', async ({ page }) => {
    await createBlok(page, rowPage('side', [comment('c0'), P('b1', 'one', 'r1'), P('b2', 'two', 'r1'), comment('c1', 2)]));
    await openRow(page, 'side');

    await lineOf(page, 'b1').click();
    // Text, then the block, then every block of the page.
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press(`${MOD}+a`);
    await expect(page.locator('[data-blok-id="b2"][data-blok-selected="true"]')).toHaveCount(1);
    await page.keyboard.press('Backspace');

    await expect.poll(async () => (await save(page)).map(block => block.id)).not.toContain('b2');
    const ids = (await save(page)).map(block => block.id);

    expect(ids, 'the select-all delete removed the comment threads').toEqual(expect.arrayContaining(['c0', 'c1']));
  });

  test('G3-pw-9: a body line dropped on the comment\'s slot stays a visible line of the page', async ({ page }) => {
    await createBlok(page, rowPage('side', [P('b1', 'one', 'r1'), comment('c0'), P('b2', 'two', 'r1'), P('b3', 'three', 'r1')]));
    await openRow(page, 'side');
    const before = await save(page);

    await dragLowOnto(page, 'b3', 'b1');
    const saved = await save(page);
    const r1 = saved.find(block => block.id === 'r1');

    expect(saved.find(block => block.id === 'b3')?.parent).toBe('r1');
    expect(r1?.content.filter(id => id !== 'c0')).toEqual(['b1', 'b3', 'b2']);
    expect(saved.find(block => block.id === 'c0')?.content).toEqual([]);
    await expect(lineOf(page, 'b3')).toBeVisible();

    await page.keyboard.press(`${MOD}+z`);
    await expect.poll(async () => await save(page)).toEqual(before);
  });

  test('G3-pw-21: a line dropped on a page block\'s bottom edge lands after it, not inside it', async ({ page }) => {
    await createBlok(page, [P('a', 'above'), { id: 'z', type: 'page', data: { pageId: 'pg-z' } }, P('x', 'ex'), P('y', 'why')]);
    const before = await save(page);

    await dragLowOnto(page, 'y', 'z', false);
    const saved = await save(page);

    expect(saved.find(block => block.id === 'y')?.parent).toBeNull();
    expect(saved.find(block => block.id === 'z')?.content).toEqual([]);
    expect(saved.map(block => block.id)).toEqual(['a', 'z', 'y', 'x']);
    await expect(lineOf(page, 'y')).toBeVisible();

    await page.keyboard.press(`${MOD}+z`);
    await expect.poll(async () => await save(page)).toEqual(before);
  });
});
