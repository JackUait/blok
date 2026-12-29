/**
 * Where the + and ⋮⋮ sit after a gesture ends under a pointer that does not move,
 * as measured in Notion (2026-12-28): after a drop, beside the block that is now
 * under the pointer; after an undo, a lasso or a closed menu, nowhere until the
 * pointer moves.
 */

import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

interface Box { x: number; y: number; width: number; height: number }

const text = (id: string, value: string, parent?: string): OutputBlockData => ({
  id, type: 'paragraph', data: { text: value }, ...(parent === undefined ? {} : { parent }),
});

const FLAT = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((id) => text(id, `Paragraph ${id}`));

const COLUMNS: OutputBlockData[] = [
  text('top', 'Top'),
  { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
  { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['a1', 'a2', 'a3', 'a4'] },
  { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['b1'] },
  ...['a1', 'a2', 'a3', 'a4'].map((id) => text(id, `Tall ${id}`, 'c1')),
  text('b1', 'Short', 'c2'),
  text('mid', 'Middle'),
  text('last', 'Last'),
];

const mount = async (page: Page, blocks: OutputBlockData[], pages = false): Promise<void> => {
  await page.evaluate(async ({ data, withPages }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'width:900px;margin:40px auto 0';
    document.body.appendChild(holder);
    const pageClass = (window as unknown as { defaultBlockTools: Record<string, { class: unknown }> }).defaultBlockTools.page.class;

    window.blokInstance = new window.Blok({
      holder,
      data: { blocks: data },
      ...(withPages
        ? { tools: { page: { class: pageClass, config: {
          databasePages: true,
          resolve: () => ({ title: 'Sub page' }),
          create: () => Promise.resolve({ pageId: 'made' }),
          loadDocument: () => Promise.resolve({ blocks: [] }),
          saveDocument: () => Promise.resolve(),
        } } } }
        : {}),
    });
    await window.blokInstance.isReady;
  }, { data: blocks, withPages: pages });
};

const box = async (page: Page, id: string): Promise<Box> => {
  const found = await page.locator(`[data-blok-id="${id}"]`).boundingBox();

  if (found === null) throw new Error(`no block ${id}`);

  return found;
};

/** The id of the block the open + and ⋮⋮ belong to. */
const gutterBlock = (page: Page): Promise<string | null> => page.evaluate(() => {
  const toolbar = document.querySelector('[data-blok-testid="toolbar"][data-blok-opened] [data-blok-toolbar-actions][data-blok-opened]');

  return toolbar?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;
});

/** Long enough for the frame after a gesture and Blok's 50ms hover pause. */
const rest = async (page: Page): Promise<void> => {
  // eslint-disable-next-line playwright/no-wait-for-timeout -- nothing happens is what is being checked
  await page.waitForTimeout(200);
};

const pressGrip = async (page: Page, id: string): Promise<void> => {
  const block = await box(page, id);

  await page.mouse.move(block.x + 60, block.y + block.height / 2, { steps: 2 });
  await expect.poll(() => gutterBlock(page)).toBe(id);
  const grip = await page.getByTestId('settings-toggler').boundingBox();

  if (grip === null) throw new Error('no grip');
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
};

const dragTo = async (page: Page, id: string, x: number, y: number, alt = false): Promise<void> => {
  await pressGrip(page, id);
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.move(x, y, { steps: 12 });
  await page.mouse.up();
  if (alt) await page.keyboard.up('Alt');
};

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await gotoTestPage(page);
});

test('a drop leaves the gutter beside the block that moved under the pointer', async ({ page }) => {
  await mount(page, FLAT);
  const target = await box(page, 'p5');

  await dragTo(page, 'p2', target.x + 300, target.y + target.height * 0.85);

  await expect.poll(() => gutterBlock(page)).toBe('p2');
});

test('an Alt drop leaves the gutter beside the block under the pointer, not the copy', async ({ page }) => {
  await mount(page, FLAT);
  const target = await box(page, 'p5');

  await dragTo(page, 'p2', target.x + 300, target.y + target.height * 0.85, true);

  await expect(page.getByText('Paragraph p2')).toHaveCount(2);
  await expect.poll(() => gutterBlock(page)).toBe('p5');
});

test('a side drop past the end of the text leaves no gutter', async ({ page }) => {
  await mount(page, FLAT);
  const target = await box(page, 'p5');

  await dragTo(page, 'p2', target.x + target.width + 25, target.y + target.height / 2);

  await expect(page.locator('[data-blok-component="column_list"]')).toHaveCount(1);
  await rest(page);
  expect(await gutterBlock(page)).toBeNull();
});

