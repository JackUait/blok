/**
 * The controls research/26 §3 and §1b measured that Blok lacked, light and
 * dark (§4a). jsdom has no CSS, so these read the authored source; the
 * computed look is pinned in test/playwright/tests/database/database-notion-elements.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { normalizeColor, resolveColor, resolveThemed } from './helpers/notion-color';

const database = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const ruleBody = (selector: string): string =>
  [ ...database.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g) ]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .map((rule) => rule[2])
    .join(';');

/** Notion stores 8-digit hex, so alpha is compared as its byte. */
const colorByte = (color: string): string => {
  const rgba = normalizeColor(color).match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/);

  return rgba === null ? color : `${rgba[1]}, ${rgba[2]}, ${rgba[3]}, ${Math.round(Number(rgba[4] ?? 1) * 255)}`;
};

/** A token's values in source order: light, system dark, forced dark. */
const tokenValues = (name: string): string[] =>
  [ ...database.matchAll(new RegExp(`${name}: ([^;]+);`, 'g')) ].map((m) => m[1].trim());

/** A token's three values resolved per theme, alpha as its byte. */
const tokenBytes = (name: string): string[] => resolveThemed(tokenValues(name)).map(colorByte);

const SORT_BUTTON = '[data-blok-database-sort-row] > [data-blok-database-panel-row]:not([data-blok-database-sort-remove])';
const SORT_BUTTON_HOVER = '[data-blok-database-sort-row] > [data-blok-database-panel-row]:not([data-blok-database-sort-remove]):hover:not(:disabled)';

describe('sort panel buttons (research/26 §3a, §4a)', () => {
  it('are 32px tall, a control nested in the card corner, bordered with the measured control border', () => {
    const body = ruleBody(SORT_BUTTON);

    expect(body).toContain('height: 32px');
    expect(body).toContain('border: 1px solid var(--blok-database-table-control-border)');
    expect(body).toContain('border-radius: var(--blok-radius-inner, var(--blok-radius-control))');
    expect(body).toContain('font-weight: 500');
    expect(tokenBytes('--blok-database-table-control-border')).toEqual([ 'rgba(28, 19, 1, 0.11)', 'rgba(255, 255, 235, 0.1)', 'rgba(255, 255, 235, 0.1)' ].map(colorByte));
  });

  it('sit on the measured rest fill and hover to the measured fill', () => {
    expect(ruleBody(SORT_BUTTON)).toContain('background-color: var(--blok-database-sort-button-bg)');
    expect(ruleBody(SORT_BUTTON_HOVER)).toContain('background-color: var(--blok-database-sort-button-hover-bg)');
    expect(resolveThemed(tokenValues('--blok-database-sort-button-bg'))).toEqual([ 'rgb(255, 255, 255)', 'rgb(25, 25, 25)', 'rgb(25, 25, 25)' ]);
    expect(resolveThemed(tokenValues('--blok-database-sort-button-hover-bg'))).toEqual([ 'rgb(244, 243, 243)', 'rgb(38, 38, 38)', 'rgb(38, 38, 38)' ]);
  });
});

describe('selection bar dividers (research/26 §3b, §4a)', () => {
  // notion-motion.md Round 27 §3: the segments abut (gap 0); the shadow alone divides them.
  it('draw a 1px shadow on the end side of every segment but the last, with no gap', () => {
    expect(ruleBody('[data-blok-database-table-selection-bar]')).toContain('gap: 0');
    expect(ruleBody('[data-blok-database-table-selection-bar] > :not(:last-child)')).toContain('box-shadow: var(--blok-database-table-border) 1px 0 0 0');
    expect(ruleBody('[dir="rtl"] [data-blok-database-table-selection-bar] > :not(:last-child)')).toContain('box-shadow: var(--blok-database-table-border) -1px 0 0 0');
    expect(tokenBytes('--blok-database-table-border')).toEqual([ 'rgba(42, 28, 0, 0.07)', 'rgba(255, 255, 243, 0.082)', 'rgba(255, 255, 243, 0.082)' ].map(colorByte));
  });
});

