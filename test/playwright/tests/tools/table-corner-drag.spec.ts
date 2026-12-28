/**
 * Regression coverage for the table's bottom-right corner-drag resize.
 *
 * Two of the defects this locks down only bite at integration level, which is
 * why unit tests missed them for so long:
 *
 *   1. A caret click in any cell used to leave the handle at
 *      `pointer-events: none` until the user clicked outside the table, because
 *      the single-cell caret box was reported as an active selection. The
 *      ordinary "type in the table, then resize it" path was dead.
 *   2. A drag that added N rows produced N undo entries, because block
 *      operations call stopCapturing() per operation and the 500ms Yjs
 *      captureTimeout does not merge them.
 *
 * The remaining tests cover discoverability: the corner is unpainted, so the
 * hover tooltip is the only thing that names the gesture.
 */

import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { TOOLTIP_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { countStyled, forcedStyles } from '../helpers/style-trace';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const CORNER_HANDLE_SELECTOR = '[data-blok-table-corner-drag]';
const UNDO_SHORTCUT = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';

const resetBlok = async (page: Page): Promise<void> => {
  await page.evaluate(async ({ holder }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);
  }, { holder: HOLDER_ID });
};

const createBlok = async (page: Page, data: OutputData): Promise<void> => {
  await resetBlok(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');

  await page.evaluate(async ({ holder, initialData }) => {
    const blok = new window.Blok({
      holder,
      data: initialData,
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialData: data });
};

const rowCount = (page: Page): Promise<number> =>
  page.locator('[data-blok-table-row]').count();

/** Drag the corner handle by (dx, dy) from its centre. */
const dragCorner = async (page: Page, dx: number, dy: number): Promise<void> => {
  const handle = page.locator(CORNER_HANDLE_SELECTOR);
  const box = await handle.boundingBox();

  if (box === null) {
    throw new Error('corner handle has no bounding box');
  }

  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps: 10 });
  await page.mouse.up();
};

test.describe('Table corner drag resize', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    await createBlok(page, {
      blocks: [
        {
          type: 'table',
          data: {
            withHeadings: false,
            content: [['Alpha', 'Beta'], ['Gamma', 'Delta'], ['Epsilon', 'Zeta']],
          },
        },
        { type: 'paragraph', data: { text: 'AFTER' } },
      ],
    });
  });

  test('resizes after the caret has been placed in a cell', async ({ page }) => {
    const before = await rowCount(page);

    await page.locator('[data-blok-table-cell]').first().click();
    await page.keyboard.type('hello');

    await dragCorner(page, 0, 120);

    await expect.poll(() => rowCount(page)).toBeGreaterThan(before);
  });

  test('reverts a whole drag with a single undo', async ({ page }) => {
    const before = await rowCount(page);

    await dragCorner(page, 0, 120);

    await expect.poll(() => rowCount(page)).toBeGreaterThan(before);

    await page.locator('[data-blok-table-cell]').first().click();
    await page.keyboard.press(UNDO_SHORTCUT);

    await expect.poll(() => rowCount(page)).toBe(before);
  });

  test('teaches the gesture with a tooltip when the corner is hovered', async ({ page }) => {
    const tooltip = page.locator(TOOLTIP_INTERFACE_SELECTOR);

    await expect(tooltip).toBeHidden();

    await page.locator(CORNER_HANDLE_SELECTOR).hover();

    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveText('Drag to add or remove rows/columns');
  });

  test.describe('in a table of 60 rows and 10 columns', () => {
    const ROWS = 60;
    const COLUMNS = 10;
    const paint = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 300)));
    }));
    /** Holds the corner with the drag already under way, and returns where the pointer is. */
    const hold = async (page: Page): Promise<{ x: number; y: number }> => {
      await createBlok(page, {
        blocks: [{ type: 'table', data: { withHeadings: false, content: Array.from({ length: ROWS }, () => Array.from({ length: COLUMNS }, () => 'Text')) } }],
      });
      await page.locator(CORNER_HANDLE_SELECTOR).scrollIntoViewIfNeeded();
      const box = await page.locator(CORNER_HANDLE_SELECTOR).boundingBox();

      if (box === null) {
        throw new Error('corner handle has no bounding box');
      }
      const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(at.x + 8, at.y);
      await paint(page);

      return at;
    };

    test.beforeEach(({ browserName }) => {
      test.skip(browserName !== 'chromium', 'the counts are read from a Chromium trace');
    });

    test('a move that adds a row styles none of the cells there', async ({ page }) => {
      const at = await hold(page);
      const styled = await countStyled(page, async () => {
        await page.mouse.move(at.x + 8, at.y + 30);
        await paint(page);
      });

      expect(await rowCount(page)).toBe(ROWS + 1);
      expect(styled).toBeLessThan(ROWS * COLUMNS);
      await page.mouse.up();
    });

    test('a move that adds a column and a row styles them together', async ({ page }) => {
      const at = await hold(page);
      const forced = await forcedStyles(page, ROWS, async () => {
        await page.mouse.move(at.x + 200, at.y + 30);
        await paint(page);
      });

      expect(await rowCount(page)).toBe(ROWS + 1);
      expect(await page.locator('[data-blok-table-row]').first().locator('[data-blok-table-cell]').count()).toBeGreaterThan(COLUMNS);
      expect(forced.length, forced.join('\n')).toBeLessThanOrEqual(1);
      await page.mouse.up();
    });
  });

  test('a move of the column bar that adds two columns styles them once', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'the counts are read from a Chromium trace');
    const ROWS = 60;

    await createBlok(page, {
      blocks: [{ type: 'table', data: { withHeadings: false, colWidths: Array.from({ length: 10 }, () => 160), content: Array.from({ length: ROWS }, () => Array.from({ length: 10 }, () => 'Text')) } }],
    });
    const scroller = page.locator('[data-blok-table-scroll]');
    const firstRow = page.locator('[data-blok-table-row]').first().locator('[data-blok-table-cell]');

    await scroller.evaluate((element) => element.scrollTo({ left: element.scrollWidth, behavior: 'instant' }));
    const edge = await firstRow.last().boundingBox();

    if (edge === null) {
      throw new Error('the last cell has no bounding box');
    }
    await page.mouse.move(edge.x + edge.width - 4, edge.y + edge.height / 2);
    const bar = page.locator('[data-blok-table-add-col]');

    await expect(bar).toBeVisible();
    const box = await bar.boundingBox();

    if (box === null) {
      throw new Error('the bar has no bounding box');
    }
    // The bar is as tall as the table: its middle is below the window.
    const at = { x: box.x + box.width / 2, y: edge.y + edge.height / 2 };

    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    // Past the threshold, before the first column.
    await page.mouse.move(at.x + 10, at.y);
    const forced = await forcedStyles(page, ROWS, async () => {
      await page.mouse.move(at.x + 200, at.y);
      await expect(firstRow).toHaveCount(12);
    });

    expect(forced.length, forced.join('\n')).toBeLessThanOrEqual(1);
    // It still ends at the new columns.
    expect(await scroller.evaluate((element) => element.scrollWidth - element.clientWidth - element.scrollLeft)).toBeLessThanOrEqual(1);
    await page.mouse.up();
  });

  test('paints no mark at the corner', async ({ page }) => {
    await expect(page.getByTestId('table-corner-grip')).toHaveCount(0);
  });

  test('shows neither add bar on the corner, and mid-drag the bar the pointer is beside', async ({ page }) => {
    const addRow = page.locator('[data-blok-table-add-row]');
    const addCol = page.locator('[data-blok-table-add-col]');
    const box = await page.locator(CORNER_HANDLE_SELECTOR).boundingBox();

    if (box === null) {
      throw new Error('corner handle has no bounding box');
    }

    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    await page.mouse.move(x - 40, y - 40);
    await page.mouse.move(x - 3, y - 3, { steps: 4 });

    await expect(addRow).toHaveCSS('opacity', '0');
    await expect(addCol).toHaveCSS('opacity', '0');

    // Two rows' worth down, then 5px past the grid's end, as Notion's capture.
    await page.mouse.down();
    await page.mouse.move(x, y + 80, { steps: 8 });

    const grid = await page.locator('[data-blok-table-row]').last().boundingBox();

    if (grid === null) {
      throw new Error('no last row');
    }

    await page.mouse.move(x + 2, grid.y - 10, { steps: 4 });

    await expect(addCol).toBeVisible();
    await expect(addCol).toHaveCSS('opacity', '1');
    await expect(addRow).toHaveCSS('opacity', '0');

    // The bar runs the whole grown grid, as Notion's.
    const firstRow = await page.locator('[data-blok-table-row]').first().boundingBox();
    const lastRow = await page.locator('[data-blok-table-row]').last().boundingBox();
    const bar = await addCol.boundingBox();

    expect(Math.abs((bar?.height ?? 0) - ((lastRow?.y ?? 0) + (lastRow?.height ?? 0) - (firstRow?.y ?? 0)))).toBeLessThan(2);

    await page.mouse.up();
  });

  test('a corner drag held far right of the table shows no add-row bar', async ({ page }) => {
    const addRow = page.locator('[data-blok-table-add-row]');
    const box = await page.locator(CORNER_HANDLE_SELECTOR).boundingBox();
    const lastRow = await page.locator('[data-blok-table-row]').last().boundingBox();

    if (box === null || lastRow === null) {
      throw new Error('corner or last row has no bounding box');
    }

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    // As the autoscroll capture: far to the right, 15px under the table.
    await page.mouse.move((page.viewportSize()?.width ?? 1200) - 5, lastRow.y + lastRow.height + 15, { steps: 12 });

    await expect(addRow).toHaveCSS('opacity', '0');
    await page.mouse.up();
  });
});