test('a side drop in the handle\'s own margin leaves the gutter beside the dropped block', async ({ page }) => {
  await mount(page, FLAT);
  const target = await box(page, 'p2');

  await dragTo(page, 'p5', target.x - 75, target.y + target.height / 2);

  await expect(page.locator('[data-blok-component="column_list"]')).toHaveCount(1);
  await expect.poll(() => gutterBlock(page)).toBe('p5');
});

test('a drop over the empty part of a column leaves no gutter', async ({ page }) => {
  await mount(page, COLUMNS);
  const short = await box(page, 'b1');

  await dragTo(page, 'last', short.x + 200, short.y + short.height * 2.6);

  await expect.poll(async () => (await box(page, 'last')).x).toBeGreaterThan(short.x - 5);
  await rest(page);
  expect(await gutterBlock(page)).toBeNull();
});

test('a drop that dissolves the columns leaves the gutter beside the block under the pointer', async ({ page }) => {
  await mount(page, COLUMNS);
  const target = await box(page, 'mid');

  await dragTo(page, 'b1', target.x + 300, target.y + target.height * 0.8);

  await expect(page.locator('[data-blok-component="column_list"]')).toHaveCount(0);
  const y = target.y + target.height * 0.8;
  const under = await page.evaluate(([x, top]) => document.elementFromPoint(x, top)?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null, [target.x + 300, y]);

  expect(under).not.toBeNull();
  await expect.poll(() => gutterBlock(page)).toBe(under);
});

test('a drop into a page leaves the gutter beside the block that moved up under the pointer', async ({ page }) => {
  await mount(page, [text('p1', 'First'), { id: 'pg', type: 'page', data: { pageId: 'x', title: 'Sub page' } }, text('p2', 'Second'), text('p3', 'Third')], true);
  const target = await box(page, 'pg');

  await dragTo(page, 'p1', target.x + 200, target.y + target.height / 2);

  await expect(page.getByText('First')).toHaveCount(0);
  await expect.poll(() => gutterBlock(page)).toBe('p2');
});

test('undo hides the gutter until the pointer moves', async ({ page }) => {
  await mount(page, FLAT);
  const target = await box(page, 'p5');
  const x = target.x + 300;
  const y = target.y + target.height * 0.85;

  await dragTo(page, 'p2', x, y);
  await expect.poll(() => gutterBlock(page)).toBe('p2');
  await page.keyboard.press('ControlOrMeta+z');

  await expect.poll(async () => (await box(page, 'p2')).y < (await box(page, 'p3')).y).toBe(true);
  await rest(page);
  expect(await gutterBlock(page)).toBeNull();

  await page.mouse.move(x + 2, y);
  await expect.poll(() => gutterBlock(page)).toBe('p5');
});

test('a released lasso shows no gutter until the pointer moves onto a selected block', async ({ page }) => {
  await mount(page, FLAT);
  const first = await box(page, 'p1');
  const third = await box(page, 'p3');

  await page.mouse.move(first.x + first.width + 60, first.y + 10);
  await page.mouse.down();
  await page.mouse.move(third.x + 300, third.y + third.height / 2, { steps: 10 });
  await expect(page.locator('[data-blok-id="p3"]')).toHaveAttribute('data-blok-selected', 'true');
  await page.mouse.up();

  await rest(page);
  expect(await gutterBlock(page)).toBeNull();

  await page.mouse.move(third.x + 304, third.y + third.height / 2);
  await expect.poll(() => gutterBlock(page)).toBe('p3');
});

test('a press on the handle dragged off its open menu closes it and hides the gutter', async ({ page }) => {
  await mount(page, FLAT);
  await pressGrip(page, 'p2');
  await page.mouse.up();
  await expect(page.getByTestId('block-tunes-popover')).toHaveCount(1);
  await rest(page);
  const other = await box(page, 'p6');

  await page.mouse.down();
  await page.mouse.move(other.x + 10, other.y + other.height / 2, { steps: 8 });
  await page.mouse.up();

  await expect(page.getByTestId('block-tunes-popover')).toHaveCount(0);
  await rest(page);
  expect(await gutterBlock(page)).toBeNull();
});

for (const way of ['a press outside', 'Escape'] as const) {
  test(`${way} that closes the block menu hides the gutter until the pointer moves`, async ({ page }) => {
    await mount(page, FLAT);
    await pressGrip(page, 'p2');
    await page.mouse.up();
    await expect(page.getByTestId('block-tunes-popover')).toHaveCount(1);
    // The menu listens for the press only once it is open.
    await rest(page);
    const other = await box(page, 'p6');

    await page.mouse.move(other.x + 700, other.y + other.height / 2, { steps: 4 });
    if (way === 'Escape') {
      await page.keyboard.press('Escape');
    } else {
      await page.mouse.down();
      await page.mouse.up();
    }

    await expect(page.getByTestId('block-tunes-popover')).toHaveCount(0);
    await rest(page);
    expect(await gutterBlock(page)).toBeNull();
    // Escape gives focus back to the hidden handle instead of losing it to the page.
    await expect(page.getByTestId('settings-toggler').and(page.locator(':focus'))).toHaveCount(way === 'Escape' ? 1 : 0);

    await page.mouse.move(other.x + 690, other.y + other.height / 2);
    await expect.poll(() => gutterBlock(page)).toBe('p6');
  });
}