describe('table selection bar fade (notion-motion.md Round 14, row checkbox)', () => {
  const TABLE_BARS = [
    '[data-blok-database-selecting="table"] > [data-blok-database-table-selection-bar]',
    '[data-blok-database-table] > [data-blok-database-table-selection-bar]',
  ];

  it('fades in over 200ms ease when the first row is picked', () => {
    for (const selector of TABLE_BARS) {
      expect(ruleBody(selector)).toContain('animation: blok-database-confirm-fade 200ms ease both');
    }
  });

  it('appears at once under reduced motion', () => {
    const reduced = [ ...database.matchAll(/@media \(prefers-reduced-motion: reduce\) \{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g) ]
      .map((m) => m[1])
      .filter((block) => TABLE_BARS.every((selector) => block.includes(selector)));

    expect(reduced.join(' ')).toContain('animation: none');
  });
});

describe('table selection bar fade-out (notion-motion.md Round 16 §2)', () => {
  const LEAVING = '[data-blok-database-table-selection-bar-leaving]';

  it('fades the leaving bar 1 to 0 over 200ms ease, with no slide or scale', () => {
    const body = ruleBody(LEAVING);

    expect(body).toContain('animation: blok-database-confirm-fade-out 200ms ease forwards');
    expect(body).toContain('pointer-events: none');
    expect(body).not.toContain('transform');
  });

  it('keeps the leaving bar looking and sitting like the bar', () => {
    for (const selector of [
      '[data-blok-database-table-selection-bar]',
      '[data-blok-database-view-bar] > [data-blok-database-table-selection-bar]',
      '[data-blok-database-title-row] > [data-blok-database-table-selection-bar]',
      '[data-blok-database-table-selection-bar] > :not(:last-child)',
      '[data-blok-database-table-selection-bar] button',
      '[data-blok-database-table-selection-bar] svg',
    ]) {
      expect(ruleBody(selector.replace('[data-blok-database-table-selection-bar]', LEAVING))).toContain(ruleBody(selector));
    }
    expect(ruleBody('[data-blok-database-view-bar]:has(> [data-blok-database-table-selection-bar-leaving])')).toContain('position: relative');
    expect(ruleBody('[data-blok-database-title-row]:has(> [data-blok-database-table-selection-bar-leaving])')).toContain('position: relative');
  });

  it('fades the row halo out with the bar: only its opacity changes', () => {
    expect(ruleBody('[data-blok-database-table-row]::after')).toContain('background-color: var(--blok-icon-active-bg)');
    expect(ruleBody('[data-blok-database-table-row]::after')).toContain('transition: opacity 200ms ease');
    expect(ruleBody('[data-blok-database-table-row][aria-selected="true"]::after')).not.toContain('background-color');
  });
});

describe('property menu "Change icon" button (research/26 §3c, §4a)', () => {
  it('is bordered with no fill and hovers to the measured fill', () => {
    const body = ruleBody('[data-blok-database-property-menu-icon]');

    expect(body).toContain('border: 1px solid var(--blok-database-table-control-border)');
    expect(body).toContain('border-radius: var(--blok-radius-inner, var(--blok-radius-control))');
    expect(body).toContain('color: var(--blok-database-property-icon-button-ink)');
    expect(ruleBody('[data-blok-database-property-menu-icon]:hover')).toContain('background-color: var(--blok-database-property-icon-button-hover-bg)');
    expect(tokenValues('--blok-database-property-icon-button-ink')).toEqual([ 'rgb(85, 83, 78)', 'rgb(211, 211, 211)', 'rgb(211, 211, 211)' ]);
    expect(resolveThemed(tokenValues('--blok-database-property-icon-button-hover-bg'))).toEqual([ 'rgb(249, 248, 247)', 'rgb(32, 32, 32)', 'rgb(32, 32, 32)' ]);
  });
});

describe('property menu "Add property description" (i) button (research/26 §3c)', () => {
  it('is 15x20 with no fill and draws its glyph in the measured ink', () => {
    const body = ruleBody('[data-blok-database-property-menu-description-button]');

    expect(body).toContain('width: 15px');
    expect(body).toContain('height: 20px');
    expect(body).toContain('background: transparent');
    expect(body).toContain('color: var(--blok-database-table-header-icon)');
    // Light is measured; dark borrows the View settings × glyph ink (r26:174).
    expect(tokenValues('--blok-database-table-header-icon')).toEqual([ 'rgb(142, 139, 134)', 'rgb(173, 169, 163)', 'rgb(173, 169, 163)' ]);
  });
});

// research/35 §5: 1 line 20px, 2 lines 40px, then 60px and it scrolls.
describe('property description field growth (research/35 §5)', () => {
  it('grows with its text up to three lines, then scrolls', () => {
    const body = ruleBody('textarea[data-blok-database-property-description][data-blok-field]');

    expect(body).toContain('field-sizing: content');
    // 60px of text plus 3px padding and a 1px border on each side (border-box).
    expect(body).toContain('max-height: 68px');
    expect(body).toContain('overflow-y: auto');
  });
});

describe('view settings Close × (research/26 §1b, §4a)', () => {
  it('is a 20px round button on the measured fills', () => {
    const body = ruleBody('[data-blok-database-panel-close]');

    expect(body).toContain('width: 20px');
    expect(body).toContain('height: 20px');
    expect(body).toContain('border-radius: 50%');
    expect(body).toContain('background-color: var(--blok-database-panel-close-bg)');
    expect(body).toContain('margin-inline-start: auto');
    expect(ruleBody('[data-blok-database-panel-close]:hover')).toContain('background-color: var(--blok-database-panel-close-hover-bg)');
    expect(tokenBytes('--blok-database-panel-close-bg')).toEqual([ 'rgba(42, 28, 0, 0.07)', 'rgba(255, 255, 235, 0.1)', 'rgba(255, 255, 235, 0.1)' ].map(colorByte));
    expect(tokenValues('--blok-database-panel-close-hover-bg')).toEqual([ 'rgba(42, 28, 0, 0.106)', 'rgba(255, 255, 235, 0.153)', 'rgba(255, 255, 235, 0.153)' ]);
  });
});

describe('pressed and hover fills, light and dark (research/27 §6)', () => {
  const ROW_ACTIVE = '[data-blok-database-panel-row]:active:not(:disabled):not([data-blok-database-layout-locked])';

  it('a View settings row presses to the measured fills: light is the hover ink at double alpha (research/30 B5)', () => {
    expect(tokenValues('--blok-database-panel-row-active-bg')).toEqual([ 'rgba(33, 27, 23, 0.102)', 'rgba(255, 255, 255, 0.11)', 'rgba(255, 255, 255, 0.11)' ]);
    expect(tokenValues('--blok-database-table-header-hover-bg')[0]).toBe('var(--blok-database-hover-bg)');
    expect(resolveColor(tokenValues('--blok-database-hover-bg')[0] ?? '', 'light')).toBe('rgba(33, 27, 23, 0.051)');
    expect(ruleBody(ROW_ACTIVE)).toContain('background-color: var(--blok-database-panel-row-active-bg)');
    expect(tokenValues('--blok-database-table-header-hover-bg').slice(1)).toEqual([ 'rgba(255, 255, 255, 0.055)', 'rgba(255, 255, 255, 0.055)' ]);
    // The press rule must come after the hover rule, which it ties on specificity while both match.
    expect(database.indexOf(ROW_ACTIVE)).toBeGreaterThan(database.indexOf('[data-blok-database-panel-row]:hover:not(:disabled)'));
  });

  it('the panel × presses to the measured fills', () => {
    expect(ruleBody('[data-blok-database-panel-close]:active')).toContain('background-color: var(--blok-database-panel-close-active-bg)');
    expect(tokenValues('--blok-database-panel-close-active-bg')).toEqual([ 'rgba(33, 27, 23, 0.102)', 'rgba(255, 255, 255, 0.11)', 'rgba(255, 255, 255, 0.11)' ]);
    expect(database.indexOf('[data-blok-database-panel-close]:active')).toBeGreaterThan(database.indexOf('[data-blok-database-panel-close]:hover'));
  });

  it('Today and Now hover to the measured fills', () => {
    expect(ruleBody('[data-blok-database-date-today]:hover')).toContain('background-color: var(--blok-database-date-today-hover-bg)');
    expect(ruleBody('[data-blok-database-date-today]:hover')).not.toContain('--blok-item-hover-bg');
    expect(resolveThemed(tokenValues('--blok-database-date-today-hover-bg'))).toEqual([ 'rgba(33, 27, 23, 0.051)', 'rgba(255, 255, 255, 0.055)', 'rgba(255, 255, 255, 0.055)' ]);
  });
});

describe('"Manage in Calendar" row arrow (research/26 §3d light, research/30 B4 dark)', () => {
  it('is the gutter ink: rgb(173, 169, 163) light, rgb(125, 122, 117) dark', () => {
    expect(ruleBody('[data-blok-database-panel-external]')).toContain('color: var(--blok-database-table-gutter-icon)');
    expect(resolveThemed(tokenValues('--blok-database-table-gutter-icon'))).toEqual([ 'rgb(173, 169, 163)', 'rgb(125, 122, 117)', 'rgb(125, 122, 117)' ]);
  });
});

describe('delete-last-view dialog × (research/26 §5a, research/30 B3)', () => {
  it('is a 24px button at the top right on the measured fill (light: research/35 §10)', () => {
    const body = ruleBody('[data-blok-database-confirm-close]');

    expect(ruleBody('[data-blok-database-confirm-dialog]')).toContain('position: relative');
    expect(body).toContain('position: absolute');
    expect(body).toContain('inset-inline-end: var(--blok-space-3)');
    expect(body).toContain('width: 24px');
    expect(body).toContain('height: 24px');
    // A round icon button is not a chip. It sits 10px under the dialog's 12 corner, so it nests to 4.
    expect(body).toContain('border-radius: var(--blok-radius-control-sm)');
    expect(body).toContain('background-color: var(--blok-database-confirm-close-bg)');
    expect(tokenBytes('--blok-database-confirm-close-bg')).toEqual([ 'rgba(42, 28, 0, 0.07)', 'rgba(255, 255, 243, 0.082)', 'rgba(255, 255, 243, 0.082)' ].map(colorByte));
  });

  it('draws no ring on a pointer focus: its ring is an outline, which the preflight pointer guard hides', () => {
    expect(ruleBody('[data-blok-database-confirm-close]')).not.toContain('box-shadow');
    expect(ruleBody('[data-blok-database-confirm-close]:focus-visible')).toContain('outline: 2px solid var(--blok-focus-ring)');
  });
});

// notion-spec-2 §24.8: Notion's ink rgb(125,122,117) fails AA at 12px, so the heading keeps Blok's secondary ink.
describe('Edit property "Options" heading and status group names (notion-spec-2 §24.8)', () => {
  it('read 12/14.4, weight 500, in the secondary ink', () => {
    const body = ruleBody('[data-blok-database-options-heading]');

    expect(body).toContain('font-size: 12px');
    expect(body).toContain('line-height: 14.4px');
    expect(body).toContain('font-weight: 500');
    expect(body).toContain('color: var(--blok-database-ink-secondary)');
  });
});

// research/33 §3.2 (cardlay.sh reads `outline` on a 109x82 button beside its label): 1px gray, 2px when picked.
describe('board Card layout tiles (research/33 §3.2)', () => {
  const DRAWING = '[data-blok-database-card-layout-drawing]';
  const PICKED = '[data-blok-database-card-layout-tile][aria-pressed="true"] [data-blok-database-card-layout-drawing]';

  it('are 109x82 with a 10px radius and a 1px outline outside the box', () => {
    const body = ruleBody(DRAWING);

    expect(body).toContain('inline-size: 109px');
    expect(body).toContain('block-size: 82px');
    expect(body).toContain('border-radius: var(--blok-radius-surface)');
    expect(body).toContain('outline: 1px solid var(--blok-database-tpl-border)');
    expect(body).not.toContain('border:');
  });

  it('draw the picked tile with a 2px outline in ink', () => {
    const body = ruleBody(PICKED);

    expect(body).toContain('outline: 2px solid var(--blok-database-ink)');
    expect(body).not.toContain('box-shadow');
  });
});

// Menu geometry: Layout rows are panel rows like any other, plates 4 in, 1px apart, the line 4 clear.
describe('View settings Layout page rows', () => {
  it('keep no geometry of their own', () => {
    expect(ruleBody('[data-blok-database-panel-page="layout"] [data-blok-database-panel-row]')).toBe('');
    expect(ruleBody('[data-blok-database-panel-page="layout"] > [data-blok-database-panel-separator]')).toBe('');
  });

  it('take the panel rows\' 1px step and the line\'s 4px clearance', () => {
    expect(ruleBody('[data-blok-database-panel-row] + [data-blok-database-panel-row]')).toContain('margin-block-start: var(--blok-menu-row-gap)');
    expect(ruleBody('[data-blok-database-panel-separator]')).toContain('margin-block: var(--blok-menu-line-clear)');
  });
});

// r35:497-509 (two rules 32 tall at y 133 and 173) and r10-sort-popover.png (box top 305, rule 313, Add sort 351, bottom 412).
describe('sort panel rule list (r35:497-509, r10-sort-popover.png)', () => {
  it('puts rules 40px apart: a 32px row and an 8px gap', () => {
    expect(ruleBody('[data-blok-database-panel-page="sort"] > [data-blok-database-panel-list]')).toContain('gap: var(--blok-space-2)');
  });

  it('starts the first rule 8px down and Add sort 6px under the last rule, 107 tall with one rule', () => {
    expect(ruleBody('[data-blok-database-panel-page="sort"] > [data-blok-database-panel-list]')).toContain('margin-block: var(--blok-space-1) var(--blok-space-1-5)');
    expect(ruleBody('[data-blok-database-panel-page="sort"]')).toContain('padding-block-end: var(--blok-space-1)');
  });

  // r18-sort-one.raw (Add sort +46, Delete sort +75), r35-sort2.raw (441.8 / 470.8), r17-sort-one.raw (Delete alone: 78 tall).
  it('puts Delete sort 29 under Add sort, as every Notion menu row', () => {
    expect(ruleBody('[data-blok-database-panel-page="sort"] > [data-blok-database-panel-row] + [data-blok-database-panel-row]')).toContain('margin-block-start: var(--blok-space-0-25)');
  });

  // r27-pm-sortpop.raw: the pinned modal's editor has no handle, so its property button sits 12 in (392 - 380).
  it('starts the property button 12px in when the rules have no handle', () => {
    expect(ruleBody('[data-blok-database-sort-compact][data-blok-database-panel-page="sort"] > [data-blok-database-panel-list]')).toContain('padding-inline: var(--blok-space-2)');
  });
});

// notion-motion.md Round 35 gap 6 (r35-sort2.raw): a 351.1-wide popover at x 539 with a 16px handle glyph at 553 (+14),
// the property button at 579 (+40), the × glyph 19.9 after the widest direction button and 18 from the edge.
describe('sort panel insets (Round 35 gap 6)', () => {
  const PAGE = '[data-blok-database-panel-page="sort"]';

  it('draws a 16px handle glyph 14px in, and the property button 40px in', () => {
    expect(ruleBody(`${PAGE} > [data-blok-database-panel-list]`)).toContain('padding-inline: var(--blok-space-2-25) var(--blok-space-2-5)');
    expect(ruleBody(`${PAGE} [data-blok-database-panel-handle]`)).toContain('margin-inline-end: var(--blok-space-2-25)');
    expect(ruleBody(`${PAGE} [data-blok-database-panel-handle] svg`)).toContain('width: 16px');
    expect(ruleBody(`${PAGE} [data-blok-database-panel-handle] svg`)).toContain('height: 16px');
  });

  // notion-motion.md Round 114 §1 #8 (r114-n-sortrule-handle-ink.raw): the handle glyph is 142 in light, 173 in dark.
  it('inks the sort rule handle 142 in light and 173 in dark', () => {
    expect(ruleBody(`${PAGE} [data-blok-database-panel-handle]`)).toContain('color: var(--blok-database-sort-handle-ink)');
    // Order: light, the dark media query, the dark theme attribute.
    expect(tokenValues('--blok-database-sort-handle-ink')).toEqual(['rgb(142, 139, 134)', 'rgb(173, 169, 163)', 'rgb(173, 169, 163)']);
  });

  it('keeps the × glyph 20px after the direction button and 18px from the edge', () => {
    expect(ruleBody('[data-blok-database-sort-row] > [data-blok-database-panel-row]:nth-child(2)')).toContain('margin-inline-end: var(--blok-space-2)');
  });
});
