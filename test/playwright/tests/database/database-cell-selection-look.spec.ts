/**
 * A database table's cell selection looks like Notion's (highlight-lab notion-live.md §8, code-catalog §43):
 * every selected cell takes a 0.07 blue fill, the start cell a 2px blue ring with corner 2, a range a 1px
 * blue box with corner 2, and a 9x9 round handle sits on the selection's bottom-right corner.
 * A drag that starts in a cell selects it without opening the editor; a click on the text opens it.
 */

import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

const BLUE_RING = 'rgb(39, 131, 222)';
const CELL_FILL = 'rgba(35, 131, 226, 0.07)';

const blocks: OutputBlockData[] = [
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: [
        { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
        { id: 'p-notes', name: 'Notes', type: 'text', position: 'a1' },
        { id: 'p-more', name: 'More', type: 'text', position: 'a2' },
      ],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v1',
    },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', data: { position: 'a0', properties: { 'p-title': 'Row 1', 'p-notes': 'one' } } },
  { id: 'r2', type: 'database-row', data: { position: 'a1', properties: { 'p-title': 'Row 2', 'p-notes': 'two' } } },
];

const mount = async (page: Page): Promise<void> => {
  await page.evaluate(async (input) => {
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:900px;margin:40px auto 0';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks: input } });
    await window.blokInstance.isReady;
  }, blocks);
  await expect(page.getByRole('grid').first()).toBeVisible();
};

const row = (page: Page, rowId: string): Locator => page.locator(`[data-blok-database-table-row][data-row-id="${rowId}"]`);
const cell = (page: Page, rowId: string, propertyId: string): Locator =>
  row(page, rowId).locator(`[role="gridcell"][data-property-id="${propertyId}"]`);
const editor = (page: Page): Locator => page.locator('[data-blok-database-cell-editor]');
const handle = (page: Page): Locator => page.locator('[data-blok-database-table-fill-handle]');

const center = async (locator: Locator): Promise<{ x: number; y: number }> => {
  const box = await locator.boundingBox();

  if (box === null) throw new Error('no box');

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** The cell's look: fill, ring, corner and the range box drawn on its ::after. */
const look = (locator: Locator): Promise<{ fill: string; ring: string; radius: string; edges: string; corners: string }> => locator.evaluate((el) => {
  const style = getComputedStyle(el);
  const box = getComputedStyle(el, '::after');
  const shown = box.content !== 'none' && box.display !== 'none';

  return {
    fill: style.backgroundImage,
    ring: style.boxShadow,
    radius: style.borderTopLeftRadius,
    edges: shown ? [box.borderTopWidth, box.borderRightWidth, box.borderBottomWidth, box.borderLeftWidth].join(' ') : 'none',
    corners: shown ? [box.borderTopLeftRadius, box.borderTopRightRadius, box.borderBottomRightRadius, box.borderBottomLeftRadius].join(' ') : 'none',
  };
});

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await mount(page);
});

test('a drag inside the Name cell selects it, with Notion\'s fill, ring and handle, and opens no editor', async ({ page }) => {
  const name = cell(page, 'r1', 'p-title');
  const start = await center(name);

  await page.mouse.move(start.x - 40, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x - 20, start.y + 2, { steps: 6 });
  await page.mouse.up();

  await expect(name).toHaveAttribute('aria-selected', 'true');
  await expect(name).toHaveAttribute('data-blok-database-table-cell-anchor', '');
  await expect(editor(page)).toHaveCount(0);
  await expect(name.locator('[data-blok-database-page-icon-placeholder], [data-blok-database-page-icon]').first()).toBeVisible();

  const seen = await look(name);

  expect(seen.fill).toContain(CELL_FILL);
  expect(seen.ring).toContain(`${BLUE_RING} 0px 0px 0px 2px inset`);
  expect(seen.radius).toBe('2px');
  expect(seen.edges).toBe('none');

  // Notion's 9x9 handle is centred on the ring's bottom-right corner, and stays after the release.
  await expect(handle(page)).toHaveCount(1);
  const ringCorner = await name.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);

    return { x: r.right - parseFloat(s.borderRightWidth), y: r.bottom - parseFloat(s.borderBottomWidth) };
  });
  const dot = await handle(page).boundingBox();

  expect(dot?.width).toBe(9);
  expect(dot?.height).toBe(9);
  expect((dot?.x ?? 0) + 4.5).toBeCloseTo(ringCorner.x, 0);
  expect((dot?.y ?? 0) + 4.5).toBeCloseTo(ringCorner.y, 0);
  expect(await handle(page).evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(BLUE_RING);
  expect(await handle(page).evaluate((el) => {
    const r = el.getBoundingClientRect();

    return document.elementFromPoint(r.right - 1, r.top + r.height / 2) === el && document.elementFromPoint(r.left + r.width / 2, r.bottom - 1) === el;
  })).toBe(true);
});

test('a drag across cells selects the range: the fill on each, the ring on the start, one 1px box around them all', async ({ page }) => {
  const from = await center(cell(page, 'r1', 'p-notes'));
  const to = await center(cell(page, 'r2', 'p-more'));

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();

  await expect(page.locator('[data-blok-database-table-cell][aria-selected="true"]')).toHaveCount(4);
  await expect(editor(page)).toHaveCount(0);

  const topStart = await look(cell(page, 'r1', 'p-notes'));
  const topEnd = await look(cell(page, 'r1', 'p-more'));
  const bottomStart = await look(cell(page, 'r2', 'p-notes'));
  const bottomEnd = await look(cell(page, 'r2', 'p-more'));

  for (const seen of [topStart, topEnd, bottomStart, bottomEnd]) {
    expect(seen.fill).toContain(CELL_FILL);
  }
  expect(topStart.ring).toContain(`${BLUE_RING} 0px 0px 0px 2px inset`);
  expect(bottomEnd.ring).toBe('none');
  // top right bottom left
  expect(topStart.edges).toBe('1px 0px 0px 1px');
  expect(topEnd.edges).toBe('1px 1px 0px 0px');
  expect(bottomStart.edges).toBe('0px 0px 1px 1px');
  expect(bottomEnd.edges).toBe('0px 1px 1px 0px');
  expect(topStart.corners).toBe('2px 0px 0px 0px');
  expect(bottomEnd.corners).toBe('0px 0px 2px 0px');
  expect(await look(cell(page, 'r1', 'p-title'))).toMatchObject({ edges: 'none', ring: 'none' });
});

test('a click on the cell text opens the editor', async ({ page }) => {
  await cell(page, 'r1', 'p-notes').getByText('one').click();

  await expect(editor(page)).toBeVisible();
});

test('a click on the empty part of a row past its cells selects the row', async ({ page }) => {
  const filler = row(page, 'r1').locator('[data-blok-database-table-filler]');
  const box = await filler.boundingBox();

  // The lab case: the press lands on the row's empty end, not on a cell.
  expect(box?.width ?? 0).toBeGreaterThan(40);
  await filler.click();

  await expect(row(page, 'r1')).toHaveAttribute('aria-selected', 'true');
  await expect(row(page, 'r1').locator('[data-blok-database-table-row-checkbox]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-blok-database-table-selection-bar]')).toBeVisible();
  await expect(editor(page)).toHaveCount(0);
});
