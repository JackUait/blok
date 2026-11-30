/**
 * Wide tables and databases scroll across the whole editor, like Notion.
 * At rest they line up with the text column. Scrolled, they slide to the
 * editor's edges, through the +/⠿ gutter. A simple table stops 32px before
 * the editor's end; a board stops at the text column's end.
 * Measured from Notion recordings at 1512x705.
 */
import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

type Box = { left: number; right: number; width: number };

const TABLE_END_GAP = 32;

const mount = async (
  page: Page,
  blocks: OutputBlockData[],
  config: { dir?: 'ltr' | 'rtl'; toolbarPosition?: 'left' | 'right' } = {}
): Promise<void> => {
  await page.evaluate(async ({ blocks: input, dir, toolbarPosition }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({
      holder,
      data: { blocks: input },
      i18n: { direction: dir },
      ...(toolbarPosition === undefined ? {} : { toolbarPosition }),
    });
    await window.blokInstance.isReady;
  }, { blocks, dir: config.dir ?? 'ltr', toolbarPosition: config.toolbarPosition });
};

const box = async (page: Page, selector: string): Promise<Box> => page.locator(selector).first().evaluate((el) => {
  const r = el.getBoundingClientRect();

  return { left: r.left, right: r.right, width: r.width };
});

/** The box inside the padding: where a padded row puts its content. */
const contentBox = async (page: Page, selector: string): Promise<Box> => page.locator(selector).first().evaluate((el) => {
  const r = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const left = r.left + parseFloat(style.paddingLeft);
  const right = r.right - parseFloat(style.paddingRight);

  return { left, right, width: right - left };
});

/** Scrolls a scroller to its inline end, in either direction. */
const scrollToEnd = async (page: Page, selector: string): Promise<void> => {
  await page.locator(selector).first().evaluate((el) => {
    el.scrollTo({ left: getComputedStyle(el).direction === 'rtl' ? -el.scrollWidth : el.scrollWidth });
  });
};

const paragraph = (text: string): OutputBlockData => ({ type: 'paragraph', data: { text } });

/** A table whose pixel columns run far past the text column. */
const wideTable = (): OutputBlockData => ({
  type: 'table',
  data: {
    withHeadings: true,
    colWidths: Array.from({ length: 10 }, () => 160),
    content: Array.from({ length: 3 }, (_, r) => Array.from({ length: 10 }, (__, c) => `r${r}c${c}`)),
  },
});

const fluidTable = (): OutputBlockData => ({
  type: 'table',
  data: {
    withHeadings: false,
    content: Array.from({ length: 2 }, (_, r) => Array.from({ length: 3 }, (__, c) => `r${r}c${c}`)),
  },
});

