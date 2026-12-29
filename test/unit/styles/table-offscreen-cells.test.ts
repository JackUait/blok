/**
 * The browser checks every `content-visibility: auto` box on each frame of a
 * scroll, so a table's many parts must not be such boxes. jsdom has no CSS
 * cascade, so this reads the stylesheets.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const STYLES = resolve(__dirname, '../../../src/styles');
const rules = readdirSync(STYLES).filter(name => name.endsWith('.css')).flatMap((name) => {
  const css = readFileSync(resolve(STYLES, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

  return Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g), match => ({ selector: match[1].replace(/\s+/g, ' ').trim(), body: match[2] }));
});

describe('table cells off screen', () => {
  it('are drawn like the others: no part of a table is a box checked on each frame', () => {
    expect(rules.some(({ selector }) => selector === '[data-blok-table-cell-blocks]')).toBe(true);
    expect(rules.filter(({ selector, body }) => selector.includes('data-blok-table') && /content-visibility:\s*auto/.test(body)).map(({ selector }) => selector)).toEqual([]);
  });

  it('round to whole pixels on their own, so a card in a cell at half a pixel stays in place', () => {
    const cell = rules.find(({ selector }) => selector === '[data-blok-table-cell-blocks]');

    expect(cell?.body).toMatch(/contain:\s*layout style paint/);
  });
});
