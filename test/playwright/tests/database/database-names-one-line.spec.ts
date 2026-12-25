/**
 * Names stay readable in the database views: people in one cell never lie over
 * each other, a card's icon shares the line of its name, a timeline bar cut by
 * the screen keeps its parts clear of the chip, and a cell's ring never shows
 * past the round corner of its editor.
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

const LONG = 'Write the long introduction for the first room of the summer exhibition';

const PEOPLE = [
  { id: 'u1', name: 'Margaret Lindqvist' },
  { id: 'u2', name: 'Bartholomew Demir' },
  { id: 'u3', name: 'Konstantin Reyes' },
];

const ROWS = [
  { id: 'r1', icon: '🧭', properties: { 'p-title': LONG, 'p-who': PEOPLE.map(({ id }) => ({ id })), 'p-due': '2026-10-05/2026-10-12', 'p-state': 'o-later' } },
  { id: 'r2', properties: { 'p-title': 'Short', 'p-who': [{ id: 'u1' }], 'p-due': '2026-10-14/2026-10-16', 'p-state': 'o-later' } },
];

const blocks = (view: Record<string, unknown>): OutputBlockData[] => [
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: [
        { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
        { id: 'p-who', name: 'Who', type: 'person', position: 'a1' },
        { id: 'p-due', name: 'Due', type: 'date', position: 'a2' },
        { id: 'p-state', name: 'State', type: 'select', position: 'a3', config: { options: [{ id: 'o-later', label: 'Later', color: 'gray', position: 'a0' }] } },
      ],
      views: [{ id: 'v1', name: 'View', position: 'a0', sorts: [], filters: [], visibleProperties: [], ...view }],
      activeViewId: 'v1',
    },
    content: ROWS.map((row) => row.id),
  },
  // A body gives the second row the page glyph.
  { id: 'r1', type: 'database-row', data: { position: 'a0', icon: ROWS[0].icon, properties: ROWS[0].properties } },
  { id: 'r2', type: 'database-row', data: { position: 'a1', properties: ROWS[1].properties }, content: ['p1'] },
  { id: 'p1', type: 'paragraph', data: { text: 'Body' } },
];

const mount = async (page: Page, view: Record<string, unknown>): Promise<void> => {
  await page.evaluate(async ({ input, people }) => {
    await window.blokInstance?.destroy?.();
    document.getElementById('blok')?.remove();
    localStorage.clear();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:900px;margin:40px auto 0';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({
      holder,
      data: { blocks: input },
      tools: { database: { class: (window as unknown as Record<string, unknown>).BlokDatabase, config: { people: { list: () => Promise.resolve(people) } } } },
    });
    await window.blokInstance.isReady;
  }, { input: blocks(view), people: PEOPLE });
};

interface Box { x: number; y: number; width: number; height: number }

const boxOf = async (locator: Locator): Promise<Box> => {
  const box = await locator.boundingBox();

  if (box === null) throw new Error('no box');

  return box;
};

/** The box of the text itself, which can be wider than its element. */
const inkOf = (locator: Locator): Promise<Box> => locator.evaluate((el) => {
  const range = document.createRange();

  range.selectNodeContents(el);
  const { x, y, width, height } = range.getBoundingClientRect();

  return { x, y, width, height };
});

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

test('with wrap on, people go to the next line and none is cut', async ({ page }) => {
  await mount(page, { type: 'table', wrapCells: true });
  const cell = page.locator('[data-blok-database-table-row][data-row-id="r1"] [role="gridcell"][data-property-id="p-who"]');
  const chips = cell.locator('[data-person-id]');

  await expect(chips).toHaveCount(3);
  const { x, width } = await boxOf(cell);
  const inks = [await inkOf(chips.nth(0)), await inkOf(chips.nth(1)), await inkOf(chips.nth(2))];

  expect(inks[2].y).toBeGreaterThan(inks[0].y);
  for (const ink of inks) expect(ink.x + ink.width).toBeLessThanOrEqual(x + width);
});

test('several people in a narrow table cell stand after each other', async ({ page }) => {
  await mount(page, { type: 'table', wrapCells: false });
  const chips = page.locator('[data-blok-database-table-row][data-row-id="r1"] [data-property-id="p-who"] [data-person-id]');

  await expect(chips).toHaveCount(3);
  const inks = [await inkOf(chips.nth(0)), await inkOf(chips.nth(1)), await inkOf(chips.nth(2))];

  expect(inks[1].x).toBeGreaterThan(inks[0].x + inks[0].width);
  expect(inks[2].x).toBeGreaterThan(inks[1].x + inks[1].width);
  expect(inks[2].y).toBeCloseTo(inks[0].y, 0);

  await chips.nth(0).click();
  const field = page.locator('[data-blok-database-person-editor] [data-blok-database-select-chips]');
  const edge = await boxOf(field);

  for (const { name } of PEOPLE) {
    const ink = await inkOf(field.getByText(name));

    expect(ink.x + ink.width).toBeLessThanOrEqual(edge.x + edge.width);
  }
});

