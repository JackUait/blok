import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
    BlokDatabase: unknown;
    BlokDatabaseRow: unknown;
  }
}

/**
 * A full-page database shares one column with its page title (notion-motion.md Round 99 #9:
 * the title text starts at the tabs' x). In a host wider than the text column the title
 * follows `contentAlign`, so the database must follow it too. An inline database keeps
 * its centred column.
 */
const HOLDER_ID = 'blok';
const TITLE = `${BLOK_INTERFACE_SELECTOR} [data-blok-page-title]`;
const FIRST_TAB = `${BLOK_INTERFACE_SELECTOR} [data-blok-database-tab]`;
const FIRST_HEADER = `${BLOK_INTERFACE_SELECTOR} [data-blok-database-table-column-header]`;

type Align = 'left' | 'center' | 'right';

const views = [
  { id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], properties: [{ id: 't', visible: true, width: 280 }] },
  { id: 'v2', name: 'Board', type: 'board', position: 'a1', sorts: [], filters: [], properties: [{ id: 't', visible: true, width: 280 }] },
];

const blocks = (fullPage: boolean, nameWidth = 280): OutputData['blocks'] => [{
  id: 'db-1',
  type: 'database',
  data: {
    title: fullPage ? '' : 'Tasks',
    // A second property, so the header ends with "+" and ⋯ rather than a labelled "+".
    schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }, ...(nameWidth === 280 ? [] : [{ id: 'n', name: 'Notes', type: 'text', position: 'a1' }])],
    views: views.map((view) => ({ ...view, properties: [{ id: 't', visible: true, width: nameWidth }, { id: 'n', visible: true, width: 200 }] })),
    activeViewId: 'v1',
    fullPage,
  },
  content: [],
}];

const create = async (page: Page, { fullPage, align, width, nameWidth }: { fullPage: boolean; align: Align; width: number; nameWidth?: number }): Promise<void> => {
  await page.evaluate(async ({ holder, blokBlocks, contentAlign, hostWidth }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');

    container.id = holder;
    container.style.width = `${hostWidth}px`;
    container.style.setProperty('--blok-content-max-width', '692px');
    document.body.appendChild(container);
    const blok = new window.Blok({
      holder,
      pageTitle: true,
      style: { contentAlign },
      data: { blocks: blokBlocks },
      tools: {
        database: { class: window.BlokDatabase },
        'database-row': { class: window.BlokDatabaseRow },
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blokBlocks: blocks(fullPage, nameWidth), contentAlign: align, hostWidth: width });
};

const left = async (page: Page, selector: string): Promise<number> => {
  const box = await page.locator(selector).first().boundingBox();

  if (box === null) throw new Error(`${selector} has no box`);

  return box.x;
};

/** The title's text edges: its box less its inline padding (the text sits 2px into the column, like a paragraph's). */
const titleText = async (page: Page): Promise<{ left: number; right: number }> => page.locator(TITLE).first().evaluate((title) => {
  const box = title.getBoundingClientRect();
  const style = getComputedStyle(title);

  return { left: box.left + parseFloat(style.paddingInlineStart), right: box.right - parseFloat(style.paddingInlineEnd) };
});

const right = async (page: Page, selector: string): Promise<number> => {
  const box = await page.locator(selector).first().boundingBox();

  if (box === null) throw new Error(`${selector} has no box`);

  return box.x + box.width;
};

test.describe('Database — a full-page database shares the page title column', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 717 });
    await gotoTestPage(page);
  });

  for (const align of ['left', 'center'] as const) {
    test(`tabs and table start at the title text in a wide host, contentAlign ${align}`, async ({ page }) => {
      await create(page, { fullPage: true, align, width: 1242 });

      const title = (await titleText(page)).left;

      expect(Math.abs(await left(page, FIRST_TAB) - title)).toBeLessThanOrEqual(1);
      expect(Math.abs(await left(page, FIRST_HEADER) - title)).toBeLessThanOrEqual(1);
    });
  }

  test('tabs end at the title column end in a wide host, contentAlign right', async ({ page }) => {
    await create(page, { fullPage: true, align: 'right', width: 1242 });

    const titleEnd = (await titleText(page)).right;
    const toolbarEnd = await right(page, `${BLOK_INTERFACE_SELECTOR} [data-blok-database-view-toolbar]`);

    expect(Math.abs(toolbarEnd - titleEnd)).toBeLessThanOrEqual(1);
  });

  // dnd lab db-fullpage-table-row-reorder (USER 2026-12-27): in Notion's 930px frame a full-page database's line
  // starts at 366 and is 744 wide; an inline one starts at 375 and is 752 wide. Its title moves with it.
  test('a full-page database and its title sit 9px left of the inline column, its rows 8px shorter', async ({ page }) => {
    const ROW = `${BLOK_INTERFACE_SELECTOR} [data-blok-database-table-header]`;

    // A Name column wider than the column, so the rows keep their own width and do not stretch to it.
    await create(page, { fullPage: false, align: 'center', width: 832, nameWidth: 760 });
    const inlineHeader = await left(page, FIRST_HEADER);
    const inlineRow = await page.locator(ROW).first().boundingBox();

    await create(page, { fullPage: true, align: 'center', width: 832, nameWidth: 760 });
    const header = await left(page, FIRST_HEADER);
    const row = await page.locator(ROW).first().boundingBox();

    if (inlineRow === null || row === null) throw new Error('no header row');
    expect(header - inlineHeader).toBeCloseTo(-9, 0);
    expect((await titleText(page)).left - header).toBeCloseTo(0, 0);
    expect(row.x - inlineRow.x).toBeCloseTo(-9, 0);
    expect(row.width - inlineRow.width).toBeCloseTo(-8, 0);
  });

  // main.css: a phone keeps the same space on both sides, so the 9px desktop pull does not apply there.
  test('on a phone a full-page database and its title keep equal side space', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 717 });
    await create(page, { fullPage: true, align: 'center', width: 390 });

    const host = await page.locator(`#${HOLDER_ID}`).boundingBox();
    const wrapper = await page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-database-page]`).first().boundingBox();
    const title = await page.locator(TITLE).first().boundingBox();

    if (host === null || wrapper === null || title === null) throw new Error('no box');
    const startGap = wrapper.x - host.x;
    const endGap = host.x + host.width - (wrapper.x + wrapper.width);

    expect(startGap).toBeGreaterThan(0);
    expect(startGap).toBeCloseTo(endGap, 0);
    expect(title.x - host.x).toBeCloseTo(startGap, 0);
  });

  for (const align of ['left', 'center', 'right'] as const) {
    test(`an inline database keeps its centred column, contentAlign ${align}`, async ({ page }) => {
      await create(page, { fullPage: false, align, width: 1242 });

      const tab = await left(page, FIRST_TAB);

      // Centred: equal room on both sides of the 692px column inside the block; the tabs sit on its text, 2px in.
      const block = await page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-database-wrapper]`).boundingBox();

      if (block === null) throw new Error('no database');
      expect(Math.abs(tab - (block.x + (block.width - 692) / 2 + 2))).toBeLessThanOrEqual(1);
    });
  }
});
