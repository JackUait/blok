/**
 * The board matches the measured Notion values (research/08 "Board").
 * jsdom has no CSS, so these read the authored source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { columnAccent, hueToken } from '../../../src/shared/hue-token';

import { normalizeColor, resolveColor, resolveThemed } from './helpers/notion-color';

const read = (file: string): string => readFileSync(resolve(__dirname, '../../../src/styles', file), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const database = read('database.css');
const notion = read('notion-colors.css');
const boardView = readFileSync(resolve(__dirname, '../../../src/tools/database/database-board-view.ts'), 'utf8');

/** Every declaration block whose selector list contains `selector`, joined. */
const ruleBody = (css: string, selector: string): string =>
  [ ...css.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g) ]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .map((rule) => rule[2])
    .join(';');

describe('board column header actions', () => {
  it('draws the "+" and "⋯" header buttons 24px square', () => {
    const body = ruleBody(database, '[data-blok-database-column-actions] button');

    expect(body).toContain('width: 24px');
    expect(body).toContain('height: 24px');
    // findings-board B07: radius 6.
    expect(body).toContain('border-radius: var(--blok-radius-control)');
  });

  // notion-motion.md Round 35 (r35-groupmenu.raw): ⋯ at x 1047 and + at 1071 touch, so the ⋯ menu opens at 1047.
  it('sets the "⋯" and "+" side by side with no gap', () => {
    expect(ruleBody(database, '[data-blok-database-column-actions]')).toContain('gap: 0');
  });

  // research/36 §1.1: a hover anywhere in the column shows them. Sub-grouped heads sit outside the column, so they keep header hover.
  it('shows them while the column or its header is hovered, or holds focus or an open menu', () => {
    expect(ruleBody(database, '[data-blok-database-column-actions]')).toContain('opacity: 0');
    expect(ruleBody(database, '[data-blok-database-column]:hover [data-blok-database-column-actions]')).toContain('opacity: 1');
    expect(ruleBody(database, '[data-blok-database-column-header]:hover [data-blok-database-column-actions]')).toContain('opacity: 1');
    expect(ruleBody(database, '[data-blok-database-column-actions]:has(:focus-visible)')).toContain('opacity: 1');
    expect(ruleBody(database, '[data-blok-database-column-header][data-popover-open] [data-blok-database-column-actions]')).toContain('opacity: 1');
  });

  // motion-carddrag.json: Notion fades visibility with opacity, so a hidden button takes no clicks.
  // Blok keeps opacity so Tab still reaches them, and drops only the pointer while hidden.
  it('takes no pointer while hidden and takes it back whenever shown', () => {
    expect(ruleBody(database, '[data-blok-database-column-actions]')).toContain('pointer-events: none');
    for (const shown of [
      '[data-blok-database-column]:hover [data-blok-database-column-actions]',
      '[data-blok-database-column-header]:hover [data-blok-database-column-actions]',
      '[data-blok-database-column-header][data-popover-open] [data-blok-database-column-actions]',
      '[data-blok-database-column-actions]:has(:focus-visible)',
    ]) {
      expect(ruleBody(database, shown)).toContain('pointer-events: auto');
    }
  });

  // notion-motion.md Round 42 §1: the glyph takes the group colour while Color columns is on (set per column), and
  // rgb(161,158,153) in every group while it is off. The hover is the neutral tint in every column.
  it('draws them in the group colour, or gray with Color columns off, with the neutral hover', () => {
    expect(ruleBody(database, '[data-blok-database-column-actions] button')).toContain('color: var(--_blok-group-glyph, var(--blok-icon-faint))');
    // notion-motion.md Round 44 §7: Gray falls to its status dot, rgb(142,139,134); Default stays rgb(95,94,89).
    expect(themed(hueToken('gray', 'icon-accent'))[0]).toBe('rgb(142, 139, 134)');
    expect(boardView).toContain("c === undefined || c === 'default' ? 'var(--blok-text-accent)' : hueToken(c, 'icon-accent')");
    expect(themed('var(--blok-text-accent)')[0]).toBe('rgb(95, 94, 89)');
    expect(ruleBody(database, '[data-blok-database-column-actions] button:hover')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
  });

  // notion-motion.md Round 42 §1: a Status board follows the same rule as a Select board.
  it('has no Status-board override', () => {
    expect(database).not.toContain('[data-blok-database-column-actions][data-status]');
  });

  // research/36 §1.1, §11: the column fill never changes on hover.
  it('never repaints the column itself on hover', () => {
    const hovers = [ ...database.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g) ]
      .filter((rule) => rule[1].split(/,(?![^(]*\))/).some((part) => /\[data-blok-database-column\](\[[^\]]*\])*:hover\s*$/.test(part.trim())));

    expect(hovers.map((rule) => rule[2]).join(';')).not.toMatch(/background/);
  });

  it('pushes them to the inline end of the header', () => {
    expect(ruleBody(database, '[data-blok-database-column-actions]')).toContain('margin-inline-start: auto');
  });
});

