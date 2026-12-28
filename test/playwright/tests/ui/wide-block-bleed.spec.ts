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
import { layoutsOf } from '../helpers/layout-count';
import { countStyled } from '../helpers/style-trace';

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
const wideTable = (rows = 3): OutputBlockData => ({
  type: 'table',
  data: {
    withHeadings: true,
    colWidths: Array.from({ length: 10 }, () => 160),
    content: Array.from({ length: rows }, (_, r) => Array.from({ length: 10 }, (__, c) => `r${r}c${c}`)),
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

  test('fades at the editor edges, where the table is cut', async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable()]);
    await page.locator(TABLE_GRID).waitFor();
    await page.locator(TABLE_SCROLL).evaluate((el) => el.scrollTo({ left: 20 }));

    const left = page.locator('[data-blok-table-haze="left"]');
    const right = page.locator('[data-blok-table-haze="right"]');

    await expect(left).toHaveAttribute('data-blok-table-haze-visible', '');
    await expect(right).toHaveAttribute('data-blok-table-haze-visible', '');

    const redactor = await box(page, REDACTOR);

    expect((await box(page, '[data-blok-table-haze="left"]')).left).toBeCloseTo(redactor.left, 0);
    expect((await box(page, '[data-blok-table-haze="right"]')).right).toBeCloseTo(redactor.right, 0);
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

  test('styles only the handles when the pointer comes to a big wide table', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'the count is read from a Chromium trace');
    await mount(page, [paragraph('Text'), wideTable(60)]);
    const cell = page.locator(`${TABLE_GRID} [data-blok-table-cell]`).nth(1);

    await cell.waitFor();
    const cells = await page.locator(`${TABLE_GRID} [data-blok-table-cell]`).count();

    const styled = await countStyled(page, async () => {
      await cell.hover();
      await expect(page.getByTestId('toolbar-actions')).toBeVisible();
    });

    expect(cells).toBe(600);
    expect(styled).toBeGreaterThan(0);
    // Any restyle that reaches the cells costs more than one style for each of them.
    expect(styled).toBeLessThan(cells);
  });

  test('styles no cell when the editor grows and the table reaches further', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'the count is read from a Chromium trace');
    await mount(page, [paragraph('Text'), wideTable(60)]);
    await page.locator(`${TABLE_GRID} [data-blok-table-cell]`).nth(1).waitFor();
    const before = await box(page, TABLE_SCROLL);
    // The cells' first paint must not land in the count.
    await page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 300)));
    }));

    // Only the bleed's end changes: the block's own width stays.
    const styled = await countStyled(page, async () => {
      await page.locator(TABLE_SCROLL).evaluate((scroller) => {
        const host = scroller.parentElement?.parentElement;

        if (!(host instanceof HTMLElement)) {
          throw new Error('the table has no content element');
        }
        const name = [...host.style].find((property) => /^--_blok-table-(?:reach|bleed)-end$/.test(property)) ?? '';
        const now = parseFloat(host.style.getPropertyValue(name));

        host.style.setProperty(name, `${now + 40}px`);
      });
      await expect.poll(async () => (await box(page, TABLE_SCROLL)).right).toBeCloseTo(before.right + 40, 0);
    });

    expect(styled).toBeGreaterThan(0);
    // 60 rows of 10 cells: a restyle that reaches the cells costs at least this many.
    expect(styled).toBeLessThan(600);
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

/** What Blok 3.0.2 registers with its first table. */
const registerAsOldBlok = (page: Page): Promise<void> => page.evaluate(() => {
  const inherited = { '--_blok-table-bleed-start': true, '--_blok-table-bleed-end': true, '--_blok-table-hang': false, '--_blok-table-end-room': false };

  Object.entries(inherited).forEach(([name, inherits]) => {
    try {
      CSS.registerProperty({ name, syntax: '<length>', inherits, initialValue: '0px' });
    } catch {
      // The other Blok on the page came first, as in the old code.
    }
  });
});

