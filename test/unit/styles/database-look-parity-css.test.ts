/**
 * Database chrome against Notion's measured values (research/07 and 08).
 * jsdom has no CSS, so these read the authored source; the computed look is
 * pinned in test/playwright/tests/database/database-look-parity.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveThemed } from './helpers/notion-color';

const database = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

/** Every declaration block whose selector list contains `selector`, joined. */
const ruleBody = (selector: string): string =>
  [ ...database.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g) ]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .map((rule) => rule[2])
    .join(';');

const colors = readFileSync(resolve(__dirname, '../../../src/styles/colors.css'), 'utf8');


const reducedMotion = (): string =>
  [ ...database.matchAll(/@media \(prefers-reduced-motion: reduce\) \{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g) ].map((m) => m[1]).join(' ');


/** A Notion token's raw values in notion-colors.css: light, system dark, forced dark. */
const NOTION_SHEET = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf8');
const notionValues = (name: string): string[] =>
  [ ...NOTION_SHEET.matchAll(new RegExp(`${name}: ([^;]+);`, 'g')) ].slice(0, 3).map((m) => m[1].trim());

/** A token's light, system dark and forced dark colors. */
const paints = (name: string): string[] => resolveThemed(Array<string>(3).fill(`var(${name})`));

describe('view tabs (research/07:45-50, 222)', () => {
  it('are 6px 12px pills with a 14px/16.8px 500 label and a 20px icon', () => {
    const body = ruleBody('[data-blok-database-tab]');

    expect(body).toContain('padding: var(--blok-space-1-5) var(--blok-space-3)');
    expect(body).toContain('border-radius: var(--blok-radius-pill)');
    expect(body).toContain('line-height: 16.8px');
    expect(body).toContain('font-weight: 500');
    expect(ruleBody('[data-blok-database-tab] svg')).toContain('width: 20px');
  });

  it('show the pointer cursor at rest and while dragged (notion-motion.md Round 85c §3)', () => {
    expect(ruleBody('[data-blok-database-tab]')).toContain('cursor: pointer');
    expect(ruleBody('[data-blok-database-tab-bar][data-dragging] [data-blok-database-tab]')).not.toContain('cursor:');
  });

  it('take the 0.076 pressed fill while their menu is open (notion-motion.md Round 27 §3)', () => {
    expect(ruleBody('[data-blok-database-tab][aria-expanded="true"]')).toContain('background-color: rgb(from var(--blok-fill-hover-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult))))');
    // ×1.5 of the hover fill's 0.051 alpha is Notion's 0.076.
    expect(paints('--blok-fill-hover-overlay')[0]).toBe('rgba(33, 27, 23, 0.051)');
  });

  it('take Notion ink and fill in light and dark', () => {
    expect(paints('--blok-fill-hover-overlay')).toEqual(['rgba(33, 27, 23, 0.051)', 'rgba(255, 255, 255, 0.055)', 'rgba(255, 255, 255, 0.055)']);
    // Light is the AA step of Notion's rgb(125, 122, 117).
    expect(paints('--blok-text-soft')).toEqual(['rgb(107, 106, 101)', 'rgb(173, 169, 163)', 'rgb(173, 169, 163)']);
    expect(paints('--blok-text')).toEqual(['rgb(44, 44, 43)', 'rgb(240, 239, 237)', 'rgb(240, 239, 237)']);
  });
});

describe('tab "Display as" (research/03 §1.2)', () => {
  it('drops the icon for text only, and hides the name visually, not from screen readers, for icon only', () => {
    expect(ruleBody('[data-blok-database-tab-bar][data-display="text"] [data-blok-database-tab-icon]')).toContain('display: none');
    const iconOnly = ruleBody('[data-blok-database-tab-bar][data-display="icon"] [data-blok-database-tab-name]');

    expect(iconOnly).toContain('clip-path: inset(50%)');
    expect(iconOnly).not.toContain('display: none');
  });
});

describe('toolbar Filter and Sort (research/07:53)', () => {
  it('are 28px icon buttons in Notion icon gray', () => {
    const body = ruleBody('[data-blok-database-view-toolbar] [data-blok-database-toolbar-icon]');

    expect(body).toContain('width: 28px');
    expect(body).toContain('height: 28px');
    expect(body).toContain('color: var(--blok-icon-soft)');
  });

  // side-by-side-v1.md X3: Notion's glyphs are 12-13px wide (filter 13x8, sort 13x11); Blok's
  // 20-unit icons drawn at 16px came out 10px wide. At their own 20px they match.
  it('draw their icons at the icons\' own 20px, inside the same 28px button', () => {
    const body = ruleBody('[data-blok-database-view-toolbar] [data-blok-database-toolbar-icon]');

    expect(body).toContain('padding: var(--blok-space-1)');
    expect(ruleBody('[data-blok-database-view-toolbar] [data-blok-database-toolbar-icon] svg')).toMatch(/width: 20px;\s*height: 20px/);
  });

  // notion-motion.md R59 §8: Notion's Search ink is 12.5x12.5 and Settings 13x11. At 20px Blok's are 15x15 and 14x15.
  it('draw Search and Settings at 20px', () => {
    for (const button of ['[data-blok-database-toolbar-search]', '[data-blok-database-toolbar-settings]']) {
      expect(ruleBody(`[data-blok-database-view-toolbar] ${button} svg`)).toMatch(/width: 20px;\s*height: 20px/);
    }
  });
});

describe('board card (research/07:132-135, 08:73, 317)', () => {
  it('is at least 40px with an ink title', () => {
    expect(ruleBody('[data-blok-database-card]')).toContain('min-height: 40px');
    expect(ruleBody('[data-blok-database-card-title]')).toContain('color: var(--blok-text)');
  });

  it('shows a white action pill with the menu shadow that fades in 200ms', () => {
    const body = ruleBody('[data-blok-database-card-actions]');

    expect(body).toContain('background: var(--blok-popover-fill)');
    expect(body).toContain('box-shadow: var(--blok-shadow-outline-md)');
    expect(body).toContain('transition: opacity 200ms ease');
    expect(paints('--blok-popover-fill')).toEqual(['rgb(255, 255, 255)', 'rgb(37, 37, 37)', 'rgb(37, 37, 37)']);
    expect(ruleBody('[data-blok-database-card-menu]')).toContain('height: 24px');
  });

  it('keeps the action icons readable on hover: no white-on-dark ink left', () => {
    expect(ruleBody('[data-blok-database-card-menu]:hover')).not.toContain('--blok-text-on-dark');
  });

  it('stops the pill fade under reduced motion', () => {
    expect(reducedMotion()).toMatch(/\[data-blok-database-card-actions\][^{]*\{[^}]*transition: none/);
  });
});

describe('table cells (research/07:69-75, 98; 08:279-280, 380)', () => {
  it('keep 37px rows with a 24px file chip or button: 6px block padding', () => {
    const body = ruleBody('[data-blok-database-table-cell]:is([data-type="files"], [data-type="button"])');

    expect(body).toContain('padding-block: var(--blok-space-1-5)');
  });

  it('pad person cells 8px like select', () => {
    expect(ruleBody('[data-blok-database-table-cell][data-type="person"]')).toContain('padding: var(--blok-space-2)');
  });

  it('space multi-select pills 8px', () => {
    expect(ruleBody('[data-blok-database-table-cell][data-type="multiSelect"] > [data-blok-database-cell]')).toContain('gap: var(--blok-space-2)');
  });

  it('draw URL, email and phone in ink with no underline, beating the holder link utility', () => {
    const body = ruleBody('[data-blok-database-cell] [data-blok-database-cell-link]');

    expect(body).toContain('color: inherit');
    expect(body).toContain('text-decoration: none');
    expect(body).toContain('white-space: pre-wrap');
  });

  // research/22 §3: a 1px rgba(28, 19, 1, 0.11) line drawn as a background, not text-decoration.
  it('underline URL, email and phone with a 1px background line', () => {
    const body = ruleBody('[data-blok-database-cell] [data-blok-database-cell-link]');

    expect(body).toContain('background-image: linear-gradient(var(--blok-line-overlay), var(--blok-line-overlay))');
    expect(body).toContain('background-size: 100% 1px');
    expect(body).toContain('background-position: 0 100%');
    expect(body).toContain('background-repeat: no-repeat');
    expect(resolveThemed(notionValues('--blok-line-overlay'))[0]).toBe('rgba(28, 19, 1, 0.11)');
    expect(notionValues('--blok-line-overlay')).toHaveLength(3);
  });

  // research/22 §3: on the row page a link value has no hover fill; Comment and Copy show at its end.
  it('show a row page link value\'s buttons on hover, with no fill', () => {
    expect(ruleBody('[data-blok-database-drawer-prop-actions]')).toContain('display: none');
    expect(ruleBody('[data-blok-database-drawer-prop-actions]')).toContain('margin-inline-start: auto');
    expect(ruleBody('[data-blok-database-drawer-prop-value]:hover > [data-blok-database-drawer-prop-actions]')).toContain('display: flex');
    expect(ruleBody('[data-blok-database-drawer-prop-value][data-link][role="button"]:hover')).toContain('background-color: transparent');
  });

  it('keep an unwrapped table cell on one line', () => {
    expect(ruleBody('[data-blok-database-table-cell]:not([data-wrap]) [data-blok-database-cell-link]')).toContain('white-space: inherit');
  });

  it('set the button label 500 on a 16.8px line', () => {
    const body = ruleBody('[data-blok-database-button]');

    expect(body).toContain('font-weight: 500');
    expect(body).toContain('line-height: 16.8px');
  });

  it('notion-spec-2 §19.19: fills 5.1% on hover and 7.6% on press, over 0.02s', () => {
    expect(ruleBody('[data-blok-database-button]')).toContain('transition: background-color 0.02s ease-in');
    expect(ruleBody('[data-blok-database-button]:hover:not(:disabled)')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
    expect(ruleBody('[data-blok-database-button]:active:not(:disabled)')).toContain('background-color: rgb(from var(--blok-fill-row-hover-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult))))');
    expect(paints('--blok-fill-row-hover-overlay')[0]).toBe('rgba(33, 27, 23, 0.051)');
  });

  it('notion-spec-2 §19.19: on a gallery card the button keeps its size, in a 32px row with 4px padding', () => {
    expect(ruleBody('[data-blok-database-gallery-property]:has(> [data-blok-database-cell="button"])')).toContain('padding: var(--blok-space-1)');
  });
});

describe('select editor head (research/08:306)', () => {
  it('tints the chips and search area, pads it 4px and draws an inset bottom line', () => {
    const body = ruleBody('[data-blok-database-select-chips]');

    expect(body).toContain('background-color: var(--blok-token-input-menu-item-fill)');
    expect(body).toContain('padding: var(--blok-space-1)');
    expect(body).toContain('box-shadow: var(--blok-line-overlay) 0 -1px 0 0 inset');
    expect(paints('--blok-token-input-menu-item-fill')[0]).toBe('rgba(242, 241, 238, 0.6)');
  });
});

describe('fill handle', () => {
  it('rings in the cell selection ink, never the focus ring', () => {
    const body = ruleBody('[data-blok-database-table-fill-handle]');

    expect(body).toContain('border: 2px solid var(--blok-blue-line-accent)');
    expect(body).not.toContain('--blok-focus-ring');
  });
});

describe('the row open in the side peek (notion-live-8/62-close-hover.png)', () => {
  it('gets Notion\'s 1px ring round the whole row, from the table\'s start, without catching the pointer', () => {
    const ring = ruleBody('[data-blok-database-table-row]::before');

    expect(ring).toContain("content: ''");
    expect(ring).toContain('position: absolute');
    expect(ring).toContain('inset: 0');
    expect(ring).toContain('pointer-events: none');
    expect(ring).toContain('box-shadow: inset 0 0 0 1px var(--blok-icon)');
    expect(ruleBody('[data-blok-database-table-row]:has(> [data-blok-database-table-cell] > [data-blok-database-table-open][data-peeked])::before')).toContain('opacity: 1');
  });
});

describe('side peek properties (research/08:329)', () => {
  it('use 34px rows and the AA step of Notion secondary ink for labels', () => {
    expect(ruleBody('[data-blok-database-drawer-prop-row]')).toContain('min-height: 34px');
    expect(ruleBody('[data-blok-database-drawer-prop-label]')).toContain('color: var(--blok-text-soft)');
    expect(paints('--blok-text-soft')[0]).toBe('rgb(107, 106, 101)');
  });
});

describe('row page peek in dark (research/21 §1m)', () => {
  it('paints the side and center peek panel rgb(32, 32, 32) in both dark blocks; light keeps the popover fill', () => {
    expect(ruleBody('[data-blok-database-drawer]')).toContain('background-color: var(--blok-fill-raised)');
    expect(paints('--blok-fill-raised')).toEqual(['rgb(255, 255, 255)', 'rgb(32, 32, 32)', 'rgb(32, 32, 32)']);
  });

  it('gives the center peek the measured dark ring and drop shadow', () => {
    const dark = '0px 0px 0px 1px #383836, 0px 4px 12px -2px #19191914';

    expect(notionValues('--blok-shadow-outline-md').slice(1)).toEqual([dark, dark]);
  });

  it('darkens the center peek backdrop to 0.8 in dark (light 0.6, research/08)', () => {
    expect(ruleBody('[data-blok-database-peek-backdrop]')).toContain('background-color: var(--blok-modal-underlay-fill)');
    expect(resolveThemed(notionValues('--blok-modal-underlay-fill'))).toEqual(['rgba(15, 15, 15, 0.6)', 'rgba(15, 15, 15, 0.8)', 'rgba(15, 15, 15, 0.8)']);
  });

  // notion-motion.md Round 33 §3: Notion's first label is at 133.4 with up to 4 properties and 141.4 with 5 or more,
  // the title at 80 in both. Blok's label sits 7 into a row that starts 9 under the title (134), 8 more once spaced.
  it('puts the side peek\'s first property 9px under the title, 8 more with 5 or more properties', () => {
    expect(ruleBody('[data-blok-database-drawer][data-peek-mode="side"] [data-blok-database-drawer-title]')).toContain('margin-bottom: 9px');
    expect(ruleBody('[data-blok-database-drawer][data-peek-mode="side"] [data-blok-database-drawer-props-spaced]')).toContain('padding-top: var(--blok-space-2)');
  });

  // notion-motion.md Round 84b §9 (r84-n-fullpage.raw): h1 156 + 48, first property row at 212.
  it('puts a full page\'s first property 8px under the title', () => {
    expect(ruleBody('[data-blok-database-drawer][data-peek-mode="full"] [data-blok-database-drawer-title]')).toContain('margin-bottom: var(--blok-space-2)');
  });

  it('inks the title in the database ink: rgb(44, 44, 43) light (research/26 §1e), rgb(240, 239, 237) dark', () => {
    expect(ruleBody('[data-blok-database-drawer-title]')).toContain('color: var(--blok-text)');
    expect(paints('--blok-text')).toEqual(['rgb(44, 44, 43)', 'rgb(240, 239, 237)', 'rgb(240, 239, 237)']);
  });

  it('shows no fill on a hovered value in either theme (research/26 §5f)', () => {
    expect(ruleBody('[data-blok-database-drawer-prop-value][role="button"]:hover')).toContain('background-color: var(--blok-fill-page-overlay)');
    expect(paints('--blok-fill-page-overlay')).toEqual(['rgba(255, 255, 255, 0)', 'rgba(25, 25, 25, 0)', 'rgba(25, 25, 25, 0)']);
  });

  it('gives the side peek the measured shadow, ring included, and no border (research/08:329)', () => {
    const body = ruleBody('[data-blok-database-drawer]');

    expect(body).toContain('box-shadow: var(--blok-shadow-outline-md)');
    expect(body).not.toContain('border-inline-start');
    // rgba(25, 25, 25, 0.027) 0 8px 12px, rgba(25, 25, 25, 0.027) 0 2px 6px, rgba(42, 28, 0, 0.07) 0 0 0 1px
    expect(notionValues('--blok-shadow-outline-md')[0]).toBe('0px 8px 12px 0px #19191907, 0px 2px 6px 0px #19191907, 0px 0px 0px 1px #2a1c0012');
  });

  it('hovers the whole 160x34 label cell, radius 6px, not the label text (pins excluded)', () => {
    const head = '[data-blok-database-drawer-prop-row]:not([data-blok-database-drawer-pin]) > [data-blok-database-drawer-prop-head]';
    const cell = ruleBody(head);

    expect(cell).toContain('min-inline-size: 160px');
    expect(cell).toContain('min-height: 34px');
    expect(cell).toContain('border-radius: var(--blok-radius-control)');
    expect(ruleBody('[data-blok-database-drawer-prop-row]:not([data-blok-database-drawer-pin], [data-dragging]) > [data-blok-database-drawer-prop-head]:has(> [data-blok-database-drawer-prop-label][role="button"]:hover)')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
    expect(ruleBody('[data-blok-database-drawer-prop-label][role="button"]:hover')).toBe('');
    // The label's hit area stretches over the cell, icon included, so the box and the click target match.
    expect(ruleBody(`${head} > [data-blok-database-drawer-prop-label][role="button"]::before`)).toContain('inset: 0');
  });

  // research/22 §3: the row page value row is 538x34, level with the 160x34 label cell.
  it('makes a property value 34px tall like its label cell, and leaves pins at 30px', () => {
    const value = ruleBody('[data-blok-database-drawer-prop-row]:not([data-blok-database-drawer-pin]) > [data-blok-database-drawer-prop-value]');

    expect(value).toContain('min-height: 34px');
    expect(ruleBody('[data-blok-database-drawer-prop-value]')).toContain('min-height: 30px');
  });

  it('inks labels and the "Comments" heading rgb(173, 169, 163) in dark', () => {
    expect(paints('--blok-text-soft').slice(1)).toEqual(['rgb(173, 169, 163)', 'rgb(173, 169, 163)']);
    expect(ruleBody('[data-blok-database-comments-label]')).toContain('color: var(--blok-text-soft)');
  });
});

describe('dark option pills (research/08:294-296)', () => {
  it.each([
    ['purple', 'rgba(208, 147, 255, 0.427)', 'rgb(243, 235, 249)'],
    ['pink', 'rgba(255, 133, 192, 0.427)', 'rgb(250, 233, 241)'],
    ['red', 'rgba(255, 116, 105, 0.525)', 'rgb(252, 233, 231)'],
  ])('%s uses the measured values in both dark blocks', (color, bg, text) => {
    expect(paints(`--blok-${color}-fill-strong-overlay`).slice(1)).toEqual([bg, bg]);
    expect(paints(`--blok-${color}-text`).slice(1)).toEqual([text, text]);
  });
});

describe('view overflow list (research/13:81, notion-measure5/51-one-more.json)', () => {
  const neutral = (value: string): boolean => {
    const channels = value.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);

    if (channels === null) return false;
    const [r, g, b] = channels.slice(1).map(Number);

    return Math.max(r, g, b) - Math.min(r, g, b) <= 10;
  };

  it('fills the keyboard highlight gray (research/21 §2) with the same primary ink as every other row', () => {
    const active = ruleBody('[data-blok-database-tab-overflow-item][data-highlighted]');

    expect(ruleBody('[data-blok-database-tab-overflow-new][data-highlighted]')).toBe(active);
    expect(ruleBody('[data-blok-database-tab-overflow-item][data-active]')).toBe('');
    const fill = active.match(/background-color: var\((--[\w-]+)\)/)?.[1];

    expect(fill).toBeDefined();
    expect(paints(fill ?? '').every(neutral)).toBe(true);
    expect(active).not.toMatch(/(^|;)\s*color:/);
    expect(ruleBody('[data-blok-database-tab-overflow-item]')).toContain('color: var(--blok-text)');
  });

  it('is 290px wide and shows every row\'s handle and "•••" without hover', () => {
    expect(ruleBody('[data-blok-database-tab-overflow-dropdown]')).toContain('width: 290px');
    const buttons = ruleBody('[data-blok-database-tab-overflow-handle]');

    expect(buttons).not.toBe('');
    expect(buttons).not.toContain('opacity: 0');
  });

  // notion-motion.md Round 74 §3: opacity 0 → 1 and scale 0.96 → 1, 200ms ease, from the top-left corner.
  it('opens with a fade and a 0.96 scale from its top corner, and not under reduced motion', () => {
    const dropdown = '[data-blok-database-tab-overflow-dropdown]';

    expect(ruleBody(dropdown)).toContain('animation: blok-prop-popover-in 200ms ease backwards');
    expect(ruleBody(dropdown)).toContain('transform-origin: top left');
    expect(ruleBody(`${dropdown}[dir="rtl"]`)).toContain('transform-origin: top right');
    expect(reducedMotion()).toMatch(/\[data-blok-database-tab-overflow-dropdown\][^{]*\{[^}]*animation: none/);
  });

  // notion-motion.md Round 75 §2: the close is the open in reverse, 200ms ease, every run.
  it('closes with the open in reverse, and not under reduced motion', () => {
    const closing = '[data-blok-database-tab-overflow-dropdown][data-blok-closing]';

    expect(ruleBody(closing)).toContain('animation: blok-prop-popover-out 200ms ease both');
    expect(ruleBody(closing)).toContain('pointer-events: none');
    expect(reducedMotion()).toMatch(/\[data-blok-database-tab-overflow-dropdown\]\[data-blok-closing\][^{]*\{[^}]*animation: none/);
  });

  // The menu geometry's search field (CLAUDE.md "Menu geometry mantra"), the rows 12 under it (Round 74 §3).
  it('boxes the search as the menu geometry\'s field, with the rows 12 under it', () => {
    const search = ruleBody('[data-blok-database-tab-overflow-dropdown] > [data-blok-field="search"]');

    expect(search).toContain('min-height: var(--blok-menu-field)');
    expect(search).toContain('margin: var(--blok-menu-plate-pad) var(--blok-menu-plate-pad) var(--blok-space-3)');
    expect(search).toContain('padding-inline: var(--blok-menu-field-pad)');
    expect(search).not.toContain('margin-bottom');
  });

  // Round 74 §3: check 16, ••• in a 24 box.
  it('lays a row out on the menu geometry', () => {
    const row = ruleBody('[data-blok-database-tab-overflow-item]');

    expect(row).toContain('min-height: var(--blok-menu-row)');
    expect(row).toContain('margin-block-end: var(--blok-menu-row-gap)');
    expect(row).toContain('padding-block: 0');
    expect(row).toContain('padding-inline: var(--blok-menu-plate-pad)');
    expect(row).toContain('gap: var(--blok-space-2)');
    expect(ruleBody('[data-blok-database-tab-overflow-handle]')).toContain('width: 20px');
    expect(ruleBody('[data-blok-database-tab-overflow-menu]')).toContain('width: 24px');
    expect(ruleBody('[data-blok-database-tab-overflow-menu]')).toContain('height: 24px');
    expect(ruleBody('[data-blok-database-tab-overflow-check]')).toContain('margin-inline-end: calc(-1 * var(--blok-space-1))');
    expect(ruleBody('[data-blok-database-tab-overflow-check] svg')).toContain('width: 16px');
  });

  it('lays the "New view" and "New data source" rows out on the menu geometry', () => {
    const row = ruleBody('[data-blok-database-tab-overflow-new]');

    expect(row).toContain('gap: var(--blok-menu-icon-gap)');
    expect(row).toContain('min-height: var(--blok-menu-row)');
    expect(row).toContain('margin-block-end: var(--blok-menu-row-gap)');
    expect(row).toContain('padding: 0 var(--blok-menu-plate-pad)');
  });

  // No blue selected states (CLAUDE.md): the check is primary ink on no fill, the ink of every row.
  it('draws the current view\'s check in the row ink, with no fill', () => {
    const check = ruleBody('[data-blok-database-tab-overflow-check]');

    expect(check).toContain('color: var(--blok-text)');
    expect(ruleBody('[data-blok-database-tab-overflow-item]')).toContain('color: var(--blok-text)');
    expect(check).not.toMatch(/background/);
  });

  // notion-motion.md Round 38 §5: the menu is capped at 50vh; its list scrolls, with New view in it.
  it('caps the menu at half the window and scrolls its list, not the search', () => {
    expect(ruleBody('[data-blok-database-tab-overflow-dropdown][data-blok-top-layer][popover]')).toContain('max-height: 50vh');
    const list = ruleBody('[data-blok-database-tab-overflow-dropdown] > [role="listbox"]');

    expect(list).toContain('overflow-y: auto');
    expect(list).toContain('min-height: 0');
  });

  // The fill and radius stay the shared field look (src/styles/field.css), a user rule.
  it('keeps the view search on the shared field look', () => {
    const search = ruleBody('[data-blok-database-tab-overflow-dropdown] > [data-blok-field="search"]');

    expect(search).not.toMatch(/border-radius|background/);
  });
});

describe('row page tab bar "N more…" (research/13 §3a)', () => {
  // A shrunk tab would wrap its name and measure narrower than it reads.
  it('keeps every tab on one line at its own width, so the fit measures what shows', () => {
    const body = ruleBody('[data-blok-database-drawer-tabs] > [role="tablist"] > [role="tab"]');

    expect(body).toContain('flex: none');
    expect(body).toContain('white-space: nowrap');
  });

  it('hides a tab that moved into the list', () => {
    expect(ruleBody('[data-blok-database-drawer-tabs] [role="tab"][hidden]')).toContain('display: none');
  });

  it('draws its "N more…" as a bare control that never shrinks', () => {
    const body = ruleBody('[data-blok-database-drawer-tabs] > [data-blok-database-tab-more]');

    expect(body).toContain('flex: none');
    expect(body).toContain('border: none');
    expect(body).toContain('background: none');
  });
});

describe('list rows and form in dark (research/21 §1g, §1k)', () => {
  it('hover a list row with the measured dark fill', () => {
    expect(ruleBody('[data-blok-database-list-row]:hover')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
    expect(paints('--blok-fill-row-hover-overlay').slice(1)).toEqual(['rgba(255, 255, 255, 0.055)', 'rgba(255, 255, 255, 0.055)']);
  });

  it('fill the "Only members…" notice with the column tint, measured the same in both themes', () => {
    expect(ruleBody('[data-blok-database-form-access]')).toContain('background-color: var(--blok-fill-soft-overlay)');
  });
});

describe('map pins (research/23 §5b)', () => {
  it('paint a green rule\'s pin rgb(70, 161, 113) in both themes, and keep the rest Notion blue', () => {
    expect(ruleBody('[data-blok-database-map-pin][data-color="green"]')).toContain('--_blok-database-map-pin: var(--blok-green-icon-accent)');
    expect(resolveThemed(notionValues('--blok-green-icon-accent'))).toStrictEqual(['rgb(70, 161, 113)', 'rgb(70, 161, 113)', 'rgb(70, 161, 113)']);
    expect(ruleBody('[data-blok-database-map-pin]')).toContain('--_blok-database-map-pin: var(--blok-blue-icon-accent)');
    // research/35 B21 and 37 §4.2: one blue in dark too, not the lighter dark accent.
    expect(paints('--blok-blue-icon-accent')).toStrictEqual(Array<string>(3).fill('rgb(39, 131, 222)'));
  });
});

// feel/findings-rowpage R09: on row hover the type glyph turns into a 16px ⋮⋮ with a grab cursor.
describe('row page property drag handle', () => {
  const head = '[data-blok-database-drawer-prop-row]:not([data-blok-database-drawer-pin]) > [data-blok-database-drawer-prop-head]';
  const hoveredHead = '[data-blok-database-drawer-prop-row]:not([data-blok-database-drawer-pin]):hover > [data-blok-database-drawer-prop-head]';
  const overIcon = '[data-blok-database-drawer-prop-handle]:has(+ [data-blok-database-drawer-prop-icon])';

  // notion-motion.md Round 83 §7: Notion's name cell reads cursor pointer; only the handle reads grab.
  it('points over the name cell when it opens the property menu', () => {
    expect(ruleBody(`${head} > [data-blok-database-drawer-prop-label][role="button"]::before`)).toContain('cursor: pointer');
  });

  it('is hidden at rest, so touch screens never get one', () => {
    expect(ruleBody('[data-blok-database-drawer-prop-handle]')).toContain('display: none');
    expect(ruleBody('[data-blok-database-drawer-prop-handle]')).toContain('cursor: grab');
    expect(ruleBody('[data-blok-database-drawer-prop-handle] svg')).toContain('inline-size: 16px');
  });

  it('replaces the glyph on row hover when the row has no type icon to cover', () => {
    const shown = '[data-blok-database-drawer-prop-row]:hover > [data-blok-database-drawer-prop-head] > [data-blok-database-drawer-prop-handle]';

    expect(ruleBody(shown)).toContain('display: inline-flex');
    expect(ruleBody(`${shown} + [data-blok-database-drawer-prop-icon]`)).toContain('display: none');
  });

  // notion-motion.md Round 26 §5: Notion's dragHandleFillSmall takes the 18x24 icon slot at once, with no fade.
  it('swaps with the type icon in the same 18x24 slot, at once', () => {
    const handle = ruleBody(`${head} > ${overIcon}`);

    expect(handle).toContain('display: inline-flex');
    expect(handle).toContain('position: absolute');
    expect(handle).toContain('inset-inline-start: var(--blok-space-1-5)');
    expect(handle).toContain('inline-size: 18px');
    expect(handle).toContain('block-size: 24px');
    expect(handle).toContain('opacity: 0');
    expect(handle).not.toContain('transition');
    expect(handle).toContain('color: var(--blok-icon-soft)');
    expect(handle).not.toContain('display: none');
    expect(ruleBody(`${hoveredHead} > ${overIcon}`)).toContain('opacity: 1');

    const icon = ruleBody(`${hoveredHead} > [data-blok-database-drawer-prop-handle] + [data-blok-database-drawer-prop-icon]`);

    expect(icon).toContain('display: inline-flex');
    expect(icon).toContain('opacity: 0');
    expect(ruleBody(`${head} > [data-blok-database-drawer-prop-icon]`)).not.toContain('transition');
  });

  it('only swaps where a pointer can hover', () => {
    const hoverOnly = [ ...database.matchAll(/@media \(hover: hover\) \{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g) ].map((m) => m[1]).join(' ');

    expect(hoverOnly).toContain(`${head} > ${overIcon}`);
  });
});

// Notion: cell padding 0 6px, an 18x24 icon slot, 6px gap, so the label text starts 30px in.
describe('row page label cell', () => {
  const head = '[data-blok-database-drawer-prop-row]:not([data-blok-database-drawer-pin]) > [data-blok-database-drawer-prop-head]';

  it('pads the cell 6px on each side', () => {
    expect(ruleBody(head)).toContain('padding-inline: var(--blok-space-1-5)');
  });

  it('gives the type icon an 18x24 slot in its own lighter ink', () => {
    const icon = ruleBody(`${head} > [data-blok-database-drawer-prop-icon]`);

    expect(icon).toContain('inline-size: 18px');
    expect(icon).toContain('block-size: 24px');
    expect(icon).toContain('color: var(--blok-icon-soft)');
  });

  // Light: Notion's rgb(142, 139, 134), 3.39:1 on white and 3.07:1 on the hover fill. Dark: research/21 §1m.
  it('inks the icon rgb(142, 139, 134) in light and rgb(173, 169, 163) in dark, apart from the label', () => {
    expect(resolveThemed(notionValues('--blok-icon-soft'))).toEqual(['rgb(142, 139, 134)', 'rgb(173, 169, 163)', 'rgb(173, 169, 163)']);
    expect(paints('--blok-text-soft')[0]).not.toBe(paints('--blok-icon-soft')[0]);
  });

  it('rounds the 34px value cell as a control', () => {
    const value = ruleBody('[data-blok-database-drawer-prop-row]:not([data-blok-database-drawer-pin]) > [data-blok-database-drawer-prop-value]');

    expect(value).toContain('border-radius: var(--blok-radius-control)');
  });
});

// feel/findings-rowpage R13: "Add a property" is a 34px text button with a 16px plus, 14px/400 warm gray, no dashed border.
describe('row page Add a property', () => {
  it('is an auto-width 34px button, padding 0 8px 0 6px, with no border', () => {
    const body = ruleBody('[data-blok-database-drawer-add-prop]');

    expect(body).toContain('display: inline-flex');
    expect(body).toContain('height: 34px');
    expect(body).toContain('padding: 0 var(--blok-space-2) 0 var(--blok-space-1-5)');
    expect(body).toContain('font-size: 14px');
    expect(body).toContain('font-weight: 400');
    // Notion's rgb(161,158,153) fails AA: the "Empty" value's AA step.
    expect(body).toContain('color: var(--blok-text-faint)');
    expect(body).toContain('border: none');
    expect(body).not.toContain('width: 100%');
    // The property list is a flex column: without this it stretches to the full width.
    expect(body).toContain('align-self: flex-start');
    expect(ruleBody('[data-blok-database-drawer-add-prop]:hover')).not.toContain('border-color');
    expect(ruleBody('[data-blok-database-drawer-add-prop] svg')).toContain('inline-size: 16px');
  });

  // notion-motion.md Round 26 §5: 4 under the last row (the list's own 4px gap), hover `background 0.1s ease-in-out`.
  it('sits 4 under the last row and fills over 0.1s ease-in-out', () => {
    const body = ruleBody('[data-blok-database-drawer-add-prop]');

    expect(ruleBody('[data-blok-database-drawer-props]')).toContain('gap: var(--blok-space-1)');
    expect(body).not.toContain('margin-top');
    expect(body).toContain('transition: background-color 0.1s ease-in-out');
  });

  // notion-motion.md L2660: plusFillSmall, 1px lower than centre, rgb(173, 169, 163). The text names the button.
  it('draws the plus 1px low in Notion\'s light gray, apart from the text', () => {
    const svg = ruleBody('[data-blok-database-drawer-add-prop] svg');

    expect(svg).toContain('margin-top: var(--blok-space-0-25)');
    expect(svg).toContain('color: var(--blok-icon-faint)');
    expect(paints('--blok-icon-faint')).toEqual(['rgb(173, 169, 163)', 'rgb(125, 122, 117)', 'rgb(125, 122, 117)']);
  });
});

// feel/findings-rowpage R10: Add icon · Add cover · Customize layout are 28px, padding 0 8px, radius 6, 16px glyph, warm gray,
// and show while the page head or title is hovered, not the whole page.
describe('row page header hover row', () => {
  const buttons = ['[data-blok-database-drawer-add-icon]', '[data-blok-database-drawer-add-cover]', '[data-blok-database-drawer-customize]'];

  it.each(buttons)('%s is 28px, padding 0 8px, radius 6, warm gray', (selector) => {
    const body = ruleBody(selector);

    expect(body).toContain('height: 28px');
    expect(body).toContain('padding: 0 var(--blok-space-2)');
    expect(body).toContain('border-radius: var(--blok-radius-control)');
    expect(body).toContain('color: var(--blok-text-faint)');
    expect(ruleBody(`${selector} svg`)).toContain('inline-size: 16px');
  });

  it('shows on hover of the page head, or on a full page its title, not the whole content', () => {
    expect(database.includes('[data-blok-database-drawer-content]:hover [data-blok-database-drawer-add-icon]')).toBe(false);
    expect(database.includes('[data-blok-database-drawer-content]:hover [data-blok-database-drawer-customize]')).toBe(false);
    expect(database.includes('[data-blok-database-drawer-page-head]:hover [data-blok-database-drawer-customize],')).toBe(true);
    expect(database.includes('[data-peek-mode="full"] [data-blok-database-drawer-page-head]:has(+ [data-blok-database-drawer-title]:hover) [data-blok-database-drawer-customize],')).toBe(true);
  });

  // notion-motion.md Round 56 §1, §6: in a peek the row shows only near its top: the bar or the page head.
  it('shows in a side or center peek while the top bar is hovered, not the whole peek', () => {
    for (const button of buttons) {
      expect(database.includes(`[data-blok-database-drawer]:not([data-peek-mode="full"]):hover ${button}`)).toBe(false);
      expect(database.includes(`[data-blok-database-drawer]:not([data-peek-mode="full"]):has(> [data-blok-database-drawer-toolbar]:hover) ${button}`)).toBe(true);
    }
  });

  // Round 56 §1: Notion's zone is the bar plus 44..80 under it; the head reaches up over the content's top padding to fill it.
  it('lets a peek page head reach up to the bar without moving anything', () => {
    const head = ruleBody('[data-blok-database-drawer]:is([data-peek-mode="side"], [data-peek-mode="center"]) [data-blok-database-drawer-page-head]');

    expect(head).toContain('margin-block: calc(-1 * var(--_blok-peek-head-reach)) 0');
    expect(head).toContain('padding-block: var(--_blok-peek-head-reach) var(--blok-space-1)');
    expect(ruleBody('[data-blok-database-drawer][data-peek-mode="side"]')).toContain('--_blok-peek-head-reach: var(--blok-space-1)');
    expect(ruleBody('[data-blok-database-drawer][data-peek-mode="side"] [data-blok-database-drawer-content]')).toContain('padding-block-start: var(--blok-space-1)');
  });
});

// notion-motion.md Round 74 §2: with no icon and no cover a full page shows the row from just under the 44px bar.
describe('full page icon row zone (Round 74 §2)', () => {
  // Only as the content's first child: a template banner above it keeps its clicks.
  it('lets the head reach up over the content\'s 40px top padding, keeping the row 80 under the bar', () => {
    const head = ruleBody('[data-blok-database-drawer][data-peek-mode="full"] [data-blok-database-drawer-page-head]:first-child:not(:has(> :is([data-blok-database-drawer-cover], [data-blok-database-drawer-icon])))');

    expect(head).toContain('margin-block-start: calc(-1 * var(--blok-space-10))');
    expect(head).toContain('padding-block-start: calc(2 * var(--blok-space-10))');
    expect(ruleBody('[data-blok-database-drawer-content]')).toContain('padding: var(--blok-space-10) 60px var(--blok-space-5)');
  });
});

// feel/findings-rowpage R29, R32: a row page file chip is at most 200 wide; its name ends in "…" and is not underlined.
describe('row page file chip', () => {
  it('caps the chip at 200px and ellipsizes the name at its end', () => {
    const chip = '[data-blok-database-drawer-prop-value] [data-blok-database-file-chip]';
    const name = ruleBody(`${chip} > [data-blok-database-cell-link]`);

    expect(ruleBody(chip)).toContain('max-width: 200px');
    expect(name).toContain('min-width: 0');
    expect(name).toContain('text-overflow: ellipsis');
    expect(name).toContain('text-decoration: none');
  });
});

// feel/findings-rowpage R15, R26: the empty page prompt box is padding 8px 0 24px 8px; the body placeholder is warm gray.
describe('row page body start', () => {
  it('pads the empty page prompt as Notion', () => {
    expect(ruleBody('[data-blok-database-row-empty]')).toContain('padding: var(--blok-space-2) 0 var(--blok-space-6) var(--blok-space-2)');
  });

  it('inks the body placeholder with the warm AA gray', () => {
    expect(ruleBody('[data-blok-database-drawer-editor] [contenteditable][data-blok-placeholder-active]:empty::before')).toContain('color: var(--blok-text-off-overlay)');
  });
});

// feel/findings-rowpage R16: the value actions sit in a bordered pill: page bg, ring and shadow. It sits 3px inside the value's 6 corner, so it nests to 4.
describe('row page value actions pill', () => {
  it('wraps Comment and Copy in a ringed pill', () => {
    const pill = ruleBody('[data-blok-database-drawer-prop-actions]');

    expect(pill).toContain('background-color: var(--blok-fill-raised)');
    expect(pill).toContain('box-shadow: var(--blok-shadow-outline-md)');
    expect(pill).toContain('border-radius: var(--blok-radius-control-sm)');
  });
});

// feel/findings-rowpage R25: the empty title's placeholder takes the database title's warm placeholder ink (T09's call).
describe('row page title placeholder', () => {
  it('uses the title placeholder token', () => {
    expect(ruleBody('[data-blok-database-drawer-title]::placeholder')).toContain('color: var(--blok-text-faint)');
  });
});

// research/07:97 and the live peek: every status pill puts 5px between its dot and its text.
describe('status pill', () => {
  it('puts 5px between the dot and the text', () => {
    expect(ruleBody('[data-blok-database-option-pill][data-status-group]')).toContain('gap: var(--blok-space-1-25)');
  });

  // Notion's 10px is half the 20px height: the pill role renders the same, and the radius law wants a role.
  it('keeps the pill radius role, which a 20px pill draws at 10px', () => {
    expect(ruleBody('[data-blok-database-option-pill][data-status-group]')).toContain('border-radius: var(--blok-radius-pill)');
  });
});

// notion-motion.md Round 26 §5 (r26-cb-parts.raw): the database checkbox is 16x16 with a 3px radius.
describe('database checkbox', () => {
  it('rounds the box 1.5px, the checkbox radius role', () => {
    expect(ruleBody('[data-blok-database-checkbox]')).toContain('border-radius: var(--blok-radius-checkbox)');
    expect(colors).toContain('--blok-radius-checkbox: 0.09375rem;');
  });
});

// notion-motion.md Round 31 §2.
describe('map view chrome', () => {
  // Notion's map is 6; the user's "media frames = block 10" decision keeps Blok's block role.
  it('rounds the map with the block role, not a map token', () => {
    expect(ruleBody('[data-blok-database-map-canvas]')).toContain('border-radius: var(--blok-radius-block)');
    expect(colors).not.toContain('--blok-radius-map');
  });

  // Round 52 §2: Notion's map is 684x400 at the column start (539), 8 short of the 692 column, 14 under the toolbar.
  it('keeps the map in the text column, 8 short of its end, 8 under the view top', () => {
    const map = ruleBody('[data-blok-database-map]');

    expect(map).toContain('padding-inline-start: calc(max(0px, calc((100% - var(--blok-content-max-width, var(--max-width-content))) * var(--_blok-database-lead, 0.5))) + var(--blok-frame-inset))');
    expect(map).toContain('padding-inline-end: calc(calc(max(0px, calc((100% - var(--blok-content-max-width, var(--max-width-content))) * var(--_blok-database-trail, 0.5))) + var(--blok-frame-inset) + var(--_blok-database-end, var(--blok-space-1))) + var(--blok-space-2))');
    expect(map).toContain('padding-block-start: var(--blok-space-2)');
  });

  // Round 52 §2: a column of 312x28 rows, pitch 29; a 20 icon box at +8, text at +36; hover 20ms ease-in.
  it('stacks the "No place" rows: 28 tall, 1 apart, icon box 20 at 8, text at 36', () => {
    // 320 wide with rows of 312: 4 in on every side (a cell editor's list has no padding).
    const box = ruleBody('[data-blok-database-map-no-place-list]');

    expect(box).toContain('padding: var(--blok-menu-plate-inset);');
    expect(box).not.toContain('gap:');
    const list = ruleBody('[data-blok-database-map-no-place-rows]');

    expect(list).toContain('display: flex');
    expect(list).toContain('flex-direction: column');
    expect(list).toContain('gap: var(--blok-space-0-25)');
    const row = ruleBody('[data-blok-database-map-no-place-row]');

    expect(row).toContain('display: flex');
    expect(row).toContain('block-size: 28px');
    expect(row).toContain('padding: 0 var(--blok-space-2)');
    expect(row).toContain('gap: var(--blok-space-2)');
    expect(row).toContain('transition: background-color 20ms ease-in');
    const icon = ruleBody('[data-blok-database-map-no-place-row] > :is([data-blok-database-page-icon], [data-blok-database-page-icon-placeholder])');

    expect(icon).toContain('inline-size: 20px');
    expect(icon).toContain('block-size: 20px');
  });

  // Round 53 §8a: the field is 296x28, 12 in and 12 down; the rows start 12 under it.
  it('boxes the "No place" search as a 296x28 field, 12 in, with the rows 12 under it', () => {
    const field = ruleBody('[data-blok-database-map-no-place-list] > [data-blok-database-map-no-place-search]');

    expect(field).toContain('margin: var(--blok-menu-plate-pad) var(--blok-menu-plate-pad) var(--blok-space-3)');
    expect(field).toContain('width: auto');
    expect(field).toContain('padding-inline: var(--blok-menu-field-pad)');
    expect(field).toContain('font-size: max(14px, var(--blok-touch-text))');
  });

  // Round 53 §8a: Notion's "No place" list caps at 70vh (501.9 in a 717 window), not the editors' window height.
  it('caps the "No place" list at 70vh', () => {
    expect(ruleBody("[data-blok-popover-custom-class~='blok-database-map-no-place-menu'] [data-blok-popover-container]"))
      .toContain('--max-height: 70vh');
  });

  // A floating bar is not a card: its 28px height gives 6 (corner rules).
  it('holds Add pin in a 28px white pill, radius 6, padding 2, 8 in from the corner', () => {
    const pill = ruleBody('[data-blok-database-map-add-pin-pill]');

    expect(pill).toContain('position: absolute');
    expect(pill).toContain('inset-block-start: var(--blok-space-2)');
    expect(pill).toContain('inset-inline-end: var(--blok-space-2)');
    expect(pill).toContain('padding: var(--blok-space-0-5)');
    expect(pill).toContain('border-radius: var(--blok-radius-control)');
    expect(pill).toContain('background-color: var(--blok-fill-page)');
    // Round 52 §2: 0.027 8/12 + 0.027 2/6 + a 0.07 ring, as the place cell's map link.
    expect(pill).toContain('box-shadow: var(--blok-shadow-outline-md)');
    const button = ruleBody('[data-blok-database-map-add-pin]');

    expect(button).toContain('inline-size: 24px');
    expect(button).toContain('block-size: 24px');
    // 2px inside the pill's 6 corner, so it nests to 4.
    expect(pill).toContain('--blok-radius-inner: max(var(--blok-radius-floor), calc(var(--blok-radius-control) - var(--blok-space-0-5)))');
    expect(button).toContain('border-radius: var(--blok-radius-inner, var(--blok-radius-control))');
    expect(button).not.toContain('box-shadow');
    // Round 52 §2: the button is clear on the white pill; its hover fill eases in 100ms.
    expect(button).toContain('background-color: transparent');
    expect(button).toContain('transition: background-color 0.1s ease-in-out');
    expect(button).not.toContain('position: absolute');
  });

  it('stacks the pin card: a 24px page icon over the crumb and a 13px 600 title', () => {
    expect(ruleBody('[data-blok-database-map-pin-card]')).toContain('flex-direction: column');
    expect(ruleBody('[data-blok-database-map-pin-card-icon] svg')).toContain('inline-size: 24px');
    expect(ruleBody('[data-blok-database-map-pin-card-icon] svg')).toContain('block-size: 24px');
    const title = ruleBody('[data-blok-database-map-pin-card-title]');

    expect(title).toContain('font-size: 13px');
    expect(title).toContain('font-weight: 600');
    expect(title).toContain('line-height: 14.95px');
  });
});

// r8-notion.md §6: Notion's pin card is a white 260x119.4 card, radius 10: the 26px page icon at 16,21, the crumb line
// at y 55 (12px/18px), the title line at 73 (18.4 tall), then an empty 24px row 4px down.
describe('map pin card box (r8-notion.md §6)', () => {
  it('is a white card with the surface corner and outline shadow', () => {
    const body = ruleBody('[data-blok-database-map-pin-card]');

    expect(body).toContain('background-color: var(--blok-popover-fill)');
    expect(body).toContain('border-radius: var(--blok-radius-surface)');
    expect(body).toContain('box-shadow: var(--blok-shadow-outline-lg)');
    expect(body).toContain('color: var(--blok-text)');
    expect(body).toContain('padding: 0 var(--blok-space-4) calc(var(--blok-space-1) + var(--blok-space-6))');
  });

  it('puts the icon box at 16,21 and the crumb at y 55', () => {
    const icon = ruleBody('[data-blok-database-map-pin-card-icon]');

    expect(icon).toContain('margin-block-start: calc(var(--blok-space-5) + var(--blok-space-0-25))');
    // A page icon takes the soft icon ink (COLOR-TOKENS.md job table).
    expect(icon).toContain('color: var(--blok-icon-soft)');
    expect(icon).toContain('inline-size: 26px');
    expect(icon).toContain('block-size: 26px');
    expect(ruleBody('[data-blok-database-map-pin-card] > div')).toContain('margin-block-start: var(--blok-space-2)');
    expect(ruleBody('[data-blok-database-map-pin-card-crumb]')).toContain('line-height: 18px');
    expect(ruleBody('[data-blok-database-map-pin-card-title]')).toContain('min-block-size: 18.4px');
  });
});

// notion-motion.md Round 59 §5: Edit property's add field is 276x28, 12 in from the 300 flyout, typed in the database ink.
describe('options add field (Round 59 §5)', () => {
  it('is 28 tall, 8 in from the list (12 from the flyout), typed in the database ink, with an AA placeholder', () => {
    const body = ruleBody('[data-blok-database-options-add-input]');

    expect(body).toContain('box-sizing: border-box');
    expect(body).toContain('block-size: 28px');
    expect(body).toContain('margin-inline: var(--blok-space-2)');
    expect(body).toContain('color: var(--blok-text)');
    expect(ruleBody('[data-blok-database-options-add-input]::placeholder')).toContain('color: var(--blok-text-off-overlay)');
  });
});

describe('the "N more…" views menu', () => {
  // Blok's top-layer popover reset clears the background at two attributes; a one-attribute rule loses to it.
  it('paints its card from the top-layer rule, which outranks the popover reset', () => {
    expect(ruleBody('[data-blok-database-tab-overflow-dropdown][data-blok-top-layer][popover]')).toContain('background: var(--blok-popover-fill)');
  });
});
