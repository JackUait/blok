/**
 * After a scroll, a "+" bar shows at once when the still pointer sits in its
 * zone, with no pointer move (USER, 2026-12-05). Outside the zone it stays hidden.
 */
import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
    addBarLog?: string[];
  }
}

type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };

const SCROLL = '[data-blok-table-scroll]';
const GRID = '[data-blok-table-scroll] > table';
const ADD_ROW = '[data-blok-table-add-row]';
const ADD_COL = '[data-blok-table-add-col]';
/** The page scrolls down by this much, so the table moves up by it under the still pointer. */
const STEP = 150;

const paragraph = (text: string): OutputBlockData => ({ type: 'paragraph', data: { text } });

const padding = (prefix: string): OutputBlockData[] => Array.from({ length: 30 }, (_, i) => paragraph(`${prefix} ${i}`));

/** Five rows, so the grid's top is far from its bottom edge. */
const fitTable = (): OutputBlockData => ({
  type: 'table',
  data: {
    withHeadings: false,
    content: Array.from({ length: 5 }, (_, r) => Array.from({ length: 3 }, (__, c) => `r${r}c${c}`)),
  },
});

const wideTable = (): OutputBlockData => ({
  type: 'table',
  data: {
    withHeadings: true,
    colWidths: Array.from({ length: 16 }, () => 160),
    content: Array.from({ length: 3 }, (_, r) => Array.from({ length: 16 }, (__, c) => `r${r}c${c}`)),
  },
});

const mount = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async (input) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks: input } });
    await window.blokInstance.isReady;
  }, blocks);
  await page.locator(GRID).first().waitFor();
};

const box = async (page: Page, selector: string): Promise<Box> => page.locator(selector).first().evaluate((el) => {
  const r = el.getBoundingClientRect();

  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
});

/** Puts the grid's top 200px down the viewport. */
const placeGrid = async (page: Page): Promise<void> => {
  await page.locator(GRID).first().evaluate((el) => {
    window.scrollBy(0, el.getBoundingClientRect().top - 200);
  });
};

/** Scrolls the page without moving the pointer, and waits for the scroll event. */
const scrollPage = async (page: Page, dy: number): Promise<void> => {
  const before = await page.evaluate(() => window.scrollY);

  await page.evaluate((delta) => new Promise<void>((resolve) => {
    window.addEventListener('scroll', () => resolve(), { once: true });
    window.scrollBy({ top: delta, behavior: 'instant' });
  }), dy);
  expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(before + dy, 0);
};

/** Resolves once nothing has scrolled for 400ms. */
const scrollSettled = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => {
  let timer = window.setTimeout(done, 400);

  function done(): void {
    document.removeEventListener('scroll', restart, true);
    resolve();
  }

  function restart(): void {
    window.clearTimeout(timer);
    timer = window.setTimeout(done, 400);
  }

  document.addEventListener('scroll', restart, { capture: true, passive: true });
}));

/** Records every opacity the add bars take from now on, as "row:1", "col:0". */
const logBars = async (page: Page): Promise<void> => {
  await page.evaluate(([row, col]) => {
    const log: string[] = [];

    window.addBarLog = log;
    const watch = (el: HTMLElement | null, name: string): void => {
      if (el === null) {
        return;
      }
      let last = el.style.opacity;

      new MutationObserver(() => {
        if (el.style.opacity !== last) {
          last = el.style.opacity;
          log.push(`${name}:${last}`);
        }
      }).observe(el, { attributes: true, attributeFilter: ['style'] });
    };

    watch(document.querySelector<HTMLElement>(row), 'row');
    watch(document.querySelector<HTMLElement>(col), 'col');
  }, [ADD_ROW, ADD_COL]);
};

const barLog = (page: Page): Promise<string[]> => page.evaluate(() => window.addBarLog ?? []);

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 705 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

