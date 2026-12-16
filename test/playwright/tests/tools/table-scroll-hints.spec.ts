/**
 * A wide table says it scrolls two ways (USER, 2026-12-03, Table Scroll Hint Lab):
 * a 48px fade on each cut edge, and a slim thumb on a rail under the table.
 * The thumb shows while the table scrolls, and always on a screen with no
 * hover. Its rail runs from where the table starts to where it ends
 * at the end of the scroll, so the thumb stops on the table's edge.
 */
import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
    tableHintChanges?: number;
  }
}

type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };

const REDACTOR = '[data-blok-redactor]';
const ROOT = '[data-blok-table-root]';
const SCROLL = '[data-blok-table-scroll]';
const GRID = '[data-blok-table-scroll] > table';
const RAIL = '[data-blok-table-thumb-rail]';
const THUMB = '[data-blok-table-thumb-rail] > [data-blok-scroll-thumb]';
const HAZE_LEFT = '[data-blok-table-haze="left"]';
const HAZE_RIGHT = '[data-blok-table-haze="right"]';
const HAZE_ON = 'data-blok-table-haze-visible';
const ADD_ROW = '[data-blok-table-add-row]';

const mount = async (
  page: Page,
  blocks: OutputBlockData[],
  config: { dir?: 'ltr' | 'rtl'; readOnly?: boolean } = {}
): Promise<void> => {
  await page.evaluate(async ({ blocks: input, dir, readOnly }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    window.tableHintChanges = 0;
    window.blokInstance = new window.Blok({
      holder,
      readOnly,
      data: { blocks: input },
      i18n: { direction: dir },
      onChange: () => {
        window.tableHintChanges = (window.tableHintChanges ?? 0) + 1;
      },
    });
    await window.blokInstance.isReady;
  }, { blocks, dir: config.dir ?? 'ltr', readOnly: config.readOnly ?? false });
  await page.locator(GRID).first().waitFor();
};

const box = async (page: Page, selector: string): Promise<Box> => page.locator(selector).first().evaluate((el) => {
  const r = el.getBoundingClientRect();

  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
});

const scrollLeft = (page: Page): Promise<number> => page.locator(SCROLL).first().evaluate((el) => el.scrollLeft);

const maxScroll = (page: Page): Promise<number> => page.locator(SCROLL).first().evaluate((el) => el.scrollWidth - el.clientWidth);

/** Scrolls to the inline end, in either direction, and waits for the thumb to follow. */
const scrollToEnd = async (page: Page): Promise<void> => {
  await page.locator(SCROLL).first().evaluate((el) => new Promise<void>((resolve) => {
    // Already at the end, the scroll below fires no scroll event.
    if (Math.abs(el.scrollLeft) >= el.scrollWidth - el.clientWidth - 1) {
      requestAnimationFrame(() => resolve());

      return;
    }
    el.addEventListener('scroll', () => requestAnimationFrame(() => resolve()), { once: true });
    el.scrollTo({ left: getComputedStyle(el).direction === 'rtl' ? -el.scrollWidth : el.scrollWidth });
  }));
};

const railOpacity = (page: Page): Promise<string> => page.locator(RAIL).first().evaluate((el) => getComputedStyle(el).opacity);

const paragraph = (text: string): OutputBlockData => ({ type: 'paragraph', data: { text } });

/** Sixteen 160px columns: far wider than the text column and the 1512px page. */
const wideTable = (extra: Partial<OutputBlockData> = {}): OutputBlockData => ({
  type: 'table',
  data: {
    withHeadings: true,
    colWidths: Array.from({ length: 16 }, () => 160),
    content: Array.from({ length: 3 }, (_, r) => Array.from({ length: 16 }, (__, c) => `r${r}c${c}`)),
  },
  ...extra,
});

const fitTable = (): OutputBlockData => ({
  type: 'table',
  data: {
    withHeadings: false,
    content: Array.from({ length: 2 }, (_, r) => Array.from({ length: 3 }, (__, c) => `r${r}c${c}`)),
  },
});

