/**
 * A menu's width is fixed by the menu width table, so a long row label ends in "…" and text outside rows wraps.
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

/** Clip, not hidden: hidden cuts the marks above and below Thai and Myanmar letters. */
const ellipsizes = (selector: string): void => {
  expect(declared(selector, 'min-width').at(-1)).toBe('0');
  expect(declared(selector, 'overflow-x').at(-1)).toBe('clip');
  expect(declared(selector, 'overflow')).toEqual([]);
  expect(declared(selector, 'text-overflow').at(-1)).toBe('ellipsis');
  expect(declared(selector, 'white-space').at(-1)).toBe('nowrap');
};

const wraps = (selector: string): void => {
  expect(declared(selector, 'white-space').at(-1)).toBe('normal');
  expect(declared(selector, 'overflow-wrap').at(-1)).toBe('anywhere');
  expect(declared(selector, 'min-width').at(-1)).toBe('0');
};

describe('database panel rows in a fixed-width menu', () => {
  it('ends a long label in "…"', () => {
    ellipsizes('[data-blok-database-panel-label]');
  });

  it('never squeezes the value on the right', () => {
    expect(declared('[data-blok-database-panel-value]', 'flex').at(-1)).toBe('0 0 auto');
  });

  it('wraps a panel note instead of widening the menu', () => {
    wraps('[data-blok-database-panel-note]');
  });
});

describe('custom database menus in a fixed-width card', () => {
  it.each([
    '[data-blok-database-date-option-label]',
    '[data-blok-database-date-zone-city]',
    '[data-blok-database-date-zone-offset]',
    '[data-blok-database-comment-mention-title]',
    '[data-blok-database-comment-mention-hint]',
    '[data-blok-database-file-action-label]',
    '[data-blok-database-formula-preview-title]',
  ])('ends a long %s in "…"', (selector) => {
    ellipsizes(selector);
  });

  it('takes the width from the code, not a stylesheet floor or pin', () => {
    expect(declared('[data-blok-database-file-actions]', 'min-width')).toEqual([]);
    expect(declared('[data-blok-database-comment-mention-menu]', 'width')).toEqual([]);
    expect(declared('[data-blok-database-formula-preview-picker]', 'width')).toEqual([]);
    expect(declared('[data-blok-database-date-remind-menu]', 'width')).toEqual([]);
    expect(declared('[data-blok-database-date-zone-menu]', 'width')).toEqual([]);
    expect(declared('[data-blok-database-date-setting-menu="dateFormat"][data-blok-top-layer][popover]', 'width')).toEqual([]);
  });
});
