/**
 * Database properties in dark against Notion's live dark round (notion-spec-2 §23).
 * jsdom has no CSS, so these read the authored source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveThemed } from './helpers/notion-color';

const database = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const ruleBody = (selector: string): string =>
  [ ...database.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g) ]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .map((rule) => rule[2])
    .join(';');

/** A token's light, system dark and forced dark colors. */
const paints = (token: string): string[] => resolveThemed(Array<string>(3).fill(`var(${token})`));

/** A token's raw values in notion-colors.css source order: light, system dark, forced dark. */
const NOTION = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf8');
const raw = (token: string): string[] =>
  [ ...NOTION.matchAll(new RegExp(`${token}: ([^;]+);`, 'g')) ].slice(0, 3).map((m) => m[1].trim());

describe('table cells at rest in dark (§23.1)', () => {
  it('draws the title page icon in Notion\'s dark rgb(125, 122, 117) and keeps light on the header icon ink', () => {
    expect(paints('--blok-icon-faint').slice(1)).toEqual(['rgb(125, 122, 117)', 'rgb(125, 122, 117)']);
    expect(ruleBody('[data-blok-database-table-cell] > [data-blok-database-page-icon-placeholder]'))
      .toContain('color: var(--blok-icon-faint)');
  });

  it('draws the file glyph in rgb(230, 229, 227) in dark and in the text ink in light', () => {
    expect(paints('--blok-icon').slice(1)).toEqual(['rgb(230, 229, 227)', 'rgb(230, 229, 227)']);
    expect(ruleBody('[data-blok-database-file-chip-icon]')).toContain('color: var(--blok-icon)');
    expect(ruleBody('[data-blok-database-files-editor][data-layout="table"] [data-blok-database-file-row] > [data-blok-database-file-chip-icon]'))
      .toContain('color: var(--blok-icon)');
  });

  it('fills a letter avatar with rgb(37, 37, 37) and a faint 1px inner ring in dark, as before in light', () => {
    expect(paints('--blok-fill-strong-overlay')).toEqual([
      'rgba(42, 28, 0, 0.071)',
      'rgba(255, 255, 243, 0.082)',
      'rgba(255, 255, 243, 0.082)',
    ]);
    const initial = ruleBody('[data-blok-database-person-initial]');

    expect(initial).toContain('background-color: var(--blok-fill-strong-overlay)');
    expect(initial).toContain('box-shadow: inset 0 0 0 1px var(--blok-ui-user-avatar-inner-outline)');
  });
});

describe('OPEN button on a hovered title in dark (§23.2)', () => {
  it('shows Notion\'s inner 4px-round rgb(37, 37, 37) box inside the rgb(32, 32, 32) frame', () => {
    expect(paints('--blok-white-button-fill')).toEqual(['rgb(255, 255, 255)', 'rgb(37, 37, 37)', 'rgb(37, 37, 37)']);
    expect(paints('--blok-fill-raised').slice(1)).toEqual(['rgb(32, 32, 32)', 'rgb(32, 32, 32)']);
    expect(raw('--blok-shadow-outline-md').slice(1)).toEqual([
      '0px 0px 0px 1px #383836, 0px 4px 12px -2px #19191914',
      '0px 0px 0px 1px #383836, 0px 4px 12px -2px #19191914',
    ]);
    const open = ruleBody('[data-blok-database-table-open]');

    expect(open).toContain('background-color: var(--blok-white-button-fill)');
    expect(open).toContain('box-shadow: inset 0 0 0 2px var(--blok-fill-raised), var(--blok-shadow-outline-md)');
  });

  it('leaves the cell hover buttons\' box on the plain frame, as Notion has no inner box there', () => {
    expect(ruleBody('[data-blok-database-table-cell-actions]')).toContain('box-shadow: var(--blok-shadow-outline-md)');
  });
});

describe('select and multi-select chips in the editor\'s top field in dark (§23.3)', () => {
  // notion-live-3/multi-select-editor.png: light's × is the same neutral grey on every chip colour, not the pill ink.
  it('draw their × in rgb(173, 169, 163); light draws it neutral grey', () => {
    expect(paints('--blok-icon-soft')).toEqual(['rgb(142, 139, 134)', 'rgb(173, 169, 163)', 'rgb(173, 169, 163)']);
    expect(ruleBody('[data-blok-database-select-chip-remove]')).toContain('color: var(--blok-icon-soft)');
  });

  it('leave a person chip\'s × on the ink, as Notion\'s is rgb(240, 239, 237)', () => {
    expect(ruleBody('[data-blok-database-person-remove]')).not.toContain('var(--blok-icon-soft)');
  });
});

