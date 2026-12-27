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

const boardView = readFileSync(resolve(__dirname, '../../../src/tools/database/database-board-view.ts'), 'utf8');

/** A value in light, system dark and forced dark. */
const themed = (value: string): string[] => resolveThemed([value, value, value]);

/** The value a rule gives `property`. */
const paint = (selector: string, property: string): string =>
  ruleBody(selector).match(new RegExp(`(?:^|[;\\s])${property}: ([^;]+)`))?.[1].trim() ?? '';

const channels = (color: string): number[] => (normalizeColor(color).match(/[\d.]+/g) ?? []).map(Number);

/** A see-through color painted over a solid page. */
const over = (color: string, page: number[]): number[] => {
  const [r, g, b, a = 1] = channels(color);

  return [r, g, b].map((c, i) => Math.round(c * a + page[i] * (1 - a)));
};

/** `hsl(from <rgb> h s calc(l + step))`, as the browser computes it. */
const shiftLightness = ([r, g, b]: number[], step: number): number[] => {
  const [rn, gn, bn] = [r, g, b].map((c) => c / 255);
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const hue = ((): number => {
    if (d === 0) return 0;
    if (max === rn) return ((gn - bn) / d + 6) % 6;
    if (max === gn) return (bn - rn) / d + 2;

    return (rn - gn) / d + 4;
  })();
  const nl = Math.min(1, Math.max(0, l + step / 100));
  const c = (1 - Math.abs(2 * nl - 1)) * sat;
  const x = c * (1 - Math.abs((hue % 2) - 1));
  const m = nl - c / 2;
  const [r1, g1, b1] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(hue) % 6];

  return [r1, g1, b1].map((v) => Math.round((v + m) * 255));
};