test('Escape from a block menu opened with the keyboard keeps the gutter and focuses the handle again', async ({ page }) => {
  await mount(page, FLAT);
  await page.locator('[data-blok-id="p2"] [contenteditable]').click();
  await page.keyboard.press('Alt+F10');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('settings-toggler')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('block-tunes-popover')).toHaveCount(1);
  await rest(page);
  await page.keyboard.press('Escape');

  await expect(page.getByTestId('block-tunes-popover')).toHaveCount(0);
  await rest(page);
  await expect(page.getByTestId('settings-toggler')).toBeFocused();
  expect(await gutterBlock(page)).toBe('p2');
});

test('a dropped file opens no gutter', async ({ page }) => {
  await mount(page, FLAT);
  await page.evaluate(() => {
    const target = document.querySelector('[data-blok-id="p3"] [contenteditable]');
    const data = new DataTransfer();

    data.items.add(new File([new Uint8Array([1, 2, 3])], 'notes.zip', { type: 'application/zip' }));
    const box = target?.getBoundingClientRect() ?? new DOMRect();
    const init = { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.left + 10, clientY: box.bottom - 2 };

    target?.dispatchEvent(new DragEvent('dragover', init));
    target?.dispatchEvent(new DragEvent('drop', init));
  });

  await expect(page.locator('[data-blok-interface] [data-blok-testid="block-wrapper"]')).toHaveCount(7);
  await rest(page);
  expect(await gutterBlock(page)).toBeNull();
});

test('a right press during a drag selects no word and opens no gutter', async ({ page }) => {
  await mount(page, FLAT);
  const target = await box(page, 'p5');

  await pressGrip(page, 'p2');
  await page.mouse.move(target.x + 30, target.y + target.height * 0.6, { steps: 12 });
  await page.mouse.down({ button: 'right' });
  await rest(page);

  expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');
  expect(await gutterBlock(page)).toBeNull();
  await page.mouse.up({ button: 'right' });
  await page.mouse.up();
});