/** The wide table inside a callout, which cuts it at its own edge. */
const nestedWideTable = (): OutputBlockData[] => [
  { id: 'co', type: 'callout', data: { emoji: '' }, content: ['tb'] },
  wideTable({ id: 'tb', parent: 'co' }),
];

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 705 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

test.describe('a wide table on the page', () => {
  test.beforeEach(async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable(), paragraph('After')]);
  });

  test('fades 48px at the editor edge on the side that has more columns', async ({ page }) => {
    const redactor = await box(page, REDACTOR);
    const scroller = await box(page, SCROLL);

    await expect(page.locator(HAZE_RIGHT)).toHaveAttribute(HAZE_ON, '');
    await expect(page.locator(HAZE_LEFT)).not.toHaveAttribute(HAZE_ON, '');
    await expect(page.locator(HAZE_RIGHT)).toHaveCSS('opacity', '1');

    const right = await box(page, HAZE_RIGHT);

    expect(right.right).toBeCloseTo(redactor.right, 0);
    expect(right.width).toBe(48);
    // The fade covers the table only, not the thumb under it.
    expect(right.top).toBeCloseTo(scroller.top, 0);
    expect(right.bottom).toBeCloseTo(scroller.bottom, 0);

    await page.locator(SCROLL).evaluate((el) => el.scrollTo({ left: 200 }));
    await expect(page.locator(HAZE_LEFT)).toHaveAttribute(HAZE_ON, '');
    await expect(page.locator(HAZE_RIGHT)).toHaveAttribute(HAZE_ON, '');

    expect((await box(page, HAZE_LEFT)).left).toBeCloseTo(redactor.left, 0);

    await scrollToEnd(page);
    await expect(page.locator(HAZE_RIGHT)).not.toHaveAttribute(HAZE_ON, '');
    await expect(page.locator(HAZE_LEFT)).toHaveAttribute(HAZE_ON, '');
  });

  test('the thumb starts on the table\'s left edge and ends on its right edge', async ({ page }) => {
    const gridAtRest = await box(page, GRID);
    const thumbAtRest = await box(page, THUMB);

    expect(thumbAtRest.left).toBeCloseTo(gridAtRest.left, 0);
    expect(thumbAtRest.height).toBe(4);
    // 31px under the grid: the rail starts 26px down, under the add-row bar, and the bar is 5px into it.
    expect(thumbAtRest.top - gridAtRest.bottom).toBeCloseTo(31, 0);

    await scrollToEnd(page);

    const gridAtEnd = await box(page, GRID);
    const thumbAtEnd = await box(page, THUMB);

    expect(thumbAtEnd.right).toBeCloseTo(gridAtEnd.right, 0);
  });

  test('the thumb is as wide as the share of the table on screen', async ({ page }) => {
    const rail = await box(page, RAIL);
    const thumb = await box(page, THUMB);
    const share = await page.locator(SCROLL).evaluate((el) => el.clientWidth / el.scrollWidth);

    expect(thumb.width).toBeCloseTo(rail.width * share, 0);
  });

  test('the thumb shows only while the table scrolls, not on hover', async ({ page }) => {
    expect(await railOpacity(page)).toBe('0');

    // A cell on screen: hovering an off-screen one would scroll the table to it.
    await page.locator('[data-blok-table-cell]').nth(1).hover();
    // Absence: wait past the 150ms fade before reading.
    await page.evaluate(() => new Promise<void>((resolve) => {
      setTimeout(resolve, 300);
    }));
    expect(await railOpacity(page)).toBe('0');

    await page.mouse.wheel(200, 0);
    await expect(page.locator(RAIL)).toHaveCSS('opacity', '1');

    await expect(page.locator(RAIL)).toHaveCSS('opacity', '0');
  });

  test('the thumb thickens to 6px under the pointer', async ({ page }) => {
    const thumb = await box(page, THUMB);

    await page.mouse.move(thumb.left + 40, thumb.top + 2);
    await expect(page.locator(RAIL)).toHaveCSS('opacity', '1');
    await expect(page.locator(THUMB)).toHaveCSS('height', '6px');
  });

  test('dragging the thumb scrolls the table, and it stays shown while dragged off the table', async ({ page }) => {
    const rail = await box(page, RAIL);
    const thumb = await box(page, THUMB);
    const max = await maxScroll(page);

    await page.mouse.move(thumb.left + 40, thumb.top + 2);
    await page.mouse.down();
    await page.mouse.move(thumb.left + 140, thumb.top + 200, { steps: 5 });

    // 100px of the thumb's free travel is the same share of the scroll range.
    await expect.poll(() => scrollLeft(page)).toBeCloseTo((100 * max) / (rail.width - thumb.width), 0);
    await expect(page.locator(RAIL)).toHaveCSS('opacity', '1');

    await page.mouse.up();
    await expect(page.locator(RAIL)).toHaveCSS('opacity', '0');
  });

  test('a press on the rail beside the thumb glides there and lands once', async ({ page }) => {
    const rail = await box(page, RAIL);
    const max = await maxScroll(page);
    const seen: number[] = [];

    // The rail's very end: the table's corner-drag zone reaches under it there.
    await page.mouse.move(rail.right - 2, rail.top + 7);
    await page.mouse.down();
    await page.mouse.up();

    await expect.poll(async () => {
      seen.push(await scrollLeft(page));

      return seen[seen.length - 1];
    }).toBe(max);

    // It never passes the end and comes back.
    expect(Math.max(...seen)).toBe(max);
  });

  test('none of it is an edit: hovering, scrolling and dragging the thumb change nothing', async ({ page }) => {
    await page.evaluate(() => {
      window.tableHintChanges = 0;
    });

    // Hovering an off-screen cell scrolls the table, and the thumb with it: read the thumb after.
    // A press beside the thumb starts a glide that would undo the scroll to the end below.
    await page.locator('[data-blok-table-cell]').nth(11).hover();
    const thumb = await box(page, THUMB);

    await page.mouse.move(thumb.left + 40, thumb.top + 2);
    await page.mouse.down();
    await page.mouse.move(thumb.left + 200, thumb.top + 2, { steps: 5 });
    await page.mouse.up();
    await scrollToEnd(page);
    await expect(page.locator(HAZE_LEFT)).toHaveAttribute(HAZE_ON, '');
    // Longer than the 400ms onChange batch window: absence needs a fixed wait.
    await page.evaluate(() => new Promise<void>((resolve) => {
      setTimeout(resolve, 600);
    }));

    // Still at the end: no glide from a missed press pulled it back.
    expect(await scrollLeft(page)).toBe(await maxScroll(page));
    expect(await page.evaluate(() => window.tableHintChanges)).toBe(0);
  });

  test('the thumb replaces the browser scrollbar', async ({ page }) => {
    await expect(page.locator(SCROLL)).toHaveCSS('scrollbar-width', 'none');
  });

  test('the thumb sits under the add-row bar and never over it', async ({ page }) => {
    const grid = await box(page, GRID);

    // Near the grid's bottom edge the add-row bar shows. The rail has its box even while faded.
    await page.mouse.move(grid.left + 60, grid.bottom - 6);
    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '1');

    const rail = await box(page, RAIL);
    const bar = await box(page, `${ADD_ROW} > *`);

    // Notion's 14px bar sits 9px off the grid (a94bbf7501).
    expect(bar.top - grid.bottom).toBeCloseTo(9, 0);
    expect(rail.top - bar.bottom).toBeCloseTo(3, 0);
  });

  test('scrolling the table hides both + bars', async ({ page }) => {
    const grid = await box(page, GRID);
    const scroller = await box(page, SCROLL);

    // The bottom-right corner of the visible grid: both bars show.
    await page.mouse.move(scroller.right - 30, grid.bottom - 30);
    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '1');
    await expect(page.locator('[data-blok-table-add-col]')).toHaveCSS('opacity', '1');

    // The pointer stays in the corner, so the bars come back once the scroll stops: read them on the first scroll event.
    await page.locator(SCROLL).first().evaluate((el) => {
      el.addEventListener('scroll', () => {
        el.setAttribute('data-bars-on-scroll', ['[data-blok-table-add-row]', '[data-blok-table-add-col]']
          .map((bar) => document.querySelector<HTMLElement>(bar)?.style.opacity ?? '')
          .join(','));
      }, { once: true });
    });

    await page.mouse.wheel(200, 0);

    await expect(page.locator(SCROLL).first()).toHaveAttribute('data-bars-on-scroll', '0,0');
    expect(await scrollLeft(page)).toBeGreaterThan(0);
  });
});

