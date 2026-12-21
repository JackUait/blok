/**
 * The table frame is softened by a 1px radius. Core stamps the real corner cells with
 * `data-blok-table-corner` (merged cells included), so only those four cells
 * round and a heading or cell color never pokes past the frame.
 * Nothing here may change a line width or padding: resize, corner-drag and the
 * selection overlay measure against BORDER_WIDTH and the cell box.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveColor } from './helpers/notion-color';
import { readMainCss } from './helpers/read-main-css';

const css = readMainCss();
const colors = readFileSync(resolve(__dirname, '../../../src/styles/colors.css'), 'utf-8');
const notionColors = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf-8');
// The light block is everything before the first dark-theme block.
const notionLight = notionColors.slice(0, notionColors.indexOf('@media'));

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Body of the first rule whose selector list contains `selector`. */
const ruleBody = (selector: string): string | undefined =>
  new RegExp(`(?:^|[},])\\s*${escape(selector)}\\s*(?:,[^{]*)?\\{([^}]*)\\}`, 'm').exec(css)?.[1];

describe('table card look', () => {
  it('rounds the grid frame with the table radius role', () => {
    expect(ruleBody('[data-blok-table-scroll] > table')).toMatch(/border-radius:\s*var\(--blok-radius-table\)/);
  });

  // The table draws the top and left lines, cells the right and bottom ones, so
  // the physical top-right and bottom-left corners are split between the two
  // boxes. A plain radius there draws two arcs 1px apart: a notch.
  // Which logical corner is split mirrors in RTL, hence the inline sign.
  const R = 'var(--blok-radius-table)';
  const shortWhenLtr = 'calc(var(--blok-radius-table) - (1 + var(--_blok-inline-sign, 1)) * 0.5px)';
  const shortWhenRtl = 'calc(var(--blok-radius-table) - (1 - var(--_blok-inline-sign, 1)) * 0.5px)';

  it.each([
    ['top-start', 'border-start-start-radius', `${R} ${shortWhenRtl}`],
    ['top-end', 'border-start-end-radius', `${R} ${shortWhenLtr}`],
    ['bottom-start', 'border-end-start-radius', `${shortWhenLtr} ${R}`],
    ['bottom-end', 'border-end-end-radius', `${shortWhenRtl} ${R}`],
  ])('rounds the %s corner cell so its arc joins the table arc', (corner, property, value) => {
    const body = ruleBody(`[data-blok-table-cell][data-blok-table-corner~="${corner}"]`);

    expect(body).toMatch(new RegExp(`${property}:\\s*${escape(value)};`));
  });

  it.each([
    [':first-child', 'border-start-start-radius', `${R} ${shortWhenRtl}`],
    [':nth-child(4)', 'border-start-end-radius', `${R} ${shortWhenLtr}`],
    [':nth-last-child(4)', 'border-end-start-radius', `${shortWhenLtr} ${R}`],
    [':last-child', 'border-end-end-radius', `${shortWhenRtl} ${R}`],
  ])('rounds the toolbox preview table corner cell %s the same way', (pseudo, property, value) => {
    const body = ruleBody(`[data-blok-interface='block-preview'] [data-blok-preview='table'] [data-cell]${pseudo}`);

    expect(body).toMatch(new RegExp(`${property}:\\s*${escape(value)};`));
  });

  it('sets heading text in the cell ink at medium weight', () => {
    const body = ruleBody('[data-blok-table-heading-col]');

    expect(body).toMatch(/color:\s*var\(--blok-text\)/);
    expect(body).toMatch(/font-weight:\s*500/);
  });

  it('sets cell text in the warm near-black ink', () => {
    expect(ruleBody('[data-blok-table-cell]')).toMatch(/color:\s*var\(--blok-text\)/);
    expect(resolveColor('var(--blok-text)', 'light')).toBe('rgb(44, 44, 43)');
  });

  // An empty paragraph is one 21px line, so a plain row is 1 + 6 + 21 + 7 = 35px.
  it('keeps an empty cell paragraph one line tall', () => {
    expect(ruleBody('[data-blok-table-cell-blocks] .blok-block')).toMatch(/min-h-\[1\.5em\]/);
  });

  it('draws square corners', () => {
    expect(colors).toMatch(/--blok-radius-table:\s*var\(--blok-radius-0\);/);
  });

  // The heading row is set apart by its fill alone; its bottom line is a plain grid line.
  it('draws no darker line under the heading row', () => {
    expect(css).not.toMatch(/\[data-blok-table-heading\][^{]*\{[^}]*border-bottom-color/);
  });

  // A resize handle is not inside a row, so a :hover row tint blinked off on
  // every column border the pointer crossed.
  it('does not tint the hovered row', () => {
    expect(css).not.toMatch(/\[data-blok-table-row\][^{]*:hover[^{]*\{[^}]*background/);
  });

  // view.css ships every token and has a hard byte budget, so the new colors
  // derive from tokens that already follow the theme and host overrides.
  it('adds no color tokens', () => {
    expect(colors).not.toMatch(/--blok-table-(?:heading-text|heading-divider|row-hover-bg):/);
  });

  it('draws grid lines in the warm light gray', () => {
    const core = readFileSync(resolve(__dirname, '../../../src/tools/table/table-core.ts'), 'utf-8');

    expect(core).toContain('const BORDER_STYLE = `${BORDER_WIDTH}px solid var(--blok-line)`;');
    expect(resolveColor('var(--blok-line)', 'light')).toBe('rgb(230, 229, 227)');
  });

  describe('toolbox preview matches the real table', () => {
    const heading = "[data-blok-interface='block-preview'] [data-blok-preview='table'] [data-cell='heading']";

    it('sets the heading in the cell ink at medium weight, with no darker line under it', () => {
      const body = ruleBody(heading);

      expect(body).toMatch(/color:\s*var\(--blok-text\)/);
      expect(body).toMatch(/font-weight:\s*500/);
      expect(body).not.toMatch(/border-bottom-color/);
    });

    it('sets body cells in the cell ink', () => {
      expect(ruleBody("[data-blok-interface='block-preview'] [data-blok-preview='table'] [data-cell]")).toMatch(/color:\s*var\(--blok-text\)/);
    });
  });

  // The add-column bar's hit area is 32px and sits 9px past the grid (ADD_BAR_HIT + ADD_BAR_GAP).
  it('keeps the full-screen end room for the add-column bar and its 9px gap', () => {
    expect(ruleBody('[data-blok-table-fullscreen] [data-blok-table-scroll]')).toMatch(/padding-inline-end:\s*calc\(var\(--_blok-table-pill-room\) \+ 41px\)/);
  });

  // Measured from the reference column menu (2.17x capture): 265 wide, 29px row pitch,
  // 14px regular labels 41px in, a 244x30 search field with no glyph.
  // The reference grows a line holding an emoji by 0.5px at its bottom; nothing above moves.
  it('adds half a pixel under a cell block that shows an emoji', () => {
    expect(ruleBody('[data-blok-table-cell-blocks] > [data-blok-element] > [data-blok-element-content][data-blok-table-emoji-line]')).toMatch(/padding-bottom:\s*var\(--_blok-table-emoji-line-extra\)/);
    expect(ruleBody('[data-blok-table-cell]')).toMatch(/--_blok-table-emoji-line-extra:\s*0\.5px/);
  });

  // Chrome paints a row starting on half a pixel half a pixel low; these rules put it back.
  it('paints a half-pixel row and the line above it where the layout put them', () => {
    expect(ruleBody('[data-blok-table-row-half] > [data-blok-table-cell] > [data-blok-table-cell-blocks]')).toMatch(/transform:\s*translateY\(calc\(-1 \* var\(--_blok-table-emoji-line-extra\)\)\)/);
    const line = ruleBody('[data-blok-table-row]:has(+ [data-blok-table-row-half]) > [data-blok-table-cell]') ?? '';

    expect(line).toMatch(/border-bottom-color:\s*transparent\s*!important/);
    expect(line).toMatch(/background-origin:\s*border-box/);
  });

  describe('table menus', () => {
    const MENU = "[data-blok-popover][data-blok-popover-custom-class~='blok-table-menu']";

    it('leaves the width to the menu width table', () => {
      expect(ruleBody(`${MENU} [data-blok-popover-container]`)).toBeUndefined();
    });

    it('keeps regular 14px labels in the table ink and takes its spacing from the shared menu geometry', () => {
      expect(ruleBody(MENU) ?? '').not.toMatch(/--_blok-table-menu-/);
      expect(ruleBody(`${MENU} :is([data-blok-popover-item-title], [data-blok-table-heading-toggle] > span)`)).toMatch(/font-size:\s*14px[\s\S]*font-weight:\s*400[\s\S]*color:\s*var\(--blok-text\)/);
    });

    it('gives the Header column switch row the menu row geometry', () => {
      const row = ruleBody(`${MENU} [data-blok-table-heading-toggle]`) ?? '';

      expect(row).toMatch(/min-height:\s*var\(--blok-menu-row\)/);
      expect(row).toMatch(/padding-inline:\s*var\(--blok-menu-plate-pad\)/);
      expect(ruleBody(`${MENU} [data-blok-table-heading-toggle] > div:first-child`)).toMatch(/margin-inline-end:\s*var\(--blok-menu-icon-gap\)/);
    });

    it('keeps a 12px muted shortcut', () => {
      expect(ruleBody(`${MENU} [data-blok-popover-item-secondary-title]`)).toMatch(/font-size:\s*12px/);
    });

    it('draws the search field with no glyph', () => {
      expect(ruleBody(`${MENU} [data-blok-field='search']::before`)).toMatch(/display:\s*none/);
    });
  });

  describe('add bars', () => {
    it('outlines the bars in the soft line, #f0efed in light', () => {
      expect(resolveColor('var(--blok-line-soft)', 'light')).toBe('rgb(240, 239, 237)');
    });

    it('paints the bars from the tokens in every theme', () => {
      const bar = ':is([data-blok-table-add-row], [data-blok-table-add-col]) .border-gray-300';

      // Notion's 14px bar wears a 1px ring outside its box, so it reads 16px.
      expect(ruleBody(bar)).toContain('box-shadow: 0 0 0 var(--blok-border-width-hairline) var(--blok-line);');
      expect(ruleBody(bar)).not.toMatch(/border-color/);
      expect(ruleBody(`:is([data-blok-table-add-row], [data-blok-table-add-col]):hover .border-gray-300`)).toContain('background-color: hsl(from var(--blok-fill-raised) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 5) / alpha);');
    });

    // USER 2026-12-21: Notion's held bar is 238 on white, not the press rule's 230.
    it('shades a held bar to Notion\'s 238 in light', () => {
      const held = ruleBody(`:is([data-blok-table-add-row], [data-blok-table-add-col]):active .border-gray-300`) ?? '';
      const step = held.match(/calc\(l \+ var\(--blok-hover-dir\) \* var\(--blok-hover-mult\) \* ([\d.]+) \/ ([\d.]+)\)/);

      expect(held).toContain('background-color: hsl(from var(--blok-fill-raised) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) *');
      expect(step).not.toBeNull();
      // White is lightness 100; one point of lightness is 2.55 of each channel.
      expect(Math.round(255 * (1 - Number(step?.[1]) / Number(step?.[2]) / 100))).toBe(238);
    });
  });

  describe('handles', () => {
    it.each([
      ['--blok-icon-faint', 'rgb(173, 169, 163)'],
      ['--blok-fill-raised', 'rgb(255, 255, 255)'],
      ['--blok-line', 'rgb(230, 229, 227)'],
      ['--blok-blue-line-accent', 'rgb(39, 131, 222)'],
    ])('the light theme paints %s as %s', (token, value) => {
      expect(resolveColor(`var(${token})`, 'light')).toBe(value);
    });

    it('paints idle, hovered and active grips from the tokens in every theme', () => {
      expect(ruleBody('[data-blok-table-grip]:not(.bg-gray-200):not(.bg-blue-500)')).toMatch(/background-color:\s*var\(--blok-icon-faint\)/);
      expect(ruleBody('[data-blok-table-grip].bg-gray-200')).toMatch(/background-color:\s*var\(--blok-fill-raised\)/);
      expect(ruleBody('[data-blok-table-grip].bg-gray-200')).toMatch(/border-color:\s*var\(--blok-line\)/);
      expect(ruleBody('[data-blok-table-grip]:not(.bg-blue-500) svg')).toMatch(/color:\s*var\(--blok-icon-faint\)/);
      expect(ruleBody('[data-blok-table-grip].bg-blue-500')).toMatch(/background-color:\s*var\(--blok-blue-line-accent\)/);
      expect(ruleBody('[data-blok-table-selection-pill]')).toMatch(/background-color:\s*var\(--blok-blue-line-accent\)/);
    });
  });

  it('fills the heading row with the warm light gray', () => {
    expect(ruleBody('[data-blok-table-heading-col]')).toMatch(/background-color:\s*var\(--blok-table-header-row-column-fill\)/);
    expect(notionLight).toMatch(/--blok-table-header-row-column-fill:\s*#f7f6f3;/);
  });
});
