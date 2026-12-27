// spec: open a table in a full-screen modal and edit it there
import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../../helpers/shared-page';
import { BLOK_INTERFACE_SELECTOR } from '../../../../../src/components/constants';

const HOLDER_ID = 'blok';
const TABLE_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-tool="table"]`;
const CELL_SELECTOR = '[data-blok-table-cell]';
const SETTINGS_BUTTON_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-testid="settings-toggler"]`;
const OPEN_LABEL = 'Open in full screen';
const CLOSE_LABEL = 'Close full screen';

declare global {
  interface Window {
    blokInstance?: Blok;
    fullscreenChanges?: number;
  }
}

const tableData: OutputData = {
  blocks: [
    {
      id: 'tbl',
      type: 'table',
      data: {
        withHeadings: true,
        content: [['Feature', 'Status'], ['Grid rendering', 'Complete']],
      },
    },
    { id: 'after', type: 'paragraph', data: { text: 'After the table' } },
  ],
};

const headedData: OutputData = {
  blocks: [
    { id: 'title', type: 'header', data: { text: 'Feature status', level: 3 } },
    ...tableData.blocks,
  ],
};

/** How far the button sits in from the table's inline-end edge. */
const CORNER_INSET = 6;

const narrowData: OutputData = {
  blocks: [
    {
      id: 'tbl',
      type: 'table',
      data: {
        withHeadings: true,
        colWidths: [180, 180],
        content: [['Feature', 'Status'], ['Grid rendering', 'Complete'], ['Paste', 'Complete']],
      },
    },
  ],
};

const wideData: OutputData = {
  blocks: [
    {
      id: 'tbl',
      type: 'table',
      data: {
        withHeadings: true,
        colWidths: Array.from({ length: 8 }, () => 300),
        content: [Array.from({ length: 8 }, (_, c) => `H${c}`), Array.from({ length: 8 }, (_, c) => `C${c}`)],
      },
    },
  ],
};

const createBlok = async (page: Page, readOnly = false, data: OutputData = tableData): Promise<void> => {
  await page.evaluate(async ({ holder, data: blocks, readOnly: isReadOnly }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);
    window.fullscreenChanges = 0;

    const classes = (window as unknown as Record<string, Record<string, unknown>>).Blok;
    const blok = new window.Blok({
      holder,
      readOnly: isReadOnly,
      data: blocks,
      tools: { table: { class: classes.Table }, header: { class: classes.Header } },
      onChange: () => {
        window.fullscreenChanges = (window.fullscreenChanges ?? 0) + 1;
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data, readOnly });

  await expect(page.locator(TABLE_SELECTOR)).toBeVisible();
};

/** A 40×30 table; returns how many elements the table box holds. */
const createLargeTable = async (page: Page): Promise<number> => {
  const rows = 40;
  const cols = 30;

  await page.setViewportSize({ width: 1400, height: 800 });
  await createBlok(page, false, {
    blocks: [{
      id: 'tbl',
      type: 'table',
      data: { withHeadings: true, content: Array.from({ length: rows }, () => Array.from({ length: cols }, () => '')) },
    }],
  });

  // A sheet that boot gave up on comes in late and restyles the whole page; the
  // preview sheet comes in at idle. On a busy runner either lands inside a measured open or close.
  await page.waitForFunction(() => document.getElementById('blok-preview-styles') !== null
    && !/\[data-blok-sheet=fonts\]/.test(document.getElementById('blok-styles')?.textContent ?? ''));

  return page.locator(TABLE_SELECTOR).evaluate(el => el.closest('[data-blok-element-content]')?.querySelectorAll('*').length ?? 0);
};

/**
 * How many element styles Chrome computes while `action` runs, read from a
 * trace. Chromium only, which is all this spec runs in.
 */
const countStyled = async (page: Page, action: () => Promise<void>): Promise<number> => {
  const cdp = await page.context().newCDPSession(page);
  const events: unknown[] = [];

  cdp.on('Tracing.dataCollected', ({ value }) => events.push(...value));
  const done = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve));

  await cdp.send('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' });
  await action();
  await cdp.send('Tracing.end');
  await done;
  await cdp.detach();

  return events.reduce<number>((sum, event) => sum + styledIn(event), 0);
};

/** The element count of a style recalc trace event, 0 for any other event. */
const styledIn = (event: unknown): number => {
  if (typeof event !== 'object' || event === null || !('name' in event) || event.name !== 'UpdateLayoutTree' || !('args' in event)) {
    return 0;
  }
  const { args } = event;

  return typeof args === 'object' && args !== null && 'elementCount' in args && typeof args.elementCount === 'number'
    ? args.elementCount
    : 0;
};

const openWithButton = async (page: Page): Promise<void> => {
  await page.locator(TABLE_SELECTOR).hover();
  await page.getByRole('button', { name: OPEN_LABEL }).click();
  await expect(page.getByRole('dialog', { name: 'Table' })).toBeVisible();
};

/** The button's opacity once its fade has finished. */
const settledOpacity = async (locator: Locator): Promise<string> =>
  locator.evaluate(el => (el.getAnimations().length > 0 ? 'fading' : getComputedStyle(el).opacity));

/** The element painted at the centre of `selector`'s box, inside it or not. */
const paintsOnTop = async (page: Page, selector: string): Promise<boolean> =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);

    if (!(el instanceof HTMLElement)) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);

    return hit !== null && el.contains(hit);
  }, selector);

