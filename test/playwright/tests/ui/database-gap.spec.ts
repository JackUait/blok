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

const ROWS = ['R1', 'R2'];

const blocks = (view: string, withRows = false): OutputData['blocks'] => [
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
        // The calendar needs a date property to draw its grid; Notion's had one.
        ...(view === 'calendar' ? [{ id: 'p-d', name: 'Date', type: 'date', position: 'a2' }] : []),
      ],
      views: [{ id: 'v', name: 'x', type: view, position: 'a0', ...(view === 'board' ? { groupBy: 'p-s' } : {}), sorts: [], filters: [], visibleProperties: ['p-t'] }],
      activeViewId: 'v',
    },
    ...(withRows ? { content: ROWS.map((name) => `row-${name}`) } : {}),
  },
  ...(withRows
    ? ROWS.map((name, index) => ({ id: `row-${name}`, type: 'database-row', data: { position: `a${index}`, properties: { 'p-t': name } } }))
    : []),
  { id: 'd1', type: 'paragraph', data: { text: 'D1' } },
];

interface Box {
  top: number;
  bottom: number;
}

interface DatabaseGaps {
  titleAbove: number;
  lastPaintBelow: number;
  /** Text boxes (a Range over the text), as Notion was measured. Null when not shown. */
  title: Box;
  text: Record<string, Box | null>;
  /** The next paragraph's text top, taken as Notion's: its line top plus Notion's 3px leading. */
  d1TextTop: number;
  calendar: { title: Box; weekdays: Box; weeks: Box[] } | null;
}

const NOTION_PARAGRAPH_LEADING = 3;

const measure = async (page: Page, view: string, withRows = false): Promise<DatabaseGaps> => {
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
  }, blocks(view, withRows));
  await expect(page.locator('[data-blok-database-board-container]')).toBeVisible();

  return page.evaluate(({ labels, leading }) => {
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
    const textOf = (label: string): { top: number; bottom: number } | null => {
      const finder = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);

      while (finder.nextNode() !== null) {
        const node = finder.currentNode;

        if (node.textContent?.trim() === label && node.parentElement !== null && shown(node.parentElement)) {
          const range = document.createRange();

          range.selectNodeContents(node);
          const rect = range.getBoundingClientRect();

          return { top: rect.top, bottom: rect.bottom };
        }
      }

      return null;
    };
    const box = (el: Element): { top: number; bottom: number } => {
      const rect = el.getBoundingClientRect();

      return { top: rect.top, bottom: rect.bottom };
    };
    const monthTitle = holder.querySelector('[data-blok-database-calendar-title]');
    const weekdays = holder.querySelector('[data-blok-database-calendar-weekdays]');
    const calendar = monthTitle === null || weekdays === null
      ? null
      : { title: textRect(monthTitle), weekdays: box(weekdays), weeks: [...holder.querySelectorAll('[data-blok-database-calendar-week]')].map(box) };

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
      lastPaintBelow: d1.top - Math.max(...bottoms),
      title: { top: title.top, bottom: title.bottom },
      text: Object.fromEntries(labels.map((label) => [label, textOf(label)])),
      d1TextTop: d1.top + leading,
      calendar: calendar === null ? null : { title: { top: calendar.title.top, bottom: calendar.title.bottom }, weekdays: calendar.weekdays, weeks: calendar.weeks },
    };
  }, { labels: ['New page', 'Name', ...ROWS], leading: NOTION_PARAGRAPH_LEADING });
};

test.use({ viewport: { width: 1400, height: 1000 } });

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

// OS system fonts (macOS SF Pro vs Linux Liberation/DejaVu Sans) differ by up to ~1px in glyph ascent/descent box height.
const delta = (actual: number, expected: number): number => Math.abs(actual - expected);

