import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/**
 * RULES lane C: Shift+Arrow extends a block selection through the tree,
 * Cmd+Shift+Arrow moves it one drop slot, Tab and Shift+Tab nest it, and
 * Shift+click ranges across containers. Each case starts from a real caret
 * and Escape, the way a user selects a block.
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

/** a, toggle t (c1, c2, c3), b */
const TOGGLE = (isOpen = true): Blocks => [
  P('a'),
  { id: 't', type: 'toggle', data: { text: 'Toggle t', isOpen }, content: [ 'c1', 'c2', 'c3' ] },
  P('c1', 't'),
  P('c2', 't'),
  P('c3', 't'),
  P('b'),
];

/** a, callout k (k1, k2), b */
const CALLOUT: Blocks = [
  P('a'),
  { id: 'k', type: 'callout', data: { emoji: '💡' }, content: [ 'k1', 'k2' ] },
  P('k1', 'k'),
  P('k2', 'k'),
  P('b'),
];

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

/** a, tabs (tab 1: x1, x2 | tab 2: y1), z */
const TABS: Blocks = [
  P('a'),
  { id: 'tb', type: 'tabs', data: {}, content: [ 't1', 't2' ] },
  { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: [ 'x1', 'x2' ] },
  P('x1', 't1'),
  P('x2', 't1'),
  { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: [ 'y1' ] },
  P('y1', 't2'),
  P('z'),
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
  await openFixtureToggles(page, { blocks });
};

const settle = async (page: Page): Promise<void> => {
  await page.evaluate((wait) => new Promise((done) => {
    setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), wait);
  }), SETTLE_MS);
};

const input = (page: Page, id: string) => page.locator(`[data-blok-id="${id}"]`).locator('[contenteditable="true"]').first();

const selectedIds = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map((el) => el.getAttribute('data-blok-id') ?? ''));

/** Each saved block as `id` or `parent>id`, in saved order. */
const tree = async (page: Page): Promise<string> => page.evaluate(async () => {
  const saved = await window.blokInstance?.save();

  return (saved?.blocks ?? [])
    .filter((block) => ![ 'column', 'tab' ].includes(block.type))
    .map((block) => block.parent === undefined ? block.id : `${block.parent}>${block.id}`)
    .join(' ');
});

/** Escape from a caret at the end of the block's text: the block is selected. */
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

