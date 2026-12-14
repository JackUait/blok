import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOOLTIP_MUTED_INK } from '../../../src/components/modules/toolbar/tooltip';

/**
 * Notion's color categories that Blok had no token for. Each one is defined with
 * Notion's own light and dark value (measured in Notion's live app), and the Blok
 * parts that paint the same element as Notion use it.
 */

interface NotionColor { name: string; notion: string; light: string | null; dark: string }

const root = resolve(__dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');
const COLORS: NotionColor[] = JSON.parse(read('scripts/notion-colors.json'));
const sheet = read('src/styles/notion-colors.css');

/** The body of the first rule whose selector list starts with `head`. */
const block = (head: string): string => {
  const start = sheet.indexOf(head);

  expect(start, `no block starting with ${head}`).toBeGreaterThanOrEqual(0);

  return sheet.slice(sheet.indexOf('{', start) + 1, sheet.indexOf('}', start));
};

const declarations = (token: string, source: string): string[] =>
  [...source.matchAll(new RegExp(`${token}:\\s*([^;]+);`, 'g'))].map(match => match[1].trim());

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('Notion color tokens', () => {
  it('lists every proposed token once', () => {
    const names = COLORS.map(color => color.name);

    expect(names.length).toBe(541);
    expect(new Set(names).size).toBe(names.length);
  });

  it('is loaded with the rest of the palette', () => {
    expect(read('src/styles/main.css')).toMatch(/@import '\.\/colors\.css';\s*@import '\.\/notion-colors\.css';/);
  });

  it('defines each light value in the light block', () => {
    const light = block(':where([data-blok-interface])');

    for (const color of COLORS.filter(entry => entry.light !== null)) {
      expect(declarations(color.name, light), color.name).toEqual([color.light]);
    }
  });

  it('defines each dark value for the system dark theme and the explicit one', () => {
    const system = block(':where(:root:not([data-blok-theme="light"]) [data-blok-interface])');
    const explicit = block(':where([data-blok-theme="dark"] [data-blok-interface])');

    for (const color of COLORS) {
      expect(declarations(color.name, system), color.name).toEqual([color.dark]);
      expect(declarations(color.name, explicit), color.name).toEqual([color.dark]);
    }
  });
});

describe('Blok parts that paint the same element as Notion', () => {
  const colors = read('src/styles/colors.css');

  it.each([
    ['--blok-item-destructive-text', '--blok-red-text-accent'],
    ['--blok-table-heading-bg', '--blok-table-header-row-column-background'],
    ['--blok-tooltip-font', '--blok-text-inverse'],
  ])('%s follows %s in every theme', (token, notion) => {
    expect(declarations(token, colors)).toEqual([`var(${notion})`]);
  });

  it('paints the tooltip hint with the inverse secondary text', () => {
    expect(TOOLTIP_MUTED_INK).toBe('var(--blok-text-inverse-soft)');
  });

  it('defaults the empty-block placeholder to the translucent disabled text', () => {
    expect(colors).toContain('--color-block-placeholder: var(--blok-placeholder-color, var(--blok-text-disabled-translucent));');
  });

  it('defaults the page title placeholder to its Notion color', () => {
    expect(read('src/styles/page-title.css')).toContain('color: var(--blok-placeholder-color, var(--blok-page-title-placeholder-text-color));');
  });

  it.each(['brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'])('the %s tag text follows Notion', (hue) => {
    expect(new Set(declarations(`--blok-database-option-${hue}-text`, read('src/styles/database.css')))).toEqual(new Set([`var(--blok-${hue}-text-primary)`]));
  });

  it.each(['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'red'])('the %s tag fill follows Notion', (hue) => {
    expect(new Set(declarations(`--blok-database-option-${hue}-bg`, read('src/styles/database.css')))).toEqual(new Set([`var(--blok-${hue}-bg-tertiary-translucent)`]));
  });
});