test.describe('a table that fits', () => {
  test('has no thumb, no fade, and keeps no room for them', async ({ page }) => {
    await mount(page, [paragraph('Text'), fitTable()]);

    await expect(page.locator(RAIL)).toBeHidden();
    await expect(page.locator(HAZE_RIGHT)).not.toHaveAttribute(HAZE_ON, '');
    expect((await box(page, ROOT)).height).toBeCloseTo((await box(page, SCROLL)).height, 0);
  });
});

test.describe('a wide table inside another block', () => {
  test('fades at that block\'s edge, and the thumb runs the table\'s visible width', async ({ page }) => {
    await mount(page, nestedWideTable());

    const scroller = await box(page, SCROLL);

    await expect(page.locator(HAZE_RIGHT)).toHaveAttribute(HAZE_ON, '');
    expect((await box(page, HAZE_RIGHT)).right).toBeCloseTo(scroller.right, 0);
    expect((await box(page, THUMB)).left).toBeCloseTo((await box(page, GRID)).left, 0);

    await scrollToEnd(page);

    expect((await box(page, THUMB)).right).toBeCloseTo((await box(page, GRID)).right, 0);
  });
});

test.describe('right to left', () => {
  test('the thumb starts on the table\'s right edge and ends on its left edge', async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable()], { dir: 'rtl' });

    expect((await box(page, THUMB)).right).toBeCloseTo((await box(page, GRID)).right, 0);

    await scrollToEnd(page);

    expect((await box(page, THUMB)).left).toBeCloseTo((await box(page, GRID)).left, 0);
  });
});

