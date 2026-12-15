/**
 * A date with a reminder (research/21 §6). jsdom has no CSS, so these read the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveThemed } from './helpers/notion-color';

const database = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const rulesFor = (selector: string): string =>
  [ ...database.matchAll(/(?<=^|\})\s*([^{}@]+)\{([^{}]*)\}/g) ]
    .filter((match) => match[1].split(',').some((part) => part.trim() === selector))
    .map((match) => match[2])
    .join(' ');

const tokenValues = (name: string): string[] =>
  [ ...database.matchAll(new RegExp(`${name}: ([^;]+);`, 'g')) ].map((m) => m[1].trim());


/** A Notion token's raw values in notion-colors.css: light, system dark, forced dark. */
const NOTION_SHEET = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf8');
const notionValues = (name: string): string[] =>
  [ ...NOTION_SHEET.matchAll(new RegExp(`${name}: ([^;]+);`, 'g')) ].slice(0, 3).map((m) => m[1].trim());

describe('database date reminder css', () => {
  // The base cell is a wrapping flex box: in a narrow card or timeline column the alarm
  // would drop to its own line, or the date would split and clip.
  it('keeps the date and its alarm on one inline line in every view', () => {
    const date = rulesFor('[data-blok-database-cell="date"][data-reminder]');

    expect(date).toContain('display: inline');
    expect(date).toContain('white-space: nowrap');
    expect(date).toContain('color: var(--blok-blue-text-reminder)');
  });

  // Notion measured rgb(39, 131, 222) in both themes (research/26 §4f). It is text, so it must read at 4.5:1
  // on the page: Blok used the AA steps rgb(35, 119, 211) light and rgb(41, 137, 232) dark.
  it('paints the date in an accent blue that reads at 4.5:1 on the page', () => {
    const luminance = (rgb: string): number => {
      const [r, g, b] = (rgb.match(/\d+/g) ?? []).slice(0, 3).map((v) => {
        const c = Number(v) / 255;

        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });

      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string): number => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);

      return (hi + 0.05) / (lo + 0.05);
    };
    const [ink, darkInk] = resolveThemed(Array(3).fill('var(--blok-blue-text-reminder)'));
    const [page, darkPage] = resolveThemed(Array(3).fill('var(--blok-fill-page)'));

    expect(contrast(ink, page)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(darkInk, darkPage)).toBeGreaterThanOrEqual(4.5);
  });

  // research/23 §1: the search stays put while the list scrolls; two-line rows.
  // The width comes from the menu width table in date-editor.ts; date-editor.test.ts
  // "opens the picker and its menus at their menu width table widths" checks it.
  it('the time zone menu leaves its width to the table and scrolls its list under a fixed search', () => {
    expect(rulesFor('[data-blok-database-date-zone-menu][data-blok-top-layer][popover]')).not.toMatch(/(?:^|[;\s])(?:min-)?width:/);
    expect(rulesFor('[data-blok-database-date-zone-list]')).toContain('overflow-y: auto');
    expect(rulesFor('[data-blok-database-date-setting-menu="timeZone"][data-blok-top-layer][popover]')).not.toContain('overflow-y');
    expect(rulesFor('[data-blok-database-date-zone-search][data-blok-field]')).toContain('font-size: 14px');
    expect(rulesFor('[data-blok-database-date-zone-heading]')).toContain('font-weight: 500');
    expect(rulesFor('[data-blok-database-date-zone-offset]')).toContain('color: var(--blok-text-soft)');
    expect(rulesFor('[data-blok-database-date-setting-option][data-active]')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
  });

  // Menu geometry: the search sits 12 in from the menu's top and sides, its text 6 inside it.
  it('the time zone search sits 12px in from the menu edge', () => {
    expect(rulesFor('[data-blok-database-date-zone-search][data-blok-field]')).toContain('margin: var(--blok-menu-plate-pad) var(--blok-menu-plate-pad) 0');
    // field.css makes the field 100% wide; it must give the 8px inline margins back (342 - 2 * 4 - 2 * 8 = 318).
    expect(rulesFor('[data-blok-database-date-zone-search][data-blok-field]')).toContain('width: calc(100% - 2 * var(--blok-menu-plate-pad))');
    expect(rulesFor('[data-blok-database-date-zone-search][data-blok-field]')).toContain('padding-inline: var(--blok-menu-field-pad)');
  });

  // notion-motion.md Round 83 §1 (r83-n-date-time-fields.raw): stacked date fields are 36 apart, 28 tall.
  it('stacks the date fields 36px apart', () => {
    expect(rulesFor('[data-blok-database-date-fields]')).toContain('gap: var(--blok-space-2)');
  });

  // notion-motion.md Round 113 §1 #7 (r113-n-enddate-on.raw, r83-n-date-enddate-fields.raw): two 106.4 boxes, 11.2 apart.
  it('puts split date fields side by side, 11.2px apart', () => {
    expect(rulesFor('[data-blok-database-date-fields][data-blok-database-date-split]')).toContain('flex-direction: row');
    expect(rulesFor('[data-blok-database-date-fields][data-blok-database-date-split]')).toContain('gap: 11.2px');
    expect(rulesFor('[data-blok-database-date-split] > [data-blok-database-date-field]')).toContain('flex: 1 1 0');
    expect(rulesFor('[data-blok-database-date-split] > [data-blok-database-date-field]')).toContain('min-width: 0');
  });

  // notion-motion.md Round 84b §1 (r84-n-tz-geo.raw): the list runs from +48 to the menu's bottom; each section
  // pads 4 and its heading has 6 above and 8 below a 14.9 box, so the first row sits at +81.9.
  // Menu gap rules 6, 4 and 5: rows 12 and labels 18 under the search, a label 9 over its row, a later group under a line.
  it('the time zone list starts 12 under the search, its headings spaced by the gap rules', () => {
    expect(rulesFor('[data-blok-database-date-zone-menu][data-blok-top-layer][popover]')).toContain('padding-bottom: 0');
    expect(rulesFor('[data-blok-database-date-zone-menu][data-blok-top-layer][popover]')).toContain('gap: 0');
    expect(rulesFor('[data-blok-database-date-zone-list]')).toContain('margin-top: var(--blok-menu-search-gap)');
    expect(rulesFor('[data-blok-database-date-zone-list]')).toContain('padding-bottom: var(--blok-space-1)');
    expect(rulesFor('[data-blok-database-date-zone-heading]')).toContain('padding: calc(var(--blok-menu-search-label) - var(--blok-menu-search-gap)) var(--blok-space-2) calc(var(--blok-menu-label-gap) - var(--blok-menu-row-gap))');
    expect(rulesFor('[data-blok-database-date-zone-heading]')).toContain('line-height: normal');
    expect(rulesFor('[data-blok-database-date-setting-option] + [data-blok-database-date-zone-heading]')).toContain('padding-top: calc(var(--blok-menu-group-line) - var(--blok-menu-row-gap) + var(--blok-border-width-hairline) + var(--blok-menu-line-label))');
    expect(rulesFor('[data-blok-database-date-setting-option] + [data-blok-database-date-zone-heading]::before')).toContain('top: calc(var(--blok-menu-group-line) - var(--blok-menu-row-gap))');
    expect(rulesFor('[data-blok-database-date-zone-empty]')).toContain('padding: var(--blok-space-1-5) var(--blok-space-2) var(--blok-space-1)');
  });

  // research/30 B25: rows are 45 tall and 46 apart.
  it('the time zone rows sit 1px apart', () => {
    expect(rulesFor('[data-blok-database-date-zone-list]')).toContain('gap: var(--blok-menu-row-gap)');
  });

  // research/23 §1: a 16px check in primary ink at the row's end; the checked row has no fill.
  it('the checked option shows a 16px primary-ink check and no fill', () => {
    expect(rulesFor('[data-blok-database-date-remind-check] > svg')).toContain('width: 16px');
    expect(rulesFor('[data-blok-database-date-remind-check]')).toContain('color: var(--blok-text)');
    expect(rulesFor('[data-blok-database-date-remind-check]')).toContain('margin-inline-start: auto');
    expect(database).not.toMatch(/\[data-blok-database-date-(setting|remind)-option\]\[aria-(checked|selected)="true"\]/);
  });

  // research/23 §1: a 36-tall footer under a line, holding a 28-tall link; 20px (?) icon in rgb(142, 139, 134).
  // The label reads rgb(125, 122, 117) in Notion's shot (14-timezone.png pixels), not the anchor's rgb(44, 44, 43).
  it('"Learn about reminders" is a 28px row in a footer under a line, gray icon and label, measured hover', () => {
    const footer = rulesFor('[data-blok-database-date-help-footer]');
    const link = rulesFor('[data-blok-database-date-help]');

    expect(footer).toContain('border-top: 1px solid var(--blok-line-soft-overlay)');
    expect(footer).toContain('padding-top: var(--blok-space-1)');
    expect(link).toContain('min-height: 28px');
    expect(link).toContain('color: var(--blok-text-soft)');
    expect(link).toContain('text-decoration: none');
    expect(rulesFor('[data-blok-database-date-help] svg')).toContain('color: var(--blok-icon-soft)');
    // research/35 §8 dark: Notion's rgb(125, 122, 117) is 3.59:1 on the 37,37,37 picker; the soft ink is lighter.
    expect(resolveThemed(notionValues('--blok-text-soft')))
      .toEqual(['rgb(107, 106, 101)', 'rgb(173, 169, 163)', 'rgb(173, 169, 163)']);
    expect(rulesFor('[data-blok-database-date-help]:hover')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
  });

  // research/26 §2: 322x32, centred, 8px under Map CSV headers, 14px, rgb(142, 139, 134), gap 6px.
  it('"Learn about imports" is a centred gray 32px link under the primary button', () => {
    const link = rulesFor('[data-blok-database-csv-help]');

    expect(link).toContain('justify-content: center');
    expect(link).toContain('height: 32px');
    expect(link).toContain('margin-top: var(--blok-space-2)');
    expect(link).toContain('gap: var(--blok-space-1-5)');
    expect(link).toContain('color: var(--blok-text-faint)');
    expect(link).toContain('text-decoration: none');
    expect(rulesFor('[data-blok-database-csv-help] svg')).toContain('color: var(--blok-gray-icon-accent)');
  });

  // research/35 §8 dark: text and glyph rgb(142, 139, 134), 4.80:1 on the 32,32,32 dialog but 4.10:1 on
  // the hovered row. The text steps to rgb(150, 147, 142) (4.55:1 hovered); the glyph needs only 3:1.
  it('"Learn about imports" keeps Notion\'s gray glyph in both themes and an AA label in dark', () => {
    expect(resolveThemed(notionValues('--blok-text-faint')))
      .toEqual(['rgb(112, 111, 108)', 'rgb(155, 154, 151)', 'rgb(155, 154, 151)']);
    expect(resolveThemed(notionValues('--blok-gray-icon-accent'))).toEqual(Array(3).fill('rgb(142, 139, 134)'));
  });
});