describe('date picker in dark (§23.3)', () => {
  it('greys other-month days with the faint text ink, rgb(155, 154, 151) in dark', () => {
    expect(paints('--blok-text-faint').slice(1)).toEqual(['rgb(155, 154, 151)', 'rgb(155, 154, 151)']);
    expect(ruleBody('[data-blok-database-date-day][data-outside]')).toContain('color: var(--blok-text-faint)');
  });

  it('draws the month arrows in the soft icon ink, rgb(173, 169, 163) in dark', () => {
    expect(paints('--blok-icon-soft').slice(1)).toEqual(['rgb(173, 169, 163)', 'rgb(173, 169, 163)']);
    expect(ruleBody('[data-blok-database-date-prev]')).toContain('color: var(--blok-icon-soft)');
  });

  it('draws the chevron after a row value in rgb(125, 122, 117), and leaves the Remind check alone', () => {
    expect(paints('--blok-icon-faint').slice(1)).toEqual(['rgb(125, 122, 117)', 'rgb(125, 122, 117)']);
    expect(ruleBody('[data-blok-database-date-remind-chevron]')).toContain('color: var(--blok-icon-faint)');
    expect(ruleBody('[data-blok-database-date-remind-check]')).toContain('color: var(--blok-text-soft)');
  });
});

describe('relation picker in dark (§23.3)', () => {
  it('lifts a row\'s "+" / "−" button with Notion\'s small dark shadow', () => {
    const shadow = '0px 0px 0px 1px #383836, 0px 4px 12px -2px #19191914';

    expect(raw('--blok-shadow-outline-md').slice(1)).toEqual([shadow, shadow]);
    expect(ruleBody('[data-blok-database-relation-editor] [data-blok-database-relation-head] ~ [role="listbox"] [data-blok-database-relation-toggle]'))
      .toContain('box-shadow: var(--blok-shadow-outline-md)');
  });
});

describe('header menu values in dark (§23.4)', () => {
  const MENU = '[data-blok-popover][data-blok-popover-custom-class~=\'blok-database-header-menu\']';

  it('grey a row value ("Manual") with the faint text ink, an AA step above Notion\'s rgb(125, 122, 117)', () => {
    expect(paints('--blok-text-faint').slice(1)).toEqual(['rgb(155, 154, 151)', 'rgb(155, 154, 151)']);
    expect(ruleBody(`${MENU} [data-blok-popover-item-value]`)).toContain('color: var(--blok-text-faint)');
  });

  it('draw the chevron after a value in Notion\'s rgb(125, 122, 117)', () => {
    expect(ruleBody(`${MENU} [data-blok-popover-item-value] + [data-blok-popover-item-icon-chevron-right]`))
      .toContain('color: var(--blok-icon-faint)');
  });
});

describe('"Add a property" type list in dark (§23.4)', () => {
  it('draws the type icons in the glyph ink, rgb(230, 229, 227) in dark; light is the header icon gray (Round 41)', () => {
    expect(ruleBody('[data-blok-database-property-type-option-icon]')).toContain('color: var(--blok-icon)');
    expect(paints('--blok-icon').slice(1)).toEqual(['rgb(230, 229, 227)', 'rgb(230, 229, 227)']);
  });
});

// notion-motion.md Round 103 §1 #6 (r103-n-row48-rclick-menu-dark.raw): the row menu's "Page" label is rgb(173, 169, 163)
// in dark. Light is unread, so it keeps the menu section label ink.
describe('the row menu\'s "Page" label in dark', () => {
  it('takes Notion\'s rgb(173, 169, 163) in dark', () => {
    expect(paints('--blok-text-soft').slice(1)).toEqual(['rgb(173, 169, 163)', 'rgb(173, 169, 163)']);
    expect(ruleBody('[data-blok-database-row-menu-heading]')).toContain('color: var(--blok-text-soft)');
  });
});