// Board tokens live at the top of database.css, so view.css (built from colors.css) never carries them.
const tokenValues = (name: string): string[] =>
  [ ...database.matchAll(new RegExp(`${name}: ([^;]+);`, 'g')) ].map((m) => m[1].trim());

/** A Notion token's light, system dark and forced dark declarations, as written in notion-colors.css. */
const notionValues = (name: string): string[] =>
  [ ...notion.matchAll(new RegExp(`${name}: ([^;]+);`, 'g')) ].slice(0, 3).map((m) => m[1].trim());

/** A `var(...)` in light, system dark and forced dark, resolved through notion-colors.css. */
const themed = (reference: string): string[] => resolveThemed([reference, reference, reference]);

const channelsOf = (color: string): number[] => (color.match(/[\d.]+/g) ?? []).map(Number);

const luminance = (rgb: number[]): number => {
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** Paints `top` (see-through allowed) over an opaque `base`. */
const over = (top: number[], base: number[]): number[] => [0, 1, 2].map((i) => top[i] * (top[3] ?? 1) + base[i] * (1 - (top[3] ?? 1)));

/** Light contrast of a column's accent over its tint, on the white page. */
const accentContrast = (color: string): number => {
  const page = channelsOf(resolveColor('var(--blok-fill-page)', 'light'));
  const tint = over(channelsOf(resolveColor(hueToken(color, 'fill-page-overlay'), 'light')), page);
  const ink = channelsOf(resolveColor(columnAccent(color), 'light'));
  const [hi, lo] = [luminance(ink), luminance(tint)].sort((x, y) => y - x);

  return (hi + 0.05) / (lo + 0.05);
};

/** A color with its alpha as the byte CSS stores: Notion's 8-digit hex can't hold 0.1, so 0.1 and #…1a compare equal. */
const byteColor = (color: string): string => {
  const [r, g, b, a = '1'] = normalizeColor(color).match(/[\d.]+/g) ?? [];

  return `${r}, ${g}, ${b}, ${Math.round(Number(a) * 255)}`;
};

describe('board column, card and header look (research/08)', () => {
  it('tints the column body, rounds it with the block radius and pads it 0 8px 8px', () => {
    const body = ruleBody(database, '[data-blok-database-column]');

    expect(body).toContain('background-color: var(--_blok-group-tint, var(--blok-fill-soft-overlay))');
    expect(body).toContain('border-radius: var(--blok-radius-block)');
    expect(body).toContain('padding: 0 var(--blok-space-2) var(--blok-space-2)');
  });

  // notion-motion.md Round 30 §2: each band cell is its own box, radius 10 on all four corners, apart from the heads.
  it('keeps all four corners on a sub-grouped column body', () => {
    expect(database).not.toMatch(/\[data-blok-database-column\]\[data-sub-group\][^{]*\{[^}]*border-start-(start|end)-radius/);
  });

  it('uses the measured tints, rings and accents, light and dark', () => {
    expect(themed('var(--blok-fill-soft-overlay)').map(byteColor)).toEqual(['rgba(66, 35, 3, 0.03)', 'rgba(252, 252, 252, 0.03)', 'rgba(252, 252, 252, 0.03)'].map(byteColor));
    expect(themed('var(--blok-fill-raised)').slice(1)).toEqual(['rgb(32, 32, 32)', 'rgb(32, 32, 32)']);
    expect(themed(hueToken('yellow', 'fill-page-overlay'))).toEqual(['rgba(207, 175, 0, 0.063)', 'rgba(255, 232, 48, 0.043)', 'rgba(255, 232, 48, 0.043)']);
    expect(themed(hueToken('brown', 'fill-page-overlay'))[0]).toBe('rgba(115, 59, 3, 0.035)');
    expect(themed(hueToken('pink', 'fill-page-overlay')).slice(-2)).toEqual(['rgba(255, 78, 149, 0.055)', 'rgba(255, 78, 149, 0.055)']);
    expect(themed(hueToken('yellow', 'line-soft-overlay')).map(byteColor))
      .toEqual(['rgba(211, 168, 0, 0.137)', 'rgba(255, 225, 117, 0.13)', 'rgba(255, 225, 117, 0.13)'].map(byteColor));
    expect(themed('var(--blok-text-accent)')).toEqual(['rgb(95, 94, 89)', 'rgb(188, 186, 182)', 'rgb(188, 186, 182)']);
    // Divergence: Notion's light yellow (2.2:1) and brown (2.9:1) accents fail AA on their tint; the accent must pass.
    expect(accentContrast('yellow')).toBeGreaterThanOrEqual(4.5);
    expect(accentContrast('brown')).toBeGreaterThanOrEqual(4.5);
  });

  it('uses the measured gray option pill, which keeps the board header pill readable (research/08)', () => {
    expect(themed(hueToken('gray', 'fill-strong-overlay'))).toEqual(['rgba(28, 19, 1, 0.11)', 'rgba(255, 252, 235, 0.306)', 'rgba(255, 252, 235, 0.306)']);
    expect(themed(hueToken('gray', 'text'))).toEqual(['rgb(73, 72, 70)', 'rgb(240, 239, 237)', 'rgb(240, 239, 237)']);
  });

  // findings-board B12: Notion's header strip is 40px, the pill centred at +20.
  it('makes the column header a 40px strip', () => {
    expect(ruleBody(database, '[data-blok-database-column-header]')).toContain('min-height: 40px');
  });

  it('draws a card with the block radius, a 3-layer shadow whose 1px ring takes the column hue, and 8px below it', () => {
    const body = ruleBody(database, '[data-blok-database-card]');

    expect(body).toContain('border-radius: var(--blok-radius-block)');
    expect(body).toContain('box-shadow: var(--blok-shadow-base-sm), var(--_blok-group-ring, var(--blok-line-soft-overlay)) 0 0 0 1px');
    expect(body).toContain('margin-bottom: var(--blok-space-2)');
    // rgba(25, 25, 25, 0.027) 0 4px 12px, rgba(25, 25, 25, 0.02) 0 1px 2px
    expect(notionValues('--blok-shadow-base-sm')[0]).toBe('0px 4px 12px 0px #19191907, 0px 1px 2px 0px #19191905');
    expect(byteColor(themed('var(--blok-line-soft-overlay)')[0])).toBe(byteColor('rgba(42, 28, 0, 0.07)'));
  });

  it('sets the card title at 15px/22.5px, weight 500', () => {
    const body = ruleBody(database, '[data-blok-database-card-title]');

    expect(body).toContain('font-size: 15px');
    expect(body).toContain('line-height: 22.5px');
    expect(body).toContain('font-weight: 500');
  });

  // research/36 §1.1, §11: hovered, "+ New page" takes the hovered card's fill. Measured for default, gray and red.
  it('fills a hovered "+ New page" like a hovered card', () => {
    expect(ruleBody(database, '[data-blok-database-add-card]:hover')).toContain('background-color: var(--_blok-group-add-hover, hsl(from var(--blok-fill-raised) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 2.5) / alpha))');
    expect(ruleBody(database, '[data-blok-database-card]:hover')).toContain('background-color: var(--_blok-group-card-hover, hsl(from var(--blok-fill-raised) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 2.5) / alpha))');
  });

  // Dark was not read in Notion.
  it('tints a hovered "+ New page" in a green column with green', () => {
    // Notion measured rgba(3, 75, 27, 0.035) light (Round 95 §3); no token holds it — see the token audit lab.
    expect(themed(hueToken('green', 'fill-hover-overlay'))).toEqual(['rgba(0, 96, 32, 0.063)', 'rgba(114, 255, 166, 0.078)', 'rgba(114, 255, 166, 0.078)']);
  });

  // notion-motion.md Round 51 C (r51-n-card-menu-open.raw): pressing the card ⋯ fills it rgb(239,239,238), 20ms ease-in.
  // Dark was not read, so it keeps the hover fill there.
  it('fills a pressed card ⋯ with the hover fill pressed', () => {
    const press = ruleBody(database, '[data-blok-database-card] [data-blok-database-card-menu]:active');

    // A press is the hover function on the hover fill (COLOR-TOKENS.md), not Notion's measured rgb(239, 239, 238).
    expect(press).toContain('background: rgb(from var(--blok-fill-row-hover-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult) * 2)))');
  });

  // findings-board B19: the text is 15px/18px. notion-motion.md, Round 8c: the plus ink is 10.5 wide, and the slot must not squash it.
  it('sets "+ New page" in 15px/18px after a plus as wide as Notion\'s', () => {
    const body = ruleBody(database, '[data-blok-database-add-card]');
    const icon = ruleBody(database, '[data-blok-database-add-card-icon] svg');

    expect(body).toContain('font-size: 15px');
    expect(body).toContain('line-height: 18px');
    expect(icon).toContain('width: 16px');
    expect(icon).toContain('flex-shrink: 0');
  });

  // notion-motion.md Round 16 §3: "+ New group" is a 108x30 button with no ring; hover 0.051 and press 0.102 over 20ms ease-in.
  it('makes "+ New group" a plain 30px button that fills in 20ms', () => {
    const body = ruleBody(database, '[data-blok-database-add-column]');

    expect(body).toContain('height: 30px');
    expect(body).toContain('border: none');
    expect(body).not.toContain('border: 1px');
    expect(body).toContain('transition: background-color 20ms ease-in');
    expect(ruleBody(database, '[data-blok-database-add-column]:hover')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
    expect(ruleBody(database, '[data-blok-database-add-column]:active')).toContain('background-color: rgb(from var(--blok-fill-row-hover-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult) * 2)))');
  });

  // notion-motion.md Round 23 §5: padding 0 8 0 6, a 16px plus, 8px after it.
  it('lays "+ New group" out as a 16px plus 8px before its words, 6px from the start', () => {
    const body = ruleBody(database, '[data-blok-database-add-column]');
    const icon = ruleBody(database, '[data-blok-database-add-column-icon] svg');

    expect(body).toContain('padding: 0 var(--blok-space-2) 0 var(--blok-space-1-5)');
    expect(icon).toContain('width: 16px');
    expect(icon).toContain('height: 16px');
    expect(ruleBody(database, '[data-blok-database-add-column-icon]')).toContain('margin-inline-end: var(--blok-space-2)');
  });

  it('makes "+ New page" a 40px ring button with group-colored text', () => {
    const body = ruleBody(database, '[data-blok-database-add-card]');

    expect(body).toContain('height: 40px');
    expect(body).toContain('padding: 0 var(--blok-space-2-5)');
    expect(body).toContain('border-radius: var(--blok-radius-block)');
    expect(body).toContain('box-shadow: var(--_blok-group-ring, var(--blok-line-soft-overlay)) 0 0 0 1px');
    expect(body).toContain('color: var(--_blok-group-accent, var(--blok-text-accent))');
  });

  it('draws the header pill 20px tall, 0 6px, 4px radius, 14px/500', () => {
    const body = ruleBody(database, '[data-blok-database-column-pill]');

    expect(body).toContain('height: 20px');
    expect(body).toContain('padding: 0 var(--blok-space-1-5)');
    expect(body).toContain('border-radius: var(--blok-radius-control-sm)');
    expect(body).toContain('font-size: 14px');
    expect(body).toContain('font-weight: 500');
  });

  // findings-board B01: a Status board's header is the cell's status pill.
  it('draws a status header pill as the status pill: 0 9px 0 7px, round, 400, with its 8px dot', () => {
    const body = ruleBody(database, '[data-blok-database-column-pill][data-status]');
    const dot = ruleBody(database, '[data-blok-database-column-pill][data-status] [data-blok-database-column-dot]');

    expect(body).toContain('padding-inline: var(--blok-database-status-pill-pad-start) var(--blok-database-status-pill-pad-end)');
    expect(body).toContain('border-radius: var(--blok-radius-pill)');
    expect(body).toContain('font-weight: 400');
    expect(body).toContain('line-height: 20px');
    expect(body).toContain('gap: var(--blok-space-1-25)');
    expect(dot).toContain('display: block');
  });

  it('colors the 14px count by group', () => {
    const body = ruleBody(database, '[data-blok-database-column-count]');

    expect(body).toContain('font-size: 14px');
    expect(body).toContain('color: var(--_blok-group-accent, var(--blok-text-accent))');
    // notion-motion.md Round 65 §5: Notion's chip is at least 20 wide ("1" is 20).
    expect(body).toContain('min-inline-size: 20px');
  });

  it('draws the count button as bare text with a gray hover (research/16 §1)', () => {
    const body = ruleBody(database, 'button[data-blok-database-column-count]');

    expect(body).toContain('border: none');
    expect(body).toContain('background: none');
    expect(body).toContain('font-family: inherit');
    expect(body).toContain('cursor: pointer');
    expect(ruleBody(database, 'button[data-blok-database-column-count]:hover')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
  });

  // notion-motion.md Round 31 §3: 24 tall, padding 0 8, radius 6, 14px 500, muted ink (AA), hover 0.051.
  it('draws a sub-group band count as a 24px button with a gray hover', () => {
    const body = ruleBody(database, '[data-blok-database-board-lane-count]');

    expect(body).toContain('height: 24px');
    expect(body).toContain('padding: 0 var(--blok-space-2)');
    expect(body).toContain('border-radius: var(--blok-radius-control)');
    expect(body).toContain('font-size: 14px');
    expect(body).toContain('font-weight: 500');
    expect(body).toContain('color: var(--blok-text-soft)');
    expect(ruleBody(database, 'button[data-blok-database-board-lane-count]')).toContain('cursor: pointer');
    expect(ruleBody(database, 'button[data-blok-database-board-lane-count]:hover')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
  });

  it('shows the no-value label as plain 14px/500 text, no pill', () => {
    const body = ruleBody(database, '[data-blok-database-no-value-group] [data-blok-database-column-pill]');

    expect(body).toContain('background-color: transparent');
    expect(body).toContain('padding: 0');
    expect(body).toContain('margin-inline-start: var(--blok-space-1)');
  });
});

describe('board column "Load more"', () => {
  it('shares the gallery "Load more" look', () => {
    expect(ruleBody(database, '[data-blok-database-column-load-more]')).toBe(ruleBody(database, '[data-blok-database-gallery-load-more]'));
  });
});

describe('board in dark (research/21 §1f)', () => {
  /** The token's value in the media-query dark block, then the theme-attribute copy. */
  const dark = (name: string): string[] => tokenValues(name).slice(-2);
  /** The same, for a token declared in all three blocks, resolved through notion-colors.css. */
  const darkResolved = (name: string): string[] => resolveThemed(tokenValues(name)).slice(-2);

  it('tints blue and green columns, their card rings, counts and cards as measured', () => {
    expect(themed(hueToken('blue', 'fill-page-overlay')).slice(-2)).toEqual(Array(2).fill('rgba(41, 139, 253, 0.063)'));
    expect(themed(hueToken('green', 'fill-page-overlay')).slice(-2)).toEqual(Array(2).fill('rgba(83, 255, 140, 0.035)'));
    expect(themed(hueToken('blue', 'line-soft-overlay')).slice(-2)).toEqual(Array(2).fill('rgba(71, 157, 255, 0.173)'));
    expect(themed(hueToken('green', 'line-soft-overlay')).slice(-2)).toEqual(Array(2).fill('rgba(119, 255, 179, 0.118)'));
    // Measured counts rgb(62, 154, 245) and rgb(77, 168, 120). Text keeps 4.5:1: the hue's accent fails on its
    // tint in light, and no token passes in every theme but the tag ink, so the count takes that.
    expect(themed(columnAccent('blue')).slice(-2)).toEqual(Array(2).fill('rgb(229, 242, 252)'));
    expect(themed(columnAccent('green')).slice(-2)).toEqual(Array(2).fill('rgb(232, 241, 236)'));
    expect(themed(hueToken('blue', 'fill-raised')).slice(-2)).toEqual(Array(2).fill('rgb(33, 48, 65)'));
    expect(themed(hueToken('green', 'fill-raised')).slice(-2)).toEqual(Array(2).fill('rgb(36, 52, 43)'));
  });

  it('keeps colored cards white in light', () => {
    expect(themed(hueToken('blue', 'fill-raised'))[0]).toBe('rgb(255, 255, 255)');
    expect(themed(hueToken('green', 'fill-raised'))[0]).toBe('rgb(255, 255, 255)');
  });

  it('paints a card with its column card tint, else the plain card fill', () => {
    expect(ruleBody(database, '[data-blok-database-card]')).toContain('background-color: var(--_blok-group-card, var(--blok-fill-raised))');
  });

  it('keeps the gray column, plain card, lift, ring and gray count measured', () => {
    expect(themed('var(--blok-fill-soft-overlay)').slice(-2).map(byteColor)).toEqual(Array(2).fill(byteColor('rgba(252, 252, 252, 0.03)')));
    expect(themed('var(--blok-fill-raised)').slice(-2)).toEqual(Array(2).fill('rgb(32, 32, 32)'));
    // rgba(25, 25, 25, 0.08) 0 2px 4px
    expect(notionValues('--blok-shadow-base-sm').slice(-2)).toEqual(Array(2).fill('0px 2px 4px 0px #19191914'));
    expect(themed('var(--blok-line-soft-overlay)').slice(-2)).toEqual(Array(2).fill('rgba(255, 255, 243, 0.082)'));
    expect(themed('var(--blok-text-accent)').slice(-2)).toEqual(Array(2).fill('rgb(188, 186, 182)'));
  });

  // research/21's "Not started" was a Default column; research/35 §1.1 measured Gray: plain tint and ring, its own count.
  it('draws a gray column with the plain tint and ring but its own count', () => {
    expect(themed(hueToken('gray', 'fill-page-overlay'))).toEqual(themed('var(--blok-fill-soft-overlay)'));
    expect(themed(hueToken('gray', 'line-soft-overlay'))).toEqual(themed('var(--blok-line-soft-overlay)'));
    // Measured rgb(110, 107, 102) and rgb(156, 153, 148): no token holds them, and gray's own accent is 3.2:1 on
    // the tint. Text keeps 4.5:1, so the count takes the warm gray soft ink, the nearest that passes.
    expect(themed(columnAccent('gray'))).toEqual(['rgb(107, 106, 101)', 'rgb(173, 169, 163)', 'rgb(173, 169, 163)']);
  });

  it('hovers a card to rgb(38, 38, 38)', () => {
    // The plain card hover lifts the card's lightness 2.5 in dark (hover-dir 1, hover-mult 1).
    const [r, g, b] = channelsOf(themed('var(--blok-fill-raised)')[2]);

    expect(r === g && g === b).toBe(true);
    expect(Math.round((r / 255 * 100 + 2.5) / 100 * 255)).toBe(38);
  });

  it('gives the hover action pill its own measured shadow, the table OPEN shadow in light', () => {
    expect(ruleBody(database, '[data-blok-database-card-actions]')).toContain('box-shadow: var(--blok-shadow-outline-md)');
    // Dark: rgb(56, 56, 54) 0 0 0 1px, rgba(25, 25, 25, 0.08) 0 4px 12px -2px
    expect(notionValues('--blok-shadow-outline-md').slice(-2)).toEqual(Array(2).fill('0px 0px 0px 1px #383836, 0px 4px 12px -2px #19191914'));
  });
});

// notion-motion.md Round 24 §1 (r24-pinsec-1.raw): "+ New group" and "Pinned groups" share one strip. The header is
// 28 tall, 4 under New group, padded 0 8 with a gap 8, radius 6. Rows are 28 tall, 24 in, the first 10 under the header,
// pitch 32. A row holds a 20px pill (3px around it) and the count 11 after it; its Unpin (24px) sits right after the row.
// Notion's header ink rgb(161,158,153) fails AA, so it takes Blok's muted text; the count is primary ink.
describe('board pinned groups strip', () => {
  it('stacks the add-group button and the pinned list in one column', () => {
    const body = ruleBody(database, '[data-blok-database-group-strip]');

    expect(body).toContain('flex-direction: column');
    expect(body).toContain('flex-shrink: 0');
  });

  it('draws the header 28px tall, 4px under New group, padded 0 8px with an 8px gap', () => {
    const body = ruleBody(database, '[data-blok-database-pinned-groups-header]');

    expect(body).toContain('height: 28px');
    expect(body).toContain('margin-block-start: var(--blok-space-1)');
    expect(body).toContain('padding: 0 var(--blok-space-2)');
    expect(body).toContain('gap: var(--blok-space-2)');
    expect(body).toContain('border-radius: var(--blok-radius-control)');
    expect(body).toContain('color: var(--blok-text-faint)');
    expect(body).toContain('transition: background-color 0.1s ease-in-out');
  });

  it('indents rows 24px, the first 10px under the header, 32px apart', () => {
    const body = ruleBody(database, '[data-blok-database-pinned-group]');

    expect(body).toContain('margin-inline-start: var(--blok-space-6)');
    expect(body).toContain('margin-block-start: var(--blok-space-1)');
    expect(ruleBody(database, '[data-blok-database-pinned-groups-header] + [data-blok-database-pinned-group]')).toContain('margin-block-start: var(--blok-space-2-5)');
  });

  it('draws a row 28px tall with the count 11px after a 3px-framed pill', () => {
    const row = ruleBody(database, '[data-blok-database-pinned-group-open]');

    expect(row).toContain('height: 28px');
    expect(row).toContain('padding: 0 var(--blok-space-2)');
    expect(row).toContain('gap: var(--blok-space-2-75)');
    expect(row).toContain('transition: background-color 0.1s ease-in-out');
    expect(ruleBody(database, '[data-blok-database-pinned-group-pill]')).toContain('margin-inline: var(--blok-space-0-75)');
    expect(ruleBody(database, '[data-blok-database-pinned-group-pill]')).toContain('height: 20px');
    expect(ruleBody(database, '[data-blok-database-pinned-group-count]')).toContain('color: var(--blok-text)');
  });

  // notion-motion.md Round 25 §2: the header sits 4 under "+ New group", and at the column top when it is first.
  it('drops the header gap when the header is the strip\'s first item', () => {
    expect(ruleBody(database, '[data-blok-database-group-strip] > [data-blok-database-pinned-groups]:first-child > [data-blok-database-pinned-groups-header]')).toContain('margin-block-start: 0');
  });

  it('draws Unpin 24px square', () => {
    const body = ruleBody(database, '[data-blok-database-pinned-group-unpin]');

    expect(body).toContain('width: 24px');
    expect(body).toContain('height: 24px');
  });
});

// notion-motion.md Round 24 §1 (r24-grp.raw): in Settings › Group the pin (x 1440) touches the eye (x 1464).
describe('Settings › Group pin button', () => {
  it('sits right against the eye', () => {
    expect(ruleBody(database, '[data-blok-database-group-pin] + [data-blok-database-property-eye]')).toContain('margin-inline-start: calc(-1 * var(--blok-space-2))');
  });

  // notion-motion.md Round 25 §2 (r25-grp-pinbtn-rest.raw, -hover.raw): a 16×16 pin in rgb(142,139,134), fill over 0.1s
  // ease-in-out, and the glyph swaps to the filled pin on hover.
  it('draws a 16px pin in the header icon gray that fills on hover', () => {
    const pin = ruleBody(database, '[data-blok-database-group-pin]');

    expect(pin).toContain('color: var(--blok-icon-soft)');
    expect(pin).toContain('transition: background-color 0.1s ease-in-out');
    expect(ruleBody(database, '[data-blok-database-group-pin] svg')).toContain('width: 16px');
    expect(ruleBody(database, '[data-blok-database-group-pin] svg')).toContain('height: 16px');
    expect(ruleBody(database, '[data-blok-database-property-eye] svg')).toContain('width: 20px');
    expect(ruleBody(database, '[data-blok-database-group-pin-glyph="hover"]')).toContain('display: none');
    expect(ruleBody(database, '[data-blok-database-group-pin]:hover:not(:disabled) > [data-blok-database-group-pin-glyph="rest"]')).toContain('display: none');
    expect(ruleBody(database, '[data-blok-database-group-pin]:hover:not(:disabled) > [data-blok-database-group-pin-glyph="hover"]')).toContain('display: flex');
  });
});

// notion-motion.md Round 81 §2 "Group page" (r81-n-bd-grouppage.raw): a shown group's eye is 16px in rgb(56, 56, 54).
describe('group page eye (Round 81)', () => {
  it('draws the group eye 16px, while the property list keeps 20', () => {
    const svg = ruleBody(database, '[data-blok-database-group-visibility-row] > [data-blok-database-property-eye] svg');

    expect(svg).toContain('width: 16px');
    expect(svg).toContain('height: 16px');
    expect(ruleBody(database, '[data-blok-database-property-eye] svg')).toContain('width: 20px');
  });

  // notion-motion.md Round 82 (r82-n-a2-sel-pick1.raw, -grouppage.raw): Select group names and "No Select" are 14/500,
  // Status group names 14/400.
  it('draws group names 500, except a Status\'s', () => {
    expect(ruleBody(database, '[data-blok-database-group-visibility-row]:not([data-status]) > [data-blok-database-panel-label]'))
      .toContain('font-weight: 500');
  });

  // notion-motion.md Round 82 (r82-n-a2-hidden-eye.raw): a hidden group's eye is rgb(56, 56, 54) too.
  it('inks every group eye the strong glyph grey, hidden or shown', () => {
    expect(ruleBody(database, '[data-blok-database-group-visibility-row] > [data-blok-database-property-eye]')).toContain('color: var(--blok-icon)');
    expect(ruleBody(database, '[data-blok-database-group-visibility-row][data-hidden] > [data-blok-database-property-eye]')).toBe('');
  });
});

// notion-motion.md Round 25 §1 (r25-pinmodal.raw, motion-r25-pinrow-open.json): an 800×496 dialog, radius 12, over a
// rgba(15,15,15,0.6) overlay; the overlay fades in and the dialog scales 0.97 → 1, both 200ms ease. Closing is instant.
describe('pinned group modal', () => {
  it('fades the overlay in and scales the dialog up over 200ms', () => {
    const backdrop = ruleBody(database, '[data-blok-database-group-modal]');
    const panel = ruleBody(database, '[data-blok-database-group-modal-panel]');

    expect(backdrop).toContain('background-color: var(--blok-modal-underlay-fill)');
    expect(backdrop).toContain('animation: blok-database-confirm-fade 200ms ease both');
    expect(panel).toContain('animation: blok-database-confirm-in 200ms ease both');
    expect(database).not.toContain('[data-blok-database-group-modal][data-blok-closing]');
    expect(database).toMatch(/\[data-blok-database-group-modal\],\s*\[data-blok-database-group-modal-panel\]\s*\{\s*animation: none;/);
  });

  it('draws an 800×496 dialog with radius 12 and the dialog shadow', () => {
    const panel = ruleBody(database, '[data-blok-database-group-modal-panel]');

    expect(panel).toContain('width: 800px');
    expect(panel).toContain('height: 496px');
    expect(panel).toContain('border-radius: var(--blok-radius-dialog)');
    expect(panel).toContain('box-shadow: var(--blok-shadow-outline-scrim)');
  });

  // r25-pinmodal.raw: header 48 tall, padding 12 24 0; Search 28×28 radius 6; Dismiss a 22×22 circle, fill 0.06,
  // hover 0.16 over 0.1s, ending 32 from the dialog's right edge. The × takes Blok's 3:1 step of 142,139,134.
  it('lays the header out as Notion does', () => {
    const header = ruleBody(database, '[data-blok-database-group-modal-header]');
    const search = ruleBody(database, '[data-blok-database-group-modal-search]');
    const close = ruleBody(database, '[data-blok-database-group-modal-close]');

    expect(header).toContain('height: 48px');
    expect(header).toContain('padding: var(--blok-space-3) var(--blok-space-6) 0');
    expect(search).toContain('width: 28px');
    expect(search).toContain('height: 28px');
    expect(search).toContain('border-radius: var(--blok-radius-control)');
    expect(close).toContain('width: 22px');
    expect(close).toContain('height: 22px');
    expect(close).toContain('border-radius: 50%');
    expect(close).toContain('background-color: var(--blok-gray-fill-soft-overlay)');
    expect(close).toContain('color: var(--blok-icon-soft)');
    expect(close).toContain('margin-inline-end: var(--blok-space-2)');
    expect(close).toContain('transition: background-color 0.1s ease-in-out');
    expect(ruleBody(database, '[data-blok-database-group-modal-close]:hover')).toContain('background-color: rgb(from var(--blok-gray-fill-soft-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult))))');
  });

  // r25-pinmodal-row.raw: one 800-wide scroller that scrolls both ways, content 24 in.
  it('scrolls the table both ways in one body', () => {
    expect(ruleBody(database, '[data-blok-database-group-modal-body]')).toContain('overflow: auto');
    expect(ruleBody(database, '[data-blok-database-group-modal-body] [data-blok-database-table-scroller]')).toContain('overflow: visible');
  });

  // notion-motion.md Round 27 §2 "Chip row layout": the sort and filter groups sit 25 apart, chips 6 apart.
  // 6 gap + 6 margin + the 1px divider + 6 margin + 6 gap = 25.
  it('sets the divider 6px clear of the 6px chip gap on each side', () => {
    expect(ruleBody(database, '[data-blok-database-group-modal-chips]')).toContain('gap: var(--blok-space-1-5)');
    expect(ruleBody(database, '[data-blok-database-group-modal-chips] > [data-blok-database-chip-divider]')).toContain('margin-inline: var(--blok-space-1-5)');
  });
});

// notion-motion.md Round 32 §3 Board: the group pill starts 3px into the header (x 550) and the count sits 3px after it.
describe('board group header pill (Round 32)', () => {
  it('starts the pill 3px into the header', () => {
    expect(ruleBody(database, '[data-blok-database-column-pill]')).toContain('margin-inline-start: var(--blok-space-0-75)');
  });

  it('keeps the no-value group name where it was: 4px in, 6px before the count', () => {
    const body = ruleBody(database, '[data-blok-database-no-value-group] [data-blok-database-column-pill]');

    expect(body).toContain('margin-inline-start: var(--blok-space-1)');
    expect(body).toContain('margin-inline-end: var(--blok-space-0-75)');
  });
});
