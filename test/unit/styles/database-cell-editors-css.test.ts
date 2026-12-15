/**
 * Cell display and editor styles. jsdom has no CSS, so these read the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveColor, resolveThemed } from './helpers/notion-color';

const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
const database = strip(readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8'));
const main = strip(readFileSync(resolve(__dirname, '../../../src/styles/main.css'), 'utf8'));
const colors = strip(readFileSync(resolve(__dirname, '../../../src/styles/colors.css'), 'utf8'));

/** Table cell and form pickers; the row page's value editor keeps its own measurements. */
const TABLE = "[data-blok-popover-custom-class~='blok-database-cell-editor']:not([data-blok-popover-custom-class~='blok-database-value-editor'])";

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every declaration of `name` in top-level rules whose selector list holds exactly `selector`. */
const declared = (selector: string, name: string): string[] =>
  [...database.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g)]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .flatMap((rule) => [...rule[2].matchAll(new RegExp(`(?:^|[;\\s])${escape(name)} ?: ?([^;]+);`, 'g'))].map((m) => m[1].trim()));

describe('cell editor CSS', () => {
  // notion-spec-2 §18.3: the Edit formula box's title row has the close × at the end.
  describe('Edit formula box', () => {
    it('rounds the box like every floating card', () => {
      expect(declared("[data-blok-popover-custom-class~='blok-database-cell-editor'] [data-blok-popover-container]:has([data-blok-database-formula-editor])", 'border-radius'))
        .toEqual(['var(--blok-radius-surface)']);
    });

    // §18.3: the box's bottom sits 12px from the window edge; a window under 764px must not cut its ×.
    it('never runs past the window', () => {
      expect(declared("[data-blok-popover-custom-class~='blok-database-cell-editor'] [data-blok-popover-container]:has([data-blok-database-formula-editor])", 'max-inline-size'))
        .toEqual(['calc(100vw - 2 * var(--blok-space-3))']);
      expect(declared("[data-blok-popover-custom-class~='blok-database-cell-editor'] [data-blok-popover-container]:has([data-blok-database-formula-editor])", 'min-inline-size'))
        .toEqual(['0']);
    });

    // `formula-editor.png` (pixels): list pane 228 wide, rows 28 tall, a rgb(230,229,227) line before the help.
    it('splits the list and its help, 228px for the list', () => {
      expect(declared('[data-blok-database-formula-panes]', 'grid-template-columns')).toEqual(['228px minmax(0, 1fr)']);
      expect(declared('[data-blok-database-formula-help]', 'border-inline-start')).toEqual(['1px solid var(--blok-database-tpl-border)']);
      expect(declared('[data-blok-database-formula-reference-item]', 'min-height')).toEqual(['var(--blok-menu-row)']);
    });

    // `formula-editor.png` (pixels): "Type: number" is a 20-tall chip, the preview sits between two lines.
    it('draws the type as a 20px chip and fences the preview with lines', () => {
      expect(declared('[data-blok-database-formula-type]', 'height')).toEqual(['20px']);
      expect(declared('[data-blok-database-formula-preview-area]', 'border-block')).toEqual(['1px solid var(--blok-database-page-divider)']);
    });

    // `formula-editor.png` (pixels): the "# Number" token is 18 tall on rgb(224,222,218).
    it('draws a property token as an 18px chip', () => {
      expect(declared('[data-blok-database-formula-token]', 'height')).toEqual(['18px']);
      expect(declared('[data-blok-database-formula-token]', 'background-color')).toEqual(['var(--blok-database-formula-token-bg)']);
    });

    it('shows "Your formula" style placeholder text while the box is empty', () => {
      expect(declared('[data-blok-database-formula-input]:empty::before', 'content')).toEqual(['attr(data-placeholder)']);
    });

    // `30-formula-empty.png`: "Your formula" is sans and warm grey; Blok takes the AA step of that grey.
    it('writes the placeholder in the sans font and the warm tertiary ink', () => {
      expect(declared('[data-blok-database-formula-input]:empty::before', 'font-family')).toEqual(['var(--blok-font-family, var(--blok-font-sans))']);
      expect(declared('[data-blok-database-formula-input]:empty::before', 'color')).toEqual(['var(--blok-database-ink-tertiary)']);
      expect(declared('[data-blok-database-formula-input]:empty::before', 'font-size')).toEqual(['14px']);
    });

    // notion-spec-2 §25.1 (`32-formula-typed.png`): an example box holds its code, "= result" under it, and a copy button at the right.
    it('puts an example\'s copy button at the right of its code and result', () => {
      expect(declared('[data-blok-database-formula-help-example]', 'grid-template-columns')).toEqual(['minmax(0, 1fr) auto']);
      expect(declared('[data-blok-database-formula-help-copy]', 'grid-column')).toEqual(['2']);
      expect(declared('[data-blok-database-formula-help-copy]', 'grid-row')).toEqual(['1 / span 2']);
      expect(declared('[data-blok-database-formula-help-copy]:hover', 'background-color')).toEqual(['var(--blok-database-hover-bg)']);
    });

    // `32-formula-typed.png` (pixels): two-line boxes 47 tall, one-line 30.5 (`30-formula-empty.png`), 4 apart,
    // a 1px rgb(241,240,238) border (x 999 and 1489), the code 6px in.
    it('draws example boxes 4px apart with 6px padding, 16.5px lines and a light border', () => {
      expect(declared('[data-blok-database-formula-help-examples]', 'gap')).toEqual(['var(--blok-space-1)']);
      expect(declared('[data-blok-database-formula-help-example]', 'padding')).toEqual(['var(--blok-space-1-5)']);
      expect(declared('[data-blok-database-formula-help-example]', 'line-height')).toEqual(['16.5px']);
      expect(declared('[data-blok-database-formula-help-example]', 'border')).toEqual(['1px solid var(--blok-database-formula-example-border)']);
      expect(declared('[data-blok-database-formula-help-example] [data-blok-database-formula-token]', 'height')).toEqual(['16.5px']);
      expect(declared('[data-blok-database-formula-help-example] [data-blok-database-formula-token]', 'vertical-align')).toEqual(['top']);
      expect(resolveThemed(themed('--blok-database-formula-example-border'))[0]).toBe('rgb(240, 239, 237)');
      // Notion's copy button is 22x22 (formula-typed.txt) and does not make a one-line box taller than 30.5.
      expect(declared('[data-blok-database-formula-help-copy]', 'width')).toEqual(['22px']);
      expect(declared('[data-blok-database-formula-help-copy]', 'margin-block')).toEqual(['calc(-1 * var(--blok-space-0-75))']);
    });

    // `32-formula-typed.png` (pixels): number (876,293) rgb(140,26,84), operator (863,290) rgb(147,112,67),
    // function (1017,602) rgb(207,94,113), paren (1062,596) rgb(158,158,158).
    it('paints each syntax kind from its token, in the box and in the examples', () => {
      for (const kind of ['number', 'string', 'operator', 'function', 'punctuation']) {
        expect(declared(`[data-blok-database-formula-input]::highlight(blok-formula-${kind})`, 'color')).toEqual([`var(--blok-database-formula-${kind})`]);
        expect(declared(`[data-blok-database-formula-syntax="${kind}"]`, 'color')).toEqual([`var(--blok-database-formula-${kind})`]);
      }
      expect(database).toContain('--blok-database-formula-number: rgb(140, 26, 84);');
      expect(database).toContain('--blok-database-formula-operator: rgb(147, 112, 67);');
      expect(database).toContain('--blok-database-formula-function: rgb(207, 94, 113);');
      expect(database).toContain('--blok-database-formula-punctuation: rgb(158, 158, 158);');
      // `40-help-Text.png` (pixels, glyph cores of "b" and "red").
      expect(database).toContain('--blok-database-formula-string: rgb(120, 157, 55);');
    });

    /** The token's value in light, then in each of the two dark blocks (system dark, forced dark). */
    const themed = (token: string): string[] =>
      [...database.matchAll(new RegExp(`${escape(token)}: ([^;]+);`, 'g'))].map((m) => m[1].trim());

    // notion-spec-2 §26.5 (`dark-formula.txt`, `dark-help-*.txt`).
    it('takes Notion\'s dark syntax colours, example border, ↩ ink and a pill-less chip', () => {
      expect(themed('--blok-database-formula-operator').slice(1)).toEqual(['rgb(245, 184, 61)', 'rgb(245, 184, 61)']);
      expect(themed('--blok-database-formula-number').slice(1)).toEqual(['rgb(209, 148, 158)', 'rgb(209, 148, 158)']);
      expect(themed('--blok-database-formula-function').slice(1)).toEqual(['rgb(236, 236, 147)', 'rgb(236, 236, 147)']);
      expect(themed('--blok-database-formula-string').slice(1)).toEqual(['rgb(189, 224, 82)', 'rgb(189, 224, 82)']);
      expect(themed('--blok-database-formula-punctuation').slice(1)).toEqual(['rgb(240, 239, 237)', 'rgb(240, 239, 237)']);
      expect(resolveThemed(themed('--blok-database-formula-example-border'))).toEqual(['rgb(240, 239, 237)', 'rgb(44, 44, 43)', 'rgb(44, 44, 43)']);
      expect(themed('--blok-database-formula-return-ink').slice(1)).toEqual(['var(--blok-database-ink-secondary)', 'var(--blok-database-ink-secondary)']);
      expect(themed('--blok-database-formula-token-bg').slice(1)).toEqual(['transparent', 'transparent']);
    });

    // `40-help-Checkbox.png` (pixels): `not` and `and` keep a plateau of rgb(61,124,170) on their stems.
    // Notion has no dark shot of a keyword, so dark keeps the plain ink until one is measured.
    it('paints keywords blue in light, plain ink in dark', () => {
      expect(declared('[data-blok-database-formula-input]::highlight(blok-formula-keyword)', 'color')).toEqual(['var(--blok-database-formula-keyword)']);
      expect(declared('[data-blok-database-formula-syntax="keyword"]', 'color')).toEqual(['var(--blok-database-formula-keyword)']);
      expect(themed('--blok-database-formula-keyword')).toEqual(['rgb(61, 124, 170)', 'var(--blok-database-ink)', 'var(--blok-database-ink)']);
    });

    // Light: `31-formula-open.png` (pixels) rgb(240,239,237) on the white box. Dark: notion-spec-2 §26.5.
    it('fills the Type tag with Notion\'s tag colour in light and dark', () => {
      expect(declared('[data-blok-database-formula-type]', 'background')).toEqual(['var(--blok-database-formula-type-bg)']);
      expect(themed('--blok-database-formula-type-bg')).toEqual(['rgb(240, 239, 237)', 'rgba(255, 255, 235, 0.1)', 'rgba(255, 255, 235, 0.1)']);
    });

    // `32-formula-typed.png` (pixels): the ↩ ink is 12x8 at x 963-974, darkest rgb(141,139,134) (964,517), only on the highlighted row.
    it('shows the return glyph at the end of the highlighted row only', () => {
      expect(declared('[data-blok-database-formula-reference-return]', 'visibility')).toEqual(['hidden']);
      // Menu geometry: its box ends on the 12 content edge, not past the row padding.
      expect(declared('[data-blok-database-formula-reference-return]', 'margin-inline')).toEqual([]);
      expect(declared('[data-blok-database-formula-reference-return]', 'margin-inline-start')).toEqual(['auto']);
      expect(declared('[data-blok-database-formula-reference-item][aria-selected="true"] > [data-blok-database-formula-reference-return]', 'visibility')).toEqual(['visible']);
      expect(declared('[data-blok-database-formula-reference-return]', 'color')).toEqual(['var(--blok-database-formula-return-ink)']);
      expect(database).toContain('--blok-database-formula-return-ink: rgb(141, 139, 134);');
    });

    it('highlights the active row gray, never blue', () => {
      expect(declared('[data-blok-database-formula-reference-item][aria-selected="true"]', 'background-color'))
        .toEqual(['var(--blok-database-hover-bg)']);
    });

    it('puts the title first and the close × at the row end', () => {
      expect(declared('[data-blok-database-formula-head]', 'display')).toEqual(['flex']);
      expect(declared('[data-blok-database-formula-close]', 'margin-inline-start')).toEqual(['auto']);
    });
  });

  // `C5-rel-ban.png` (pixels): the clear × is a 16px filled circle, 16px before "In <database>".
  describe('table relation picker clear ×', () => {
    it('draws a 16px round glyph and leaves 16px before the scope', () => {
      expect(declared('[data-blok-database-relation-clear] svg', 'width')).toEqual(['16px']);
      expect(declared('[data-blok-database-relation-clear] svg', 'border-radius')).toEqual(['var(--blok-radius-pill)']);
      expect(declared('[data-blok-database-relation-clear]', 'margin-inline-end')).toEqual(['var(--blok-space-3)']);
    });

    it('takes no room while hidden', () => {
      expect(declared('[data-blok-database-relation-clear][hidden]', 'display')).toEqual(['none']);
    });
  });

  // notion-live-8/51-rel-picker.png: the title's line is rgb(230,229,227), the cell chip's rgba(28,19,1,0.11) on white (§24.9).
  it('underlines a page title in the table relation picker like the cell chip', () => {
    const TITLE = '[data-blok-database-relation-editor] [data-blok-database-relation-head] ~ [role="listbox"] [data-blok-database-relation-option-title]';

    expect(declared(TITLE, 'background-image')).toEqual(['linear-gradient(var(--blok-database-cell-link-underline), var(--blok-database-cell-link-underline))']);
    expect(declared(TITLE, 'background-size')).toEqual(['100% 1px']);
    expect(declared(TITLE, 'background-position')).toEqual(['0 100%']);
    expect(declared(TITLE, 'background-repeat')).toEqual(['no-repeat']);
  });

  // notion-spec-2 §19.15: table relation rows are radius 4px; a 24x24 white button, radius 4px, 6px from the row's right.
  describe('table relation picker row', () => {
    const PICKER = '[data-blok-database-relation-editor] [data-blok-database-relation-head] ~ [role="listbox"]';
    const TOGGLE = `${PICKER} [data-blok-database-relation-toggle]`;

    it('rounds the 28px row 6px and drops the check mark', () => {
      expect(declared(`${PICKER} [data-blok-database-relation-option]`, 'border-radius')).toEqual(['var(--blok-radius-control)']);
      expect(declared(`${PICKER} [data-blok-database-relation-option][aria-selected="true"]::after`, 'content')).toEqual(['none']);
    });

    it('draws the +/− button 24x24, white, radius 4px, at the row end, shown on the highlighted or hovered row', () => {
      expect(declared(TOGGLE, 'width')).toEqual(['24px']);
      expect(declared(TOGGLE, 'height')).toEqual(['24px']);
      expect(declared(TOGGLE, 'margin-inline-start')).toEqual(['auto']);
      expect(declared(TOGGLE, 'border-radius')).toEqual(['var(--blok-radius-control-sm)']);
      expect(declared(TOGGLE, 'background-color')).toEqual(['var(--blok-database-popover-bg)']);
      expect(declared(TOGGLE, 'visibility')).toEqual(['hidden']);
      expect(declared(`${PICKER} [data-blok-database-relation-option][data-active] > [data-blok-database-relation-toggle]`, 'visibility')).toEqual(['visible']);
      expect(declared(`${TOGGLE} svg`, 'width')).toEqual(['16px']);
    });
  });

  // notion-spec-2 §18.1: icon box 20x20 holding a 20px glyph in rgb(142,139,134); the title 4px
  // after it, 14/16.8 weight 500, with a 1px underline line. No pill. §19.17: on a gallery card,
  // a 16px glyph and 12/14.4 weight 500.
  describe('relation chip', () => {
    const CHIP = '[data-blok-database-relation-chip]';
    const ICON = '[data-blok-database-relation-chip-icon]';
    const TITLE = '[data-blok-database-relation-chip-title]';

    it('has no text-decoration underline and a 4px gap', () => {
      expect(declared(CHIP, 'text-decoration')).toEqual([]);
      expect(declared(CHIP, 'gap')).toEqual(['var(--blok-space-1)']);
    });

    it('draws the icon box 20x20 with a 20px grey glyph', () => {
      expect(declared(ICON, 'width')).toEqual(['20px']);
      expect(declared(ICON, 'height')).toEqual(['20px']);
      expect(declared(ICON, 'color')).toEqual(['var(--blok-database-table-header-icon)']);
      expect(declared(`${ICON} svg`, 'width')).toEqual(['20px']);
      expect(declared(`${ICON} svg`, 'height')).toEqual(['20px']);
    });

    it('sets the title 500 with a 1px underline line', () => {
      expect(declared(TITLE, 'font-weight')).toEqual(['500']);
      expect(declared(TITLE, 'line-height')).toEqual(['16.8px']);
      expect(declared(TITLE, 'background-image')).toEqual(['linear-gradient(var(--blok-database-cell-link-underline), var(--blok-database-cell-link-underline))']);
      expect(declared(TITLE, 'background-size')).toEqual(['100% 1px']);
    });

    it('shrinks to a 16px glyph and 14.4px line on a gallery card', () => {
      const GALLERY = '[data-blok-database-gallery-property]';

      expect(declared(`${GALLERY} ${ICON}`, 'width')).toEqual(['16px']);
      expect(declared(`${GALLERY} ${ICON} svg`, 'width')).toEqual(['16px']);
      expect(declared(`${GALLERY} ${TITLE}`, 'line-height')).toEqual(['14.4px']);
    });
  });

  // notion-spec-2 §19.1: the option picker is 300 wide with chips in it. A search input's natural
  // width (about 155px) went into the box's max-content measure and pushed it to 305.
  it('gives the option search no natural width, so chips never widen the picker', () => {
    expect(declared('[data-blok-database-select-search]', 'width')).toEqual(['0']);
  });

  // notion-live-3/relation-editor.png: the database glyph is 15px tall, 8px after "In" and 6px before the name.
  it('sizes the relation head database icon 20px with 3px before the name', () => {
    const ICON = '[data-blok-database-relation-scope-icon]';

    expect(declared(`${ICON} svg`, 'width')).toEqual(['20px']);
    expect(declared(`${ICON} svg`, 'height')).toEqual(['20px']);
    expect(declared(ICON, 'margin-inline-end')).toEqual(['var(--blok-space-0-75)']);
  });

  // notion-spec-2 §19.16: a person's avatar is a plain circle with no ring or shadow. Notion's 100% draws
  // the same circle on a square box; the radius law spells a circle 50%.
  it.each(['[data-blok-database-person-avatar]', '[data-blok-database-person-initial]'])('draws %s as a circle with no outline', (selector) => {
    expect(declared(selector, 'outline')).toEqual([]);
    expect(declared(selector, 'border-radius')).toEqual(['50%']);
  });

  // The photo has no ring. The letter avatar's ring is a token: none in light, Notion's faint inner ring in dark (§23.3).
  it('rings only the letter avatar, through a token', () => {
    expect(declared('[data-blok-database-person-avatar]', 'box-shadow')).toEqual([]);
    expect(declared('[data-blok-database-person-initial]', 'box-shadow')).toEqual(['var(--blok-database-person-initial-shadow)']);
  });

  it('a selected option row has no fill of its own and keeps the unselected ink', () => {
    expect(declared('[data-blok-database-select-option][aria-selected="true"]', 'background-color')).toEqual([]);
    expect(declared('[data-blok-database-select-option][aria-selected="true"]', 'color')).toEqual([]);
    expect(declared('[data-blok-database-select-option]', 'color')).toEqual(['var(--blok-database-ink)']);
    expect(declared('[data-blok-database-select-option-check]', 'color')).toEqual(['var(--blok-icon-active-text)']);
  });

  it('a related row picked in the relation editor has no fill and keeps the unselected ink', () => {
    expect(declared('[data-blok-database-relation-option][aria-selected="true"]', 'background-color')).toEqual([]);
    expect(declared('[data-blok-database-relation-option][aria-selected="true"]', 'color')).toEqual(['var(--blok-database-ink)']);
    expect(declared('[data-blok-database-relation-option]', 'color')).toEqual(['var(--blok-database-ink)']);
    expect(declared('[data-blok-database-relation-option][aria-selected="true"]::after', 'color')).toEqual(['var(--blok-database-ink)']);
  });

  it('the picked day is a gray fill with primary ink, never blue', () => {
    expect(declared('[data-blok-database-date-day][aria-selected="true"]', 'background-color')).toEqual(['var(--blok-icon-active-bg)']);
    expect(declared('[data-blok-database-date-day][aria-selected="true"]', 'color')).toEqual(['var(--blok-icon-active-text)']);
  });

  it('pills are 20px with the small control radius, as measured in Notion', () => {
    expect(declared('[data-blok-database-option-pill]', 'height')).toEqual(['20px']);
    expect(declared('[data-blok-database-option-pill]', 'padding')).toEqual(['0 var(--blok-space-1-5)']);
    expect(declared('[data-blok-database-option-pill]', 'border-radius')).toEqual(['var(--blok-radius-control-sm)']);
  });

  it.each(['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'])(
    'defines the %s option tokens in the light and both dark blocks',
    (color) => {
      expect([...database.matchAll(new RegExp(`--blok-database-option-${color}-bg:`, 'g'))]).toHaveLength(3);
      expect([...database.matchAll(new RegExp(`--blok-database-option-${color}-text:`, 'g'))]).toHaveLength(3);
    }
  );

  it.each(['checkbox-border', 'checkbox-check', 'today'])('defines --blok-database-%s in the light and both dark blocks', (token) => {
    expect([...database.matchAll(new RegExp(`--blok-database-${token}:`, 'g'))]).toHaveLength(3);
  });

  it('uses the measured light values for a measured color', () => {
    const light = (name: string): string => resolveColor(database.match(new RegExp(`${name}: ([^;]+);`))?.[1] ?? '', 'light');

    expect(light('--blok-database-option-blue-bg')).toBe('rgba(0, 118, 217, 0.204)');
    expect(light('--blok-database-option-blue-text')).toBe('rgb(38, 74, 114)');
  });

  // view.css copies every token in colors.css and has a byte budget. The view
  // renders a database bare, so these stay in database.css, which it skips.
  it('keeps the cell tokens out of colors.css', () => {
    expect(colors).not.toMatch(/--blok-database-(?:option-|checkbox-|today)/);
  });

  it('drops every editor transition under reduced motion', () => {
    const blocks = [...database.matchAll(/@media \(prefers-reduced-motion: reduce\) \{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)].map((m) => m[1]);
    const reduced = (selector: string): boolean => blocks.some((block) => [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .some((rule) => rule[1].split(',').map((s) => s.trim()).includes(selector) && /transition: none/.test(rule[2])));

    ['[data-blok-database-checkbox]', '[data-blok-database-switch-track]', '[data-blok-database-switch-track] > span',
      '[data-blok-database-select-option-handle]', '[data-blok-database-select-option-menu]',
      '[data-blok-database-options-editor] [data-blok-database-select-option-menu] svg', '[data-blok-database-option-group-chevron] svg',
      '[data-blok-database-options-add-row]']
      .forEach((selector) => expect(reduced(selector), selector).toBe(true));
  });

  // notion-motion.md Round 56 §5 "Status option menu", Round 57 §2 (select too): Group › is a menu row like Delete;
  // the menu opened from an Edit property row grows from its top-right.
  describe('Edit property option row menu', () => {
    const MENU = "[data-blok-popover][data-blok-popover-custom-class~='blok-database-row-option-menu']";

    // notion-motion.md Round 105 §1 #1: open-left now names the side it grows towards, so core's corners apply.
    it('grows from the corner core picks for the side it grows towards', () => {
      expect(declared(`${MENU}[data-blok-popover-open-left='true'] [data-blok-popover-container]`, 'transform-origin')).toEqual([]);
      expect(declared(`${MENU} [data-blok-popover-container]`, 'transform-origin')).toEqual([]);
    });

    it('draws Group and the group picks as menu rows, 28 tall', () => {
      ['[data-blok-database-option-group]', '[data-blok-database-option-group-pick]'].forEach((row) => {
        const rule = [...database.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => m[1].split(',').map((p) => p.trim()).includes(row) && /min-height/.test(m[2]));

        expect(rule?.[2], row).toContain('min-height: 28px');
      });
      expect(declared('[data-blok-database-option-group-value]', 'margin-inline-start')).toEqual(['auto']);
    });

    // notion-motion.md Round 57 §4: the Group › menu is 250x94, rows 242x28 at +4 with pitch 29.
    it('sets the Group › rows 4 in, 1 apart', () => {
      const LIST = "[data-blok-popover-custom-class~='blok-database-option-group-menu'] [role='menu']";

      expect(declared(LIST, 'padding')).toEqual(['var(--blok-menu-plate-inset)']);
      expect(declared(LIST, 'gap')).toEqual(['var(--blok-menu-row-gap)']);
    });

    // notion-motion.md Round 58 §4: the row › and Group › turn 90° over 200ms ease-in-out while their menu is open.
    it('turns the row › and Group › 90° while their menu is open', () => {
      const ROW = '[data-blok-database-options-editor] [data-blok-database-select-option-menu]';
      const GROUP = '[data-blok-database-option-group-chevron] svg';

      // The second is the reduced-motion none.
      expect(declared(`${ROW} svg`, 'transition')).toEqual(['transform 0.2s ease-in-out', 'none']);
      expect(declared(`${ROW}[aria-expanded='true'] svg`, 'transform')).toEqual(['rotate(90deg)']);
      // The flip stays first, so the turn interpolates as a rotation in right-to-left too.
      expect(declared(`[dir="rtl"] ${ROW}[aria-expanded='true'] svg`, 'transform')).toEqual(['scaleX(-1) rotate(90deg)']);
      expect(declared(GROUP, 'transition')).toEqual(['transform 0.2s ease-in-out', 'none']);
      expect(declared(`[data-blok-database-option-group][aria-expanded='true'] ${GROUP}`, 'transform')).toEqual(['rotate(90deg)']);
    });
  });

  // "+ Add an option" in an emptied status group: a 28 menu row, a 20 plus 8 in, the text 8 after it,
  // 14/16.8 400 primary ink, hover fill 0.02s ease-in, radius 6.
  describe('"Add an option" row', () => {
    const ROW = '[data-blok-database-options-add-row]';

    // The list fills the menu, which is already 4 in, so the plate sits 4 in and its text on 40, like the option rows.
    it('sits 4 in, 28 tall, with a 20 plus 8 in and the text 8 after it', () => {
      expect(declared(ROW, 'margin-inline')).toEqual([]);
      expect(declared(ROW, 'min-height')).toEqual(['28px']);
      expect(declared(ROW, 'padding')).toEqual(['0 var(--blok-space-2)']);
      expect(declared(ROW, 'gap')).toEqual(['var(--blok-space-2)']);
      expect(declared(`${ROW} svg`, 'width')).toEqual(['20px']);
      expect(declared(`${ROW} svg`, 'height')).toEqual(['20px']);
    });

    it('reads 14/16.8 weight 400 in primary ink, with a rounded hover fill', () => {
      expect(declared(ROW, 'font-size')).toEqual(['14px']);
      expect(declared(ROW, 'line-height')).toEqual(['16.8px']);
      expect(declared(ROW, 'font-weight')).toEqual(['400']);
      expect(declared(ROW, 'color')).toEqual(['var(--blok-database-ink)']);
      expect(declared(ROW, 'border-radius')).toEqual(['var(--blok-radius-control)']);
      expect(declared(ROW, 'transition')).toEqual(['background-color 0.02s ease-in', 'none']);
      expect(database).toMatch(/@media \(hover: hover\) \{ \[data-blok-database-options-add-row\]:hover \{ background-color: var\(--blok-database-hover-bg\); \}/);
    });
  });

  // notion-motion.md Round 56 §7 and Notion's sortable list: the rows slide 200ms; the held row follows the
  // pointer over them, at full opacity, with only its own hover fill. Every row reads grabbing. No drop line.
  describe('option reorder', () => {
    it('slides the passed rows 200ms ease and moves the dragged one with the pointer at full opacity', () => {
      // The shared rules live in main.css: core popover rows sort too.
      const inMain = (selector: string, name: string): string[] =>
        [...main.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g)]
          .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
          .flatMap((rule) => [...rule[2].matchAll(new RegExp(`(?:^|[;\\s])${name} ?: ?([^;]+);`, 'g'))].map((m) => m[1].trim()));

      // The second is the reduced-motion none.
      expect(inMain('[data-blok-list-reorder-row]', 'transition')).toEqual(['transform 200ms ease', 'none']);
      expect(inMain('[data-blok-list-reorder-row][data-dragging]', 'transition')).toEqual(['none']);
      expect(inMain('[data-blok-list-reorder-row][data-dragging]', 'z-index')).toEqual(['1']);
      expect(inMain('[data-blok-list-reorder-row][data-dragging]', 'background-color')).toEqual([]);
      expect(inMain('[data-blok-list-reorder-row]', 'cursor')).toEqual(['grabbing']);
      expect(declared('[data-blok-database-select-option][data-dragging]', 'opacity')).toEqual([]);
    });

    it('draws no drop line', () => {
      expect(database).not.toContain('[data-drop-before]');
      expect(database).not.toContain('[data-drop-after]');
    });
  });
  describe('editor box (research/22 §4)', () => {
    // research/08 Motion: Notion's table cell editors mount at their final size and opacity.
    it('a table cell editor opens with no fade or scale, opened or not yet', () => {
      const TABLE = "[data-blok-popover][data-blok-popover-custom-class~='blok-database-table-cell-editor']";

      [`${TABLE} > [data-blok-popover-container]`, `${TABLE}:not([data-blok-popover-opened='true']) > [data-blok-popover-container]`].forEach((selector) => {
        expect(declared(selector, 'transition'), selector).toEqual(['none']);
        expect(declared(selector, 'transform'), selector).toEqual(['none']);
      });
    });

    // notion-spec-2 §19.22: Notion's peek value editors have no open motion either.
    it('a row page value editor opens with no fade or scale, opened or not yet', () => {
      const VALUE = "[data-blok-popover][data-blok-popover-custom-class~='blok-database-value-editor']";

      [`${VALUE} > [data-blok-popover-container]`, `${VALUE}:not([data-blok-popover-opened='true']) > [data-blok-popover-container]`].forEach((selector) => {
        expect(declared(selector, 'transition'), selector).toEqual(['none']);
        expect(declared(selector, 'transform'), selector).toEqual(['none']);
      });
    });

    const BOX = "[data-blok-popover-custom-class~='blok-database-cell-editor'] [data-blok-popover-container]";
    // More specific than the shared menu frame in popover-animation.css, which must not pad an editor.
    const ITEMS = "[data-blok-popover][data-blok-popover-custom-class~='blok-database-cell-editor'] [data-blok-popover-container] > [data-blok-popover-items]";

    it('is a floating card with the menu shadow and no padding of its own', () => {
      expect(declared(BOX, 'border-radius')).toEqual(['var(--blok-radius-surface)']);
      expect(declared(BOX, '--blok-popover-box-shadow')).toEqual(['var(--blok-database-cell-editor-shadow)']);
      expect(declared(BOX, 'padding')).toEqual(['0']);
      expect(declared(ITEMS, 'padding')).toEqual(['0']);
      expect(declared(`${ITEMS} > [data-blok-popover-item-html]`, 'margin')).toEqual(['0']);
    });

    it('is never capped below the viewport, so the date picker does not scroll', () => {
      expect(declared(BOX, '--max-height')).toEqual(['calc(100dvh - 2 * var(--blok-space-3))']);
    });

    it('takes the light menu shadow, and the dark database menu shadow in both dark blocks', () => {
      const values = [...database.matchAll(/--blok-database-cell-editor-shadow: ?([^;]+);/g)].map((m) => m[1].trim());

      expect(values).toEqual([
        'var(--blok-inline-toolbar-shadow)',
        'var(--blok-database-popover-shadow)',
        'var(--blok-database-popover-shadow)',
      ]);
    });

    it('pads every input 8px 9px on a 21px line, 39px tall at least', () => {
      expect(declared('[data-blok-database-cell-input]', 'padding')).toEqual(['var(--blok-space-2) var(--blok-space-2-25)']);
      expect(declared('[data-blok-database-cell-input]', 'line-height')).toEqual(['21px']);
      expect(declared('[data-blok-database-cell-input]', 'min-height')).toEqual(['39px']);
    });

    it('draws a number 38px tall and right-aligned', () => {
      expect(declared('[data-blok-database-cell-input="number"]', 'min-height')).toEqual(['38px']);
      expect(declared('[data-blok-database-cell-input="number"]', 'text-align')).toEqual(['end']);
    });

    it('keeps typed spaces in a text editor', () => {
      expect(declared('textarea[data-blok-database-cell-input]', 'white-space')).toEqual(['break-spaces']);
    });

    it('is 38px tall over a row page value, text and number alike (notion-spec §7)', () => {
      expect(declared("[data-blok-popover-custom-class~='blok-database-value-editor'] [data-blok-database-cell-input]", 'min-height'))
        .toEqual(['38px']);
    });

    // notion-motion.md Round 67 §3: a calendar card's Edit property › Text box is 240x38.
    it('is 38px tall at a calendar card\'s right-click point', () => {
      expect(declared("[data-blok-popover-custom-class~='blok-database-point-editor'] [data-blok-database-cell-input]", 'min-height'))
        .toEqual(['38px']);
    });
  });

  // Notion's picker, measured 2026-10-25 from its top-left: field 12/12, header 52, grid 74 (224 tall), first row 307.
  describe('date picker geometry', () => {
    it('pads the picker 12px, so the field box starts at 12/12', () => {
      expect(declared('[data-blok-database-date-editor]', 'padding')).toEqual(['var(--blok-menu-edge) var(--blok-menu-edge) var(--blok-menu-plate-inset)']);
      expect(declared('[data-blok-database-date-editor]', 'gap')).toEqual(['0']);
    });

    it('draws the field with the shared look on a 14px/16.8px line', () => {
      expect(declared('[data-blok-database-date-field]', 'border')).toEqual([]);
      expect(declared('[data-blok-database-date-field][data-blok-field]', 'font-size')).toEqual(['14px']);
      expect(declared('[data-blok-database-date-field][data-blok-field]', 'line-height')).toEqual(['16.8px']);
    });

    it('puts a 20px header 12px under the field and 2px over the grid', () => {
      expect(declared('[data-blok-database-date-header]', 'height')).toEqual(['20px']);
      expect(declared('[data-blok-database-date-header]', 'margin')).toEqual(['var(--blok-space-3) 0 var(--blok-space-0-5)']);
      expect(declared('[data-blok-database-date-header]', 'gap')).toEqual(['var(--blok-space-2)']);
    });

    it('labels the month 14px/21px at weight 500', () => {
      expect(declared('[data-blok-database-date-month]', 'font-weight')).toEqual(['500']);
      expect(declared('[data-blok-database-date-month]', 'line-height')).toEqual(['21px']);
    });

    it('draws the month arrows 20x20', () => {
      expect(declared('[data-blok-database-date-prev]', 'width')).toEqual(['20px']);
      expect(declared('[data-blok-database-date-prev]', 'height')).toEqual(['20px']);
    });

    it('lays the grid in 32px cells: weekday row 12px/18px, 28px day buttons centred', () => {
      expect(declared('[data-blok-database-date-grid] [role="row"]', 'grid-template-columns')).toEqual(['repeat(7, 32px)']);
      expect(declared('[data-blok-database-date-grid] [role="row"]', 'grid-auto-rows')).toEqual(['32px']);
      expect(declared('[data-blok-database-date-grid] [role="row"]', 'place-items')).toEqual(['center']);
      expect(declared('[data-blok-database-date-weekday]', 'line-height')).toEqual(['18px']);
      expect(declared('[data-blok-database-date-day]', 'width')).toEqual(['28px']);
      expect(declared('[data-blok-database-date-day]', 'height')).toEqual(['28px']);
    });

    it('starts the rows 4px under a 224px divider, one pixel apart, their text 12px in', () => {
      expect(declared('[data-blok-database-date-options]', 'margin-top')).toEqual(['var(--blok-space-1)']);
      expect(declared('[data-blok-database-date-options]', 'padding-top')).toEqual(['var(--blok-space-1)']);
      expect(declared('[data-blok-database-date-options]', 'gap')).toEqual(['var(--blok-space-0-25)']);
      expect(declared('[data-blok-database-date-options] > :not([data-blok-database-date-help-footer])', 'margin-inline')).toEqual(['calc(-1 * var(--blok-space-2))']);
    });

    it('puts Clear 9px under Remind, its line 5px above it', () => {
      const clear = '[data-blok-database-date-remind] + [data-blok-database-date-clear]';

      expect(declared(clear, 'margin-top')).toEqual(['var(--blok-space-2)']);
      expect(declared(`${clear}::before`, 'top')).toEqual(['calc(-1 * (var(--blok-space-1) + var(--blok-space-0-25)))']);
      expect(declared(`${clear}::before`, 'inset-inline')).toEqual(['var(--blok-space-2)']);
    });

    it('draws the help row line 4px under Clear, the row as wide as the others', () => {
      expect(declared('[data-blok-database-date-help-footer]', 'margin-top')).toEqual(['calc(var(--blok-space-1) - var(--blok-space-0-25))']);
      expect(declared('[data-blok-database-date-help-footer] > *', 'margin-inline')).toEqual(['calc(-1 * var(--blok-space-2))']);
      expect(declared('[data-blok-database-date-help]', 'gap')).toEqual(['var(--blok-space-2)']);
    });
  });

  // notion-spec-2 §21.3: a short file name's chip hugs its text; §18.1's long name filled the cell (184 of 200) and ends in "…".
  it('lets a lone file chip in a table cell hug a short name and shrink a long one to an ellipsis', () => {
    const CHIP = '[data-blok-database-table-cell][data-type="files"] [data-blok-database-file-chip]:only-child';

    const LINK = '[data-blok-database-table-cell][data-type="files"] [data-blok-database-file-chip] > [data-blok-database-cell-link]';

    expect(declared(CHIP, 'flex')).toEqual(['0 1 auto']);
    expect(declared(CHIP, 'min-width')).toEqual(['0']);
    expect(declared(LINK, 'text-overflow')).toEqual(['ellipsis']);
    expect(declared(LINK, 'min-width')).toEqual(['0']);
  });

  // research/08 (cell editor popovers) and research/22 §4: the select head is 39 tall, its hint 12/14.4 weight 500,
  // the option "⋯" 24x24. The status head (notion-spec-2 §18.3) is the same 38.5px field.
  describe('select, multi-select and status pickers', () => {
    it('give the head a 38.5px row, its content 12px in', () => {
      expect(declared(`${TABLE} [data-blok-database-select-editor] [data-blok-database-select-chips]`, 'padding')).toEqual(['var(--blok-database-picker-head-padding-block) var(--blok-space-3)']);
    });

    // notion-motion.md Round 9 "Multi-select cell editor": the input row is rounded 6 like the box.
    it('round the multi-select head like the card it sits flush in', () => {
      expect(declared(`${TABLE} [data-blok-database-select-editor="multiSelect"] [data-blok-database-select-chips]`, 'border-radius')).toEqual(['var(--blok-radius-surface)']);
    });

    // A box as tall as its text, so the gap tokens land on the text.
    it('draw the hint at weight 500 in a box as tall as its text', () => {
      expect(declared(`${TABLE} [data-blok-database-select-editor] [data-blok-database-select-hint]`, 'font-weight')).toEqual(['500']);
      expect(declared(`${TABLE} [data-blok-database-select-editor] [data-blok-database-select-hint]`, 'line-height')).toEqual(['normal']);
    });

    // Menu gap rules 7 and 4: the hint 10 under the head field, 9 over the first row, 12px in.
    it('pad the hint 10 under the head, 12px in and 9 over the rows', () => {
      expect(declared(`${TABLE} [data-blok-database-select-editor] [data-blok-database-select-hint]`, 'padding')).toEqual(['var(--blok-menu-header-label) var(--blok-space-3) var(--blok-menu-label-gap)']);
    });

    // Menu geometry: the handle is the row's 20px icon box, so the pill starts on 40.
    it('leave 8px between an option\'s handle and its pill', () => {
      expect(declared('[data-blok-database-select-option]', 'gap')).toEqual(['var(--blok-menu-icon-gap)']);
      expect(declared(`${TABLE} [data-blok-database-select-editor="select"] [data-blok-database-select-option]`, 'gap')).toEqual([]);
    });

    it('draw the option "⋯" 24x24', () => {
      expect(declared(`${TABLE} [data-blok-database-select-option-menu]`, 'width')).toEqual(['24px']);
      expect(declared(`${TABLE} [data-blok-database-select-option-menu]`, 'height')).toEqual(['24px']);
    });
  });

  // notion-spec-2 §18.3 (b1-status-dlg.txt): the table status picker is 240x289 with three groups.
  describe('status picker in a table cell', () => {
    const STATUS = `${TABLE} [data-blok-database-select-editor="status"]`;
    const HEADING = `${STATUS} [data-blok-database-select-list] > [data-blok-database-status-group-heading]`;
    const FOOTER = `${STATUS} [data-blok-database-select-edit-property]`;


    // notion-spec-2 §19.14: a hovered status row shows only its fill: no handle, no "⋯". The row keeps the shared 8 padding.
    it('puts each pill 8px into its row, under its group label, with no handle and no "⋯"', () => {
      expect(declared('[data-blok-database-select-editor="status"] [data-blok-database-select-option-menu]', 'display')).toEqual(['none']);
      expect(declared(`${STATUS} [data-blok-database-select-option]`, 'padding-inline')).toEqual([]);
      expect(declared('[data-blok-database-select-option]', 'padding')).toEqual(['0 var(--blok-menu-plate-pad)']);
      expect(declared('[data-blok-database-select-editor="status"] [data-blok-database-select-option-handle]', 'display')).toEqual(['none']);
    });

    // Menu geometry: the handle box starts on 12 and the "⋯" box ends on 12, the shared row padding.
    it.each(['select', 'multiSelect'])('puts the %s handle box and "⋯" box 8px into the row', (type) => {
      expect(declared(`${TABLE} [data-blok-database-select-editor="${type}"] [data-blok-database-select-option]`, 'padding-inline')).toEqual([]);
      expect(declared('[data-blok-database-select-option]', 'padding')).toEqual(['0 var(--blok-menu-plate-pad)']);
    });

    // notion-spec-2 §19.14: every Select row shows its drag handle at rest, as Multi-select's do.
    it('shows the Select and Multi-select drag handles at rest', () => {
      expect(declared('[data-blok-database-select-editor="select"] [data-blok-database-select-option-handle]', 'opacity')).toEqual(['1']);
      expect(declared('[data-blok-database-select-editor="multiSelect"] [data-blok-database-select-option-handle]', 'opacity')).toEqual(['1']);
    });

    // Menu gap rules 7, 4 and 5: a label 10 under the head, 9 over its row; a later group's line 9 under the row, 12 over its label.
    it('spaces the groups by the gap rules with 216px dividers 12px in', () => {
      expect(declared(HEADING, 'padding')).toEqual(['var(--blok-menu-header-label) 0 calc(var(--blok-menu-label-gap) - var(--blok-menu-row-gap))']);
      expect(declared(HEADING, 'margin-inline')).toEqual(['var(--blok-space-2)']);
      expect(declared(HEADING, 'font-weight')).toEqual(['500']);
      expect(declared(HEADING, 'line-height')).toEqual(['normal']);
      expect(declared(`${HEADING}:not(:first-child)`, 'margin-top')).toEqual(['calc(var(--blok-menu-group-line) - var(--blok-menu-row-gap))']);
      expect(declared(`${HEADING}:not(:first-child)`, 'padding-top')).toEqual(['var(--blok-menu-line-label)']);
      expect(declared(`${HEADING}:not(:first-child)`, 'border-top')).toEqual(['var(--blok-border-width-hairline) solid var(--blok-database-table-border)']);
    });

    it('ends with an "Edit property" row like the options: 28px, 4px in, primary ink, its own inset divider', () => {
      expect(declared(FOOTER, 'width')).toEqual(['calc(100% - var(--blok-space-2))']);
      expect(declared(FOOTER, 'margin')).toEqual(['var(--blok-space-1-25) var(--blok-space-1) var(--blok-space-1)']);
      expect(declared(FOOTER, 'border-radius')).toEqual(['var(--blok-radius-control)']);
      expect(declared(FOOTER, 'color')).toEqual(['var(--blok-database-ink)']);
      expect(declared(`${FOOTER}::before`, 'inset-inline')).toEqual(['var(--blok-space-2)']);
      // The label starts 40px into the box: 4 + 8 + a 20px icon + 8. The icon is one size in every picker.
      expect(declared('[data-blok-database-select-edit-property] svg', 'width')).toEqual(['20px']);
    });
  });

  // notion-spec-2 §18.3 (b2-person-dlg.txt): 240x162 with three people.
  describe('person picker', () => {
    const PERSON = `${TABLE} [data-blok-database-person-editor]`;

    it('keeps to 240 wide: the search input does not push the box wider', () => {
      expect(declared('[data-blok-database-person-search]', 'width')).toEqual(['0']);
    });

    it('gives the head a 38.5px row with the search 12px in', () => {
      expect(declared(`${PERSON} [data-blok-database-select-chips]`, 'padding')).toEqual(['var(--blok-database-picker-head-padding-block) var(--blok-space-3)']);
    });

    // Menu gap rules 7 and 4, as the select hint.
    it('puts the hint 12px in, 10 under the head and 9 over the rows', () => {
      expect(declared(`${PERSON} [data-blok-database-select-hint]`, 'padding')).toEqual(['var(--blok-menu-header-label) var(--blok-space-3) var(--blok-menu-label-gap)']);
      expect(declared(`${PERSON} [data-blok-database-select-hint]`, 'font-weight')).toEqual(['500']);
      expect(declared(`${PERSON} [data-blok-database-select-hint]`, 'line-height')).toEqual(['normal']);
    });

    it('lists 232px rows 4px in, 1px apart, avatar then name 8px after', () => {
      expect(declared(`${PERSON} [role="listbox"]`, 'padding')).toEqual(['0 var(--blok-menu-plate-inset) var(--blok-menu-plate-inset)']);
      expect(declared(`${PERSON} [role="listbox"]`, 'gap')).toEqual(['var(--blok-menu-row-gap)']);
      expect(declared('[data-blok-database-person-option]', 'padding')).toEqual(['0 var(--blok-menu-plate-pad)']);
      expect(declared('[data-blok-database-person-option]', 'gap')).toEqual(['var(--blok-menu-icon-gap)']);
    });
  });

  // notion-live-3 select-editor.png and multi-select-editor.png: the chip × inks 9x9; person-editor.png: about 7x7.
  // IconCross20 spans 9.25 of its 20 units with the stroke, so 20px draws 9 and 16px draws 7.
  describe('chip × in the pickers', () => {
    it('draws the Select and Multi-select chip × 20px, the person chip × 16px', () => {
      expect(declared('[data-blok-database-select-chip-remove] svg', 'width')).toEqual(['20px']);
      expect(declared('[data-blok-database-select-chip-remove] svg', 'height')).toEqual(['20px']);
      expect(declared('[data-blok-database-person-remove] svg', 'width')).toEqual(['16px']);
      expect(declared('[data-blok-database-person-remove] svg', 'height')).toEqual(['16px']);
    });

    // notion-motion.md Round 35 (r35-cell-select.raw, .png): the × sits in a 16 box 4px from the chip's end, so a
    // "Red" chip is 55.1 wide, not 57.1. Its ink stays 9px, at x 1250-1259 in both apps.
    it('boxes the Select chip × 16px, 4px from the chip end, with the same 9px ink', () => {
      expect(declared('[data-blok-database-select-chip-remove]', 'width')).toEqual(['16px']);
      expect(declared('[data-blok-database-select-chip-remove]', 'height')).toEqual(['16px']);
      expect(declared('[data-blok-database-select-chip-remove] svg', 'margin')).toEqual(['calc(-1 * var(--blok-space-0-5))']);
      expect(declared('[data-blok-database-select-chip]', 'padding-inline-end').at(-1)).toBe('var(--blok-space-1)');
    });

    // notion-motion.md Round 9 "Multi-select cell editor": the chip × and the option ⋯ round 6, not 4.
    it('rounds the small chip × and the option ⋯ 4px', () => {
      expect(declared('[data-blok-database-select-chip-remove]', 'border-radius')).toEqual(['var(--blok-radius-control-sm)']);
      expect(declared('[data-blok-database-select-option-menu]', 'border-radius')).toEqual(['var(--blok-radius-control-sm)']);
    });
  });

  // notion-motion.md Round 9 "Multi-select cell editor" (r9-multiselect-create.raw): the row sits 4px in,
  // "Create" starts at box x+12 and is 43 wide, the new chip starts at x+61.
  describe('Create row', () => {
    it('starts "Create" 8px into the row and the chip 6px after it', () => {
      expect(declared('[data-blok-database-select-create]', 'padding')).toEqual(['0 var(--blok-menu-plate-pad)']);
      expect(declared('[data-blok-database-select-create]', 'gap')).toEqual(['var(--blok-space-1-5)']);
    });
  });

  // notion-spec-2 §25.6: option rows 292 wide at box x + 4; ⋮⋮ at row x + 6, the pill at + 36, "›" ends 8 from the right;
  // both show at rest. The "+" ends 10 from the box's right.
  describe('Edit property options list', () => {
    const LIST = '[data-blok-database-options-editor]';

    // Menu geometry: the menu keeps 4 under the last row, so the list adds none; rows sit 1px apart.
    it('fills the submenu\'s width, its rows 4px in from the box', () => {
      expect(declared(LIST, 'width')).toEqual([]);
      expect(declared(LIST, 'padding')).toEqual([]);
      expect(declared(LIST, 'gap')).toEqual(['var(--blok-menu-row-gap)']);
    });

    // Menu geometry: ⋮⋮ is the 20px icon box on 12, the pill starts on 40, "›" ends on 12.
    it('shows the ⋮⋮ and "›" at rest and places the pill and "›" on the shared row edges', () => {
      expect(declared(`${LIST} [data-blok-database-select-option-handle]`, 'opacity')).toEqual(['1']);
      expect(declared(`${LIST} [data-blok-database-select-option-menu]`, 'opacity')).toEqual(['1']);
      expect(declared(`${LIST} [data-blok-database-select-option-label]`, 'margin-inline-start')).toEqual([]);
      expect(declared(`${LIST} [data-blok-database-select-option]`, 'padding-inline-end')).toEqual([]);
      expect(declared(`[dir="rtl"] ${LIST} [data-blok-database-select-option-menu] svg`, 'transform')).toEqual(['scaleX(-1)']);
    });

    it('starts "Options" on 12 and ends its "+" on 12', () => {
      expect(declared(`${LIST} [data-blok-database-options-heading]`, 'padding-inline')).toEqual(['var(--blok-menu-plate-pad)']);
    });

    // notion-motion.md Round 9 (r9-editprop-flyout.raw), Select only: "Options" text at box y+51.8 and its "+" at y+49,
    // 5px above Blok's; the option text at box x+40, so the 6px-padded pill starts 2px after the ⋮⋮ slot.
    const SELECT = '[data-blok-database-options-editor="select"]';

    // Menu gap rules 5 and 4: "Options" opens a labeled group, its text 12 under the line and 9 over its first row.
    // The "+" centres on the text's line without making it taller.
    it('puts "Options" 12 under the line and 9 over its rows, the "+" centred on it', () => {
      expect(declared('[data-blok-database-options-editor] > [data-blok-database-options-heading]:first-child', 'padding-block')).toEqual(['calc(var(--blok-menu-line-label) - var(--blok-menu-line-clear)) calc(var(--blok-menu-label-gap) - var(--blok-menu-row-gap))']);
      expect(declared('[data-blok-database-options-editor] > [data-blok-database-options-heading]:first-child', 'line-height')).toEqual(['normal']);
      expect(declared('[data-blok-database-options-editor] > [data-blok-database-options-heading] > [data-blok-database-options-add]', 'margin-block')).toEqual(['calc((1lh - var(--blok-space-5)) / 2)']);
      expect(declared(`${SELECT} [data-blok-database-options-heading]`, 'padding-block')).toEqual([]);
    });

    // Menu geometry: 4 plate + 8 padding + 20 handle box + 8 gap puts the pill on 40 with no extra margin.
    it('starts a Select option\'s pill at box x+40', () => {
      expect(declared(`${SELECT} [data-blok-database-select-option-label]`, 'margin-inline-start')).toEqual([]);
    });

    // notion-motion.md Round 10 "Edit property flyout, Multi-select": "Options" at (12,51.8), "+" at (270,49), chip box at x 34.
    const MULTI = '[data-blok-database-options-editor="multiSelect"]';

    it('places Multi-select\'s "Options", "+" and chips as Select\'s', () => {
      expect(declared(`${MULTI} [data-blok-database-options-heading]`, 'padding-block')).toEqual([]);
      expect(declared(`${MULTI} [data-blok-database-select-option-label]`, 'margin-inline-start')).toEqual([]);
    });

    // notion-motion.md Round 10 "Edit property flyout, Status": 300x207. Labels at x 16, y 16.8 / 83.8 / 149.8,
    // each "+" at x 264 level with its label; rows at y 43 / 109 / 175; handle at x 14, chip at x 38.
    const STATUS = '[data-blok-database-options-editor="status"]';

    it('places the Status group labels on the gap rules', () => {
      const LATER = `${STATUS} > [data-blok-database-options-heading]:not(:first-child)`;

      // Menu gap rule 3: where the list opens its own menu, the first label sits 10 from the top.
      expect(declared(`[data-blok-popover-items] > [data-blok-popover-item-html]:first-child > ${STATUS} > [data-blok-database-options-heading]:first-child`, 'padding-block-start'))
        .toEqual(['calc(var(--blok-menu-label-top) - var(--blok-menu-plate-inset))']);
      // Menu gap rule 5: every later group starts with a line 9 under the last row, its label 12 under the line, 9 over its row.
      expect(declared(LATER, 'margin')).toEqual(['calc(var(--blok-menu-group-line) - var(--blok-menu-row-gap)) var(--blok-menu-plate-pad) 0']);
      expect(declared(LATER, 'padding')).toEqual(['var(--blok-menu-line-label) 0 calc(var(--blok-menu-label-gap) - var(--blok-menu-row-gap))']);
      expect(declared(LATER, 'border-top')).toEqual(['var(--blok-border-width-hairline) solid var(--blok-database-table-border)']);
    });

    // Menu geometry: the Status handle box on 12, the chip on 40, the menu's own 4 under the last row.
    it('places the Status handle and chip on the shared row edges, and adds no space under the last row', () => {
      expect(declared(`${STATUS} [data-blok-database-select-option]`, 'padding-inline-start')).toEqual([]);
      expect(declared(`${STATUS} [data-blok-database-select-option-label]`, 'margin-inline-start')).toEqual([]);
      expect(declared(STATUS, 'padding-block-end')).toEqual([]);
    });

    // Notion's "DEFAULT" sits right before the chevron, 12/16.8 weight 500. Its gray fails AA, so the ink stays secondary.
    it('puts the Default tag before the chevron', () => {
      expect(declared('[data-blok-database-option-default]', 'margin-inline-start')).toEqual(['auto']);
      expect(declared('[data-blok-database-option-default]', 'font-weight')).toEqual(['500']);
      expect(declared('[data-blok-database-option-default]', 'line-height')).toEqual(['16.8px']);
      expect(declared('[data-blok-database-option-default]', 'text-transform')).toEqual([]);
      expect(declared('[data-blok-database-option-default]', 'align-self')).toEqual(['center']);
      expect(declared('[data-blok-database-option-default]', 'color')).toEqual(['var(--blok-database-ink-secondary)']);
    });
  });

  // notion-motion.md Round 87 §1 #5 (r87-n-numfmt-long.raw): the value starts 16 after the label and a 16 chevron sits 6 after it.
  describe('Edit property value rows', () => {
    const FLYOUT = "[data-blok-popover][data-blok-popover-custom-class~='blok-database-edit-property'] > [data-blok-popover-container]";

    it('starts the value 16 after the label', () => {
      expect(declared(`${FLYOUT} [data-blok-popover-item-value]`, 'padding-inline-start')).toEqual(['var(--blok-space-4)']);
    });

    // Round 88 §1 #9: Notion's › ink is 5.6x10 in the 16 box; the Keyline chevron draws 5.7x9.9 at 24, centred over it.
    it('draws a 16 chevron box 6 after the value, flush with the row end, with the glyph at 24', () => {
      const CHEVRON = `${FLYOUT} [data-blok-popover-item-value] + [data-blok-popover-item-icon-chevron-right]`;

      expect(declared(CHEVRON, 'width')).toEqual(['var(--blok-database-chevron-box)']);
      expect(declared(CHEVRON, '--blok-database-chevron-box')).toEqual(['16px']);
      expect(declared(CHEVRON, '--blok-database-chevron-size')).toEqual(['24px']);
      expect(declared(CHEVRON, 'margin-inline')).toEqual(['var(--blok-space-1-5) 0']);
      expect(declared(`${CHEVRON} svg`, 'width')).toEqual(['var(--blok-database-chevron-size)']);
      expect(declared(`${CHEVRON} svg`, 'height')).toEqual(['var(--blok-database-chevron-size)']);
      expect(declared(`${CHEVRON} svg`, 'margin')).toEqual(['calc((var(--blok-database-chevron-box) - var(--blok-database-chevron-size)) / 2)']);
    });
  });

  // notion-motion.md Round 10 "Edit property flyout": opacity only, no scale.
  it('fades the Edit property flyout with no scale', () => {
    expect(declared("[data-blok-popover][data-blok-popover-custom-class~='blok-database-edit-property'] > [data-blok-popover-container]", 'transform')).toEqual(['none']);
  });

  // notion-motion.md Round 16 §5, §8: "Calculate ›", the board's and the timeline's "Count ›" fade in with no scale.
  it('fades calculation submenus with no scale', () => {
    expect(declared("[data-blok-popover][data-blok-nested][data-blok-popover-custom-class~='blok-database-calc-menu'] > [data-blok-popover-container]", 'transform')).toEqual(['none']);
    expect(declared("[data-blok-popover][data-blok-popover-custom-class~='blok-database-calc-menu'] [data-blok-popover][data-blok-nested] > [data-blok-popover-container]", 'transform')).toEqual(['none']);
  });

  // A submenu of a database menu fades out over 200ms; the shared 120ms display step would cut it short.
  it('keeps a database submenu painted for its whole 200ms fade', () => {
    expect(declared("[data-blok-popover][data-blok-popover-custom-class~='blok-database-menu'] [data-blok-popover][data-blok-nested][popover]", 'transition'))
      .toEqual(['display 200ms allow-discrete, overlay 200ms allow-discrete']);
  });

  // notion-motion.md Round 10 "List view row menu anchor": the handle menu scales in from its centre.
  it('scales the row handle menu from its centre', () => {
    expect(declared("[data-blok-popover][data-blok-popover-custom-class~='blok-database-handle-menu'] > [data-blok-popover-container]", 'transform-origin')).toEqual(['center']);
  });

  // notion-motion.md Round 55 §4: the date picker's Remind menu rows are 28 tall, 29 apart.
  it('spaces the Remind menu rows 1px apart', () => {
    expect(declared('[data-blok-database-date-remind-menu]', 'row-gap')).toEqual(['var(--blok-space-0-25)']);
  });

  // notion-motion.md Round 55 §5: the peek mode menu grows from the top centre (origin 110px 0 on 220 wide).
  it('scales the peek mode menu from its top centre', () => {
    expect(declared("[data-blok-popover][data-blok-popover-custom-class~='blok-database-peek-mode-menu'] > [data-blok-popover-container]", 'transform-origin')).toEqual(['top center']);
  });

  // notion-motion.md Round 62 §1: the Move to picker scales 0.96 → 1 from its centre.
  it('scales the Move to picker from its centre', () => {
    expect(declared("[data-blok-popover][data-blok-popover-custom-class~='blok-database-move-menu'] > [data-blok-popover-container]", 'transform-origin')).toEqual(['center']);
  });

  // Table full screen sets `role` on its host. Chrome then restyles every descendant that
  // could match a rule's subject under a `[role…]` ancestor; every block carries a test id.
  it('keys no rule under a role ancestor on a test id or a bare `*`', () => {
    const selectors = [...database.matchAll(/([^{}@;]+?)\s*\{/g)]
      .flatMap((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()));
    const broad = selectors.filter((selector) => {
      const role = selector.search(/\[role[\]=~]/);
      const subject = selector.slice(role).match(/\]\s*[ >+~]\s*(.*)$/)?.[1] ?? '';

      return role >= 0 && /^(\*|\[data-blok-testid[^\]]*\]|[^[]*:is\([^)]*data-blok-testid[^)]*\))$/.test(subject.split(/\s*[ >+~]\s*(?![^(]*\))/).at(-1) ?? '');
    });

    expect(broad).toEqual([]);
  });

  // notion-motion.md Round 62 §1: result titles are 14/16.8.
  describe('Move to picker', () => {
    const MOVE = "[data-blok-popover][data-blok-popover-custom-class~='blok-database-move-menu']";

    it('sets the result title and path lines at 16.8px', () => {
      expect(declared(`${MOVE} [role='option'] > div > :is([data-blok-page-picker-line], [data-blok-page-picker-path])`, 'line-height')).toEqual(['16.8px']);
    });

    // Round 62 §1: core caps menus at 400.
    it('keeps the box 453 tall until a query', () => {
      const REST = "[data-blok-popover][data-blok-popover-custom-class~='blok-database-move-menu']:not([data-blok-database-move-searched])";

      expect(declared(`${REST} > [data-blok-popover-container]`, 'height')).toEqual(['453px']);
      expect(declared(`${MOVE} > [data-blok-popover-container]`, '--max-height')).toEqual(['453px']);
    });

    // Round 62 §1: a Workspace row's 20 chevron, then its 16 icon and its 14/21 title; a level is 14 further in.
    describe('Workspace tree', () => {
      const TREE_ROW = "[data-blok-popover][data-blok-popover-custom-class~='blok-database-move-menu']:not([data-blok-database-move-searched]) [role='option'][data-blok-page-picker-tree-row]";
      const CHEVRON = `${MOVE} [data-blok-testid='page-picker-tree-chevron']`;

      it('starts each level 14px further in', () => {
        expect(declared(TREE_ROW, 'padding-inline-start')).toEqual(['calc(var(--blok-menu-plate-pad) + var(--blok-space-3-5) * var(--blok-page-picker-depth, 0))']);
        expect(declared(TREE_ROW, 'min-height')).toEqual(['var(--blok-menu-row)']);
        expect(declared(TREE_ROW, 'padding-block')).toEqual(['0']);
        expect(declared(TREE_ROW, 'gap')).toEqual(['0']);
        expect(declared(TREE_ROW, 'align-items')).toEqual(['center']);
        expect(declared(`${TREE_ROW} > div > :is([data-blok-page-picker-line], [data-blok-page-picker-path])`, 'line-height')).toEqual(['21px']);
      });

      it('puts the 20 chevron, then the 16 icon 3px after it, then the title 7px after that', () => {
        expect(declared(CHEVRON, 'width')).toEqual(['20px']);
        expect(declared(CHEVRON, 'height')).toEqual(['20px']);
        expect(declared(CHEVRON, 'margin-inline-end')).toEqual(['var(--blok-space-0-75)']);
        expect(declared(CHEVRON, 'border-radius')).toEqual(['var(--blok-radius-control-sm)']);
        expect(declared(CHEVRON, 'color')).toEqual(['var(--blok-database-table-header-icon)']);
        // notion-motion.md Round 65 §3: IconChevronRight20 at 20 paints Notion's 4.5 x 8 open chevron.
        expect(declared(`${CHEVRON} svg`, 'width')).toEqual(['20px']);
        expect(declared(`${TREE_ROW} [data-blok-page-picker-icon]`, 'width')).toEqual(['16px']);
        expect(declared(`${TREE_ROW} [data-blok-page-picker-icon]`, 'height')).toEqual(['16px']);
        expect(declared(`${TREE_ROW} [data-blok-page-picker-icon]`, 'margin-inline-end')).toEqual(['var(--blok-space-1-75)']);
      });

      // page-picker.ts plays the 0.2s turn on `rotate` (Round 65 §3), so no transition is declared.
      it('turns the chevron 90° while the row is open', () => {
        expect(declared(`${CHEVRON} svg`, 'transition')).toEqual([]);
        expect(declared(`${MOVE} [data-blok-page-picker-expanded='true'] [data-blok-testid='page-picker-tree-chevron'] svg`, 'rotate')).toEqual(['90deg']);
        expect(declared(`[dir="rtl"] ${CHEVRON} svg`, 'transform')).toEqual(['scaleX(-1)']);
        // `rotate` applies after the flip, so the RTL turn is the other way to point down.
        expect(declared(`[dir="rtl"] ${MOVE} [data-blok-page-picker-expanded='true'] [data-blok-testid='page-picker-tree-chevron'] svg`, 'rotate')).toEqual(['-90deg']);
      });
    });

    it('types the query at 14/20', () => {
      expect(declared(`${MOVE} [data-blok-field] input`, 'font-size')).toEqual(['14px']);
      expect(declared(`${MOVE} [data-blok-field] input`, 'line-height')).toEqual(['20px']);
    });
  });

  // notion-spec-2 §18.3 (b4-rel-dlg.txt): head 33 tall, "Select a page" 16px in, rows 544x32 one pixel apart.
  describe('relation picker in a table cell', () => {
    const REL = '[data-blok-database-relation-editor]';

    // Menu geometry: the search is a tinted 28px field 12 in from the box's top and sides, its text 6 inside.
    it('draws the search as a 28px tinted field 12 in from the box', () => {
      expect(declared('[data-blok-database-relation-search-bar]', 'min-height')).toEqual(['var(--blok-menu-field)']);
      expect(declared('[data-blok-database-relation-search-bar]', 'margin')).toEqual(['var(--blok-menu-edge) var(--blok-menu-edge) 0']);
      expect(declared('[data-blok-database-relation-search-bar]', 'padding-inline')).toEqual(['calc(var(--blok-menu-field-pad) + var(--blok-border-width-hairline))']);
      expect(declared('[data-blok-database-relation-search-bar]', 'background-color')).toEqual(['var(--blok-database-panel-input-bg)']);
      expect(declared('[data-blok-database-relation-search-bar]', 'box-shadow')).toEqual([]);
      expect(declared(`${REL} [data-blok-database-relation-search-bar] [data-blok-database-relation-search]`, 'padding')).toEqual(['0']);
    });

    // Menu gap rules 6 and 4: 18 under the search, 9 over the first row.
    it('puts "Select a page" on the 12 content edge, 18 under the search', () => {
      expect(declared('[data-blok-database-relation-heading]', 'padding')).toEqual(['var(--blok-menu-search-label) var(--blok-menu-edge) var(--blok-menu-label-gap)']);
      expect(declared('[data-blok-database-relation-heading]', 'padding-inline-start')).toEqual([]);
      expect(declared('[data-blok-database-relation-heading]', 'line-height')).toEqual(['normal']);
    });

    // Menu gap rule 5: "Select more" starts a later group, so a line sits 9 under the last row and 12 over the label.
    // Menu geometry: the last row sits 4 from the bottom, linked or not.
    it('starts "Select more" with a line, 9 and 12 from it, and keeps 4 at the bottom', () => {
      const LINKED = `${REL}:has([role="listbox"] > [data-blok-database-relation-heading])`;
      const MORE = `${REL} [role="listbox"] > [data-blok-database-relation-heading]`;

      expect(declared(`${LINKED} [data-blok-database-relation-head] > [data-blok-database-relation-heading]`, 'padding-bottom')).toEqual([]);
      expect(declared(MORE, 'padding-block')).toEqual(['calc(var(--blok-menu-group-line) - var(--blok-menu-row-gap) + var(--blok-border-width-hairline) + var(--blok-menu-line-label)) calc(var(--blok-menu-label-gap) - var(--blok-menu-row-gap))']);
      expect(declared(`${MORE}::before`, 'top')).toEqual(['calc(var(--blok-menu-group-line) - var(--blok-menu-row-gap))']);
      expect(declared(`${MORE}::before`, 'inset-inline')).toEqual(['var(--blok-menu-plate-pad)']);
      expect(declared(`${LINKED} [data-blok-database-relation-head] ~ [role="listbox"]`, 'padding-bottom')).toEqual([]);
    });

    it('lists 28px rows 4px in, 1px apart, titles at weight 500', () => {
      const LIST = `${REL} [data-blok-database-relation-head] ~ [role="listbox"]`;

      expect(declared(LIST, 'padding')).toEqual(['0 var(--blok-menu-plate-inset) var(--blok-menu-plate-inset)']);
      expect(declared(LIST, 'gap')).toEqual(['var(--blok-menu-row-gap)']);
      expect(declared(`${LIST} [data-blok-database-relation-option]`, 'min-height')).toEqual(['var(--blok-menu-row)']);
      expect(declared(`${LIST} [data-blok-database-relation-option]`, 'padding')).toEqual(['0 var(--blok-menu-plate-pad)']);
      expect(declared(`${LIST} [data-blok-database-relation-option]`, 'font-weight')).toEqual(['500']);
    });

    // notion-spec-2 §22.2: a page row highlights rgba(55,53,47,0.06) at radius 4; the create row rgba(33,27,23,0.051) at radius 6.
    it('highlights a page row and the create row with Notion\'s two fills and radii', () => {
      const LIST = `${REL} [data-blok-database-relation-head] ~ [role="listbox"]`;

      expect(declared(`${LIST} [data-blok-database-relation-option][data-active]`, 'background-color')).toEqual(['var(--blok-database-add-hover-bg)']);
      expect(colors).toContain('--blok-database-add-hover-bg: rgba(55, 53, 47, 0.06)');
      expect(declared(`${LIST} [data-blok-database-relation-option]`, 'border-radius')).toEqual(['var(--blok-radius-control)']);
      expect(declared('[data-blok-database-relation-create][data-active]', 'background-color')).toEqual(['var(--blok-database-hover-bg)']);
      expect(declared('[data-blok-database-relation-create]', 'border-radius')).toEqual(['var(--blok-radius-control)']);
    });
  });

  // notion-spec-2 §22.3: a 24x24 "⋯" at radius 6, a 200x94 menu with 28px rows 29px apart, a 364px Rename field.
  describe('table file menu', () => {
    it('rounds the "⋯" 4px, 2px inside its 6px row, and tints it in 0.02s', () => {
      expect(declared('[data-blok-database-file-menu]', 'border-radius')).toEqual(['var(--blok-radius-control-sm)']);
      expect(declared('[data-blok-database-file-menu]', 'transition')).toEqual(['background-color 0.02s ease-in']);
    });

    it('spaces the menu rows 1px apart', () => {
      expect(declared('[data-blok-database-file-actions]', 'gap')).toEqual(['var(--blok-space-0-25)']);
    });

    it('draws the Rename field 364px wide', () => {
      expect(declared('[data-blok-database-file-rename-box] > [data-blok-database-file-rename]', 'width')).toEqual(['364px']);
    });
  });

  // notion-spec §7, scratchpad n/11-status.png and n/12-select.png: text, pills and headings start 12px into the box.
  describe('select and status pickers over a row page value', () => {
    const VALUE = "[data-blok-popover-custom-class~='blok-database-value-editor']";

    it('gives the search head a 39px row with its text 12px in', () => {
      expect(declared(`${VALUE} [data-blok-database-select-chips]`, 'min-height')).toEqual(['39px']);
      expect(declared(`${VALUE} [data-blok-database-select-chips]`, 'padding')).toEqual(['var(--blok-space-1) var(--blok-space-3)']);
    });

    it('starts the hint 12px in, level with the group headings', () => {
      expect(declared(`${VALUE} [data-blok-database-select-hint]`, 'padding-inline')).toEqual(['var(--blok-space-3)']);
    });

    it('starts each option row 8px in, so a status pill sits under its heading', () => {
      expect(declared(`${VALUE} [data-blok-database-select-option]`, 'padding-inline-start')).toEqual([]);
      expect(declared('[data-blok-database-select-option]', 'padding')).toEqual(['0 var(--blok-menu-plate-pad)']);
    });

    // Menu geometry: the row's 8px gap alone sits between the handle box and the pill, so the pill starts on 40.
    it('shows a select option\'s handle at rest, 8px before its pill', () => {
      expect(declared(`${VALUE} [data-blok-database-select-option-handle]`, 'opacity')).toEqual(['1']);
      expect(declared(`${VALUE} [data-blok-database-select-option-handle]`, 'margin-inline-end')).toEqual([]);
    });

    // n/11-status.png: groups 73px apart, each divider 12px short of both sides.
    it('spaces the status groups like Notion, with inset dividers', () => {
      const LIST = `${VALUE} [data-blok-database-select-editor="status"] [data-blok-database-select-list]`;
      const HEADING = `${LIST} > [data-blok-database-status-group-heading]`;
      const DIVIDED = `${HEADING}:not(:first-child)`;

      expect(declared(HEADING, 'padding-block')).toEqual(['var(--blok-space-2-25) var(--blok-space-2)']);
      expect(declared(HEADING, 'padding-inline')).toEqual(['0']);
      expect(declared(HEADING, 'margin-inline')).toEqual(['var(--blok-space-2)']);
      expect(declared(DIVIDED, 'padding-block-start')).toEqual(['var(--blok-space-2-75)']);
      expect(declared(DIVIDED, 'margin-block-start')).toEqual(['var(--blok-space-2-25)']);
    });

    // n/18-status-hover.png: a hovered status row shows only its fill. Options are edited in Edit property.
    it('gives a status row no edit button', () => {
      expect(declared('[data-blok-database-select-editor="status"] [data-blok-database-select-option-menu]', 'display')).toEqual(['none']);
    });
  });

  it('keeps the title weight (500) in the title editor, in a 38px one-line box (feel T19)', () => {
    expect(declared('[data-blok-database-cell-input="title"]', 'font-weight')).toEqual(['500']);
    expect(declared('[data-blok-database-cell-input="title"]', 'min-height')).toEqual(['38px']);
  });

  // notion-spec-2 §19.17, §20.13 (notion-live-3/files-editor.png): with a file the box is 4 + 28 + 9 + 28 + 4 = 73 tall.
  // A 1px line sits 4px under the file rows, inset 12px from the box; the grip is a 20x24 box.
  describe('Files box in a table', () => {
    const BOX = '[data-blok-database-files-editor][data-layout="table"]';

    // Menu geometry: first and last plates sit 4 from the box, with or without a file.
    it('pads the box 4px', () => {
      expect(declared(BOX, 'padding')).toEqual(['var(--blok-menu-plate-inset)']);
      expect(declared(`${BOX}:has([data-blok-database-file-row])`, 'padding')).toEqual([]);
    });

    // Menu gap rule 2: the line keeps 4 from the 28px file row and 4 from the add row.
    it('draws a 1px line between the files and "Add a file or image", 4px from each', () => {
      const line = `${BOX} [data-blok-database-files-list]:not(:empty)::after`;

      expect(declared(line, 'height')).toEqual(['var(--blok-border-width-hairline)']);
      expect(declared(line, 'margin')).toEqual(['var(--blok-menu-line-clear) var(--blok-space-2)']);
      expect(declared(line, 'background-color')).toEqual(['var(--blok-database-confirm-divider)']);
    });

    it('draws the grip as a 20x24 box with its ⋮⋮ in the add row\'s icon ink', () => {
      const grip = '[data-blok-database-file-grip]';

      expect(declared(grip, 'width')).toEqual(['20px']);
      expect(declared(grip, 'height')).toEqual(['24px']);
      expect(declared(grip, 'color')).toEqual(['var(--blok-database-table-header-icon)']);
      expect(declared(grip, 'cursor')).toEqual(['grab']);
    });
  });

  // notion-motion.md Round 9 "View settings sub-pages": Back at y+14, the title 8px after it.
  // Menu geometry: Back starts on 12 and the × ends on 12, the shared header padding; Back takes no pull.
  describe('view settings sub-page header', () => {
    const HEADER = '[data-blok-database-panel][data-docked] > [data-blok-database-panel-header]:has(> [data-blok-database-panel-back])';

    it('drops 7px and puts Back on 12, the title 8px after it, the × ending on 12', () => {
      expect(declared(HEADER, 'margin-block-start')).toEqual(['var(--blok-space-1-75)']);
      expect(declared(HEADER, 'padding-inline')).toEqual([]);
      expect(declared('[data-blok-database-panel-header]', 'padding')).toEqual(['0 var(--blok-menu-plate-pad)']);
      expect(declared('[data-blok-database-panel-back]', 'margin-inline-start')).toEqual([]);
      expect(declared(HEADER, 'gap')).toEqual(['var(--blok-space-2)']);
    });
  });

  // research/26 §2: More templates and Link to existing data source are 32 tall; the tile rows keep their 44.
  it('creation panel plain rows are 32 tall', () => {
    expect(declared('[data-blok-database-new-database-list] > [data-blok-database-panel-row]:not([data-blok-database-panel-tiled])', 'min-height')).toEqual(['32px']);
  });

  // research/26 §2: the docked "New database" panel keeps its own glyphs: a 16px plus, tinted 17px template glyphs.
  describe('docked panel glyphs', () => {
    const OWN = '[data-blok-database-panel][data-docked]:not([data-blok-database-creation-panel]) [data-blok-database-panel-icon]';

    // notion-motion.md Round 81 §2 (r81-n-tb-view_settings.raw): the glyphs paint rgb(56, 56, 54); dark 230 (r81-n-ca-view_settings-dark.raw).
    it('paint View settings glyphs 20px in the strong glyph grey, and leave the creation panel alone', () => {
      expect(declared(OWN, 'color')).toEqual(['var(--blok-database-peek-glyph-strong)']);
      expect(declared(`${OWN} svg`, 'width')).toEqual(['20px']);
      expect(declared('[data-blok-database-panel][data-docked] [data-blok-database-panel-icon]', 'color')).toEqual([]);
    });
  });

  // notion-motion.md Round 9 (r9-vs-filter.raw, r9-vs-sort.raw): the empty Filter and Sort pages put the search box
  // 266x28 at x+12, y+54, the first option at y+94, options on a 29px step with the name at x+44.
  describe('view settings property picker page', () => {
    const PAGE = '[data-blok-database-panel-page="pick"]';

    it('drops the search box to y+54 and the first option 12 under it, as every View settings search', () => {
      const SEARCH_THEN_LIST = '[data-blok-database-panel][data-docked]:not([data-blok-database-creation-panel]) > [data-blok-database-panel-input] + :is([data-blok-database-picker-list], [data-blok-database-property-picker-list])';

      expect(declared(`${PAGE} > [data-blok-database-panel-input]`, 'margin-block-start')).toEqual(['15px']);
      expect(declared(`${PAGE} > [data-blok-database-property-picker-list]`, 'margin-block-start')).toEqual([]);
      expect(declared(SEARCH_THEN_LIST, 'margin-block-start')).toEqual(['calc(var(--blok-menu-search-gap) - var(--blok-space-1))']);
    });

    // Menu geometry: every panel row is a plate 1px from the next, its icon box on 12 and its name on 40.
    it('steps the options 29px and starts their names on 40', () => {
      expect(declared('[data-blok-database-panel-row] + [data-blok-database-panel-row]', 'margin-block-start')).toEqual(['var(--blok-menu-row-gap)']);
      expect(declared(`${PAGE} [data-blok-database-property-picker-list] > [data-blok-database-panel-row]:has(> [data-blok-database-panel-icon])`, 'padding-inline-start')).toEqual([]);
      expect(declared('[data-blok-database-panel-icon]:not([data-blok-database-starter-tile])', 'inline-size')).toEqual(['var(--blok-menu-icon-box)']);
    });

    // notion-motion.md Round 10 "Group by list": "None" has no icon and keeps its text at x+12.
    it('keeps a row with no icon at the panel row padding', () => {
      expect(declared(`${PAGE} [data-blok-database-property-picker-list] > [data-blok-database-panel-row]`, 'padding-inline-start')).toEqual([]);
    });
  });

  // notion-motion.md Round 9 (r9-vs-propvis.raw): in a 274 row at x+8, ⋮⋮ at x+12, the glyph at x+36.4,
  // the name at x+62 and the 24px eye at x+250.
  describe('Property visibility rows', () => {
    const PAGE = '[data-blok-database-panel-page="properties"]';

    // Menu geometry: the row is a plate 4 in; ⋮⋮ starts on 12 and the eye ends on 12.
    it('puts ⋮⋮ 8px into the row and leaves 8px after the eye', () => {
      expect(declared(`${PAGE} [data-blok-database-panel-list-item]`, 'padding-inline')).toEqual(['var(--blok-menu-plate-pad)']);
      expect(declared(`${PAGE} [data-blok-database-panel-list-item]`, 'margin-inline')).toEqual([]);
    });

    it('puts the glyph 6px after ⋮⋮ and the name 6px after the glyph', () => {
      expect(declared(`${PAGE} [data-blok-database-property-visibility-row]`, 'padding-inline')).toEqual(['var(--blok-space-1-5) 0']);
      expect(declared(`${PAGE} [data-blok-database-property-visibility-row]`, 'gap')).toEqual(['var(--blok-space-1-5)']);
    });

    // notion-motion.md Round 35 (r35-propvis.raw): "Hidden in table" text sits 12.3 under the last shown row, not the 18 + 6.8 the first header gets.
    it('pulls the Hidden header 6px under the shown list', () => {
      expect(declared(`${PAGE} [data-blok-database-panel-list] + [data-blok-database-property-visibility-header]`, 'margin-block-start')).toEqual(['var(--blok-space-1-5)']);
    });
  });

  // notion-motion.md Round 10 "Add sort picker", "Filter by picker", "Add filter picker": the search box at (12,12),
  // the first row at y 52, rows 29 apart, a glyph centred at x 26 (Notion's 19.2px at 16.4), the name at x 44.
  describe('Sort and Filter property pickers', () => {
    const PAGE = '[data-blok-database-panel-page="picker"]';

    it('drops the search box to y 12 and the first row to y 52', () => {
      expect(declared(`${PAGE} > [data-blok-database-panel-input]`, 'margin-block-start')).toEqual(['var(--blok-space-2)']);
      expect(declared(`${PAGE} > [data-blok-database-picker-list]`, 'margin-block-start')).toEqual(['var(--blok-space-2)']);
    });

    // Menu geometry: rows 1px apart, the 20px glyph box on 12, the name on 40.
    it('steps the rows 29px with a 20px glyph on 12 and the name on 40', () => {
      expect(declared('[data-blok-database-panel-row] + [data-blok-database-panel-row]', 'margin-block-start')).toEqual(['var(--blok-menu-row-gap)']);
      expect(declared(`${PAGE} [data-blok-database-picker-list] > [data-blok-database-panel-row]:has(> [data-blok-database-panel-icon])`, 'padding-inline-start')).toEqual([]);
      expect(declared(`${PAGE} [data-blok-database-panel-icon] svg`, 'width')).toEqual(['20px']);
      expect(declared(`${PAGE} [data-blok-database-panel-icon] svg`, 'height')).toEqual(['20px']);
    });
  });

  // notion-motion.md Round 17 §5: the sort rule's direction list is 180x65, rows 172x28 29px apart.
  describe('sort rule flyouts', () => {
    it('steps the rows 29px, the panel rows\' own step', () => {
      expect(declared('[data-blok-database-panel-page="sort-flyout"] > [data-blok-database-panel-row] + [data-blok-database-panel-row]', 'margin-block-start')).toEqual([]);
      expect(declared('[data-blok-database-panel-row] + [data-blok-database-panel-row]', 'margin-block-start')).toEqual(['var(--blok-menu-row-gap)']);
    });
  });

  // notion-motion.md Round 18 §2 (r18-settings-filterpage.raw): Filters page chips sit at x+36, sized to their words, 32px apart.
  describe('settings Filters page chips', () => {
    const CHIP = '[data-blok-database-panel-list-item] > [data-blok-database-filter-pill]';

    it('keeps each chip to its words, 32px apart, at x+36', () => {
      expect(declared(CHIP, 'flex')).toEqual(['0 1 auto']);
      expect(declared(CHIP, 'margin-block')).toEqual(['var(--blok-space-1)']);
      expect(declared(CHIP, 'margin-inline-start')).toEqual(['var(--blok-space-3-5)']);
    });
  });

  // notion-motion.md Round 19 §2 (r19-ms-two read, r19-*-bar.raw): one text span, 180px at most with an ellipsis;
  // only the property name is 500, and a chip with no value is 400 throughout.
  describe('filter chip text', () => {
    it('cuts the text at 180px with an ellipsis', () => {
      expect(declared('[data-blok-database-chip-text]', 'max-width')).toEqual(['180px']);
      expect(declared('[data-blok-database-chip-text]', 'overflow')).toEqual(['hidden']);
      expect(declared('[data-blok-database-chip-text]', 'text-overflow')).toEqual(['ellipsis']);
      expect(declared('[data-blok-database-chip-text]', 'white-space')).toEqual(['nowrap']);
    });

    it('sets only the name in 500, and a chip with no value in 400', () => {
      expect(declared('[data-blok-database-chip-name]', 'font-weight')).toEqual(['500']);
      expect(declared('[data-blok-database-filter-pill]:not([data-active]) [data-blok-database-chip-name]', 'font-weight')).toEqual(['400']);
      expect(declared('[data-blok-database-filter-pill]', 'font-weight')).toEqual(['400']);
    });
  });

  // notion-motion.md Round 88 §1 #4 (r88-n-setnum-kids.raw): the Filters page's rule at y+46, Add filter 1px under it, 111 tall.
  describe('view settings Filters page', () => {
    const PAGE = '[data-blok-database-panel][data-docked][data-blok-database-panel-page="filters"]';

    it('drops the first rule to y+46 and Add filter 1px under the rules', () => {
      expect(declared(`${PAGE} > [data-blok-database-panel-header] + [data-blok-database-panel-list]`, 'margin-block-start')).toEqual(['var(--blok-space-1-75)']);
      expect(declared(`${PAGE} > [data-blok-database-panel-list] + [data-blok-database-panel-row]`, 'margin-block-start')).toEqual(['var(--blok-space-0-25)']);
    });
  });

  // notion-motion.md Round 9 (r9-vs-group.raw, table grouped by Select): Group by at y+46, Sort at y+75, Hide empty groups at y+104.
  describe('view settings Group page', () => {
    const PAGE = '[data-blok-database-panel-page="group"]';

    it('drops the first row to y+46 and steps the rows 29px', () => {
      expect(declared(`${PAGE} > [data-blok-database-panel-header] + [data-blok-database-panel-row]`, 'margin-block-start')).toEqual(['var(--blok-space-1-75)']);
      expect(declared(`${PAGE} > [data-blok-database-panel-row] + [data-blok-database-panel-row]`, 'margin-block-start')).toEqual([]);
      expect(declared('[data-blok-database-panel-row] + [data-blok-database-panel-row]', 'margin-block-start')).toEqual(['var(--blok-menu-row-gap)']);
    });

    // Menu geometry: the line runs 12 to 12, 4 clear of the row above (the shared separator).
    // Round 10 (r10-vs-group-table.raw): the 24px "Groups" header 12px under it, its label text centred; the first group 9px lower.
    it('places the Groups line on the shared line rule and the header as Notion does', () => {
      const SEP = `${PAGE} > [data-blok-database-panel-separator]`;
      const HEADER = `${PAGE} > [data-blok-database-property-visibility-header]`;

      expect(declared(SEP, 'margin-inline')).toEqual([]);
      expect(declared(`${SEP}:has(+ [data-blok-database-property-visibility-header])`, 'margin-block-start')).toEqual([]);
      expect(declared('[data-blok-database-panel-separator]', 'margin-inline')).toEqual(['var(--blok-menu-plate-pad)']);
      expect(declared(HEADER, 'min-block-size')).toEqual(['24px']);
      expect(declared(HEADER, 'margin-block')).toEqual(['var(--blok-space-2) var(--blok-space-2-25)']);
      expect(declared(`${HEADER} > [data-blok-database-panel-section]`, 'padding-block')).toEqual(['0']);
    });
  });

  // notion-motion.md Round 10 "Group header ⋯ menu" (r10-group-menu.raw): "Colors" 12px/500, the current colour's check 16px.
  describe('group ⋯ menu colours', () => {
    const MENU = "[data-blok-popover][data-blok-popover-custom-class~='blok-database-group-menu']";

    it('heads the colours with a small gray label on the content edge', () => {
      expect(declared('[data-blok-database-group-menu-heading]', 'padding-inline')).toEqual(['var(--blok-menu-plate-pad)']);
      expect(declared('[data-blok-database-group-menu-heading]', 'font-size')).toEqual(['12px']);
      expect(declared('[data-blok-database-group-menu-heading]', 'font-weight')).toEqual(['500']);
      // Its gaps come from the shared section label rule, not a fork of its own.
      expect(declared(`${MENU} [data-blok-popover-item-html] + [data-blok-popover-item]`, 'margin-block-start')).toEqual([]);
    });

    it('draws the current colour\'s check at 16px', () => {
      expect(declared(`${MENU} [data-blok-testid='popover-item-trailing-icon'] svg`, 'width')).toEqual(['16px']);
    });
  });

  // research/35 §2.3 (dark), research/27 18.png: a full-page database's View settings is a side panel, not a card.
  describe('View settings docked on a full-page database', () => {
    const BOX = "[data-blok-popover][data-blok-popover-custom-class~='blok-database-docked-page'] > [data-blok-popover-container]";

    // database-panel.ts sets the panel's height from the toolbar row's bottom.
    it('lifts the height caps so the panel can reach the window bottom', () => {
      expect(declared(BOX, '--max-height')).toEqual(['none']);
      expect(declared("[data-blok-popover-custom-class~='blok-database-docked-page'] [data-blok-database-panel]", 'max-height')).toEqual(['none']);
    });

    it('has the page background, a 1px start border, no shadow and square corners', () => {
      expect(declared(BOX, 'background-color')).toEqual(['var(--blok-bg-primary)']);
      expect(declared(BOX, 'border-inline-start')).toEqual(['1px solid var(--blok-database-drawer-border)']);
      expect(declared(BOX, '--blok-popover-box-shadow')).toEqual(['none']);
      expect(declared(BOX, 'border-radius')).toEqual(['0']);
    });
  });
  // notion-motion.md Round 26 "Option ⋯ menu", Round 55 §4: 220×418.9. Name field 196×28 at +12/+12, Delete at +52,
  // a rule and "Colors", Default at +125.9, colour rows 212×28 at +4 with pitch 29, and 4 under the last row.
  // notion-motion.md Round 113 §1 #8 (r113-n-multiselect-token-remove.raw): the token × fills
  // rgba(33,27,23,0.051) on hover, background-color 100ms ease-in-out. Dark is unmeasured: the hover token.
  describe('token ×', () => {
    const REMOVE = '[data-blok-database-cell-editor] [data-blok-database-select-chip-remove]';

    it('fills on hover as Notion', () => {
      expect(declared(`${REMOVE}:hover`, 'background-color')).toEqual(['var(--blok-database-hover-bg)']);
      expect(declared(REMOVE, 'transition')).toEqual(['background-color 100ms ease-in-out']);
      const hover = /--blok-database-hover-bg: ([^;]+);/.exec(database)?.[1] ?? '';

      expect(resolveColor(hover.trim(), 'light')).toBe('rgba(33, 27, 23, 0.051)');
    });
  });

  describe('option ⋯ menu', () => {
    const MENU = "[data-blok-popover-custom-class~='blok-database-option-menu']";

    // The width comes from the menu width table in select-editor.ts; select-editor.test.ts
    // "opens the option menu at its table width, whatever its rows measure" checks it.
    it('leaves the width to the menu width table', () => {
      expect(declared(`${MENU} [data-blok-popover-container]`, 'inline-size')).toEqual([]);
      expect(declared(`${MENU} [data-blok-popover-container]`, 'width')).toEqual([]);
    });

    it('pads the rows 4 in and the field 12 in, with 1px between rows', () => {
      expect(declared(`${MENU} [data-blok-database-option-panel]`, 'padding')).toEqual(['var(--blok-menu-edge) var(--blok-menu-plate-inset) var(--blok-menu-plate-inset)']);
      expect(declared(`${MENU} [data-blok-database-option-panel]`, 'gap')).toEqual(['var(--blok-menu-row-gap)']);
      expect(declared(`${MENU} [data-blok-database-option-panel] > [role='menu']`, 'gap')).toEqual(['var(--blok-menu-row-gap)']);
      expect(declared(`${MENU} [data-blok-database-option-name]`, 'margin')).toEqual(['0 var(--blok-menu-plate-pad) calc(var(--blok-menu-name-gap) - var(--blok-menu-row-gap))']);
      expect(declared(`${MENU} [data-blok-database-option-name]`, 'block-size')).toEqual(['var(--blok-menu-field)']);
      expect(declared(`${MENU} [data-blok-database-option-name]`, 'padding-inline')).toEqual(['var(--blok-menu-field-pad)']);
    });

    // Menu gap rules 7 and 5: Delete 8 under the name; a line 9 under Delete, "Colors" 12 under the line and 9 over its rows.
    it('puts a line 9 under Delete and "Colors" 12 under it', () => {
      const HEADING = `${MENU} [data-blok-database-option-colors-heading]`;

      expect(declared(HEADING, 'block-size')).toEqual([]);
      expect(declared(HEADING, 'padding')).toEqual(['calc(var(--blok-menu-group-line) - var(--blok-menu-row-gap) + var(--blok-border-width-hairline) + var(--blok-menu-line-label)) var(--blok-space-2) calc(var(--blok-menu-label-gap) - var(--blok-menu-row-gap))']);
      expect(declared(HEADING, 'line-height')).toEqual(['normal']);
      expect(declared(`${HEADING}::before`, 'inset')).toEqual(['calc(var(--blok-menu-group-line) - var(--blok-menu-row-gap)) var(--blok-space-2) auto']);
    });

    // notion-motion.md Round 57 §3: "Colors" is 12px weight 500.
    it('draws "Colors" at weight 500', () => {
      expect(declared(`${MENU} [data-blok-database-option-colors-heading]`, 'font-weight')).toEqual(['500']);
    });
  });
});

