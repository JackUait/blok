/**
 * An inline database between two paragraphs keeps Notion's spaces (CLAUDE.md "Block gap rules"),
 * measured in Notion on 2026-12-14 with an empty database titled "DBT".
 * Paragraphs count as their line box. Notion's numbers run to the paragraph's 19px glyph box,
 * 2.5px in from its 24px line, so each paragraph end takes off 2.5.
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { OutputData } from '@/types';

import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';

declare global {
  interface Window {
    BlokDatabase: unknown;
    BlokDatabaseRow: unknown;
  }
}

const PARAGRAPH_LEADING = 2.5;

const VIEWS = ['table', 'board', 'list', 'gallery', 'calendar', 'timeline'] as const;

const blocks = (view: string): OutputData['blocks'] => [
  { id: 'd0', type: 'paragraph', data: { text: 'D0' } },
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'DBT',
      schema: [
        { id: 'p-t', name: 'Name', type: 'title', position: 'a0' },
        {
          id: 'p-s',
          name: 'Status',
          type: 'select',
          position: 'a1',
          config: {
            options: [
              { id: 'o1', label: 'Not started', color: 'gray', position: 'a0' },
              { id: 'o2', label: 'In progress', color: 'blue', position: 'a1' },
              { id: 'o3', label: 'Done', color: 'green', position: 'a2' },
            ],
          },
        },
      ],
      views: [{ id: 'v', name: 'x', type: view, position: 'a0', ...(view === 'board' ? { groupBy: 'p-s' } : {}), sorts: [], filters: [], visibleProperties: ['p-t'] }],
      activeViewId: 'v',
    },
  },
  { id: 'd1', type: 'paragraph', data: { text: 'D1' } },
];

interface DatabaseGaps {
  titleAbove: number;
  rowAbove: number | null;
  rowBelow: number | null;
  lastPaintBelow: number;
}

const measure = async (page: Page, view: string): Promise<DatabaseGaps> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (data) => {
    const host = document.createElement('div');

    host.id = 'blok';
    document.body.appendChild(host);
    const blok = new window.Blok({
      holder: 'blok',
      data: { blocks: data },
      tools: { database: { class: window.BlokDatabase }, 'database-row': { class: window.BlokDatabaseRow } },
    });

    await blok.isReady;
    await document.fonts.ready;
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  }, blocks(view));
  await expect(page.locator('[data-blok-database-board-container]')).toBeVisible();

  return page.evaluate(() => {
    const holder = document.querySelector('[data-blok-element][data-blok-id="db"]');

    if (holder === null) {
      throw new Error('no database');
    }
    const shown = (el: Element): boolean => {
      const rect = el.getBoundingClientRect();

      if (!(rect.width > 0 && rect.height > 0)) {
        return false;
      }
      for (let node: Element | null = el; node !== null && node !== document.body; node = node.parentElement) {
        const style = getComputedStyle(node);

        if (Number(style.opacity) === 0 || style.visibility === 'hidden' || style.display === 'none') {
          return false;
        }
      }

      return true;
    };
    const painted = (el: Element): boolean => {
      const style = getComputedStyle(el);
      const fill = style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent';
      const border = ['top', 'bottom', 'left', 'right'].some((side) => parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0
        && !/^rgba\(.*, 0\)$|transparent/.test(style.getPropertyValue(`border-${side}-color`)));

      return fill || border || /^(IMG|svg|VIDEO|CANVAS|INPUT)$/.test(el.tagName);
    };
    const textRect = (el: Element): DOMRect => {
      const range = document.createRange();

      range.selectNodeContents(el);

      return range.getClientRects()[0];
    };
    const lineBox = (el: Element): { top: number; bottom: number } => {
      const rect = textRect(el);
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
      // "normal" line height: the text box is the line.
      const leading = Number.isNaN(lineHeight) ? 0 : (lineHeight - rect.height) / 2;

      return { top: rect.top - leading, bottom: rect.bottom + leading };
    };
    const paragraph = (id: string): Element => {
      const el = document.querySelector(`[data-blok-id="${id}"] [contenteditable]`);

      if (el === null) {
        throw new Error(`no ${id}`);
      }

      return el;
    };
    const d0 = lineBox(paragraph('d0'));
    const d1 = lineBox(paragraph('d1'));
    const titleEl = holder.querySelector('[data-blok-database-title]');

    if (titleEl === null) {
      throw new Error('no title');
    }
    // The title counts as its 28px text box, as measured in Notion: its own line is 31.2 tall.
    const title = textRect(titleEl);
    const rowText = [...holder.querySelectorAll('[data-blok-database-list] > [data-blok-database-add-row] > span')].find((span) => span.textContent?.trim());
    const row = rowText === undefined ? null : lineBox(rowText);

    // The last thing the database shows: the lowest painted box or text line box.
    const bottoms = [...holder.querySelectorAll('*')].filter((el) => shown(el) && painted(el)).map((el) => el.getBoundingClientRect().bottom);
    const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);

    while (walker.nextNode() !== null) {
      const node = walker.currentNode;

      if (node.textContent?.trim() && node.parentElement !== null && shown(node.parentElement)) {
        bottoms.push(lineBox(node.parentElement).bottom);
      }
    }

    return {
      titleAbove: title.top - d0.bottom,
      rowAbove: row === null ? null : row.top - title.bottom,
      rowBelow: row === null ? null : d1.top - row.bottom,
      lastPaintBelow: d1.top - Math.max(...bottoms),
    };
  });
};

test.use({ viewport: { width: 1400, height: 1000 } });

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

for (const view of VIEWS) {
  test(`a ${view} view's title sits 16.4px under the paragraph above, like Notion`, async ({ page }) => {
    const gaps = await measure(page, view);

    expect(gaps.titleAbove).toBeCloseTo(16.4 - PARAGRAPH_LEADING, 1);
  });
}

// Measured with the list loaded: an earlier 19.84 / 24.24 was read off Notion's loading placeholder.
// Notion's paragraph text box was 18px there (3px leading), so 21.5 to D1's text is 18.5 to its line.
test('an empty list view puts its New page row 17.11px under the title and 21.5px over the next paragraph', async ({ page }) => {
  const gaps = await measure(page, 'list');

  expect(gaps.rowAbove).toBeCloseTo(17.11, 1);
  expect(gaps.rowBelow).toBeCloseTo(21.5 - 3, 1);
});

test('a board view\'s columns end 26.5px over the next paragraph', async ({ page }) => {
  const gaps = await measure(page, 'board');

  expect(gaps.lastPaintBelow).toBeCloseTo(26.5 - PARAGRAPH_LEADING, 1);
});

test('a table view still ends 22.5px over the next paragraph', async ({ page }) => {
  const gaps = await measure(page, 'table');

  expect(gaps.lastPaintBelow).toBeCloseTo(22.5 - PARAGRAPH_LEADING, 1);
});

// Empty, the timeline shows its "Add a date property" note. Not compared with Notion: it only must not move.
test('an empty timeline view keeps its bottom', async ({ page }) => {
  const gaps = await measure(page, 'timeline');

  expect(gaps.lastPaintBelow).toBeCloseTo(24, 1);
});