for (const { type, card, title } of [
  { type: 'board', card: '[data-blok-database-card]', title: '[data-blok-database-card-title]' },
  { type: 'gallery', card: '[data-blok-database-gallery-card]', title: '[data-blok-database-gallery-title]' },
]) {
  test(`${type}: the icon is on the first line of the name, and no line of the name starts under it`, async ({ page }) => {
    await mount(page, { type, ...(type === 'board' ? { groupBy: 'p-state' } : {}) });
    const chosen = page.locator(`${card}[data-row-id="r1"]`);
    const glyph = page.locator(`${card}[data-row-id="r2"]`);

    await expect(chosen.locator(title)).toHaveText(LONG);
    const icon = await boxOf(chosen.locator('[data-blok-database-page-icon]'));
    const name = await inkOf(chosen.locator(title));

    expect(name.height).toBeGreaterThan(30);
    expect(name.x).toBeGreaterThanOrEqual(icon.x + icon.width);
    expect(Math.abs(icon.y - name.y)).toBeLessThan(6);

    const plain = await inkOf(glyph.locator(title));
    const inset = name.x - (await boxOf(chosen)).x;

    expect(plain.x - (await boxOf(glyph)).x).toBeCloseTo(inset, 0);
  });
}

test('a timeline bar cut by the screen keeps its icon, name and value after the chip and each other', async ({ page }) => {
  await mount(page, { type: 'timeline', showTimelineTable: false, properties: [{ id: 'p-state', visible: true }] });
  const scroller = page.locator('[data-blok-database-timeline-scroller]');
  const bar = page.locator('[data-blok-database-timeline-bar][data-row-id="r1"]');
  /** Puts the screen's start `inside` px before the end of the bar. */
  const cutTo = async (inside: number): Promise<void> => {
    const end = await bar.evaluate((el) => el.getBoundingClientRect().right);
    const start = (await boxOf(scroller)).x;

    await scroller.evaluate((el, by) => {
      el.scrollLeft += by;
    }, end - start - inside);
  };

  for (const inside of [150, 40]) {
    await cutTo(inside);
    await expect(bar).toHaveAttribute('data-clipped-start', '');
    const start = (await boxOf(scroller)).x;
    const chip = await boxOf(bar.locator('[data-blok-database-timeline-bar-chip="start"]'));
    const icon = await boxOf(bar.locator('[data-blok-database-page-icon]'));
    const name = await boxOf(bar.locator('[data-blok-database-timeline-bar-title]'));
    const value = await boxOf(bar.locator('[data-blok-database-timeline-bar-property]'));

    expect(chip.x - start).toBeCloseTo(8, 0);
    expect(icon.x).toBeGreaterThanOrEqual(chip.x + chip.width);
    expect(name.x).toBeGreaterThanOrEqual(icon.x + icon.width);
    expect(value.x).toBeGreaterThanOrEqual(name.x + name.width);
  }
});

test('a timeline name that reaches the end of the screen is not under the end chip', async ({ page }) => {
  await mount(page, { type: 'timeline', showTimelineTable: false });
  const scroller = page.locator('[data-blok-database-timeline-scroller]');
  const bar = page.locator('[data-blok-database-timeline-bar][data-row-id="r1"]');
  const chip = bar.locator('[data-blok-database-timeline-bar-chip="end"]');
  /** Puts the start of the bar `room` px before the end of the screen. */
  const leave = async (room: number): Promise<void> => {
    const start = (await boxOf(bar)).x;
    const screen = await boxOf(scroller);

    await scroller.evaluate((el, by) => {
      el.scrollLeft += by;
    }, start - (screen.x + screen.width - room));
  };

  // A scroll that reaches the first loaded day stops there, and earlier days load: scroll again.
  await expect(async () => {
    await leave(100);
    await expect(bar).toHaveAttribute('data-clipped-end', '', { timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await expect(chip).toBeHidden();
});

test('the ring of a cell is gone while its editor covers it, and back after', async ({ page }) => {
  await mount(page, { type: 'table', wrapCells: false });
  const cell = page.locator('[data-blok-database-table-row][data-row-id="r2"] [role="gridcell"][data-property-id="p-who"]');

  await cell.click();
  await expect(page.locator('[data-blok-database-cell-editor]')).toBeVisible();
  await expect(cell).toHaveCSS('box-shadow', 'none');

  await page.keyboard.press('Escape');
  await expect(page.locator('[data-blok-database-cell-editor]')).toHaveCount(0);
  await expect(cell).not.toHaveCSS('box-shadow', 'none');
});
