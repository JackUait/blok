/**
 * Notion's light values and dark leftovers (research/26 §1, §4). jsdom has no CSS,
 * so these read the source; the computed look is in
 * test/playwright/tests/database/database-light-values.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { normalizeColor, resolveThemed } from './helpers/notion-color';

const database = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const ruleBody = (selector: string): string =>
  [ ...database.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g) ]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .map((rule) => rule[2])
    .join(';');

/** A token's value in the light block, then the two dark blocks. */
const tokenValues = (name: string): string[] =>
  [ ...database.matchAll(new RegExp(`${name}: ([^;]+);`, 'g')) ].map((m) => m[1].trim());

/** A color with its alpha as the byte CSS stores: Notion's 8-digit hex can't hold 0.1, so 0.1 and #…1a compare equal. */
const byteColor = (color: string): string => {
  const [r, g, b, a = '1'] = normalizeColor(color).match(/[\d.]+/g) ?? [];

  return `${r}, ${g}, ${b}, ${Math.round(Number(a) * 255)}`;
};

describe('view settings titles (research/26 §1a)', () => {
  it('the root title is a 12px/16px 500 label in the panel secondary ink', () => {
    const body = ruleBody('[data-blok-database-panel-header="label"]');

    expect(body).toContain('font-size: 12px');
    expect(body).toContain('line-height: 16px');
    expect(body).toContain('font-weight: 500');
    // Light 125,122,117 is 4.27:1 on white; the token keeps Blok's AA secondary there, 173,169,163 in dark.
    expect(body).toContain('color: var(--blok-database-panel-muted-text)');
  });

  it('sub-page and creation panel titles stay 14px/21px 600', () => {
    const body = ruleBody('[data-blok-database-panel-header]');

    expect(body).toContain('font-weight: 600');
    expect(body).toContain('line-height: 21px');
    expect(ruleBody('[data-blok-database-panel]')).toContain('font-size: 14px');
  });
});

describe('date picker (research/26 §1c, §1d, §1f)', () => {
  it('today is a white digit on a 24px red circle behind it', () => {
    const day = ruleBody('[data-blok-database-date-day][data-today]');
    const circle = ruleBody('[data-blok-database-date-day][data-today]::after');

    expect(day).toContain('color: var(--blok-database-calendar-today-text)');
    expect(day).toContain('isolation: isolate');
    expect(day).not.toContain('font-weight: 600');
    expect(circle).toContain('width: 24px');
    expect(circle).toContain('height: 24px');
    expect(circle).toContain('border-radius: var(--blok-radius-pill)');
    expect(circle).toContain('background-color: var(--blok-database-today)');
    expect(circle).toContain('z-index: -1');
  });

  it('a selected today keeps its white digit on the circle', () => {
    expect(ruleBody('[data-blok-database-date-day][data-today][aria-selected="true"]'))
      .toContain('color: var(--blok-database-calendar-today-text)');
  });

  // Notion's 3px radius has no role; the small-control role stands in (like the checkbox).
  it('"Today" / "Now" is a 20px box, padding 0 8px, small-control radius, no rest fill', () => {
    const body = ruleBody('[data-blok-database-date-today]');

    expect(body).toContain('height: 20px');
    expect(body).toContain('min-height: 20px');
    expect(body).toContain('padding: 0 var(--blok-space-2)');
    expect(body).toContain('border-radius: var(--blok-radius-control-sm)');
    expect(body).toContain('line-height: 14.4px');
    expect(body).toContain('background: transparent');
  });

  // The widths come from the menu width table in date-editor.ts; date-editor.test.ts
  // "opens the picker and its menus at their menu width table widths" checks them.
  it('Date format, Time format and Remind leave their widths to the menu width table', () => {
    for (const selector of [
      '[data-blok-database-date-setting-menu="dateFormat"][data-blok-top-layer][popover]',
      '[data-blok-database-date-setting-menu="timeFormat"][data-blok-top-layer][popover]',
      '[data-blok-database-date-remind-menu][data-blok-top-layer][popover]',
    ]) {
      expect(ruleBody(selector)).not.toMatch(/(?:^|[;\s])(?:min-)?width:/);
    }
  });
});

describe('peek (research/26 §1e, §5f)', () => {
  it('the center peek title is 40px/48px 700', () => {
    const body = ruleBody('[data-blok-database-drawer][data-peek-mode="center"] [data-blok-database-drawer-title]');

    expect(body).toContain('font-size: 40px');
    expect(body).toContain('line-height: 48px');
    expect(ruleBody('[data-blok-database-drawer-title]')).toContain('font-weight: 700');
  });

  it('label cells and "Add a property" hover with the measured light fill; values have none', () => {
    // Dark is the database hover fill, rgba(255, 255, 255, 0.055).
    expect(resolveThemed(tokenValues('--blok-database-peek-hover-bg')))
      .toEqual(['rgba(33, 27, 23, 0.051)', 'rgba(255, 255, 255, 0.055)', 'rgba(255, 255, 255, 0.055)']);
    expect(ruleBody('[data-blok-database-drawer-prop-row]:not([data-blok-database-drawer-pin]) > [data-blok-database-drawer-prop-head]:has(> [data-blok-database-drawer-prop-label][role="button"]:hover)'))
      .toContain('background-color: var(--blok-database-peek-hover-bg)');
    expect(ruleBody('[data-blok-database-drawer-add-prop]:hover')).toContain('background-color: var(--blok-database-peek-hover-bg)');
    expect(tokenValues('--blok-database-peek-value-hover-bg')).toEqual(['transparent', 'transparent', 'transparent']);
  });
});

