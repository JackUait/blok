import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HUE_ROLES, hueToken } from '../../../src/shared/hue-token';

const SHEET = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf8');
const PRESETS = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
// Every pair a part paints: the nine presets in every role, default in every role but the callout's deep ink,
// and teal only as a chart hue.
const PAIRS = [
  ...PRESETS.flatMap((color) => HUE_ROLES.map((role) => [color, role])),
  ...HUE_ROLES.filter((role) => role !== 'text-deep').map((role) => ['default', role]),
  ['teal', 'icon-accent'],
];

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('hueToken', () => {
  it('names a color\'s role token, with no color word for default', () => {
    expect(hueToken('blue', 'fill-strong-overlay')).toBe('var(--blok-blue-fill-strong-overlay)');
    expect(hueToken('default', 'icon-accent')).toBe('var(--blok-icon-accent)');
  });

  it('uses gray\'s own names where Notion has no plain gray token', () => {
    expect(hueToken('gray', 'text')).toBe('var(--blok-gray-text-main)');
    expect(hueToken('gray', 'line-soft-overlay')).toBe('var(--blok-gray-line-overlay)');
  });

  it.each(PAIRS)('%s %s is a declared token', (color, role) => {
    const name = hueToken(color, role as typeof HUE_ROLES[number]).slice(4, -1);

    expect(SHEET).toContain(`${name}:`);
  });
});