test.describe('Table full screen', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    // The page is shared within this file and keeps a viewport an earlier test set.
    // Tests here measure against the modal's height, so each starts from the default.
    await page.setViewportSize({ width: 1280, height: 720 });
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('the hover button opens the table in a modal that fills the viewport and Escape closes it', async ({ page }) => {
    await createBlok(page);
    const parentBefore = await page.locator(TABLE_SELECTOR).evaluate(el => el.parentElement?.getAttribute('data-blok-element-content') !== null);

    await openWithButton(page);

    const dialog = page.getByRole('dialog', { name: 'Table' });
    const box = await dialog.boundingBox();
    const viewport = page.viewportSize() ?? { width: 0, height: 0 };

    expect(box?.width ?? 0).toBeGreaterThan(viewport.width * 0.9);
    expect(box?.height ?? 0).toBeGreaterThan(viewport.height * 0.9);
    // The live table is shown, not a copy.
    await expect(dialog.locator('[data-blok-tool="table"]')).toHaveCount(1);
    await expect(page.locator(TABLE_SELECTOR)).toHaveCount(1);
    expect(parentBefore).toBe(true);
    // While the box grows its clip is still the table's inline rect, so poll past the motion.
    await expect.poll(() => paintsOnTop(page, '[data-blok-table-fullscreen]')).toBe(true);

    await page.locator(CELL_SELECTOR).first().click();
    await page.keyboard.press('Escape');

    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[data-blok-table-fullscreen-backdrop]')).toHaveCount(0);
  });

  test('opening and closing does not change the document', async ({ page }) => {
    await createBlok(page);
    const before = await page.evaluate(async () => (await window.blokInstance?.save())?.blocks);
    const changesBefore = await page.evaluate(() => window.fullscreenChanges);

    await openWithButton(page);
    await page.getByRole('button', { name: CLOSE_LABEL }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // onChange is debounced, so "nothing fired" needs a quiet window.
    const changesAfter = await page.evaluate(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));

      return window.fullscreenChanges;
    });

    expect(changesAfter).toBe(changesBefore);
    expect(await page.evaluate(async () => (await window.blokInstance?.save())?.blocks)).toEqual(before);
    await expect(page.getByRole('button', { name: OPEN_LABEL })).toBeFocused();
  });

  test('a cell edited in full screen is saved', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);

    const cell = page.getByRole('dialog').locator('[contenteditable="true"]').filter({ hasText: 'Complete' });

    await cell.click();
    await page.keyboard.press('End');
    await page.keyboard.type('!');

    await expect.poll(async () => JSON.stringify(await page.evaluate(async () => window.blokInstance?.save()))).toContain('Complete!');
  });

  test('the inline toolbar paints above the full-screen table', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);

    const cell = page.getByRole('dialog').locator('[contenteditable="true"]').filter({ hasText: 'Complete' });

    await cell.selectText();
    await expect(page.getByTestId('inline-toolbar')).toBeVisible();

    await expect.poll(() => paintsOnTop(page, '[data-blok-testid="inline-toolbar"] [data-blok-popover-container], [data-blok-testid="inline-toolbar"] > *')).toBe(true);
  });

  test('Escape closes a menu opened from the table before the modal', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);

    await page.locator('[data-blok-table-cell-row="1"][data-blok-table-cell-col="0"]').click();
    const rowGrip = page.locator('[data-blok-table-grip-row="1"]');

    await expect(rowGrip).toBeVisible();
    await rowGrip.click();
    await expect(page.getByText('Duplicate', { exact: true })).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(page.getByText('Duplicate', { exact: true })).toBeHidden();
    await expect(page.getByRole('dialog', { name: 'Table' })).toBeVisible();
  });

  test('clicking the backdrop closes the modal', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);

    await page.mouse.click(4, 4);

    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('the block menu opens the table in full screen', async ({ page }) => {
    await createBlok(page);
    await page.locator(CELL_SELECTOR).first().click();
    await page.locator(SETTINGS_BUTTON_SELECTOR).click();
    // Full screen is one of Blok's own rows, under More options (selection lab RULES M7).
    await page.locator('[data-blok-item-name="more-options"]').click();
    await page.locator('[data-blok-item-name="table-open-fullscreen"]').click();

    await expect(page.getByRole('dialog', { name: 'Table' })).toBeVisible();
  });

  test('a read-only table opens in full screen too', async ({ page }) => {
    await createBlok(page, true);
    await openWithButton(page);

    await expect(page.getByRole('button', { name: CLOSE_LABEL })).toBeVisible();
  });

  test('deleting the table while it is open removes the backdrop', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);

    await page.evaluate(async () => {
      await window.blokInstance?.blocks.delete(0);
    });

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('[data-blok-table-fullscreen-backdrop]')).toHaveCount(0);
    expect(await page.evaluate(() => document.body.hasAttribute('data-blok-scroll-locked'))).toBe(false);
  });

  test('the modal header names the table after the heading above it and shows its size', async ({ page }) => {
    await createBlok(page, false, headedData);
    await page.locator(TABLE_SELECTOR).hover();
    await page.getByRole('button', { name: OPEN_LABEL }).click();

    const dialog = page.getByRole('dialog', { name: 'Feature status' });

    await expect(dialog).toBeVisible();
    const header = dialog.locator('[data-blok-table-fullscreen-header]');

    await expect(header).toBeVisible();
    await expect(header).toContainText('Feature status');
    await expect(header).toContainText('2 × 2');
  });

  test('a table with no heading above it is titled Table', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);

    await expect(page.locator('[data-blok-table-fullscreen-header]')).toContainText('Table');
  });

  test('the header stays hidden while the table is inline', async ({ page }) => {
    await createBlok(page, false, headedData);

    await expect(page.locator('[data-blok-table-fullscreen-header]')).toBeHidden();
  });

  test('the modal grows out of the table and closes back onto the page', async ({ page }) => {
    await createBlok(page);
    await page.locator(TABLE_SELECTOR).hover();

    const clipAnimations = async (): Promise<number> => page.evaluate(() => {
      const box = document.querySelector('[data-blok-tool="table"]')?.closest('[data-blok-element-content]');

      return box?.getAnimations().filter(a => !(a instanceof CSSTransition) && !(a instanceof CSSAnimation)
        && JSON.stringify((a.effect as KeyframeEffect | null)?.getKeyframes()).includes('clip')).length ?? 0;
    });

    await page.getByRole('button', { name: OPEN_LABEL }).click();
    expect(await clipAnimations()).toBeGreaterThan(0);
    await expect.poll(clipAnimations).toBe(0);

    await page.getByRole('button', { name: CLOSE_LABEL }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('[data-blok-table-fullscreen-backdrop]')).toHaveCount(0);
    expect(await page.locator('[data-blok-tool="table"]').evaluate(el => el.closest('[data-blok-element-content]')?.matches(':popover-open'))).toBe(false);
  });

  test('a narrow table grows from its own shape', async ({ page }) => {
    await createBlok(page, false, narrowData);
    const grid = await page.getByRole('table').evaluate((el) => {
      const r = el.getBoundingClientRect();

      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });

    /** The box the clip animation shows at its first keyframe. */
    const clipBox = async (): Promise<{ left: number; top: number; right: number; bottom: number } | null> =>
      page.evaluate(() => {
        const host = document.querySelector('[data-blok-tool="table"]')?.closest('[data-blok-element-content]');
        const clip = host?.getAnimations()
          .map(a => (a.effect as KeyframeEffect | null)?.getKeyframes() ?? [])
          .find(frames => frames.some(f => typeof f.clipPath === 'string'));

        if (host === undefined || host === null || clip === undefined) {
          return null;
        }
        const [t, r, b, l] = String(clip[0].clipPath).match(/-?[\d.]+px/g)?.map(parseFloat) ?? [];
        const box = host.getBoundingClientRect();

        return { left: box.left + l, top: box.top + t, right: box.right - r, bottom: box.bottom - b };
      });

    await page.getByRole('table').hover();
    await page.getByRole('button', { name: OPEN_LABEL }).click();
    const opened = await clipBox();

    expect(opened).not.toBeNull();
    for (const side of ['left', 'top', 'right', 'bottom'] as const) {
      expect(Math.abs((opened?.[side] ?? 0) - grid[side])).toBeLessThanOrEqual(1);
    }
  });

  test('a fluid table lands back where it was', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    await createBlok(page);
    const cell = page.locator(`[data-blok-table-row]:first-child ${CELL_SELECTOR}`).nth(1);
    const boxOf = async (): Promise<{ x: number; y: number; width: number }> => cell.evaluate((el) => {
      const r = el.getBoundingClientRect();

      return { x: r.x, y: r.y, width: r.width };
    });
    const inline = await boxOf();

    await openWithButton(page);
    const modal = page.locator('[data-blok-table-fullscreen]');

    await expect.poll(() => modal.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    expect((await boxOf()).width).toBeGreaterThan(inline.width + 50);

    await page.getByRole('button', { name: CLOSE_LABEL }).click();
    await expect(page.locator('[data-blok-table-fullscreen-backdrop]')).toHaveCount(0);
    await expect.poll(() => cell.evaluate(el => el.closest('[data-blok-element-content]')?.getAnimations().length)).toBe(0);
    const landed = await boxOf();

    for (const key of ['x', 'y', 'width'] as const) {
      expect(Math.abs(landed[key] - inline[key])).toBeLessThanOrEqual(1);
    }
  });

  const resizedData: OutputData = {
    blocks: [
      {
        id: 'tbl',
        type: 'table',
        data: { withHeadings: true, content: [['Feature', 'Status'], ['Grid rendering', 'Complete'], ['', ''], ['', ''], ['', '']] },
      },
      { id: 'after', type: 'paragraph', data: { text: 'After the table' } },
    ],
  };

  for (const { name, rows, cols } of [
    { name: 'grown', rows: '7', cols: '3' },
    { name: 'shrunk', rows: '2', cols: '2' },
  ]) {
    test(`a table ${name} in full screen lands at its new size, with the page below right after it`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 900 });
      await createBlok(page, false, resizedData);

      /** From the table's bottom to the next block. The table's box, not the grid: a table grown past its width gains a scroll thumb under the grid. */
      const gapBelow = (): Promise<number> => page.evaluate(() => {
        const grid = document.querySelector('[data-blok-table-root]')?.getBoundingClientRect();
        const after = document.querySelector('[data-blok-id="after"]')?.getBoundingClientRect();

        if (grid === undefined || after === undefined) {
          throw new Error('not laid out');
        }

        return after.top - grid.bottom;
      });
      const before = await gapBelow();

      await openWithButton(page);
      const modal = page.locator('[data-blok-table-fullscreen]');

      await expect.poll(() => modal.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);

      await page.getByRole('button', { name: 'Change table size' }).click();
      const card = page.getByRole('group', { name: 'Change table size' });

      await card.getByRole('spinbutton', { name: 'Columns' }).fill(cols);
      await card.getByRole('spinbutton', { name: 'Rows' }).fill(rows);
      await card.getByRole('button', { name: 'Done' }).click();
      await expect(page.locator('[data-blok-table-row]')).toHaveCount(Number(rows));

      await page.getByRole('button', { name: CLOSE_LABEL }).click();
      await expect(page.locator('[data-blok-table-fullscreen-backdrop]')).toHaveCount(0);

      expect(Math.abs(await gapBelow() - before)).toBeLessThanOrEqual(1);
    });
  }

  test('opening restyles only the table box, not every cell', async ({ page }) => {
    const tableElements = await createLargeTable(page);
    const styled = await countStyled(page, async () => {
      await page.evaluate(() => document.querySelector<HTMLElement>('[data-blok-table-fullscreen-toggle]')?.click());
    });

    // A restyle of every cell styles each element several times over (its
    // pseudo-elements and highlights) and freezes a large table for seconds.
    expect(styled).toBeLessThan(tableElements);
  });

  test('closing restyles only the table box, not every cell, through the landing', async ({ page }) => {
    const tableElements = await createLargeTable(page);

    await openWithButton(page);
    await expect.poll(() => page.locator('[data-blok-table-fullscreen]').evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);

    const styled = await countStyled(page, async () => {
      await page.evaluate(() => document.querySelector<HTMLElement>('[data-blok-table-fullscreen-toggle]')?.click());
      await expect(page.locator('[data-blok-table-fullscreen]')).toHaveCount(0);
    });

    // The grips and heading cells restyle as the dialog role goes and as the
    // table relays out; that scales with rows and columns, not with cells.
    expect(styled).toBeLessThan(tableElements);
  });

  test('the table sits close to the header and to the modal sides', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);
    const modal = page.locator('[data-blok-table-fullscreen]');

    await expect.poll(() => modal.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    const gaps = await modal.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const header = el.querySelector('[data-blok-table-fullscreen-header]')?.getBoundingClientRect();
      const scroller = el.querySelector('[data-blok-table-scroll]')?.getBoundingClientRect();

      return header === undefined || scroller === undefined
        ? null
        : { top: scroller.top - header.bottom, start: scroller.left - box.left, end: box.right - scroller.right };
    });

    expect(gaps).not.toBeNull();
    expect(gaps?.top).toBeLessThanOrEqual(12);
    expect(gaps?.start).toBeLessThanOrEqual(16);
    // The end also holds the add-column strip (the tool root's pe-5).
    expect(gaps?.end).toBeLessThanOrEqual(16 + 20);
  });

  test('the modal never scrolls sideways, so no scrollbar strip cuts off the table bottom', async ({ page }) => {
    await createBlok(page, false, wideData);
    await openWithButton(page);
    const modal = page.locator('[data-blok-table-fullscreen]');

    await expect.poll(() => modal.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);

    // Headless Chromium hides scrollbars, so the box's own overflow is what decides it.
    expect(await modal.evaluate(el => getComputedStyle(el).overflowX)).not.toMatch(/auto|scroll/);
  });

  test('a tall table scrolled to its end reaches the modal bottom, with room only for the add-row bar', async ({ page }) => {
    const tallData: OutputData = {
      blocks: [{
        id: 'tbl',
        type: 'table',
        data: { withHeadings: true, content: Array.from({ length: 40 }, (_, r) => [`R${r}`, 'x']) },
      }],
    };

    await createBlok(page, false, tallData);
    await openWithButton(page);
    const modal = page.locator('[data-blok-table-fullscreen]');

    await expect.poll(() => modal.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    const gap = await modal.evaluate((el) => {
      el.scrollTo(0, el.scrollHeight);
      const grid = el.querySelector('[data-blok-table-scroll]')?.getBoundingClientRect();
      const addRow = el.querySelector('[data-blok-table-add-row]')?.getBoundingClientRect();

      return grid === undefined || addRow === undefined
        ? null
        : { below: el.getBoundingClientRect().top + el.clientTop + el.clientHeight - grid.bottom, bar: addRow.bottom - grid.bottom };
    });

    expect(gap).not.toBeNull();
    // The add-row bar stays reachable; nothing else sits under the table.
    expect(gap?.below).toBeLessThanOrEqual(Math.ceil(gap?.bar ?? 0) + 1);
  });

  test('a column grip shown while the modal is still opening sits on the table top', async ({ page }) => {
    await createBlok(page);
    await page.locator(TABLE_SELECTOR).hover();
    await page.getByRole('button', { name: OPEN_LABEL }).click();
    const modal = page.locator('[data-blok-table-fullscreen]');

    // Held mid-motion: the table root still has its opening transform.
    await modal.evaluate((el) => {
      for (const a of el.getAnimations({ subtree: true })) {
        a.pause();
        a.currentTime = 100;
      }
    });
    // By coordinates: the opening clip can still cover the cell, and hover() would wait for it.
    const cell = await page.getByText('Grid rendering', { exact: true }).boundingBox();

    expect(cell).not.toBeNull();
    await page.mouse.move((cell?.x ?? 0) + 4, (cell?.y ?? 0) + 4);
    await page.mouse.move((cell?.x ?? 0) + 8, (cell?.y ?? 0) + 6);
    await expect(page.locator('[data-blok-table-grip-col="0"]')).toHaveCSS('opacity', '1');
    await modal.evaluate(el => el.getAnimations({ subtree: true }).forEach(a => a.finish()));

    const gap = await modal.evaluate((el) => {
      const grip = el.querySelector('[data-blok-table-grip-col="0"]')?.getBoundingClientRect();
      const grid = el.querySelector('[data-blok-table-scroll]')?.firstElementChild?.getBoundingClientRect();

      return grip === undefined || grid === undefined ? null : grip.top + grip.height / 2 - grid.top;
    });

    expect(gap).not.toBeNull();
    expect(Math.abs(gap ?? Infinity)).toBeLessThanOrEqual(1);
  });

  test('a column grip shown while a table scrolled above the page top opens lands on the table top', async ({ page }) => {
    await createBlok(page, false, {
      blocks: [{
        id: 'tbl',
        type: 'table',
        data: { withHeadings: true, content: Array.from({ length: 60 }, (_, r) => [`R${r}C0`, `R${r}C1`]) },
      }],
    });
    await page.locator(TABLE_SELECTOR).evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top + 300));
    // Its corner is off screen, so no pointer can reach the button.
    await page.getByRole('button', { name: OPEN_LABEL }).evaluate(el => el instanceof HTMLElement && el.click());
    const modal = page.locator('[data-blok-table-fullscreen]');

    // Held mid-motion: the table top is still above the header's bottom line.
    await modal.evaluate((el) => {
      for (const a of el.getAnimations({ subtree: true })) {
        a.pause();
        a.currentTime = 100;
      }
    });
    await page.mouse.move(300, 300);
    await page.mouse.move(304, 302);
    await expect(modal.locator('[data-blok-table-grip-col="0"]')).toHaveCSS('opacity', '1');
    await modal.evaluate(el => el.getAnimations({ subtree: true }).forEach(a => a.finish()));

    await expect.poll(() => modal.evaluate((el) => {
      const grid = el.querySelector('[data-blok-table-scroll]')?.firstElementChild?.getBoundingClientRect();
      const box = el.querySelector('[data-blok-table-grip-col="0"]')?.getBoundingClientRect();

      return box === undefined || grid === undefined ? null : Math.round(Math.abs(box.top + box.height / 2 - grid.top));
    })).toBeLessThanOrEqual(1);
  });

  test('the open size card covers a column grip held on the header line', async ({ page }) => {
    await createBlok(page, false, {
      blocks: [{
        id: 'tbl',
        type: 'table',
        data: {
          withHeadings: true,
          colWidths: Array.from({ length: 8 }, () => 300),
          content: Array.from({ length: 40 }, (_, r) => Array.from({ length: 8 }, (__, c) => `R${r}C${c}`)),
        },
      }],
    });
    await openWithButton(page);
    const modal = page.locator('[data-blok-table-fullscreen]');

    await expect.poll(() => modal.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    await modal.evaluate(el => el.scrollTo(0, 400));
    await page.getByRole('button', { name: 'Change table size' }).click();
    const card = page.getByRole('group', { name: 'Change table size' });

    await expect(card).toBeVisible();
    await page.getByText('R20C0', { exact: true }).hover();
    const grip = page.locator('[data-blok-table-grip-col="0"]');

    await expect(grip).toHaveCSS('opacity', '1');
    const box = await grip.boundingBox();
    const cardBox = await card.boundingBox();

    expect(box).not.toBeNull();
    expect(cardBox).not.toBeNull();
    const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
    const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;

    // The grip does sit under the card, or the check below proves nothing.
    expect(x).toBeGreaterThan(cardBox?.x ?? Infinity);
    expect(x).toBeLessThan((cardBox?.x ?? 0) + (cardBox?.width ?? 0));
    expect(y).toBeGreaterThan(cardBox?.y ?? Infinity);
    expect(await page.evaluate(
      ([px, py]) => document.elementFromPoint(px, py)?.closest('[data-blok-table-grip]') === null,
      [x, y]
    )).toBe(true);
  });

  test('with the table border scrolled away, the row and column grips hang from the modal edges', async ({ page }) => {
    const bigData: OutputData = {
      blocks: [{
        id: 'tbl',
        type: 'table',
        data: {
          withHeadings: true,
          colWidths: Array.from({ length: 8 }, () => 300),
          content: Array.from({ length: 40 }, (_, r) => Array.from({ length: 8 }, (__, c) => `R${r}C${c}`)),
        },
      }],
    };

    await createBlok(page, false, bigData);
    await openWithButton(page);
    const modal = page.locator('[data-blok-table-fullscreen]');

    await expect.poll(() => modal.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    await modal.evaluate((el) => {
      el.scrollTo(0, 400);
      el.querySelector('[data-blok-table-scroll]')?.scrollTo(500, 0);
    });
    const cell = page.getByText('R20C3', { exact: true });

    await cell.hover();
    const rowGrip = page.locator('[data-blok-table-grip-row="20"]');
    const colGrip = page.locator('[data-blok-table-grip-col="3"]');

    await expect(rowGrip).toBeVisible();
    await expect(colGrip).toBeVisible();

    const placed = await modal.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const left = box.left + el.clientLeft;
      const header = el.querySelector('[data-blok-table-fullscreen-header]')?.getBoundingClientRect();
      const row = el.querySelector('[data-blok-table-grip-row="20"]')?.getBoundingClientRect();
      const col = el.querySelector('[data-blok-table-grip-col="3"]')?.getBoundingClientRect();

      if (header === undefined || row === undefined || col === undefined) {
        return null;
      }
      const hits = (r: DOMRect): boolean =>
        document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('[data-blok-table-grip]') !== null;

      return {
        rowGap: row.left + row.width / 2 - left,
        rowOuterHalf: document.elementFromPoint(left - 1, row.top + row.height / 2)?.closest('[data-blok-table-grip]') !== null,
        colGap: col.top + col.height / 2 - header.bottom,
        rowOnTop: hits(row),
        colOnTop: hits(col),
      };
    });

    expect(placed).not.toBeNull();
    // Each sits centred on its edge line: the modal's start edge, the header's bottom line.
    expect(Math.abs(placed?.rowGap ?? Infinity)).toBeLessThanOrEqual(1);
    expect(Math.abs(placed?.colGap ?? Infinity)).toBeLessThanOrEqual(1);
    expect(placed?.rowOnTop).toBe(true);
    // The half outside the sheet is painted too: the modal does not clip it.
    expect(placed?.rowOuterHalf).toBe(true);
    expect(placed?.colOnTop).toBe(true);

    // A fast scroll paints before the scroll event re-places grips. Read in the
    // same task as the scroll, the stuck grip must not have moved with the content.
    const drift = await modal.evaluate((el) => {
      const grip = el.querySelector('[data-blok-table-grip-col="3"]');
      const before = grip?.getBoundingClientRect().top ?? NaN;

      el.scrollBy(0, 120);

      return (grip?.getBoundingClientRect().top ?? NaN) - before;
    });

    expect(drift).toBe(0);

    // The row grip stays on its row through the scroll, and hides once the row is under the header.
    const rowOffset = (): Promise<number | null> => modal.evaluate((el) => {
      const grip = el.querySelector('[data-blok-table-grip-row="20"]')?.getBoundingClientRect();
      const row = el.querySelectorAll('[data-blok-table-row]')[20]?.getBoundingClientRect();

      return grip === undefined || row === undefined ? null : Math.round(Math.abs(grip.top + grip.height / 2 - (row.top + row.height / 2)));
    });

    await expect.poll(rowOffset).toBeLessThanOrEqual(1);
    await modal.evaluate(el => el.scrollBy(0, 2000));
    await expect(rowGrip).toBeHidden();
  });

  test('a wide table runs to the modal edges, its start gap scrolls away, and it shows the add-column bar at its scroll end', async ({ page }) => {
    await createBlok(page, false, wideData);
    await openWithButton(page);
    const modal = page.locator('[data-blok-table-fullscreen]');

    await expect.poll(() => modal.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    const edges = await modal.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const innerEnd = box.left + el.clientLeft + el.clientWidth;
      const sc = el.querySelector<HTMLElement>('[data-blok-table-scroll]');
      const cell = el.querySelector('[data-blok-table-cell]')?.getBoundingClientRect();

      if (sc === null || cell === undefined) {
        return null;
      }
      const y = cell.top + cell.height / 2;
      const isCell = (x: number): boolean => document.elementFromPoint(x, y)?.closest('[data-blok-table-cell]') !== null;
      const atEdge = isCell(innerEnd - 2);
      const start = (sc.firstElementChild?.getBoundingClientRect().left ?? 0) - box.left;

      // Scrolled sideways, the start gap scrolls away like the top one does.
      sc.scrollLeft = 200;
      const atStartEdge = isCell(box.left + 2);

      sc.scrollLeft = sc.scrollWidth;
      sc.dispatchEvent(new Event('scroll'));

      return { atEdge, start, atStartEdge, scrollbar: getComputedStyle(el).scrollbarWidth };
    });

    expect(edges).not.toBeNull();
    expect(edges?.atEdge).toBe(true);
    expect(edges?.start).toBe(16);
    expect(edges?.atStartEdge).toBe(true);
    // Headless Chromium hides scrollbars; a real one would take a strip at the end edge.
    expect(edges?.scrollbar).toBe('none');

    const end = await modal.evaluate((el) => {
      const innerEnd = el.getBoundingClientRect().left + el.clientLeft + el.clientWidth;
      const grid = el.querySelector('[data-blok-table-scroll] > table')?.getBoundingClientRect();
      const bar = el.querySelector('[data-blok-table-add-col]')?.getBoundingClientRect();

      return grid === undefined || bar === undefined ? null : { innerEnd, gridEnd: grid.right, barStart: bar.left, barEnd: bar.right };
    });

    expect(end).not.toBeNull();
    expect(end?.barStart ?? 0).toBeGreaterThanOrEqual(end?.gridEnd ?? Infinity);
    expect(end?.barEnd ?? Infinity).toBeLessThanOrEqual((end?.innerEnd ?? 0) + 1);
  });

  test('with reduced motion the modal opens and closes at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });

    try {
      await createBlok(page);

      const animationsAfterClick = async (): Promise<number> => page.evaluate(() => {
        document.querySelector<HTMLElement>('[data-blok-table-fullscreen-toggle]')?.click();
        const box = document.querySelector('[data-blok-tool="table"]')?.closest('[data-blok-element-content]');

        return box?.getAnimations().filter(a => !(a instanceof CSSTransition) && !(a instanceof CSSAnimation)).length ?? -1;
      });

      expect(await animationsAfterClick()).toBe(0);
      await expect(page.getByRole('dialog', { name: 'Table' })).toBeVisible();
      expect(await animationsAfterClick()).toBe(0);
      await expect(page.locator('[data-blok-table-fullscreen-backdrop]')).toHaveCount(0);
    } finally {
      // The page is shared across this file's tests: later ones must get their motion back.
      await page.emulateMedia({ reducedMotion: null });
    }
  });

  test('closing fades the sheet out with a slight shrink, then fades the table in at its place on the page', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);
    const modal = page.locator('[data-blok-table-fullscreen]');

    await expect.poll(() => modal.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);

    const out = await page.evaluate(() => {
      document.querySelector<HTMLElement>('[data-blok-table-fullscreen-toggle]')?.click();
      const host = document.querySelector('[data-blok-tool="table"]')?.closest('[data-blok-element-content]');
      const frames = host?.getAnimations().map(a => JSON.stringify((a.effect as KeyframeEffect | null)?.getKeyframes())) ?? [];

      return { inTopLayer: host?.matches(':popover-open') ?? false, frames: frames.join(' ') };
    });

    // The sheet leaves while still above the page; nothing clips it down.
    expect(out.inTopLayer).toBe(true);
    expect(out.frames).toContain('scale(0.97)');
    expect(out.frames).toMatch(/"opacity":"0"/);
    expect(out.frames).not.toContain('clip');

    await page.evaluate(() => document.querySelector('[data-blok-tool="table"]')?.closest('[data-blok-element-content]')?.getAnimations().forEach(a => a.finish()));
    // Then the table is back on the page and fades in there.
    await page.waitForFunction(() => {
      const host = document.querySelector('[data-blok-tool="table"]')?.closest('[data-blok-element-content]');

      return host !== null && host !== undefined && !host.matches(':popover-open')
        && host.getAnimations().some(a => JSON.stringify((a.effect as KeyframeEffect | null)?.getKeyframes()).includes('translateY(4px)'));
    }, undefined, { polling: 'raf' });

    await expect(page.locator('[data-blok-table-fullscreen-backdrop]')).toHaveCount(0);
    await expect.poll(() => page.locator(TABLE_SELECTOR).evaluate(el => el.closest('[data-blok-element-content]')?.getAnimations().length)).toBe(0);
  });

  test('the header and close button hold their place as the sheet starts to shrink, even scrolled', async ({ page }) => {
    await createBlok(page, false, {
      blocks: [{ id: 'tbl', type: 'table', data: { withHeadings: true, content: Array.from({ length: 40 }, (_, r) => [`R${r}`, 'x']) } }],
    });
    await openWithButton(page);
    const modal = page.locator('[data-blok-table-fullscreen]');

    await expect.poll(() => modal.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    await modal.evaluate(el => el.scrollTo(0, 200));

    const boxes = (): Promise<number[]> => page.evaluate(() => ['[data-blok-table-fullscreen-header]', '[data-blok-table-fullscreen-toggle]']
      .flatMap((sel) => {
        const r = document.querySelector(sel)?.getBoundingClientRect();

        return r === undefined ? [] : [r.left, r.top, r.width];
      }));
    const before = await boxes();

    await page.evaluate(() => {
      document.querySelector<HTMLElement>('[data-blok-table-fullscreen-toggle]')?.click();
      // Timed motion only: the toolbar's scroll-driven ride has no clock to rewind.
      document.getAnimations().filter(a => !(a.timeline instanceof ScrollTimeline)).forEach((a) => {
        a.pause();
        Object.assign(a, { currentTime: 0 });
      });
    });
    const after = await boxes();

    expect(after).toHaveLength(before.length);
    after.forEach((value, i) => expect(Math.abs(value - before[i])).toBeLessThanOrEqual(1));
  });

  test('closing animates only opacity and transform', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);
    await expect.poll(() => page.locator('[data-blok-table-fullscreen]').evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);

    const properties = await page.evaluate(() => {
      document.querySelector<HTMLElement>('[data-blok-table-fullscreen-toggle]')?.click();

      // Timed motion only: the toolbar's scroll-driven ride moves only when the table scrolls.
      return [...new Set(document.getAnimations().filter(a => !(a.timeline instanceof ScrollTimeline)).flatMap(a => ((a.effect as KeyframeEffect | null)?.getKeyframes() ?? [])
        .flatMap(k => Object.keys(k))
        .filter(k => !['offset', 'computedOffset', 'easing', 'composite'].includes(k))))];
    });

    expect(properties.filter(p => !['transform', 'opacity'].includes(p))).toEqual([]);
  });

  test('opening starts no CSS transitions and the motion animates no layout properties', async ({ page }) => {
    await createBlok(page);

    const motion = await page.evaluate(() => {
      document.querySelector<HTMLElement>('[data-blok-table-fullscreen-toggle]')?.click();

      return document.getAnimations().map(a => ({
        transition: a instanceof CSSTransition ? a.transitionProperty : null,
        properties: [...new Set(((a.effect as KeyframeEffect | null)?.getKeyframes() ?? [])
          .flatMap(k => Object.keys(k))
          .filter(k => !['offset', 'computedOffset', 'easing', 'composite'].includes(k)))],
      }));
    });

    // An inherited `color` transition restyles every cell each frame; a layout property relays the table out.
    expect(motion.filter(m => m.transition !== null && m.transition !== 'opacity')).toEqual([]);
    expect(motion.flatMap(m => m.properties).filter(p => !['transform', 'clipPath', 'opacity'].includes(p))).toEqual([]);
  });

  test('the backdrop has no backdrop filter', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);

    // A blur re-renders under the growing sheet on every frame.
    const filter = await page.locator('[data-blok-table-fullscreen-backdrop]').evaluate(el => getComputedStyle(el).backdropFilter);

    expect(filter).toBe('none');
  });

  test('the page under the modal keeps its layout', async ({ page }) => {
    await createBlok(page);
    const after = page.getByText('After the table');
    const before = await after.boundingBox();

    await openWithButton(page);

    expect(await after.boundingBox()).toEqual(before);
  });

  test('a scrolled page stays where it was when the modal opens and closes', async ({ page }) => {
    const rows = Array.from({ length: 30 }, (_, i) => [`Row ${i}`, 'Complete']);

    await createBlok(page, false, {
      blocks: [
        { id: 'tbl', type: 'table', data: { withHeadings: true, content: [['Feature', 'Status'], ...rows] } },
        { id: 'after', type: 'paragraph', data: { text: 'After the table' } },
      ],
    });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const scrolled = await page.evaluate(() => window.scrollY);

    expect(scrolled).toBeGreaterThan(0);
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-blok-table-fullscreen-toggle]')?.click());
    await expect(page.getByRole('dialog', { name: 'Table' })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);

    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-table-fullscreen]')).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  });

  test('the size in the header follows rows and columns added in the modal', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);

    const size = page.locator('[data-blok-table-fullscreen-size]');

    await expect(size).toHaveText('2 × 2');

    const grid = page.getByRole('dialog').getByRole('table');
    const box = await grid.boundingBox();

    if (box === null) {
      throw new Error('table not laid out');
    }
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 10);
    await page.locator('[data-blok-table-add-row]').click();
    // Columns first, like the readout while dragging the add bars.
    await expect(size).toHaveText('2 × 3');

    await page.mouse.move(box.x + box.width - 10, box.y + box.height / 2);
    await page.locator('[data-blok-table-add-col]').click();
    await expect(size).toHaveText('3 × 3');
  });

  test('a fluid table\'s add-row bar is as wide as the table in the modal and back on the page', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);
    const modal = page.locator('[data-blok-table-fullscreen]');

    await expect.poll(() => modal.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);

    const ends = (): Promise<{ grid: number; bar: number }> => page.evaluate(() => {
      const grid = document.querySelector('[data-blok-table-row]')?.parentElement?.getBoundingClientRect();
      const bar = document.querySelector('[data-blok-table-add-row]')?.getBoundingClientRect();

      if (grid === undefined || bar === undefined) {
        throw new Error('table not laid out');
      }

      return { grid: grid.right, bar: bar.right };
    });

    const open = await ends();

    expect(Math.abs(open.bar - open.grid)).toBeLessThanOrEqual(1);

    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);

    const closed = await ends();

    expect(Math.abs(closed.bar - closed.grid)).toBeLessThanOrEqual(1);

    // The bar now has a pixel width, so it must follow a fluid grid that resizes.
    const viewport = page.viewportSize();

    await page.setViewportSize({ width: (viewport?.width ?? 1280) - 200, height: viewport?.height ?? 720 });
    await expect.poll(async () => {
      const resized = await ends();

      return Math.abs(resized.bar - resized.grid);
    }).toBeLessThanOrEqual(1);
  });

  test('column resize handles sit on the column borders in the modal and back on the page', async ({ page }) => {
    await createBlok(page, false, {
      blocks: [{ id: 'tbl', type: 'table', data: { withHeadings: true, content: [['A', 'B', 'C'], ['1', '2', '3']] } }],
    });

    // How far each handle's middle is from the border it resizes.
    const handleDrift = async (): Promise<number[]> => page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-blok-table-cell-row="0"]')];
      const handles = [...document.querySelectorAll<HTMLElement>('[data-blok-table-resize]')];

      return handles.slice(0, cells.length - 1).map((handle, i) => {
        const box = handle.getBoundingClientRect();

        return Math.round(Math.abs(box.left + box.width / 2 - cells[i].getBoundingClientRect().right));
      });
    });

    expect(Math.max(...await handleDrift())).toBeLessThanOrEqual(2);

    await openWithButton(page);
    await expect.poll(async () => Math.max(...await handleDrift())).toBeLessThanOrEqual(2);

    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-table-fullscreen]')).toHaveCount(0);
    await expect.poll(async () => Math.max(...await handleDrift())).toBeLessThanOrEqual(2);
  });

  test('clicking the size opens a card where you type columns and rows', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);

    const size = page.getByRole('button', { name: 'Change table size' });

    await size.click();
    await expect(size).toHaveAttribute('aria-expanded', 'true');
    const card = page.getByRole('group', { name: 'Change table size' });
    const columns = card.getByRole('spinbutton', { name: 'Columns' });
    const rows = card.getByRole('spinbutton', { name: 'Rows' });

    await expect(columns).toHaveValue('2');
    await expect(rows).toHaveValue('2');
    await expect(columns).toBeFocused();
    // The size text stays where it was while the card is open.
    await expect(size).toBeVisible();

    await columns.fill('4');
    await rows.fill('5');
    await card.getByRole('button', { name: 'Done' }).click();

    await expect(card).toBeHidden();
    await expect(size).toHaveText('4 × 5');
    await expect(page.getByRole('dialog', { name: 'Table' })).toBeVisible();
    const content = await page.evaluate(async () => (await window.blokInstance?.save())?.blocks[0]?.data.content as unknown[][]);

    expect(content).toHaveLength(5);
    expect(content.every(row => row.length === 4)).toBe(true);
  });

  test('the steppers add and remove, and stop at the filled cells', async ({ page }) => {
    await createBlok(page, false, {
      blocks: [{ id: 'tbl', type: 'table', data: { withHeadings: false, content: [['A', 'B', ''], ['C', 'D', ''], ['', '', '']] } }],
    });
    await openWithButton(page);

    await page.getByRole('button', { name: 'Change table size' }).click();
    const card = page.getByRole('group', { name: 'Change table size' });
    const rows = card.getByRole('spinbutton', { name: 'Rows' });
    const columns = card.getByRole('spinbutton', { name: 'Columns' });
    const steppers = card.locator('[data-blok-table-fullscreen-step]');
    const fewerRows = steppers.nth(2);
    const moreRows = steppers.nth(3);

    await moreRows.click();
    await moreRows.click();
    await expect(rows).toHaveValue('5');
    await expect(card.getByText('Rows and columns with content stay')).toBeHidden();

    await fewerRows.click();
    await fewerRows.click();
    await fewerRows.click();
    // Two rows hold content: minus stops there and says why.
    await expect(rows).toHaveValue('2');
    await expect(fewerRows).toBeDisabled();
    await expect(card.getByText('Rows and columns with content stay')).toBeVisible();

    // Typed below the floor, the field rises to it on leaving.
    await columns.fill('1');
    await rows.focus();
    await expect(columns).toHaveValue('2');

    await rows.press('Enter');
    await expect(page.getByRole('button', { name: 'Change table size' })).toHaveText('2 × 2');
    const saved = JSON.stringify(await page.evaluate(async () => window.blokInstance?.save()));

    for (const text of ['A', 'B', 'C', 'D']) {
      expect(saved).toContain(`"${text}"`);
    }
  });

  test('holding plus keeps adding', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);
    // The sheet slides in. A + measured mid-motion moves out from under the held pointer, and the hold stops.
    await expect.poll(() => page.getByRole('dialog', { name: 'Table' }).evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);

    await page.getByRole('button', { name: 'Change table size' }).click();
    const card = page.getByRole('group', { name: 'Change table size' });
    const plus = await card.locator('[data-blok-table-fullscreen-step]').nth(3).boundingBox();

    expect(plus).not.toBeNull();
    await page.mouse.move((plus?.x ?? 0) + 4, (plus?.y ?? 0) + 4);
    await page.mouse.down();
    await expect.poll(async () => Number(await card.getByRole('spinbutton', { name: 'Rows' }).inputValue())).toBeGreaterThan(5);
    await page.mouse.up();
  });

  test('the size fields take digits only and step with the arrow keys', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);

    await page.getByRole('button', { name: 'Change table size' }).click();
    const card = page.getByRole('group', { name: 'Change table size' });
    const columns = card.getByRole('spinbutton', { name: 'Columns' });

    await columns.pressSequentially('3x');
    await expect(columns).toHaveValue('3');
    await columns.press('ArrowUp');
    await expect(columns).toHaveValue('4');
    await columns.press('Shift+ArrowUp');
    await expect(columns).toHaveValue('14');
    await expect(columns).toHaveAttribute('aria-valuenow', '14');
  });

  test('Escape cancels a size edit and keeps the modal open', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);

    await page.getByRole('button', { name: 'Change table size' }).click();
    await page.getByRole('spinbutton', { name: 'Rows' }).fill('9');
    await page.keyboard.press('Escape');

    await expect(page.getByRole('group', { name: 'Change table size' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Change table size' })).toHaveText('2 × 2');
    await expect(page.getByRole('dialog', { name: 'Table' })).toBeVisible();
    await expect(page.locator(CELL_SELECTOR)).toHaveCount(4);
  });

  test('clicking the size again closes the card and applies it', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);
    const size = page.getByRole('button', { name: 'Change table size' });

    await size.click();
    await page.getByRole('spinbutton', { name: 'Rows' }).fill('3');
    await size.click();

    await expect(page.getByRole('group', { name: 'Change table size' })).toBeHidden();
    await expect(size).toHaveText('2 × 3');
  });

  test('"Pick on grid" sizes the table by pointing at a 10 × 10 grid, and the card reopens on it', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);
    const size = page.getByRole('button', { name: 'Change table size' });
    const card = page.getByRole('group', { name: 'Change table size' });

    await size.click();
    await card.getByRole('button', { name: 'Pick on grid' }).click();
    await expect(card.getByRole('spinbutton', { name: 'Columns' })).toBeHidden();
    const cells = page.locator('[data-blok-table-fullscreen-size-cell]');

    await expect(cells).toHaveCount(100);
    await cells.nth(3 * 10 + 5).hover();
    await expect(card.getByText('6 × 4')).toBeVisible();
    await cells.nth(3 * 10 + 5).click();

    await expect(card).toBeHidden();
    await expect(size).toHaveText('6 × 4');

    await size.click();
    await expect(page.getByTestId('table-size-grid')).toBeFocused();
    const typeNumbers = card.getByRole('button', { name: 'Type numbers' });

    expect(await typeNumbers.evaluate(el => el.querySelector('svg') !== null)).toBe(true);
    await typeNumbers.click();

    await expect(card).toBeVisible();
    await expect(card.getByRole('spinbutton', { name: 'Columns' })).toBeFocused();
    await expect(card.getByRole('button', { name: 'Pick on grid' })).toBeVisible();
  });

  test('a size change is one undo step', async ({ page }) => {
    await createBlok(page);
    await openWithButton(page);

    await page.getByRole('button', { name: 'Change table size' }).click();
    await page.getByRole('spinbutton', { name: 'Columns' }).fill('4');
    await page.getByRole('spinbutton', { name: 'Rows' }).fill('4');
    await page.keyboard.press('Enter');
    await expect(page.locator(CELL_SELECTOR)).toHaveCount(16);

    await page.keyboard.press('ControlOrMeta+z');

    await expect(page.locator(CELL_SELECTOR)).toHaveCount(4);
  });

  test('the button sits in the top corner of a table narrower than the page, centred on the first row', async ({ page }) => {
    await createBlok(page, false, narrowData);
    await page.getByRole('table').hover();
    const grid = await page.getByRole('table').boundingBox();
    const row = await page.locator('[data-blok-table-row]').first().boundingBox();
    const button = await page.getByRole('button', { name: OPEN_LABEL }).boundingBox();

    expect(grid).not.toBeNull();
    expect(row).not.toBeNull();
    expect(button).not.toBeNull();
    if (grid === null || row === null || button === null) {
      return;
    }
    expect(Math.abs(grid.x + grid.width - (button.x + button.width) - CORNER_INSET)).toBeLessThanOrEqual(1);
    expect(Math.abs(button.y + button.height / 2 - (row.y + row.height / 2))).toBeLessThanOrEqual(0.5);
  });

  test('the button of a table wider than the page sits at the visible end', async ({ page }) => {
    await createBlok(page, false, wideData);
    await page.getByRole('table').hover();
    const scroller = await page.locator('[data-blok-table-scroll]').boundingBox();
    const button = await page.getByRole('button', { name: OPEN_LABEL }).boundingBox();

    expect(scroller).not.toBeNull();
    expect(button).not.toBeNull();
    if (scroller === null || button === null) {
      return;
    }
    expect(button.x + button.width).toBeLessThanOrEqual(scroller.x + scroller.width);
    expect(button.x).toBeGreaterThan(scroller.x + scroller.width / 2);
  });

  test('the button shows only while the pointer is near it', async ({ page }) => {
    await createBlok(page, false, narrowData);
    const button = page.getByRole('button', { name: OPEN_LABEL });
    const cell = await page.locator(CELL_SELECTOR).first().boundingBox();

    expect(cell).not.toBeNull();
    if (cell === null) {
      return;
    }

    await page.mouse.move(cell.x + 10, cell.y + cell.height / 2);
    await expect.poll(() => settledOpacity(button)).toBe('0');
    const box = await button.boundingBox();

    expect(box).not.toBeNull();
    if (box === null) {
      return;
    }

    await page.mouse.move(box.x - 20, box.y + box.height + 10);
    await expect.poll(() => settledOpacity(button)).toBe('1');

    await page.mouse.move(cell.x + 10, cell.y + cell.height / 2);
    await expect.poll(() => settledOpacity(button)).toBe('0');
  });
});
