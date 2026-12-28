/**
 * A selection box on a board picks the cards it touches. The board measures a
 * few cards per column; here every card is measured, and both must agree:
 * columns of different heights, cards of different heights, and a filter.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Blok, OutputBlockData } from '@/types';

import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { layoutsOf } from '../helpers/layout-count';

declare global {
  interface Window {
    blokInstance?: Blok;
    inputReads?: number;
  }
}

const GROUPS = ['todo', 'doing', 'done'];
/** 24 cards in the first column, 5 in the second, none in the third. */
const ROWS = Array.from({ length: 29 }, (_, at) => ({
  id: `row${at}`,
  title: at % 3 === 0 ? 'A long title that needs a second line and then a third line in a narrow card' : `Card ${at}`,
  group: at < 24 ? 'todo' : 'doing',
}));

const boardWith = (view: Record<string, unknown>): OutputBlockData[] => [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [
        { id: 'name', name: 'Name', type: 'title', position: 'a0' },
        { id: 'status', name: 'Status', type: 'select', position: 'a1', config: { options: GROUPS.map((id, at) => ({ id, label: id, color: 'gray', position: `a${at}` })) } },
      ],
      views: [{ id: 'board', name: 'Board', type: 'board', position: 'a0', groupBy: 'status', sorts: [], filters: [], visibleProperties: ['name'], ...view }],
      activeViewId: 'board',
    },
    content: ROWS.map(({ id }) => id),
  },
  ...ROWS.map(({ id, title, group }, at) => ({ id, type: 'database-row', parent: 'db', data: { position: `a${String(at).padStart(3, '0')}`, properties: { name: title, status: group } } })),
];

const open = async (page: Page, view: Record<string, unknown> = {}): Promise<void> => {
  await page.setViewportSize({ width: 1300, height: 900 });
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (blocks) => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks } });
    await window.blokInstance.isReady;
  }, boardWith(view));
  await expect(page.locator('[data-blok-database-card]').first()).toBeVisible();
};

/** The cards the drawn box touches, with every card measured, and the cards shown as picked. */
const compare = (page: Page): Promise<{ touched: string[]; picked: string[] }> => page.evaluate(() => {
  const box = document.querySelector('[data-blok-database-board-lasso]')?.getBoundingClientRect() ?? new DOMRect();
  const cards = Array.from(document.querySelectorAll('[data-blok-database-card]'));
  const ids = (list: Element[]): string[] => list.map((card) => card.getAttribute('data-row-id') ?? '');

  return {
    touched: ids(cards.filter((card) => {
      const rect = card.getBoundingClientRect();

      return rect.right > box.left && rect.left < box.right && rect.bottom > box.top && rect.top < box.bottom;
    })),
    picked: ids(cards.filter((card) => card.hasAttribute('data-blok-database-row-selected'))),
  };
});

test.describe('a selection box on a board', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  for (const [name, view] of Object.entries({
    'columns of different heights': {},
    'with a filter': { filters: [{ id: 'f1', propertyId: 'name', operator: 'contains', value: 'Card' }] },
  })) {
    test(`picks the cards it touches: ${name}`, async ({ page }) => {
      await open(page, view);
      const second = await page.locator('[data-blok-database-cards]').nth(1).boundingBox();

      if (second === null) {
        throw new Error('no second column');
      }
      const from = { x: second.x - 3, y: 860 };
      const sizes = new Set<number>();

      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (const [x, y] of [[-40, 800], [-60, 640], [-90, 400], [60, 400], [60, 260], [120, 200], [-30, 330], [-30, 830]]) {
        await page.mouse.move(from.x + x, y);
        const { touched, picked } = await compare(page);

        sizes.add(touched.length);
        expect(picked, `to ${x}, ${y}`).toEqual(touched);
      }
      await page.mouse.up();
      expect(sizes.size).toBeGreaterThan(3);
    });
  }

  test('a move that picks nothing new lays the board out once and does not read the block', async ({ page }) => {
    await open(page);
    const second = await page.locator('[data-blok-database-cards]').nth(1).boundingBox();

    if (second === null) {
      throw new Error('no second column');
    }
    const x = second.x - 3;

    // In the empty part under the second column: no card is near.
    await page.mouse.move(x + 60, 800);
    await page.mouse.down();
    await page.mouse.move(x + 70, 790);
    await expect(page.locator('[data-blok-database-board-lasso]')).toHaveCount(1);
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
    // Every read of the block's inputs goes through this selector.
    await page.evaluate(() => {
      const findAll = Element.prototype.querySelectorAll;

      window.inputReads = 0;
      Element.prototype.querySelectorAll = function (this: Element, selector: string) {
        window.inputReads = (window.inputReads ?? 0) + (selector.includes('[contenteditable]') || selector.includes('textarea') ? 1 : 0);

        return findAll.call(this, selector);
      } as typeof findAll;
    });

    const layouts = await layoutsOf(page, async () => {
      for (const move of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
        await page.mouse.move(x + 70 + move * 3, 790 - move * 3);
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
      }
    });

    expect(await page.evaluate(() => window.inputReads)).toBe(0);
    expect(layouts).toBeLessThanOrEqual(12);
    await page.mouse.up();
  });
});
