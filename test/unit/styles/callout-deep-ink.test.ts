import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Text on a callout fill or a table cell color uses a deeper ink,
 * --blok-color-<name>-text-on-fill. The marker's --blok-color-<name>-text is
 * too bright there (pink on orange was 3.9:1). Every pair must read at 4.5:1.
 */

const css = readFileSync(resolve(__dirname, '../../../src/styles/colors.css'), 'utf8');

const NAMES = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];

/** Values in file order: light, dark media query, dark theme. */
const values = (token: string): string[] =>
  [...css.matchAll(new RegExp(`${token}:\\s*([^;]+);`, 'g'))].map((match) => match[1].trim().toLowerCase());

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;

    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);

  return (hi + 0.05) / (lo + 0.05);
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('text-on-fill ink tokens', () => {
  it.each(NAMES)('%s is set once for light and once in each dark block', (name) => {
    const inks = values(`--blok-color-${name}-text-on-fill`);

    expect(inks).toHaveLength(3);
    inks.forEach((ink) => expect(ink).toMatch(/^#[0-9a-f]{6}$/));
    expect(inks[1]).toBe(inks[2]);
  });

  it.each(NAMES)('%s text reads at 4.5:1 or more on every fill, in both themes', (text) => {
    const inks = values(`--blok-color-${text}-text-on-fill`);

    for (const fill of NAMES) {
      for (const token of [`--blok-callout-${fill}-bg`, `--blok-color-${fill}-bg`]) {
        const fills = values(token);

        expect(contrast(inks[0], fills[0]), `light ${text} on ${token}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(inks[1], fills[1]), `dark ${text} on ${token}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps the marker text colors as they are, for text with no fill', () => {
    expect(values('--blok-color-pink-text')[0]).toBe('#c14c8a');
    expect(values('--blok-color-orange-text')[0]).toBe('#d9730d');
  });
});
