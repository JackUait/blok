/**
 * A panel has a fixed width per language, so its rows fit by cutting a label, and text outside rows wraps.
 * jsdom has no CSS, so these read the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
const database = strip(readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8'));

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every declaration of `name` in top-level rules whose selector list holds exactly `selector`. */
const declared = (selector: string, name: string): string[] =>
  [...database.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g)]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .flatMap((rule) => [...rule[2].matchAll(new RegExp(`(?:^|[;\\s])${escape(name)} ?: ?([^;]+);`, 'g'))].map((m) => m[1].trim()));

describe('database panel rows in a fixed-width card', () => {
  // overflow: hidden would also cut the marks above and below Myanmar and Thai letters.
  it('ends a label that does not fit in an ellipsis, clipping only sideways', () => {
    const label = '[data-blok-database-panel-label]';

    expect(declared(label, 'min-width')).toEqual(['0']);
    expect(declared(label, 'overflow-x')).toEqual(['clip']);
    expect(declared(label, 'overflow')).toEqual([]);
    expect(declared(label, 'text-overflow')).toEqual(['ellipsis']);
    expect(declared(label, 'white-space')).toEqual(['nowrap']);
  });

  it('never shrinks the value on the right', () => {
    expect(declared('[data-blok-database-panel-value]', 'flex')).toEqual(['0 0 auto']);
  });

  it.each(['[data-blok-database-panel-note]', '[data-blok-database-panel-description]'])('wraps %s instead of widening the card', (selector) => {
    expect(declared(selector, 'white-space')).toEqual(['normal']);
    expect(declared(selector, 'overflow-wrap')).toEqual(['anywhere']);
    expect(declared(selector, 'min-width')).toEqual(['0']);
  });
});
