/**
 * Database, table, columns and checklist radii follow the radius design system
 * (docs/plans/2026-09-30-radius-design-system.md): a role token, or the nesting
 * rule for a child of a rounded container. jsdom has no CSS cascade, so these
 * read the stylesheets.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const read = (file: string): string => readFileSync(resolve(__dirname, '../../../src/styles', file), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const FILES = ['database.css', 'tables.css', 'columns.css', 'checklist.css'];

interface Rule {
  selector: string;
  body: string;
}

/** Innermost `selector { body }` blocks, so rules inside @supports are read too. */
const rules = (css: string): Rule[] => Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
  .map(match => ({
    selector: (match[1] ?? '').replace(/\s+/g, ' ').trim(),
    body: match[2] ?? '',
  }));

const declarations = (body: string, property: string): string[] =>
  Array.from(body.matchAll(new RegExp(`(?:^|;|\\s)${property}\\s*:\\s*([^;]+);`, 'g')))
    .map(match => (match[1] ?? '').replace(/\s+/g, ' ').trim());

const radiusOf = (file: string, selector: string): string[] =>
  rules(read(file))
    .filter(rule => rule.selector === selector)
    .flatMap(rule => declarations(rule.body, 'border-radius'));

const innerOf = (file: string, selector: string): string[] =>
  rules(read(file))
    .filter(rule => rule.selector === selector)
    .flatMap(rule => declarations(rule.body, '--blok-radius-inner'));

const ROLES = 'dialog|surface|block|field|control-lg|control|control-sm|mark|pill|notch|table|checkbox|selection-bar|cell-selection';
// The last form is corner rule 2 inside a tab: the control's own role, or the tab's nested corner if smaller.
const ALLOWED = new RegExp(
  `^(?:0|50%|inherit|var\\(--blok-radius-(?:${ROLES})\\)|var\\(--blok-radius-inner, var\\(--blok-radius-(?:${ROLES})\\)\\)` +
  `|min\\(var\\(--blok-radius-(${ROLES})\\), var\\(--blok-radius-in-tab(?:-framed)?, var\\(--blok-radius-\\1\\)\\)\\))$`
);

const role = (name: string): string => `var(--blok-radius-${name})`;
const inner = (fallback: string): string => `var(--blok-radius-inner, var(--blok-radius-${fallback}))`;
const derive = (outer: string, gap: string): string =>
  `max(var(--blok-radius-floor), calc(var(--blok-radius-${outer}) - var(--blok-space-${gap})))`;

describe('radius tokens in database, table, columns and checklist CSS', () => {
  it.each(FILES)('%s: every radius is a role token, the nesting rule, 0, a circle or inherit', (file) => {
    const values = rules(read(file)).flatMap(rule => [
      ...declarations(rule.body, 'border-radius'),
      ...declarations(rule.body, 'border-(?:top|bottom)-(?:left|right)-radius'),
    ]);

    expect(values.filter(value => !ALLOWED.test(value))).toEqual([]);
  });

  it.each(FILES)('%s: a selector declares its radius once', (file) => {
    const seen = new Map<string, number>();

    for (const rule of rules(read(file))) {
      for (const part of rule.selector.split(',').map(s => s.trim())) {
        seen.set(part, (seen.get(part) ?? 0) + declarations(rule.body, 'border-radius').length);
      }
    }

    expect(Array.from(seen).filter(([, count]) => count > 1)).toEqual([]);
  });
});