/** The rules of Blok 3.0.2 for a wide table, in the one stylesheet a page has, and a gutter to reach into. */
const OLD_SHEET = `
  [data-blok-redactor] { padding-inline: 56px; }
  [data-blok-table-scroll] > table {
    --_blok-table-bleed-start: initial;
    --_blok-table-bleed-end: initial;
    --_blok-table-hang: inherit;
    --_blok-table-end-room: inherit;
    margin-inline-end: calc(var(--_blok-table-end-room) - var(--_blok-table-hang));
  }
  [data-blok-table-scroll] {
    --_blok-table-pill-room: 8px;
    --_blok-table-hang: max(var(--_blok-table-pill-room), var(--_blok-table-bleed-end, 0px));
    --_blok-table-end-room: max(var(--_blok-table-pill-room), min(var(--_blok-table-bleed-end, 0px), 32px));
    overflow-x: auto;
    margin-inline-start: calc(-1 * var(--_blok-table-bleed-start, 0px));
    padding-inline-start: var(--_blok-table-bleed-start, 0px);
    margin-inline-end: calc(-1 * var(--_blok-table-hang));
    padding-inline-end: var(--_blok-table-hang);
  }`;

const expectSpansEditor = async (page: Page): Promise<void> => {
  const redactor = await box(page, REDACTOR);

  await expect.poll(async () => (await box(page, TABLE_SCROLL)).left).toBeCloseTo(redactor.left, 0);
  await expect.poll(async () => (await box(page, TABLE_SCROLL)).right).toBeCloseTo(redactor.right, 0);
  expect((await contentBox(page, TABLE_SCROLL)).left).toBeGreaterThan(redactor.left + 40);
};

test.describe('a wide simple table beside Blok 3.0.2 on one page', () => {
  // A registration lasts as long as the document, so each order needs a new one.
  test.beforeEach(async ({ page }) => {
    await page.reload();
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test.afterEach(async ({ page }) => {
    await page.reload();
  });

  for (const oldFirst of [true, false]) {
    test(`spans the editor when the old one registers ${oldFirst ? 'first' : 'last'}`, async ({ page }) => {
      if (oldFirst) {
        await registerAsOldBlok(page);
      }
      await mount(page, [paragraph('Text'), wideTable()]);
      await registerAsOldBlok(page);

      await expectSpansEditor(page);
      await expect(page.locator(TABLE_SCROLL)).toBeVisible();
    });

    test(`spans the editor under the old stylesheet when the old one registers ${oldFirst ? 'first' : 'last'}`, async ({ page }) => {
      await page.evaluate((css) => {
        document.getElementById('blok-styles')?.remove();
        const sheet = document.createElement('style');

        sheet.id = 'blok-styles';
        sheet.textContent = css;
        document.head.prepend(sheet);
      }, OLD_SHEET);
      if (oldFirst) {
        await registerAsOldBlok(page);
      }
      await mount(page, [paragraph('Text'), wideTable()]);
      await registerAsOldBlok(page);

      await expectSpansEditor(page);
      await expect(page.locator(TABLE_SCROLL)).toBeVisible();
    });

    test(`lets the old one's table span its editor under our stylesheet when the old one registers ${oldFirst ? 'first' : 'last'}`, async ({ page }) => {
      if (oldFirst) {
        await registerAsOldBlok(page);
      }
      await mount(page, [paragraph('Text'), wideTable()]);
      await registerAsOldBlok(page);
      await expectSpansEditor(page);
      const before = await box(page, TABLE_SCROLL);

      // The old editor writes only the old names.
      await page.locator(TABLE_SCROLL).evaluate((scroller) => {
        const host = scroller.parentElement?.parentElement;

        if (!(host instanceof HTMLElement)) {
          throw new Error('the table has no content element');
        }
        ['start', 'end'].forEach((side) => {
          const written = [...host.style].find((name) => name.endsWith(`-${side}`) && /^--_blok-table-(?:reach|bleed)-/.test(name)) ?? '';
          const value = host.style.getPropertyValue(written);

          host.style.removeProperty(written);
          host.style.setProperty(`--_blok-table-bleed-${side}`, value);
        });
      });

      expect(await box(page, TABLE_SCROLL)).toEqual(before);
    });
  }
});

test.describe('many tables that change size together', () => {
  test('lay the page out as often as a few do', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'the count is read from a Chromium trace');

    const layoutsWith = async (tables: number): Promise<number> => {
      await mount(page, Array.from({ length: tables }, (_, i) => (i % 2 === 0 ? wideTable() : fluidTable())));
      await expect(page.locator(TABLE_GRID)).toHaveCount(tables);
      const settle = (): Promise<void> => page.evaluate(async () => {
        const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

        await Array.from({ length: 6 }).reduce<Promise<void>>((before) => before.then(frame), Promise.resolve());
      });

      await settle();

      return layoutsOf(page, async () => {
        await page.getByTestId('blok-editor').evaluate((editor) => {
          const holder = editor.parentElement;

          if (holder === null) {
            throw new Error('the editor has no holder');
          }
          holder.style.width = `${holder.clientWidth - 100}px`;
        });
        await settle();
      });
    };
    const few = await layoutsWith(4);
    const many = await layoutsWith(40);

    expect(few).toBeGreaterThan(0);
    // Each table measures and then writes: one by one, that is a layout or more for each of the 36 more.
    expect(many - few).toBeLessThan(12);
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

    // The last column stops at the text's end. "+ New group" sits past it, in the gutter, as Notion's does
    // (dnd lab db-fullpage-board-card-within-column).
    const end = await page.locator(BOARD).evaluate((el) => [...el.querySelectorAll(':scope > [data-blok-database-column]')].at(-1)?.getBoundingClientRect().right ?? 0);

    expect(end).toBeCloseTo(text.right, 0);

    // The scroll still reaches the whole "+ New group".
    const add = await box(page, `${BOARD} > [data-blok-database-add-column]`);
    const scrolled = await box(page, BOARD);

    expect(add.right).toBeLessThanOrEqual(scrolled.right + 0.5);
  });
});