for (const view of VIEWS) {
  test(`a ${view} view's title sits 16.4px under the paragraph above, like Notion`, async ({ page }) => {
    const gaps = await measure(page, view);

    expect(delta(gaps.titleAbove, 16.4 - PARAGRAPH_LEADING)).toBeLessThanOrEqual(1.1);
  });
}

// Notion, 2026-12-14, list loaded, text box to text box (its row text is 17px in a 21px line).
test('an empty list view puts its New page text 17.11px under the title and 21.5px over the next paragraph', async ({ page }) => {
  const gaps = await measure(page, 'list');
  const newPage = gaps.text['New page'];

  expect(newPage).not.toBeNull();
  expect(delta((newPage?.top ?? 0) - gaps.title.bottom, 17.11)).toBeLessThanOrEqual(1.1);
  expect(delta(gaps.d1TextTop - (newPage?.bottom ?? 0), 21.5)).toBeLessThanOrEqual(1.1);
});

test('a list view with rows keeps Notion\'s row pitch and ends 21.5px over the next paragraph', async ({ page }) => {
  const gaps = await measure(page, 'list', true);
  const { R1: r1, R2: r2, 'New page': newPage } = gaps.text;

  expect(delta(gaps.d1TextTop - (newPage?.bottom ?? 0), 21.5)).toBeLessThanOrEqual(1.1);
  expect(delta((r1?.top ?? 0) - gaps.title.bottom, 18.11)).toBeLessThanOrEqual(1.1);
  expect(delta((r2?.top ?? 0) - (r1?.bottom ?? 0), 15)).toBeLessThanOrEqual(1.1);
  expect(delta((newPage?.top ?? 0) - (r2?.bottom ?? 0), 14)).toBeLessThanOrEqual(1.1);
});

test('a calendar view ends 11px over the next paragraph\'s text', async ({ page }) => {
  const gaps = await measure(page, 'calendar');
  const weeks = gaps.calendar?.weeks ?? [];

  expect(delta(gaps.d1TextTop - (weeks.at(-1)?.bottom ?? 0), 11)).toBeLessThanOrEqual(1.1);
  expect(delta((weeks[1]?.top ?? 0) - (weeks[0]?.top ?? 0), 124)).toBeLessThanOrEqual(1.1);
});

// Notion: body rows 38px apart, text top to text top; the header to the first row stays 36.91.
test('a table view with rows spaces its rows 38px apart, like Notion', async ({ page }) => {
  const gaps = await measure(page, 'table', true);
  const { Name: name, R1: r1, R2: r2, 'New page': newPage } = gaps.text;

  expect(delta((r2?.top ?? 0) - (r1?.top ?? 0), 38)).toBeLessThanOrEqual(1.1);
  expect(delta((newPage?.top ?? 0) - (r2?.top ?? 0), 38)).toBeLessThanOrEqual(1.1);
  expect(delta((r1?.top ?? 0) - (name?.top ?? 0), 36.91)).toBeLessThanOrEqual(1.1);
  expect(delta(gaps.d1TextTop - (newPage?.bottom ?? 0), 33.5)).toBeLessThanOrEqual(1.1);
});

test('a board view\'s columns end 26.5px over the next paragraph', async ({ page }) => {
  const gaps = await measure(page, 'board');

  expect(delta(gaps.lastPaintBelow, 26.5 - PARAGRAPH_LEADING)).toBeLessThanOrEqual(1.1);
});

test('a table view still ends 22.5px over the next paragraph', async ({ page }) => {
  const gaps = await measure(page, 'table');

  expect(delta(gaps.lastPaintBelow, 22.5 - PARAGRAPH_LEADING)).toBeLessThanOrEqual(1.1);
});

// Empty, the timeline shows its "Add a date property" note. Not compared with Notion: it only must not move.
test('an empty timeline view keeps its bottom', async ({ page }) => {
  const gaps = await measure(page, 'timeline');

  expect(delta(gaps.lastPaintBelow, 24)).toBeLessThanOrEqual(1.1);
});