describe('dark leftovers (research/26 §4c, §4e, §4f)', () => {
  it('a reminder is the AA step of the measured blue rgb(39, 131, 222) in each theme', () => {
    expect(tokenValues('--blok-database-reminder-text')).toEqual(['rgb(35, 119, 211)', 'rgb(41, 137, 232)', 'rgb(41, 137, 232)']);
  });

  it('gallery property text is primary ink', () => {
    expect(ruleBody('[data-blok-database-gallery-properties]')).toContain('color: var(--blok-database-gallery-title-text)');
    expect(resolveThemed(tokenValues('--blok-database-gallery-title-text'))).toEqual(['rgb(44, 44, 43)', 'rgb(240, 239, 237)', 'rgb(240, 239, 237)']);
  });

  it('dark brown columns take the measured tint, ring, count, card and card hover', () => {
    const dark = (name: string): string[] => tokenValues(name).slice(-2);

    expect(resolveThemed(tokenValues('--blok-database-column-brown-bg')).slice(-2).map(byteColor))
      .toEqual(Array(2).fill(byteColor('rgba(253, 158, 101, 0.05)')));
    expect(resolveThemed(tokenValues('--blok-database-column-brown-ring'))).toEqual(['rgba(139, 46, 0, 0.086)', 'rgba(255, 174, 122, 0.133)', 'rgba(255, 174, 122, 0.133)']);
    expect(dark('--blok-database-column-brown-accent')).toEqual(Array(2).fill('rgb(187, 142, 106)'));
    expect(tokenValues('--blok-database-column-brown-card-bg')).toEqual(Array(2).fill('rgb(56, 45, 38)'));
    expect(tokenValues('--blok-database-column-brown-card-hover-bg').slice(-2)).toEqual(Array(2).fill('rgb(64, 51, 43)'));
  });

  // Light: notion-motion.md "Board", oklab(0.5608 -0.0563 -0.1409 / 0.047) in sRGB.
  it('blue cards hover to the measured blue wash in light and 37,54,73 in dark', () => {
    expect(tokenValues('--blok-database-column-blue-card-hover-bg')).toEqual(['rgba(0, 120, 200, 0.047)', 'rgb(37, 54, 73)', 'rgb(37, 54, 73)']);
  });

  // notion-motion.md "Round 6": light hover = column tint 2.5 lightness darker; dark rests tinted and hovers 2.5 lighter.
  // Each hue needs its own dark value in both dark blocks, or the translucent light hover leaks into dark.
  it.each([
    [ 'brown', 'rgba(103, 53, 3, 0.035)', null, 'rgb(64, 51, 43)' ],
    [ 'orange', 'rgba(173, 67, 3, 0.043)', 'rgb(61, 42, 29)', 'rgb(70, 48, 33)' ],
    [ 'green', 'rgba(3, 75, 27, 0.035)', null, 'rgb(41, 60, 49)' ],
    [ 'purple', 'rgba(90, 3, 148, 0.031)', 'rgb(54, 41, 63)', 'rgb(61, 46, 71)' ],
    [ 'pink', 'rgba(148, 3, 61, 0.031)', 'rgb(63, 38, 49)', 'rgb(71, 43, 55)' ],
  ])('%s cards hover to the derived light wash and take the dark card tint and hover', (hue, light, darkRest, darkHover) => {
    expect(tokenValues(`--blok-database-column-${hue}-card-hover-bg`)).toEqual([ light, darkHover, darkHover ]);
    if (darkRest !== null) {
      expect(tokenValues(`--blok-database-column-${hue}-card-bg`)).toEqual([ darkRest, darkRest ]);
    }
  });

  it('a card hovers through its column channel, falling back to the plain hover', () => {
    expect(ruleBody('[data-blok-database-card]:hover'))
      .toContain('background-color: var(--_blok-group-card-hover, var(--blok-database-card-bg-hover))');
  });

  // Matches since 4212d984: same colour drawn 1px at the bottom; Notion's repeat-x and "to right" draw the same pixels.
  it('a link underline is a 1px gradient line in the measured light and dark colours', () => {
    const body = ruleBody('[data-blok-database-cell] [data-blok-database-cell-link]');

    expect(body).toContain('text-decoration: none');
    expect(body).toContain('background-size: 100% 1px');
    expect(body).toContain('background-position: 0 100%');
    expect(resolveThemed(tokenValues('--blok-database-cell-link-underline')).map(byteColor))
      .toEqual(['rgba(28, 19, 1, 0.11)', 'rgba(255, 255, 235, 0.1)', 'rgba(255, 255, 235, 0.1)'].map(byteColor));
  });
});