type Rect = { left: number; right: number; top: number; bottom: number };

/** Selects every block, the way a user does: click text, then select all. */
const selectAll = async (page: Page): Promise<void> => {
  await page.locator(PARAGRAPH).first().click();
  for (let press = 0; press < 3 && await page.locator('[data-blok-component="table"][data-blok-selected="true"]').count() === 0; press++) {
    await page.keyboard.press('ControlOrMeta+a');
  }
  await expect(page.locator('[data-blok-component="table"][data-blok-selected="true"]')).toHaveCount(1);
};

/** Where the selected table's tint lies, and the part of the grid a user sees. */
const tintAndVisibleGrid = async (page: Page): Promise<{ tint: Rect; grid: Rect }> =>
  page.locator('[data-blok-component="table"]').locator('[data-blok-element-content]').first().evaluate((content) => {
    const scroller = content.querySelector('[data-blok-table-scroll]');
    const table = scroller?.querySelector('table');

    if (!(scroller instanceof HTMLElement) || !(table instanceof HTMLElement)) {
      throw new Error('no table');
    }
    const after = getComputedStyle(content, '::after');
    const c = content.getBoundingClientRect();
    const tint = {
      left: c.left + content.clientLeft + parseFloat(after.left),
      right: c.left + content.clientLeft + content.clientWidth - parseFloat(after.right),
      top: c.top + content.clientTop + parseFloat(after.top),
      bottom: c.top + content.clientTop + content.clientHeight - parseFloat(after.bottom),
    };
    const s = scroller.getBoundingClientRect();
    const t = table.getBoundingClientRect();
    const clipLeft = s.left + scroller.clientLeft;
    const clipTop = s.top + scroller.clientTop;
    const grid = {
      left: Math.max(t.left, clipLeft),
      right: Math.min(t.right, clipLeft + scroller.clientWidth),
      top: Math.max(t.top, clipTop),
      bottom: Math.min(t.bottom, clipTop + scroller.clientHeight),
    };

    return { tint, grid };
  });

/** Per edge (left, right, top, bottom): whether the tint lies on the visible grid's edge. */
const tintEdgesOnGrid = async (page: Page): Promise<boolean[]> => {
  const { tint, grid } = await tintAndVisibleGrid(page);

  return [ tint.left - grid.left, tint.right - grid.right, tint.top - grid.top, tint.bottom - grid.bottom ].map((d) => Math.abs(d) <= 1);
};

