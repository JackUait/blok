/**
 * Table cell chrome against Notion (notion-spec-2 §18.1, §20.1).
 * jsdom has no CSS, so these read the authored source; the computed look is
 * pinned in test/playwright/tests/database/database-table-cell-chrome.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const database = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

/** Every declaration block whose selector list contains `selector`, joined. */
const ruleBody = (selector: string): string =>
  [ ...database.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g) ]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .map((rule) => rule[2])
    .join(';');

describe('table file chip (§18.1)', () => {
  it('keeps every file name on one line, even in a wrapping cell', () => {
    const body = ruleBody('[data-blok-database-table-cell][data-type="files"] [data-blok-database-file-chip] > [data-blok-database-cell-link]');

    expect(body).toContain('white-space: nowrap');
    expect(body).toContain('text-overflow: ellipsis');
  });
});

// notion-spec-2 §18.1: 8px padding around a 20px line keeps the 37px row (36 + 1).
describe('8px-padded table cells (§18.1)', () => {
  const TYPES = ':is([data-type="person"], [data-type="status"], [data-type="createdBy"], [data-type="lastEditedBy"], [data-type="relation"])';
  const PILL_LINE = `[data-blok-database-table-cell]${TYPES} > [data-blok-database-cell]`;

  it('pad Status, Created by, Last edited by and Relation 8px like Person (§20.1, §21.5)', () => {
    expect(ruleBody(`[data-blok-database-table-cell]${TYPES}`)).toContain('padding: var(--blok-space-2)');
  });

  it('give the value a 20px line, filled or empty', () => {
    expect(ruleBody(PILL_LINE)).toContain('min-height: 20px');
  });

  it('draw a 20px person chip, as Notion\'s 85.9x20 chip box', () => {
    expect(ruleBody(`${PILL_LINE} > [data-blok-database-person-chip]`)).toContain('height: 20px');
  });
});

// The name is bare text: a chip that shrinks lets it run over the next person.
describe('several people in one cell', () => {
  it('never shrink, so the cell cuts them at its edge', () => {
    const chip = ruleBody('[data-blok-database-person-chip]');

    expect(chip).toContain('flex: none');
    expect(chip).not.toContain('min-width: 0');
  });
});

describe('people in a wrapped cell', () => {
  it('show a name longer than the cell in full, on more lines', () => {
    const chip = ruleBody('[data-blok-database-table-cell][data-wrap][data-type="person"] > [data-blok-database-cell] > [data-blok-database-person-chip]');

    for (const part of ['height: auto', 'max-width: 100%', 'white-space: normal', 'overflow-wrap: anywhere']) expect(chip).toContain(part);
  });
});

describe('people in the field of their editor', () => {
  const CHIP = '[data-blok-database-person-editor] [data-blok-database-person-chip]';

  it('shows a name longer than the field in full, on more lines', () => {
    expect(ruleBody(CHIP)).toContain('max-width: 100%');
    expect(ruleBody(CHIP)).toContain('white-space: normal');
    expect(ruleBody(CHIP)).toContain('overflow-wrap: anywhere');
  });
});

// The editor's corners are round and the ring's are not.
describe('a cell under its editor', () => {
  const COVERED = '[data-blok-database-table-cell][data-blok-database-table-cell-anchor][data-blok-database-cell-covered]';

  it('draws no ring', () => {
    expect(ruleBody(COVERED)).toContain('box-shadow: none');
  });

  it('keeps the shadow of the frozen edge', () => {
    expect(ruleBody(`${COVERED}[data-frozen-edge]`)).toContain('box-shadow: var(--_blok-database-frozen-shadow)');
  });
});

describe('table checkbox (§18.1)', () => {
  // notion-motion.md Round 26 §5: the box is rounded 3.
  it('draws a checked box with no border, keeping its 3px radius', () => {
    expect(ruleBody('[data-blok-database-table-cell] [data-blok-database-checkbox][data-state="checked"]')).toContain('border-width: 0');
    expect(ruleBody('[data-blok-database-checkbox]')).toContain('border-radius: var(--blok-radius-checkbox)');
  });
});
