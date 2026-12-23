import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/**
 * RULES C5 (Q1): a column list is a block you select, as in Notion. Arrows
 * reach it from its columns and from the block above, and a delete takes
 * the whole list only when the list itself is selected.
 */

type Blocks = OutputData['blocks'];

const HOLDER_ID = 'blok';
const SETTLE_MS = 150;

const P = (id: string, parent?: string): Blocks[number] => ({
  id,
  type: 'paragraph',
  data: { text: `Line ${id}` },
  ...(parent === undefined ? {} : { parent }),
});

/** p, columns (l1, l2 | r1, r2), q */
const COLUMNS: Blocks = [
  P('p'),
  { id: 'cl', type: 'column_list', data: {}, content: [ 'L', 'R' ] },
  { id: 'L', type: 'column', data: {}, parent: 'cl', content: [ 'l1', 'l2' ] },
  P('l1', 'L'),
  P('l2', 'L'),
  { id: 'R', type: 'column', data: {}, parent: 'cl', content: [ 'r1', 'r2' ] },
  P('r1', 'R'),
  P('r2', 'R'),
  P('q'),
];

/** p, columns (l1 | m1 | r1), q */
const THREE_COLUMNS: Blocks = [
  P('p'),
  { id: 'cl', type: 'column_list', data: {}, content: [ 'L', 'M', 'R' ] },
  { id: 'L', type: 'column', data: {}, parent: 'cl', content: [ 'l1' ] },
  P('l1', 'L'),
  { id: 'M', type: 'column', data: {}, parent: 'cl', content: [ 'm1' ] },
  P('m1', 'M'),
  { id: 'R', type: 'column', data: {}, parent: 'cl', content: [ 'r1' ] },
  P('r1', 'R'),
  P('q'),
];

const mount = async (page: Page, blocks: Blocks): Promise<void> => {
  await page.evaluate(async ({ holder, data }) => {
    const host = document.createElement('div');

    host.id = holder;
    host.style.width = '650px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);

    const blok = new window.Blok({ holder, data: { blocks: data } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks });
};

const settle = async (page: Page): Promise<void> => {
  await page.evaluate((wait) => new Promise((done) => {
    setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), wait);
  }), SETTLE_MS);
};

const input = (page: Page, id: string) => page.locator(`[data-blok-id="${id}"]`).locator('[contenteditable="true"]').first();

const selectedIds = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map((el) => el.getAttribute('data-blok-id') ?? ''));

/** Each saved block as `type:id` or `parent>id`, in saved order. */
const saved = async (page: Page): Promise<string> => page.evaluate(async () => {
  const output = await window.blokInstance?.save();

  return (output?.blocks ?? [])
    .map((block) => block.parent === undefined ? `${block.type}:${block.id}` : `${block.parent}>${block.id}`)
    .join(' ');
});

const selectByEscape = async (page: Page, id: string): Promise<void> => {
  await input(page, id).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Escape');
  await settle(page);
  expect(await selectedIds(page)).toEqual([ id ]);
};

const press = async (page: Page, key: string): Promise<void> => {
  await page.keyboard.press(key);
  await settle(page);
};

const open = async (page: Page, blocks: Blocks): Promise<void> => {
  await gotoTestPage(page);
  await mount(page, blocks);
  await settle(page);
};