describe('database board', () => {
  // Cards and "+ New page" are large parts 8px inside the column's 10 corner, so they keep their own 10 (corner rule 2).
  it('a column is a block and its cards and add-card button keep the block corner inside it', () => {
    expect(radiusOf('database.css', '[data-blok-database-column]')).toEqual([role('block')]);
    expect(innerOf('database.css', '[data-blok-database-column]')).toEqual([derive('block', '2')]);
    expect(radiusOf('database.css', '[data-blok-database-card]')).toEqual([role('block')]);
    expect(radiusOf('database.css', '[data-blok-database-add-card]')).toEqual([role('block')]);
  });

  it('the 40px column header is a large control and hands its buttons the nested corner', () => {
    expect(radiusOf('database.css', '[data-blok-database-column-header]')).toEqual([role('control-lg')]);
    expect(innerOf('database.css', '[data-blok-database-column-header]')).toEqual([derive('control-lg', '2')]);
    expect(radiusOf('database.css', '[data-blok-database-column-actions] [data-blok-database-column-menu]')).toEqual([inner('control')]);
  });

  it('the 30px add-column button, and its twin under the lanes, is a control', () => {
    expect(radiusOf('database.css', '[data-blok-database-add-column], [data-blok-database-add-lane]')).toEqual([role('control')]);
  });

  // A board card's actions sit 8px inside its 10 corner, so they nest to 4.
  it('the card action group takes the corner its card hands down', () => {
    expect(radiusOf('database.css', '[data-blok-database-card-actions]')).toEqual([inner('control')]);
    expect(innerOf('database.css', '[data-blok-database-card]')).toEqual([derive('block', '2')]);
    expect(innerOf('database.css', '[data-blok-database-gallery-card], [data-blok-database-gallery-new]')).toEqual([derive('surface', '2')]);
    expect(radiusOf('database.css', '[data-blok-database-edit-card], [data-blok-database-card-menu]'))
      .toEqual([inner('control')]);
  });

  it('the column pill (4px, research/08) is a small control', () => {
    expect(radiusOf('database.css', '[data-blok-database-column-pill]')).toEqual([role('control-sm')]);
  });

  it('scrollbar thumbs are small controls', () => {
    expect(radiusOf('database.css', '[data-blok-database-board]::-webkit-scrollbar-thumb')).toEqual([role('control-sm')]);
    expect(radiusOf('database.css', '[data-blok-database-drawer-content]::-webkit-scrollbar-thumb'))
      .toEqual([role('control-sm')]);
  });
});

describe('database tabs and menus', () => {
  it('a tab is a pill (Notion\'s 20px at 32px tall, research/07:45) and its rename input is a control', () => {
    expect(radiusOf('database.css', '[data-blok-database-tab]')).toEqual([role('pill')]);
    expect(innerOf('database.css', '[data-blok-database-tab]')).toEqual([role('control')]);
    expect(radiusOf('database.css', '[data-blok-database-tab-rename-input]')).toEqual([inner('control')]);
  });

  it('the tab ghost takes its radius from the tab it copies, not from CSS', () => {
    expect(radiusOf('database.css', '[data-blok-database-tab-ghost]')).toEqual([]);
  });

  it('tab buttons are controls', () => {
    expect(radiusOf('database.css', '[data-blok-database-add-view]')).toEqual([role('control')]);
    // notion-motion.md Round 9: the tab-bar "+" is round (radius 9999).
    expect(radiusOf('database.css', '[data-blok-database-tab-bar] > [data-blok-database-add-view]')).toEqual([role('pill')]);
    expect(radiusOf('database.css', '[data-blok-database-tab-more]')).toEqual([role('control')]);
  });

  // The overflow list pads 4 on the menu geometry tokens; its bottom keeps 3 for the last row's 1px gap.
  it.each([
    ['[data-blok-database-tab-overflow-dropdown]', 'var(--blok-menu-plate-inset) var(--blok-menu-plate-inset) calc(var(--blok-menu-plate-inset) - var(--blok-menu-row-gap))'],
    ['[data-blok-database-property-type-popover]', 'var(--blok-space-1)'],
  ])('%s is a surface with 4px padding, so its rows stay at 6px', (selector, padding) => {
    const body = rules(read('database.css')).filter(rule => rule.selector === selector).map(rule => rule.body).join('');

    expect(radiusOf('database.css', selector)).toEqual([role('surface')]);
    expect(declarations(body, 'padding')).toEqual([padding]);
    expect(innerOf('database.css', selector)).toEqual([derive('surface', '1')]);
  });

  it.each([
    '[data-blok-database-tab-overflow-item]',
    '[data-blok-database-tab-overflow-new]',
    '[data-blok-database-property-type-option]',
    '[data-blok-database-view-option][data-blok-database-view-new-source]',
  ])('%s is a menu row that nests in its card', (selector) => {
    expect(radiusOf('database.css', selector)).toEqual([inner('control')]);
  });

  it('an Add view tile is a menu row, so it keeps the control radius', () => {
    expect(radiusOf('database.css', '[data-blok-database-view-option]')).toEqual([role('control')]);
  });
});

