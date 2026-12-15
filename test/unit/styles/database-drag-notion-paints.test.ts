/**
 * Database drag and selection paints match Notion (research/live-db-views-1.md).
 * jsdom has no CSS, so these read the authored source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const read = (file: string): string => readFileSync(resolve(__dirname, '../../../src/styles', file), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const database = read('database.css');

/** Every declaration block whose selector list contains `selector`, joined. */
const ruleBody = (css: string, selector: string): string =>
  [ ...css.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g) ]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .map((rule) => rule[2])
    .join(';');

describe('cursor during a card or row drag', () => {
  // Notion shows the cursor of whatever is under the pointer: `pointer` over a card, `default` over a list row.
  it('does not force `grabbing` on a dragging board or gallery', () => {
    expect(ruleBody(database, '[data-blok-database-dragging] *')).not.toContain('grabbing');
    expect(ruleBody(database, '[data-blok-database-dragging]')).not.toContain('grabbing');
  });
});

describe('list row drag', () => {
  // Notion keeps the dragged row's 0.06 gray fill (pressed 0.16, then 0.06 while it drags).
  it('keeps the hover fill on the row being dragged', () => {
    expect(ruleBody(database, '[data-blok-database-list-row][data-blok-database-drag-source]'))
      .toContain('background-color: var(--blok-fill-row-hover-overlay)');
  });
});

describe('table column headers', () => {
  it('show a grab cursor at rest', () => {
    expect(ruleBody(database, '[data-blok-database-table-column-header]')).toContain('cursor: grab');
  });

  // Notion's cursor over the dragged header is `pointer`: the header itself sits under the pointer.
  it('the dragged header copy takes the pointer and shows `pointer`', () => {
    const body = ruleBody(database, '[data-blok-database-table-column-ghost]');

    expect(body).toContain('pointer-events: auto');
    expect(body).toContain('cursor: pointer');
  });

  it('the table drop line has the 2px page-colour notch at its start', () => {
    expect(ruleBody(database, '[data-blok-database-table-drop-line]')).toContain('box-shadow: -2px 0 0 0 var(--blok-fill-page)');
  });
});

describe('board drag box', () => {
  it('cards under a running drag box take no pointer, so no hover pill or hint shows', () => {
    expect(ruleBody(database, '[data-blok-database-boxing] [data-blok-database-card]')).toContain('pointer-events: none');
  });
});

describe('selection highlights are Notion blue', () => {
  // Cell range and fill handle paints: database-table-view-css.test.ts and database-look-parity-css.test.ts.

  // Notion: a selected list row gets the 0.14 plate, 2px in (688x26 on a 692x30 row).
  it('paints a selected list row with the selection plate, 2px in', () => {
    const body = ruleBody(database, '[data-blok-database-list-row][data-blok-database-row-selected]');

    expect(body).toContain('linear-gradient(var(--blok-blue-fill-selection-overlay), var(--blok-blue-fill-selection-overlay))');
    expect(body).toContain('background-size: calc(100% - 4px) calc(100% - 4px)');
  });

  // Notion: a box-selected card gets a 0.14 blue plate, 2px in, with the card's corner.
  it('paints a box-selected card with the selection plate', () => {
    expect(ruleBody(database, '[data-blok-database-card][data-blok-database-row-selected]::after'))
      .toContain('background-color: var(--blok-blue-fill-selection-overlay)');
  });
});