test.describe('a column list is a selectable block (RULES C5, Q1)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1100, height: 900 });
  });

  test('Up from a column\'s first block selects the column list', async ({ page }) => {
    await open(page, COLUMNS);
    await selectByEscape(page, 'l1');

    await press(page, 'ArrowUp');
    expect(await selectedIds(page)).toEqual([ 'cl' ]);

    await press(page, 'ArrowUp');
    expect(await selectedIds(page)).toEqual([ 'p' ]);
  });

  test('Down from the block above selects the column list, then its first block', async ({ page }) => {
    await open(page, COLUMNS);
    await selectByEscape(page, 'p');

    await press(page, 'ArrowDown');
    expect(await selectedIds(page)).toEqual([ 'cl' ]);

    await press(page, 'ArrowDown');
    expect(await selectedIds(page)).toEqual([ 'l1' ]);
  });

  test('Left from a block in a column selects the column list', async ({ page }) => {
    await open(page, COLUMNS);
    await selectByEscape(page, 'r2');

    await press(page, 'ArrowLeft');
    expect(await selectedIds(page)).toEqual([ 'cl' ]);
  });

  test('Shift+Up from a column\'s first block selects the column list', async ({ page }) => {
    await open(page, COLUMNS);
    await selectByEscape(page, 'l1');

    await press(page, 'Shift+ArrowUp');
    expect(await selectedIds(page)).toEqual([ 'cl' ]);
  });

  test('the column list\'s padding shows its own ⋮⋮, which selects it and opens its "Columns" menu', async ({ page }) => {
    await open(page, COLUMNS);
    const box = await page.locator('[data-blok-id="cl"]').boundingBox();

    if (box === null) {
      throw new Error('no column list box');
    }
    // The list's top padding, above the left column: no block of a column and no resize bar.
    await page.mouse.move(box.x + 40, box.y + 3);
    await settle(page);
    await page.getByTestId('settings-toggler').click();
    await settle(page);

    expect(await selectedIds(page)).toEqual([ 'cl' ]);
    await expect(page.getByTestId('block-tunes-popover').getByTestId('block-menu-title')).toHaveText('Columns');
  });

  test('deleting the selected column list removes it with its columns', async ({ page }) => {
    await open(page, COLUMNS);
    await selectByEscape(page, 'l1');
    await press(page, 'Shift+ArrowUp');

    await press(page, 'Backspace');
    expect(await saved(page)).toBe('paragraph:p paragraph:q');
  });

  test('arrows never stop on a column, so Backspace after them takes only the block they reached', async ({ page }) => {
    await open(page, COLUMNS);
    await selectByEscape(page, 'p');
    await press(page, 'ArrowDown');
    await press(page, 'ArrowDown');

    await press(page, 'Backspace');
    await settle(page);
    const after = await saved(page);

    expect(after).not.toContain('l1');
    expect(after).toContain('L>l2');
    expect(after).toContain('R>r1');
    expect(after).toContain('R>r2');
  });

  test('one undo brings back a deleted column list with its columns (RULES C3)', async ({ page }) => {
    await open(page, COLUMNS);
    const before = await saved(page);

    await selectByEscape(page, 'l1');
    await press(page, 'Shift+ArrowUp');
    await press(page, 'Backspace');
    expect(await saved(page)).toBe('paragraph:p paragraph:q');

    await press(page, 'ControlOrMeta+z');
    await settle(page);
    expect(await saved(page)).toBe(before);
  });

  test('Cmd+D copies a selected column list with its columns and selects the copy (RULES C4)', async ({ page }) => {
    await open(page, COLUMNS);
    await selectByEscape(page, 'l1');
    await press(page, 'Shift+ArrowUp');

    await press(page, 'ControlOrMeta+d');
    await settle(page);
    const types = await page.evaluate(async () => {
      const output = await window.blokInstance?.save();

      return (output?.blocks ?? []).map((block) => block.type);
    });

    expect(types.filter((type) => type === 'column_list')).toHaveLength(2);
    expect(types.filter((type) => type === 'column')).toHaveLength(4);
    expect(types.filter((type) => type === 'paragraph')).toHaveLength(10);
    const selection = await page.evaluate(() => Array.from(document.querySelectorAll('[data-blok-selected="true"]'))
      .map((el) => el.getAttribute('data-blok-component') ?? ''));

    expect(selection).not.toContain('column');
    expect(selection.filter((tool) => tool === 'column_list')).toHaveLength(1);
    expect(await selectedIds(page)).not.toContain('cl');
  });

  test('a selected column never takes the other column\'s blocks with it', async ({ page }) => {
    await open(page, THREE_COLUMNS);
    await page.evaluate(() => {
      window.blokInstance?.blocks.getById('M')?.select?.();
    });
    await settle(page);

    await press(page, 'Backspace');
    await settle(page);
    const after = await saved(page);

    expect(after).toContain('L>l1');
    expect(after).toContain('R>r1');
    expect(after).toContain('column_list:cl');
  });

  test('deleting every block of one column keeps the other columns', async ({ page }) => {
    await open(page, THREE_COLUMNS);
    await selectByEscape(page, 'm1');

    await press(page, 'Backspace');
    await settle(page);
    expect(await saved(page)).toBe('paragraph:p column_list:cl cl>L L>l1 cl>R R>r1 paragraph:q');
  });

  test('deleting both blocks of the left column keeps the right column\'s blocks (RULES C3)', async ({ page }) => {
    await open(page, COLUMNS);
    await selectByEscape(page, 'l1');
    await press(page, 'Shift+ArrowDown');
    expect(await selectedIds(page)).toEqual([ 'l1', 'l2' ]);

    await press(page, 'Backspace');
    await settle(page);
    const after = await saved(page);

    expect(after).toContain('r1');
    expect(after).toContain('r2');
    expect(after).not.toContain('l1');
    expect(after).not.toContain('l2');
  });
});
