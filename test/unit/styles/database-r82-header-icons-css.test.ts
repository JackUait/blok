/**
 * notion-motion.md Round 41 (icons and empty states). jsdom has no CSS, so these read the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveColor } from './helpers/notion-color';

const database = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const tokenValues = (name: string): string[] =>
  [...database.matchAll(new RegExp(`${name}: ([^;]+);`, 'g'))].map((m) => m[1].trim());

const ruleBody = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = database.match(new RegExp(`(?:^|[{}])\\s*${escaped}\\s*\\{([^{}]*)\\}`));

  return match?.[1] ?? '';
};


/** A Notion token's raw values in notion-colors.css: light, system dark, forced dark. */
const NOTION_SHEET = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf8');
const notionValues = (name: string): string[] =>
  [ ...NOTION_SHEET.matchAll(new RegExp(`${name}: ([^;]+);`, 'g')) ].slice(0, 3).map((m) => m[1].trim());

describe('database Round 41 small chevrons', () => {
  // Keyline's chevron is 8.25 x 4.75 units of ink; 24px draws it 9.9 x 5.7 (Notion 12 x 6.5).
  it('draws the peek row steps at Notion size', () => {
    const body = ruleBody('[data-blok-database-peek-prev] svg, [data-blok-database-peek-next] svg');

    expect(body).toContain('width: 24px');
    expect(body).toContain('height: 24px');
    expect(body).toContain('flex: none');
    // The 24px button caps an svg at max-height 100%, which would shrink the drawing back.
    expect(body).toContain('max-height: none');
  });

  it('draws the calendar month arrows at Notion size', () => {
    const body = ruleBody('[data-blok-database-calendar-nav] [data-blok-database-calendar-prev] svg, [data-blok-database-calendar-nav] [data-blok-database-calendar-next] svg');

    expect(body).toContain('inline-size: 24px');
    expect(body).toContain('block-size: 24px');
    expect(body).toContain('flex: none');
    expect(body).toContain('max-block-size: none');
  });

  // 24px draws it 9.9 x 5.7 (Notion 10 x 6).
  it('draws the New menu chevron at Notion size', () => {
    const body = ruleBody('[data-blok-database-new] svg');

    expect(body).toContain('width: 24px');
    expect(body).toContain('height: 24px');
    expect(body).toContain('flex: none');
  });
});

describe('database Round 41 menu icon inks', () => {
  // Dark keeps the measured rgb(230, 229, 227) (recon r21 §1m).
  it('draws the type picker icons in the strong ink, bright in dark', () => {
    expect(ruleBody('[data-blok-database-property-type-option-icon]')).toContain('color: var(--blok-icon)');
    expect(notionValues('--blok-icon').map((value, theme) => resolveColor(value, theme === 0 ? 'light' : 'dark'))).toEqual([
      'rgb(56, 56, 54)',
      'rgb(230, 229, 227)',
      'rgb(230, 229, 227)',
    ]);
  });

  // Notion's filter and sort picker icons are rgb(56, 56, 54) (Round 41; Round 42 §3).
  it('draws the filter and sort picker icons in the strong ink', () => {
    expect(ruleBody('[data-blok-database-picker-list="filter"] [data-blok-database-panel-icon], [data-blok-database-picker-list="sort"] [data-blok-database-panel-icon]')).toContain('color: var(--blok-icon)');
    expect(resolveColor(notionValues('--blok-icon')[0], 'light')).toBe('rgb(56, 56, 54)');
  });

  // notion-motion.md Round 110 §1 #6 (r110-n-sortpicker-end.raw): the sort picker's surface is its one scroller,
  // so the search scrolls away with the list. The list must not scroll on its own.
  it('scrolls the sort picker as one surface, search and list together', () => {
    const body = ruleBody('[data-blok-database-panel-page="picker"] > [data-blok-database-picker-list="sort"]');

    expect(body).toContain('flex: none');
    expect(body).toContain('overflow-y: visible');
  });
});

describe('database Round 41 header ⋯', () => {
  const plusAndMore = '[data-blok-database-table-add-property], [data-blok-database-table-property-visibility]';

  // Notion: "+" and "⋯" are both 28x28 in rgb(142, 139, 134), the ⋯ flush after the "+".
  it('draws the ⋯ as the "+" button, flush after it', () => {
    const body = ruleBody(plusAndMore);

    expect(body).toContain('width: 28px');
    expect(body).toContain('height: 28px');
    expect(body).toContain('color: var(--blok-icon-soft)');
    expect(ruleBody('[data-blok-database-table-property-visibility]')).toContain('margin-inline-start: 0');
    expect(ruleBody('[data-blok-database-table-add-property]:hover, [data-blok-database-table-property-visibility]:hover'))
      .toContain('background-color: var(--blok-fill-row-hover-overlay)');
  });

  // Notion's dots read 12 x 3 of ink, area 15.1; IconDotsHorizontal20 at 20px reads 13 x 3, area 15.0.
  it('draws the ⋯ dots at Notion size', () => {
    expect(ruleBody('[data-blok-database-table-property-visibility] svg')).toContain('width: 20px');
  });
});

describe('database Round 41 type picker AI line', () => {
  // Menu geometry: 1px in the table border ink, 12 to 12, 4 clear of the rows. The popover pads 4.
  it('draws a 1px line between the AI rows and the types', () => {
    const body = ruleBody('[data-blok-database-property-autofill-rule]');

    expect(body).toContain('height: 1px');
    expect(body).toContain('margin: var(--blok-menu-line-clear) var(--blok-menu-plate-pad)');
    expect(body).toContain('background-color: var(--blok-line-soft-overlay)');
  });
});