/** The step board-view.ts gives a coloured card's hover, in lightness points. */
const cardHoverStep = (): number => Number(boardView.match(/'--_blok-group-card-hover-dark', `hsl\(from \$\{hueToken\(c, 'fill-raised'\)\} h s calc\(l \+ var\(--blok-hover-dir\) \* var\(--blok-hover-mult\) \* ([\d.]+)\)/)?.[1]);

/** A coloured card's painted hover: [light, the column tint over white; dark, its card fill stepped up]. */
const cardHover = (hue: string): number[][] => {
  const [, , dark] = themed(`var(--blok-${hue}-fill-raised)`).map(channels);

  expect(boardView).toContain("el.style.setProperty('--_blok-group-card-hover-light', tint);");

  return [over(themed(`var(--blok-${hue}-fill-page-overlay)`)[0], WHITE), shiftLightness(dark, cardHoverStep())];
};

const WHITE = [255, 255, 255];

const TODAY_DIGIT = Array(3).fill('rgb(255, 255, 255)');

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
    expect(body).toContain('color: var(--blok-text-soft)');
  });

  it('sub-page and creation panel titles stay 14px/21px 600', () => {
    const body = ruleBody('[data-blok-database-panel-header]');

    expect(body).toContain('font-weight: 600');
    expect(body).toContain('line-height: 21px');
    expect(ruleBody('[data-blok-database-panel]')).toContain('font-size: 14px');
  });
});

describe('date picker (research/26 §1c, §1d, §1f)', () => {
  it('today is a white digit on a 24px red circle behind it, in every theme', () => {
    const day = ruleBody('[data-blok-database-date-day][data-today]');
    const circle = ruleBody('[data-blok-database-date-day][data-today]::after');

    expect(themed(paint('[data-blok-database-date-day][data-today]', 'color'))).toEqual(TODAY_DIGIT);
    expect(day).toContain('isolation: isolate');
    expect(day).not.toContain('font-weight: 600');
    expect(circle).toContain('width: 24px');
    expect(circle).toContain('height: 24px');
    expect(circle).toContain('border-radius: var(--blok-radius-pill)');
    expect(circle).toContain('background-color: var(--blok-red-fill-accent)');
    expect(circle).toContain('z-index: -1');
  });

  it('a selected today keeps its white digit on the circle', () => {
    expect(themed(paint('[data-blok-database-date-day][data-today][aria-selected="true"]', 'color'))).toEqual(TODAY_DIGIT);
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

    expect(body).toContain('font-size: max(var(--blok-row-title-size, 40px), var(--blok-touch-text))');
    expect(body).toContain('line-height: var(--blok-row-title-line-height, 48px)');
    expect(ruleBody('[data-blok-database-drawer-title]')).toContain('font-weight: 700');
  });

  it('label cells and "Add a property" hover with the measured light fill; values have none', () => {
    // Dark is the database hover fill, rgba(255, 255, 255, 0.055).
    expect(themed('var(--blok-fill-row-hover-overlay)'))
      .toEqual(['rgba(33, 27, 23, 0.051)', 'rgba(255, 255, 255, 0.055)', 'rgba(255, 255, 255, 0.055)']);
    expect(ruleBody('[data-blok-database-drawer-prop-row]:not([data-blok-database-drawer-pin], [data-dragging]) > [data-blok-database-drawer-prop-head]:has(> [data-blok-database-drawer-prop-label][role="button"]:hover)'))
      .toContain('background-color: var(--blok-fill-row-hover-overlay)');
    expect(ruleBody('[data-blok-database-drawer-add-prop]:hover')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
    const valueHover = paint('[data-blok-database-drawer-prop-value][role="button"]:hover', 'background-color');

    themed(valueHover).forEach((color) => expect(color, valueHover).toMatch(/, 0\)$/));
  });
});

describe('dark leftovers (research/26 §4c, §4e, §4f)', () => {
  it('a reminder is the AA step of the measured blue rgb(39, 131, 222) in each theme', () => {
    expect(themed(paint('[data-blok-database-cell="date"][data-reminder]', 'color'))).toEqual(['rgb(35, 119, 211)', 'rgb(41, 137, 232)', 'rgb(41, 137, 232)']);
  });

  it('gallery property text is primary ink', () => {
    expect(ruleBody('[data-blok-database-gallery-properties]')).toContain('color: var(--blok-text)');
    expect(themed('var(--blok-text)')).toEqual(['rgb(44, 44, 43)', 'rgb(240, 239, 237)', 'rgb(240, 239, 237)']);
  });

  it('dark brown columns take the measured tint, ring, count, card and card hover', () => {
    expect(boardView).toContain("const tint = hueToken(c, c === 'default' ? 'fill-soft-overlay' : 'fill-page-overlay');");
    expect(boardView).toContain("el.style.setProperty('--_blok-group-tint', tint);");
    expect(boardView).toContain("el.style.setProperty('--_blok-group-ring', hueToken(c, 'line-soft-overlay'));");
    expect(boardView).toContain("el.style.setProperty('--_blok-group-accent', columnAccent(c));");
    expect(boardView).toContain("el.style.setProperty('--_blok-group-card', hueToken(c, 'fill-raised'));");
    expect(themed('var(--blok-brown-fill-page-overlay)').slice(-2).map(byteColor))
      .toEqual(Array(2).fill(byteColor('rgba(253, 158, 101, 0.05)')));
    expect(themed('var(--blok-brown-line-soft-overlay)')).toEqual(['rgba(139, 46, 0, 0.086)', 'rgba(255, 174, 122, 0.133)', 'rgba(255, 174, 122, 0.133)']);
    // Measured count rgb(187, 142, 106); Text keeps 4.5:1, so the count takes the brown tag ink (see columnAccent).
    expect(themed('var(--blok-brown-text)').slice(-2)).toEqual(Array(2).fill('rgb(245, 237, 233)'));
    expect(themed('var(--blok-brown-fill-raised)').slice(-2)).toEqual(Array(2).fill('rgb(56, 45, 38)'));
    expect(cardHover('brown')[1]).toEqual([64, 51, 43]);
  });

  // Light: notion-motion.md "Board", oklab(0.5608 -0.0563 -0.1409 / 0.047) in sRGB.
  it('blue cards hover to the measured blue wash in light and 37,54,73 in dark', () => {
    const [lightHover, darkHover] = cardHover('blue');

    // Notion's 8-digit hex tint lands within 1 of the measured rgba.
    lightHover.forEach((channel, i) => expect(Math.abs(channel - over('rgba(0, 120, 200, 0.047)', WHITE)[i])).toBeLessThanOrEqual(1));
    expect(darkHover).toEqual([37, 54, 73]);
  });

  // notion-motion.md "Round 6": light hover = column tint 2.5 lightness darker; dark rests tinted and hovers 2.5 lighter.
  it.each([
    [ 'brown', 'rgba(103, 53, 3, 0.035)', null, [64, 51, 43] ],
    [ 'orange', 'rgba(173, 67, 3, 0.043)', 'rgb(61, 42, 29)', [70, 48, 33] ],
    [ 'green', 'rgba(3, 75, 27, 0.035)', null, [41, 60, 49] ],
    [ 'purple', 'rgba(90, 3, 148, 0.031)', 'rgb(54, 41, 63)', [61, 46, 71] ],
    [ 'pink', 'rgba(148, 3, 61, 0.031)', 'rgb(63, 38, 49)', [71, 43, 55] ],
  ])('%s cards hover to the derived light wash and take the dark card tint and hover', (hue, light, darkRest, darkHover) => {
    const [lightHover, darkHovered] = cardHover(hue);

    // Notion's 8-digit hex tint lands within 1 of the measured rgba.
    lightHover.forEach((channel, i) => expect(Math.abs(channel - over(light, WHITE)[i])).toBeLessThanOrEqual(1));
    expect(darkHovered).toEqual(darkHover);
    if (darkRest !== null) {
      expect(themed(`var(--blok-${hue}-fill-raised)`).slice(-2)).toEqual([ darkRest, darkRest ]);
    }
  });

  it('a card hovers through its column channel, falling back to the plain hover', () => {
    expect(ruleBody('[data-blok-database-card]:hover'))
      .toContain('background-color: var(--_blok-group-card-hover, hsl(from var(--blok-fill-raised) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 2.5) / alpha))');
  });

  // Matches since 4212d984: same colour drawn 1px at the bottom; Notion's repeat-x and "to right" draw the same pixels.
  it('a link underline is a 1px gradient line in the measured light and dark colours', () => {
    const body = ruleBody('[data-blok-database-cell] [data-blok-database-cell-link]');

    expect(body).toContain('text-decoration: none');
    expect(body).toContain('background-size: 100% 1px');
    expect(body).toContain('background-position: 0 100%');
    expect(body).toContain('background-image: linear-gradient(var(--blok-line-overlay), var(--blok-line-overlay))');
    expect(themed('var(--blok-line-overlay)').map(byteColor))
      .toEqual(['rgba(28, 19, 1, 0.11)', 'rgba(255, 255, 235, 0.1)', 'rgba(255, 255, 235, 0.1)'].map(byteColor));
  });
});