test.describe('a read-only wide table', () => {
  test('has the fade and a thumb that scrolls it', async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable()], { readOnly: true });

    await expect(page.locator(HAZE_RIGHT)).toHaveAttribute(HAZE_ON, '');

    const thumb = await box(page, THUMB);

    await page.mouse.move(thumb.left + 40, thumb.top + 2);
    await expect(page.locator(RAIL)).toHaveCSS('opacity', '1');
    await page.mouse.down();
    await page.mouse.move(thumb.left + 140, thumb.top + 2, { steps: 5 });
    await page.mouse.up();

    expect(await scrollLeft(page)).toBeGreaterThan(0);
  });
});

test.describe('on a phone', () => {
  test('the thumb is always shown, on a 24px rail, and thickens only while dragged', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();

    try {
      await gotoTestPage(page);
      await page.waitForFunction(() => typeof window.Blok === 'function');
      await mount(page, [paragraph('Text'), wideTable(), paragraph('After')]);

      expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
      await expect(page.locator(RAIL)).toHaveCSS('opacity', '1');
      await expect(page.locator(RAIL)).toHaveCSS('height', '24px');
      await expect(page.locator(THUMB)).toHaveCSS('height', '4px');

      const grid = await box(page, GRID);
      const thumb = await box(page, THUMB);

      expect(thumb.left).toBeCloseTo(grid.left, 0);
      // The rail starts 26px down, under the add-row bar; the bar is centred 10px into it.
      expect(thumb.top - grid.bottom).toBeCloseTo(36, 0);

      await scrollToEnd(page);

      expect((await box(page, THUMB)).right).toBeCloseTo((await box(page, GRID)).right, 0);
      // The page itself never scrolls sideways.
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    } finally {
      await context.close();
    }
  });
});
