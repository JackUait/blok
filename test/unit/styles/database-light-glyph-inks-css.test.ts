/**
 * Light glyph inks measured on Notion (notion-motion.md, cited per test).
 * Icons are not on the AA text list, so they take Notion's value.
 * jsdom has no CSS, so these read the source.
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

/** A token's value in light, system dark and forced dark. */
const themed = (token: string): string[] => resolveThemed([`var(${token})`, `var(${token})`, `var(${token})`]);

const SOFT = ['rgb(142, 139, 134)', 'rgb(173, 169, 163)', 'rgb(173, 169, 163)'];

describe('board and table group actions', () => {
  // L3102, L4154: ⋯ and + on a band are rgb(142, 139, 134).
  it('draws the ⋯ and + glyphs in Notion\'s gray, in both themes', () => {
    for (const selector of [
      '[data-blok-database-table-group-actions] button',
      '[data-blok-database-board-lane-actions] button',
    ]) {
      expect(ruleBody(selector)).toContain('color: var(--blok-icon-soft)');
    }
    expect(themed('--blok-icon-soft')).toEqual(SOFT);
  });

  // L2283: the plus is rgb(173, 169, 163); the text keeps Blok's AA add ink.
  it('"+ New group" draws its plus in Notion\'s light gray and keeps its AA text ink', () => {
    expect(ruleBody('[data-blok-database-add-column-icon]')).toContain('color: var(--blok-icon-faint)');
    expect(ruleBody('[data-blok-database-add-column]')).toContain('color: var(--blok-text-faint)');
    expect(themed('--blok-icon-faint')[0]).toBe('rgb(173, 169, 163)');
  });

  // L2365: Notion's pin is rgb(161, 158, 153), 2.67:1 on white. The button has no text, so it keeps Blok's 3:1 ink.
  it('"Unpin group" keeps Blok\'s 115 ink, not Notion\'s 161', () => {
    expect(ruleBody('[data-blok-database-pinned-group-unpin]')).toContain('color: var(--blok-text-faint)');
    expect(themed('--blok-text-faint')[0]).toBe('rgb(112, 111, 108)');
    expect(database).not.toContain('--blok-database-pinned-unpin-icon');
  });
});

describe('card page glyph', () => {
  // L350, L4644: the pageEmpty and page glyphs are rgb(142, 139, 134).
  it('draws the card page glyph in Notion\'s gray, in both themes', () => {
    for (const selector of [
      '[data-blok-database-card-edit-glyph]',
      '[data-blok-database-card] > [data-blok-database-page-icon-placeholder]',
      '[data-blok-database-gallery-card] > [data-blok-database-page-icon-placeholder]',
    ]) {
      expect(ruleBody(selector)).toContain('color: var(--blok-icon-soft)');
    }
    // Dark is the card actions ink, rgb(173, 169, 163).
    expect(themed('--blok-icon-soft')).toEqual(SOFT);
  });
});

describe('table OPEN pill', () => {
  // L7549: the open glyph is rgb(142, 139, 134); the OPEN label keeps its AA ink.
  it('draws the glyph in Notion\'s gray, in both themes', () => {
    expect(ruleBody('[data-blok-database-table-open] svg')).toContain('color: var(--blok-icon-soft)');
    // Dark is the table header ink, rgb(173, 169, 163).
    expect(themed('--blok-icon-soft')).toEqual(SOFT);
  });
});

describe('map add-pin button', () => {
  // L3269, L5658: the pin glyph is rgb(142, 139, 134). The button has no text, only an aria-label.
  it('draws the pin in Notion\'s gray, in both themes', () => {
    expect(ruleBody('[data-blok-database-map-add-pin]')).toContain('color: var(--blok-icon-soft)');
    expect(themed('--blok-icon-soft')).toEqual(SOFT);
  });
});