test.describe('while something in a database drags', () => {
  const database = (type: 'board' | 'table'): OutputBlockData[] => [
    text('above', 'Above'),
    {
      id: 'db',
      type: 'database',
      data: {
        schema: [
          { id: 't', name: 'Name', type: 'title', position: 'a0' },
          { id: 'n', name: 'Notes', type: 'text', position: 'a1' },
          { id: 'st', name: 'Status', type: 'select', position: 'a2', config: { options: [
            { id: 's1', label: 'Not started', position: 'a0' }, { id: 's2', label: 'Doing', color: 'blue', position: 'a1' },
          ] } },
        ],
        views: [{ id: 'v1', name: 'View', type, position: 'a0', ...(type === 'board' ? { groupBy: 'st' } : {}), sorts: [], filters: [], properties: [] }],
        activeViewId: 'v1',
      },
      content: ['r1', 'r2'],
    },
    { id: 'r1', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { t: 'Alpha', st: 's1' } } },
    { id: 'r2', type: 'database-row', parent: 'db', data: { position: 'a1', properties: { t: 'Beta', st: 's1' } } },
    text('below', 'Below'),
  ];

  test('a board card hides the database\'s gutter, also over the page, and brings it back', async ({ page }) => {
    await mount(page, database('board'));
    const card = await page.locator('[data-blok-database-card][data-row-id="r1"]').boundingBox();
    const above = await box(page, 'above');

    if (card === null) throw new Error('no card');
    await page.mouse.move(card.x + 40, card.y + card.height / 2, { steps: 3 });
    await expect.poll(() => gutterBlock(page)).toBe('db');
    await page.mouse.down();
    await page.mouse.move(card.x + 300, card.y + card.height / 2, { steps: 6 });
    await expect.poll(() => gutterBlock(page)).toBeNull();
    await page.mouse.move(above.x + 200, above.y + above.height / 2, { steps: 6 });
    await rest(page);
    expect(await gutterBlock(page)).toBeNull();
    await page.mouse.move(card.x + 300, card.y + card.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => gutterBlock(page)).toBe('db');
  });

  test('a board card dropped on the page leaves no gutter until the pointer moves', async ({ page }) => {
    await mount(page, database('board'), true);
    const card = await page.locator('[data-blok-database-card][data-row-id="r1"]').boundingBox();
    const above = await box(page, 'above');

    if (card === null) throw new Error('no card');
    const x = above.x + 200;
    const y = above.y + above.height * 0.75;

    await page.mouse.move(card.x + 40, card.y + card.height / 2, { steps: 3 });
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 12 });
    await page.mouse.up();
    await expect(page.getByTestId('page-link')).toHaveCount(1);
    await rest(page);
    expect(await gutterBlock(page)).toBeNull();
    await page.mouse.move(x + 4, y);
    await expect.poll(() => gutterBlock(page)).toBe('above');
  });

  test('a table column hides the database\'s gutter until the pointer moves again', async ({ page }) => {
    await mount(page, database('table'));
    const header = await page.locator('[data-blok-database-table-column-header]').nth(1).boundingBox();

    if (header === null) throw new Error('no header');
    const y = header.y + header.height / 2;

    await page.mouse.move(header.x + 60, y, { steps: 3 });
    await expect.poll(() => gutterBlock(page)).toBe('db');
    await page.mouse.down();
    await page.mouse.move(header.x + 240, y, { steps: 8 });
    await expect.poll(() => gutterBlock(page)).toBeNull();
    await page.mouse.up();
    await rest(page);
    expect(await gutterBlock(page)).toBeNull();
    await page.mouse.move(header.x + 236, y);
    await expect.poll(() => gutterBlock(page)).toBe('db');
  });

  test('a box selection on a board hides the database\'s gutter', async ({ page }) => {
    await mount(page, database('board'));
    const second = await page.locator('[data-blok-database-card][data-row-id="r2"]').boundingBox();

    if (second === null) throw new Error('no card');
    // The gap between two columns: no card, no header.
    const x = second.x + second.width + 6;

    await page.mouse.move(x, second.y + second.height, { steps: 3 });
    await expect.poll(() => gutterBlock(page)).toBe('db');
    await page.mouse.down();
    await page.mouse.move(second.x + 40, second.y + 4, { steps: 8 });
    await expect(page.locator('[data-blok-database-board-lasso]')).toHaveCount(1);
    await expect.poll(() => gutterBlock(page)).toBeNull();
    await page.mouse.up();
    await rest(page);
    expect(await gutterBlock(page)).toBeNull();
  });
});

test.describe('where the handle sits', () => {
  /** How far the open ⋮⋮ starts left of a block, and where its middle is. */
  const grip = async (page: Page, id: string): Promise<{ before: number; middle: number }> => {
    const block = await box(page, id);

    await page.mouse.move(block.x + 200, block.y + block.height / 2, { steps: 2 });
    await expect.poll(() => gutterBlock(page)).toBe(id);
    const handle = await page.getByTestId('settings-toggler').boundingBox();

    if (handle === null) throw new Error('no grip');

    return { before: block.x - handle.x, middle: handle.y + handle.height / 2 };
  };

  test('beside a block in a quote it clears the bar, and the pointer can reach it', async ({ page }) => {
    await mount(page, [
      text('p', 'Plain'),
      { id: 'q', type: 'quote', data: { text: 'Quote' }, content: ['in', 'q2'] },
      text('in', 'Inside', 'q'),
      { id: 'q2', type: 'quote', data: { text: 'Inner quote' }, parent: 'q', content: ['deep'] },
      text('deep', 'Deep', 'q2'),
    ]);
    const plain = await grip(page, 'p');

    // Notion: 28px before a block, 47px before a block whose parent is a quote.
    expect((await grip(page, 'in')).before - plain.before).toBeCloseTo(19, 0);
    expect((await grip(page, 'deep')).before - plain.before).toBeCloseTo(19, 0);

    const inside = await box(page, 'in');
    const handle = await grip(page, 'in');

    await page.mouse.move(inside.x - handle.before + 5, handle.middle, { steps: 20 });
    await rest(page);
    expect(await gutterBlock(page)).toBe('in');
  });

  test('beside a page and a divider it sits on their middle', async ({ page }) => {
    await mount(page, [text('p', 'Plain'), { id: 'pg', type: 'page', data: { pageId: 'x', title: 'Sub page' } }, { id: 'd', type: 'divider', data: {} }, text('z', 'End')], true);
    const row = await page.getByTestId('page-link').boundingBox();
    const rule = await page.locator('[data-blok-id="d"] hr').boundingBox();

    if (row === null || rule === null) throw new Error('no row');
    expect(Math.abs((await grip(page, 'pg')).middle - (row.y + row.height / 2))).toBeLessThanOrEqual(0.5);
    expect(Math.abs((await grip(page, 'd')).middle - (rule.y + rule.height / 2))).toBeLessThanOrEqual(0.5);
  });
});