const board = (groups: number): OutputBlockData[] => {
  const options = Array.from({ length: groups }, (_, i) => ({ id: `opt-${i}`, label: `Group ${i}`, color: 'gray', position: `a${i}` }));

  return [
    {
      id: 'db-1',
      type: 'database',
      data: {
        schema: [
          { id: 'p-title', name: 'Title', type: 'title', position: 'a0' },
          { id: 'p-status', name: 'Status', type: 'select', position: 'a1', config: { options } },
        ],
        views: [{ id: 'v1', name: 'Board', type: 'board', position: 'a0', groupBy: 'p-status', sorts: [], filters: [], visibleProperties: ['p-title'] }],
        activeViewId: 'v1',
      },
      content: ['row-1'],
    },
    { id: 'row-1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'p-title': 'Card', 'p-status': 'opt-0' } } },
  ];
};

const REDACTOR = '[data-blok-redactor]';
const PARAGRAPH = '[data-blok-tool="paragraph"]';
const TABLE_SCROLL = '[data-blok-table-scroll]';
const TABLE_GRID = '[data-blok-table-scroll] > table';
const BOARD = '[data-blok-database-board]';
const DATABASE_TITLE = '[data-blok-database-title-row]';

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 705 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

test.describe('a wide simple table', () => {
  test('scrolls across the whole editor and stops 32px before its end', async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable()]);
    await page.locator(TABLE_GRID).waitFor();

    const redactor = await box(page, REDACTOR);
    const text = await box(page, PARAGRAPH);
    const scroller = await box(page, TABLE_SCROLL);

    expect(scroller.left).toBeCloseTo(redactor.left, 0);
    expect(scroller.right).toBeCloseTo(redactor.right, 0);
    expect((await box(page, TABLE_GRID)).left).toBeCloseTo(text.left, 0);

    await scrollToEnd(page, TABLE_SCROLL);

    expect((await box(page, TABLE_GRID)).right).toBeCloseTo(redactor.right - TABLE_END_GAP, 0);
  });

  test('shows no fade at the editor edges', async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable()]);
    await page.locator(TABLE_GRID).waitFor();
    await page.locator(TABLE_SCROLL).evaluate((el) => el.scrollTo({ left: 200 }));

    await expect(page.locator('[data-blok-table-haze="left"]')).toBeHidden();
    await expect(page.locator('[data-blok-table-haze="right"]')).toBeHidden();
  });

  test('mirrors in RTL', async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable()], { dir: 'rtl' });
    await page.locator(TABLE_GRID).waitFor();

    const redactor = await box(page, REDACTOR);
    const text = await box(page, PARAGRAPH);
    const scroller = await box(page, TABLE_SCROLL);

    expect(scroller.left).toBeCloseTo(redactor.left, 0);
    expect(scroller.right).toBeCloseTo(redactor.right, 0);
    expect((await box(page, TABLE_GRID)).right).toBeCloseTo(text.right, 0);

    await scrollToEnd(page, TABLE_SCROLL);

    expect((await box(page, TABLE_GRID)).left).toBeCloseTo(redactor.left + TABLE_END_GAP, 0);
  });

  test('bleeds into the end gutter when the toolbar sits on the right', async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable()], { toolbarPosition: 'right' });
    await page.locator(TABLE_GRID).waitFor();

    const redactor = await box(page, REDACTOR);
    const scroller = await box(page, TABLE_SCROLL);

    expect(scroller.left).toBeCloseTo(redactor.left, 0);
    expect(scroller.right).toBeCloseTo(redactor.right, 0);
    expect((await box(page, TABLE_GRID)).left).toBeCloseTo((await box(page, PARAGRAPH)).left, 0);
  });

  test('stays inside a toggle it is nested in', async ({ page }) => {
    await mount(page, [
      { id: 'tg', type: 'toggle', data: { text: 'Toggle' }, content: ['tb'] },
      { ...wideTable(), id: 'tb', parent: 'tg' },
    ]);
    await page.getByRole('button', { name: 'Expand' }).click();
    await page.locator(TABLE_GRID).waitFor();

    const scroller = await box(page, TABLE_SCROLL);
    const toggle = await box(page, '[data-blok-component="toggle"] [data-blok-nested-blocks]');

    expect(scroller.left).toBeGreaterThanOrEqual(toggle.left);
    expect(scroller.right).toBeLessThanOrEqual(toggle.right + 8);
    expect((await box(page, TABLE_GRID)).left).toBeCloseTo(scroller.left, 0);
  });

  for (const dir of ['ltr', 'rtl'] as const) {
    test(`moves its + and drag handle along as it scrolls (${dir})`, async ({ page }) => {
      await mount(page, [paragraph('Text'), wideTable()], { dir });
      await page.locator(TABLE_GRID).waitFor();

      // The toolbar opens on the table from a hovered cell.
      await page.locator(`${TABLE_GRID} [data-blok-table-cell]`).nth(1).hover();
      const actions = page.getByTestId('toolbar-actions');

      await expect(actions).toBeVisible();

      const edge = async (): Promise<number> => {
        const grid = await box(page, TABLE_GRID);
        const bar = await actions.boundingBox();

        if (bar === null) {
          throw new Error('toolbar actions have no box');
        }

        // The gap between the handles and the grid's inline-start edge.
        return dir === 'rtl' ? bar.x - grid.right : grid.left - (bar.x + bar.width);
      };
      const before = await edge();

      await page.locator(TABLE_SCROLL).evaluate((el, d) => el.scrollTo({ left: d === 'rtl' ? -200 : 200 }), dir);

      await expect.poll(edge).toBeCloseTo(before, 0);
    });
  }

  test('drives its handles from its own scroll timeline, so they never lag a frame behind', async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable()]);
    await page.locator(TABLE_GRID).waitFor();
    await page.locator(`${TABLE_GRID} [data-blok-table-cell]`).nth(1).hover();
    await expect(page.getByTestId('toolbar-actions')).toBeVisible();

    // A scroll timeline animates on the compositor, in the same frame as the scroll.
    const drivenByScroller = await page.getByTestId('toolbar-actions').evaluate((actions) => {
      const scroller = document.querySelector('[data-blok-table-scroll]');

      return actions.getAnimations().some((animation) => {
        const { timeline } = animation;

        return timeline instanceof ScrollTimeline && timeline.source === scroller;
      });
    });

    expect(drivenByScroller).toBe(true);
  });

  test('keeps a table that fits as wide as the text, with nothing to scroll', async ({ page }) => {
    await mount(page, [paragraph('Text'), fluidTable()]);
    await page.locator(TABLE_GRID).waitFor();

    const text = await box(page, PARAGRAPH);
    const grid = await box(page, TABLE_GRID);

    // The table wrapper's 20px end padding (pe-5) keeps a fitting table short of the text's end.
    expect(grid.left).toBeCloseTo(text.left, 0);
    expect(grid.right).toBeCloseTo(text.right - 20, 0);
    expect(await page.locator(TABLE_SCROLL).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  });
});

test.describe('a wide database table', () => {
  test('scrolls across the whole editor', async ({ page }) => {
    const [database, row] = board(1);

    await mount(page, [
      paragraph('Text'),
      { ...database, data: { ...database.data, views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }] } },
      row,
    ]);
    await page.locator('[data-blok-database-table-scroller]').waitFor();

    const redactor = await box(page, REDACTOR);
    const scroller = await box(page, '[data-blok-database-table-scroller]');

    expect(scroller.left).toBeCloseTo(redactor.left, 0);
    expect(scroller.right).toBeCloseTo(redactor.right, 0);
  });
});

test.describe('a wide board', () => {
  test('scrolls across the whole editor and stops at the end of the text column', async ({ page }) => {
    await mount(page, [paragraph('Text'), ...board(8)]);
    await page.locator(`${BOARD} [data-blok-database-column]`).first().waitFor();

    const redactor = await box(page, REDACTOR);
    // The title row pads itself to the text column; the test page's paragraphs are not centred.
    const text = await contentBox(page, DATABASE_TITLE);
    const scroller = await box(page, BOARD);

    expect(scroller.left).toBeCloseTo(redactor.left, 0);
    expect(scroller.right).toBeCloseTo(redactor.right, 0);
    expect((await box(page, `${BOARD} [data-blok-database-column]`)).left).toBeCloseTo(text.left, 0);

    await scrollToEnd(page, BOARD);

    const end = await page.locator(BOARD).evaluate((el) => el.lastElementChild?.getBoundingClientRect().right ?? 0);

    expect(end).toBeCloseTo(text.right, 0);
  });
});