describe('database list and drawer', () => {
  it('rows and row-like buttons are controls', () => {
    expect(radiusOf('database.css', '[data-blok-database-list-row]')).toEqual([role('control')]);
    // A 30px property slot (research/07) is a control, not a small tag; so is the "Add Date" ghost (Notion 5, Round 26 §4).
    expect(radiusOf('database.css', '[data-blok-database-list-row-property], [data-blok-database-list-row-ghost]')).toEqual([role('control')]);
    expect(radiusOf('database.css', '[data-blok-database-list-group-toggle], [data-blok-database-list-group-actions] button')).toEqual([role('control')]);
    expect(radiusOf('database.css', '[data-blok-database-drawer-add-prop]')).toEqual([role('control')]);
    expect(radiusOf(
      'database.css',
      '[data-blok-database-list] > [data-blok-database-add-row], [data-blok-database-list-rows] ~ [data-blok-database-add-row]'
    )).toEqual([role('control')]);
  });

  it('small row buttons and tags are small controls; the chevron tip is a notch', () => {
    expect(radiusOf('database.css', '[data-blok-database-list-row-handle], [data-blok-database-timeline-table-row-handle]')).toEqual([role('control-sm')]);
    expect(radiusOf('database.css', '[data-blok-database-list-row-add], [data-blok-database-timeline-table-row-add]')).toEqual([role('control')]);
    expect(radiusOf('database.css', '[data-blok-database-list-row-edit]')).toEqual([role('control-sm')]);
    expect(radiusOf('database.css', '[data-blok-database-drawer-close]')).toEqual([role('control')]);
  });

  it('drops the drawer status pill rules, which nothing renders', () => {
    expect(read('database.css')).not.toContain('data-blok-database-drawer-status');
  });
});

describe('columns and checklist', () => {
  it('the column resizer line is square, as in Notion', () => {
    expect(radiusOf('columns.css', '[data-blok-column-resizer]::before')).toEqual([]);
  });

  it('the checklist checkbox takes the checkbox corner', () => {
    expect(radiusOf('checklist.css', '[data-blok-interface] [data-list-style="checklist"] input[type="checkbox"]'))
      .toEqual([role('checkbox')]);
  });
});

describe('radius in database and table TS', () => {
  const TOOLS = resolve(__dirname, '../../../src/tools');
  const sources = (dir: string): Array<[string, string]> => readdirSync(resolve(TOOLS, dir))
    .filter(name => name.endsWith('.ts'))
    // Imported only by its own unit tests: to be deleted, not migrated.
    .filter(name => name !== 'database-view.ts')
    .map(name => [`${dir}/${name}`, readFileSync(resolve(TOOLS, dir, name), 'utf8')]);

  const files = [...sources('database'), ...sources('table')];

  it('has files to check', () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it.each(files)('%s uses no off-scale Tailwind radius class', (_name, source) => {
    const classes = Array.from(source.matchAll(/['"`\s](rounded(?:-(?:xs|sm|md|lg|xl|2xl|3xl|\[[^\]]*\]))?)(?=['"`\s])/g))
      .map(match => match[1]);

    expect(classes).toEqual([]);
  });

  it.each(files)('%s writes no literal inline radius', (_name, source) => {
    const literals = Array.from(source.matchAll(/borderRadius\s*=\s*['"`]([^'"`]*)['"`]/g))
      .map(match => match[1])
      .filter(value => !/^var\(--blok-radius-[a-z-]+\)$/.test(value));

    expect(literals).toEqual([]);
  });
});