test.describe('extend and move a block selection (RULES lane C)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1100, height: 900 });
  });

  test.describe('Shift+Arrow', () => {
    test('K20: Shift+Up from a callout\'s first child selects the callout alone, then the block above', async ({ page }) => {
      await open(page, CALLOUT);
      await selectByEscape(page, 'k1');

      await press(page, 'Shift+ArrowUp');
      expect(await selectedIds(page)).toEqual([ 'k' ]);

      await press(page, 'Shift+ArrowUp');
      expect(await selectedIds(page)).toEqual([ 'a', 'k' ]);
    });

    test('K19: Shift+Down from a toggle\'s last child adds the block after the toggle', async ({ page }) => {
      await open(page, TOGGLE());
      await selectByEscape(page, 'c3');

      await press(page, 'Shift+ArrowDown');
      expect(await selectedIds(page)).toEqual([ 'c3', 'b' ]);
    });

    test('K19: Shift+Down from a toggle adds its next sibling, never its child', async ({ page }) => {
      await open(page, TOGGLE());
      await selectByEscape(page, 'a');

      await press(page, 'Shift+ArrowDown');
      await press(page, 'Shift+ArrowDown');
      expect(await selectedIds(page)).toEqual([ 'a', 't', 'b' ]);
    });

    test('K18: the opposite key shrinks from the moving end', async ({ page }) => {
      await open(page, TOGGLE());
      await selectByEscape(page, 'c1');

      await press(page, 'Shift+ArrowDown');
      await press(page, 'Shift+ArrowDown');
      expect(await selectedIds(page)).toEqual([ 'c1', 'c2', 'c3' ]);

      await press(page, 'Shift+ArrowUp');
      expect(await selectedIds(page)).toEqual([ 'c1', 'c2' ]);
    });

    test('K21: Shift+Down from the left column\'s last block adds the right column\'s first block', async ({ page }) => {
      await open(page, COLUMNS);
      await selectByEscape(page, 'l2');

      await press(page, 'Shift+ArrowDown');
      expect(await selectedIds(page)).toEqual([ 'l2', 'r1' ]);
    });

    test('K21: Shift+Up from a column\'s first block selects the whole column list, never the blocks around it', async ({ page }) => {
      await open(page, COLUMNS);
      await selectByEscape(page, 'r1');

      await press(page, 'Shift+ArrowUp');
      expect(await selectedIds(page)).toEqual([ 'l2', 'r1' ]);

      await selectByEscape(page, 'l1');
      await press(page, 'Shift+ArrowUp');
      expect(await selectedIds(page)).toEqual([ 'l1', 'l2', 'r1', 'r2' ]);
    });

    test('C9: Shift+Up from a tab\'s first block selects the tabs block; Shift+Down from its last leaves it', async ({ page }) => {
      await open(page, TABS);
      await selectByEscape(page, 'x1');

      await press(page, 'Shift+ArrowUp');
      expect(await selectedIds(page)).toEqual([ 'tb' ]);

      await selectByEscape(page, 'x2');
      await press(page, 'Shift+ArrowDown');
      expect(await selectedIds(page)).toEqual([ 'x2', 'z' ]);
    });

    test('F2 kept: Shift+Down at the end of a caret\'s text selects the block and the next', async ({ page }) => {
      await open(page, TOGGLE());
      await input(page, 'a').click();
      await page.keyboard.press('End');

      await press(page, 'Shift+ArrowDown');
      expect(await selectedIds(page)).toEqual([ 'a', 't' ]);
    });
  });

  test.describe('Cmd+Shift+Arrow', () => {
    test('K25: a toggle\'s first child goes out above it; one undo puts it back', async ({ page }) => {
      await open(page, TOGGLE());
      await selectByEscape(page, 'c1');

      await press(page, 'ControlOrMeta+Shift+ArrowUp');
      expect(await tree(page)).toBe('a c1 t t>c2 t>c3 b');
      expect(await selectedIds(page)).toEqual([ 'c1' ]);

      await press(page, 'ControlOrMeta+z');
      expect(await tree(page)).toBe('a t t>c1 t>c2 t>c3 b');
    });

    test('K25: a callout\'s last child goes out below it', async ({ page }) => {
      await open(page, CALLOUT);
      await selectByEscape(page, 'k2');

      await press(page, 'ControlOrMeta+Shift+ArrowDown');
      expect(await tree(page)).toBe('a k k>k1 k2 b');
    });

    test('K25: the block above an open toggle goes in first; the block below goes in last', async ({ page }) => {
      await open(page, TOGGLE());
      await selectByEscape(page, 'a');
      await press(page, 'ControlOrMeta+Shift+ArrowDown');
      expect(await tree(page)).toBe('t t>a t>c1 t>c2 t>c3 b');

      await selectByEscape(page, 'b');
      await press(page, 'ControlOrMeta+Shift+ArrowUp');
      expect(await tree(page)).toBe('t t>a t>c1 t>c2 t>c3 t>b');
    });

    test('K25: a closed toggle is hopped over', async ({ page }) => {
      await open(page, TOGGLE(false));
      await selectByEscape(page, 'a');

      await press(page, 'ControlOrMeta+Shift+ArrowDown');
      expect(await tree(page)).toBe('t t>c1 t>c2 t>c3 a b');
    });

    test('K25: the left column\'s last block moves to the top of the right column', async ({ page }) => {
      await open(page, COLUMNS);
      await selectByEscape(page, 'l2');

      await press(page, 'ControlOrMeta+Shift+ArrowDown');
      expect(await tree(page)).toBe('p cl L>l1 R>l2 R>r1 R>r2 q');
    });

    test('K25: the page\'s first block does not move up', async ({ page }) => {
      await open(page, TOGGLE());
      await selectByEscape(page, 'a');

      await press(page, 'ControlOrMeta+Shift+ArrowUp');
      expect(await tree(page)).toBe('a t t>c1 t>c2 t>c3 b');
      expect(await selectedIds(page)).toEqual([ 'a' ]);
    });

    test('C9: a tab\'s first block goes out above the tabs block', async ({ page }) => {
      await open(page, TABS);
      await selectByEscape(page, 'x1');

      await press(page, 'ControlOrMeta+Shift+ArrowUp');
      expect(await tree(page)).toBe('a x1 tb t1>x2 t2>y1 z');
    });

    test('K26: a non-adjacent set gathers after its last block', async ({ page }) => {
      await open(page, [ P('a'), P('b'), P('c'), P('d') ]);
      await selectByEscape(page, 'a');
      await input(page, 'c').click({ modifiers: [ 'ControlOrMeta', 'Shift' ] });
      await settle(page);
      expect(await selectedIds(page)).toEqual([ 'a', 'c' ]);

      await press(page, 'ControlOrMeta+Shift+ArrowDown');
      expect(await tree(page)).toBe('b a c d');
      expect(await selectedIds(page)).toEqual([ 'a', 'c' ]);
    });
  });

  test.describe('Tab and Shift+Tab', () => {
    test('K23: Tab under a closed toggle nests the block and opens the toggle', async ({ page }) => {
      await open(page, TOGGLE(false));
      await selectByEscape(page, 'b');

      await press(page, 'Tab');
      expect(await tree(page)).toBe('a t t>c1 t>c2 t>c3 t>b');
      await expect(input(page, 'b')).toBeVisible();
      expect(await selectedIds(page)).toEqual([ 'b' ]);
    });

    test('K24: Shift+Tab moves a middle child out; the siblings after it become its children', async ({ page }) => {
      await open(page, TOGGLE());
      await selectByEscape(page, 'c2');

      await press(page, 'Shift+Tab');
      expect(await tree(page)).toBe('a t t>c1 c2 c2>c3 b');
    });
  });

  test.describe('Shift+click', () => {
    test('C1: from a child to the block after its container selects the remaining siblings and that block', async ({ page }) => {
      await open(page, TOGGLE());
      await input(page, 'c2').click();
      await input(page, 'b').click({ modifiers: [ 'Shift' ] });
      await settle(page);

      expect(await selectedIds(page)).toEqual([ 'c2', 'c3', 'b' ]);
    });

    test('C1: from a block to a child of the next container stops at the container', async ({ page }) => {
      await open(page, TOGGLE());
      await input(page, 'a').click();
      await input(page, 'c2').click({ modifiers: [ 'Shift' ] });
      await settle(page);

      expect(await selectedIds(page)).toEqual([ 'a', 't' ]);
    });
  });
});