const ALL_EDGES = [ true, true, true, true ];

test.describe('a selected table', () => {
  test('tints the columns that run past the text column, and nothing past the grid', async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable()]);
    await page.locator(TABLE_GRID).waitFor();
    await selectAll(page);

    await expect.poll(() => tintEdgesOnGrid(page)).toEqual(ALL_EDGES);
  });

  test('tints the grid as it shows when scrolled to the end', async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable()]);
    await page.locator(TABLE_GRID).waitFor();
    await scrollToEnd(page, TABLE_SCROLL);
    await selectAll(page);

    await expect.poll(() => tintEdgesOnGrid(page)).toEqual(ALL_EDGES);
  });

  test('tints the grid as it shows when scrolled to the end, right to left', async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable()], { dir: 'rtl' });
    await page.locator(TABLE_GRID).waitFor();
    await scrollToEnd(page, TABLE_SCROLL);
    await selectAll(page);

    await expect.poll(() => tintEdgesOnGrid(page)).toEqual(ALL_EDGES);
  });

  test('leaves the scrollbar under the grid untinted', async ({ page }) => {
    // Headless Chromium hides scrollbars even when styled, so room under the
    // grid stands in for a classic scrollbar (a Mac with a mouse).
    await page.addStyleTag({ content: '[data-blok-table-scroll] { padding-bottom: 16px; }' });
    await mount(page, [paragraph('Text'), wideTable()]);
    await page.locator(TABLE_GRID).waitFor();
    await selectAll(page);

    await expect.poll(() => tintEdgesOnGrid(page)).toEqual(ALL_EDGES);
  });

  // Corner rule 7: the plate is the grid itself, so it takes the grid's square corner.
  test('draws the tint with the grid\'s square corner', async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable()]);
    await page.locator(TABLE_GRID).waitFor();
    await selectAll(page);

    const radii = await page.locator('[data-blok-component="table"]').locator('[data-blok-element-content]').first().evaluate((content) => {
      const grid = content.querySelector('table');

      return { tint: getComputedStyle(content, '::after').borderTopLeftRadius, grid: grid === null ? '' : getComputedStyle(grid).borderTopLeftRadius };
    });

    expect(radii).toEqual({ tint: '0px', grid: '0px' });
  });

  test('ends the tint at the end of a narrow grid', async ({ page }) => {
    await mount(page, [paragraph('Text'), fluidTable()]);
    await page.locator(TABLE_GRID).waitFor();
    await selectAll(page);

    await expect.poll(() => tintEdgesOnGrid(page)).toEqual(ALL_EDGES);
  });
});

test.describe('the add-column bar of a wide table', () => {
  const ADD_BAR_GAP = 9;

  /** The bar's offset from the grid's end, and how far its box runs past the scroller's end. */
  const barPlace = async (page: Page): Promise<{ gap: number; overhang: number }> => page.locator(TABLE_SCROLL).first().evaluate((scroller) => {
    const bar = scroller.parentElement?.querySelector('[data-blok-table-add-col]');
    const grid = scroller.querySelector('table');

    if (!(bar instanceof HTMLElement) || grid === null) {
      throw new Error('no add-column bar');
    }
    const b = bar.getBoundingClientRect();

    return { gap: Math.round(b.left - grid.getBoundingClientRect().right), overhang: Math.round(b.right - scroller.getBoundingClientRect().right) };
  });

  test('keeps its gap from the grid when the table is scrolled to its end', async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable()]);
    await page.locator(TABLE_GRID).waitFor();
    await scrollToEnd(page, TABLE_SCROLL);

    await expect.poll(async () => (await barPlace(page)).gap).toBe(ADD_BAR_GAP);
    expect((await barPlace(page)).overhang).toBeLessThanOrEqual(0);
  });

  test('keeps its gap from the grid at rest', async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable()]);
    await page.locator(TABLE_GRID).waitFor();
    await page.locator(TABLE_SCROLL).first().evaluate((el) => {
      el.scrollTo({ left: 0 });
    });

    await expect.poll(async () => (await barPlace(page)).overhang).toBeLessThanOrEqual(0);
  });
});
