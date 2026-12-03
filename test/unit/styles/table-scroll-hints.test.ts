/**
 * A wide table says it scrolls two ways (USER, 2026-12-03): a fade on each cut
 * edge, and a slim thumb on a rail under the table. The thumb shows while the
 * table scrolls, and always on a screen with no hover.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const read = (file: string): string => readFileSync(resolve(__dirname, '../../../src/styles', file), 'utf-8');
const tables = read('tables.css');
const colors = read('colors.css');
const shared = read('slash-search.css');

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Body of the first rule in `css` whose selector list contains `selector`. */
const ruleBody = (css: string, selector: string): string =>
  new RegExp(`(?:^|[},])\\s*(?:[^{}]*,\\s*)?${escape(selector)}\\s*(?:,[^{]*)?\\{([^}]*)\\}`, 'm').exec(css)?.[1] ?? '';

/** The part of tables.css inside `@media (hover: none)`. */
const touch = ((): string => {
  const start = tables.indexOf('@media (hover: none)');

  return start === -1 ? '' : tables.slice(start, tables.indexOf('\n}\n', start));
})();

const RAIL = '[data-blok-table-thumb-rail]';
const THUMB = `${RAIL} > [data-blok-scroll-thumb="x"]`;

describe('wide table scroll hints', () => {
  it('fades the cut edge of a table that spans the editor, like any other table', () => {
    expect(tables).not.toMatch(/\[data-blok-table-bleed\][^{]*\[data-blok-table-haze\]/);
  });

  describe('the rail under the table', () => {
    it('holds 14px for the thumb, 4px under the grid', () => {
      const body = ruleBody(tables, RAIL);

      expect(body).toMatch(/height:\s*14px;/);
      // --blok-space-1 is 4px.
      expect(body).toMatch(/margin-top:\s*var\(--blok-space-1\);/);
      expect(colors).toMatch(/--blok-space-1:\s*4px;/);
    });

    it('drops below the add-row bar in an editable table: 6px gap + 16px bar + 4px air', () => {
      const selector = '[data-blok-table-thumb-rail="under-add-row"]';

      expect(ruleBody(tables, selector)).toMatch(/margin-top:\s*26px;/);
      // After the touch rule, which sets margin-top: 0 at the same specificity.
      expect(tables.lastIndexOf(selector)).toBeGreaterThan(tables.indexOf('@media (hover: none)'));
    });

    it('is not keyed on :has(), which restyles the whole table when it opens full screen', () => {
      expect(tables).not.toMatch(/:has\(> \[data-blok-table-add-row\]\)/);
    });

    it('is hidden at rest and fades in over 150ms', () => {
      const body = ruleBody(tables, RAIL);

      expect(body).toMatch(/opacity:\s*0;/);
      expect(body).toMatch(/transition:\s*opacity 150ms/);
    });

    it('shows while the table scrolls, the pointer is on the rail, or the thumb is dragged (USER, 2026-12-04)', () => {
      expect(ruleBody(tables, `${RAIL}:has(> [data-blok-scrolling])`)).toMatch(/opacity:\s*1;/);
      expect(ruleBody(tables, `${RAIL}:hover`)).toMatch(/opacity:\s*1;/);
      expect(ruleBody(tables, `${RAIL}:has(> [data-blok-dragging])`)).toMatch(/opacity:\s*1;/);
    });

    it('does not show just because the pointer is over the table', () => {
      expect(tables).not.toMatch(/\[data-blok-table-root\]:hover > \[data-blok-table-thumb-rail\]/);
    });

    it('lets a finger drag the thumb without scrolling the page', () => {
      expect(ruleBody(tables, RAIL)).toMatch(/touch-action:\s*none;/);
      // The corner-drag zone is z-index 2 (table-add-controls.ts) and overlaps the rail's end.
      expect(ruleBody(tables, RAIL)).toMatch(/z-index:\s*3;/);
    });
  });

  describe('the thumb', () => {
    it('is a 4px bar in the middle of the rail, always drawn: the rail does the fading', () => {
      const body = ruleBody(tables, THUMB);

      expect(body).toMatch(/top:\s*5px;/);
      expect(body).toMatch(/height:\s*4px;/);
      expect(body).toMatch(/opacity:\s*1;/);
      expect(body).toMatch(/background:\s*var\(--blok-table-thumb\);/);
    });

    it('thickens to 6px and darkens under the pointer and while dragged', () => {
      const body = ruleBody(tables, `${RAIL}:hover > [data-blok-scroll-thumb="x"]`);

      expect(body).toMatch(/top:\s*4px;/);
      expect(body).toMatch(/height:\s*6px;/);
      expect(body).toMatch(/background:\s*var\(--blok-table-thumb-active\);/);
      expect(ruleBody(tables, `${THUMB}[data-blok-dragging]`)).toBe(body);
    });

    it('lies along the rail from its inline start, not down the card edge', () => {
      const body = ruleBody(shared, '[data-blok-scroll-thumb="x"]');

      expect(body).toMatch(/inset-inline-start:\s*0;/);
      expect(body).toMatch(/right:\s*auto;/);
    });
  });

  describe('on a screen with no hover', () => {
    it('always shows the rail, 24px tall for a finger', () => {
      const body = ruleBody(touch, RAIL);

      expect(body).toMatch(/opacity:\s*1;/);
      expect(body).toMatch(/height:\s*24px;/);
      expect(body).toMatch(/margin-top:\s*0;/);
    });

    it('keeps the thumb 4px at rest, and 6px only while dragged', () => {
      expect(ruleBody(touch, THUMB)).toMatch(/top:\s*10px;/);
      expect(ruleBody(touch, `${RAIL}:hover > [data-blok-scroll-thumb="x"]`)).toMatch(/height:\s*4px;/);

      const dragged = ruleBody(touch, `${THUMB}[data-blok-dragging]`);

      expect(dragged).toMatch(/top:\s*9px;/);
      expect(dragged).toMatch(/height:\s*6px;/);
    });
  });

  describe('thumb colours', () => {
    const count = (needle: string): number => colors.split(needle).length - 1;

    it('are a soft ink at rest and a stronger one when active, in light', () => {
      expect(colors).toContain('--blok-table-thumb: rgba(55, 53, 47, 0.22);');
      expect(colors).toContain('--blok-table-thumb-active: rgba(55, 53, 47, 0.42);');
    });

    it('are set for both dark entry points', () => {
      expect(count('--blok-table-thumb: rgba(255, 255, 255, 0.22);')).toBe(2);
      expect(count('--blok-table-thumb-active: rgba(255, 255, 255, 0.42);')).toBe(2);
    });
  });
});