test.describe('after the page scrolls', () => {
  test.beforeEach(async ({ page }) => {
    await mount(page, [...padding('Before'), fitTable(), ...padding('After')]);
    await placeGrid(page);
  });

  test('shows the add-row bar when the scroll brings its zone under the still pointer', async ({ page }) => {
    const grid = await box(page, GRID);

    await page.mouse.move(grid.left + grid.width / 2, grid.bottom + 10 - STEP);
    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '0');

    await scrollPage(page, STEP);

    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '1');
    await expect(page.locator(ADD_COL)).toHaveCSS('opacity', '0');
  });

  test('shows the add-column bar when the scroll brings its zone under the still pointer', async ({ page }) => {
    const grid = await box(page, GRID);

    await page.mouse.move(grid.right + 10, grid.top + 15 - STEP);
    await expect(page.locator(ADD_COL)).toHaveCSS('opacity', '0');

    await scrollPage(page, STEP);

    await expect(page.locator(ADD_COL)).toHaveCSS('opacity', '1');
    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '0');
  });

  test('keeps both bars hidden when the pointer ends outside both zones', async ({ page }) => {
    const grid = await box(page, GRID);

    await page.mouse.move(grid.left + 30, grid.top + 15 - STEP);
    await logBars(page);

    await scrollPage(page, STEP);
    await scrollSettled(page);

    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '0');
    await expect(page.locator(ADD_COL)).toHaveCSS('opacity', '0');
    expect(await barLog(page)).toEqual([]);
  });

  test('hides the add-row bar when the scroll carries its zone away from the pointer', async ({ page }) => {
    const grid = await box(page, GRID);

    await page.mouse.move(grid.left + grid.width / 2, grid.bottom + 10);
    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '1');

    await scrollPage(page, STEP);

    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '0');
  });

  test('keeps the bar steady while the page scrolls in small steps with the pointer in its zone', async ({ page }) => {
    const grid = await box(page, GRID);

    await page.mouse.move(grid.left + grid.width / 2, grid.bottom + 5);
    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '1');
    await logBars(page);

    for (let i = 0; i < 10; i++) {
      await scrollPage(page, 2);
    }
    await scrollSettled(page);

    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '1');
    expect(await barLog(page)).toEqual([]);
  });

  test('keeps the bars hidden when the pointer left the editor', async ({ page }) => {
    const grid = await box(page, GRID);

    // Level with the add-row zone after the scroll, but far to the side of the editor.
    await page.mouse.move(5, grid.bottom + 10 - STEP);
    await logBars(page);

    await scrollPage(page, STEP);
    await scrollSettled(page);

    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '0');
    await expect(page.locator(ADD_COL)).toHaveCSS('opacity', '0');
    expect(await barLog(page)).toEqual([]);
  });
});

test.describe('after a wide table scrolls across', () => {
  test.beforeEach(async ({ page }) => {
    await mount(page, [paragraph('Text'), wideTable(), paragraph('After')]);
  });

  test('brings the nearer bar back at once when the pointer stays in the corner zone', async ({ page }) => {
    const grid = await box(page, GRID);
    const scroller = await box(page, SCROLL);

    // Nearer the end than the bottom: Notion shows the column bar only.
    await page.mouse.move(scroller.right - 10, grid.bottom - 30);
    await expect(page.locator(ADD_COL)).toHaveCSS('opacity', '1');
    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '0');
    await logBars(page);

    await page.mouse.wheel(200, 0);
    await scrollSettled(page);

    await expect(page.locator(ADD_COL)).toHaveCSS('opacity', '1');
    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '0');
    expect(await page.locator(SCROLL).first().evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    // Hidden once while it scrolled, shown once after: no flicker per frame.
    expect(await barLog(page)).toEqual(['col:0', 'col:1']);
  });

  test('keeps both bars hidden when the pointer is outside both zones', async ({ page }) => {
    const grid = await box(page, GRID);
    const scroller = await box(page, SCROLL);

    await page.mouse.move(scroller.left + scroller.width / 2, grid.top + grid.height / 2);
    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '0');
    await logBars(page);

    await page.mouse.wheel(200, 0);
    await scrollSettled(page);

    expect(await page.locator(SCROLL).first().evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await expect(page.locator(ADD_ROW)).toHaveCSS('opacity', '0');
    await expect(page.locator(ADD_COL)).toHaveCSS('opacity', '0');
    expect(await barLog(page)).toEqual([]);
  });
});