// notion-motion.md Round 88 §1 #9 and Round 83 l.8793: Notion's month arrows draw ink ~6.2x10.8 in 20 buttons, and
// the picker rows end in a 14 box at +218. A Keyline chevron is drawn larger than its box, so the ink grows and the box stays.
describe('date picker chevrons (Round 88)', () => {
  const ARROWS = '[data-blok-database-date-editor] :is([data-blok-database-date-prev], [data-blok-database-date-next])';
  const SIZE = '--blok-database-chevron-size';

  it('draws the month arrows at 24 in their 20 buttons', () => {
    expect(declared(ARROWS, '--blok-database-chevron-box')).toEqual(['20px']);
    expect(declared(ARROWS, SIZE)).toEqual(['24px']);
  });

  it('ends a picker row in a 14 box with the chevron at 20', () => {
    expect(declared('[data-blok-database-date-remind-chevron]', 'width')).toEqual(['var(--blok-database-chevron-box)']);
    expect(declared('[data-blok-database-date-remind-chevron]', '--blok-database-chevron-box')).toEqual(['14px']);
    expect(declared('[data-blok-database-date-remind-chevron]', SIZE)).toEqual(['20px']);
  });

  it('keeps the checkmark at 16', () => {
    expect(declared('[data-blok-database-date-remind-check] > svg', 'width')).toEqual(['16px']);
    expect(declared('[data-blok-database-date-remind-chevron] > svg', 'width')).toEqual(['var(--blok-database-chevron-size)']);
  });

  it('centres each glyph over its box', () => {
    for (const svg of [`${ARROWS} > svg`, '[data-blok-database-date-remind-chevron] > svg']) {
      expect(declared(svg, 'height')).toEqual(['var(--blok-database-chevron-size)']);
      expect(declared(svg, 'margin')).toEqual(['calc((var(--blok-database-chevron-box) - var(--blok-database-chevron-size)) / 2)']);
      expect(declared(svg, 'flex-shrink')).toEqual(['0']);
    }
  });
});
