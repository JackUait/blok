import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveColor, THEMES, type NotionTheme } from './helpers/notion-color';

/**
 * Text on a callout fill or a table cell color uses a deeper ink,
 * --blok-<name>-text-deep. The marker's --blok-<name>-text-soft is too bright
 * there. Every pair must read at 4.5:1.
 */

const NAMES = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];

const rgba = (token: string, theme: NotionTheme): number[] =>
  (resolveColor(`var(${token})`, theme).match(/[\d.]+/g) ?? []).map(Number);

/** A see-through fill is seen over the page. */
const onPage = (token: string, theme: NotionTheme): number[] => {
  const [r, g, b, a = 1] = rgba(token, theme);
  const [pr, pg, pb] = rgba('--blok-fill-page', theme);

  return [r * a + pr * (1 - a), g * a + pg * (1 - a), b * a + pb * (1 - a)];
};

const luminance = (rgb: number[]): number => {
  const [r, g, b] = rgb.map((value) => {
    const c = value / 255;

    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: number[], b: number[]): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);

  return (hi + 0.05) / (lo + 0.05);
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('text-on-fill ink tokens', () => {
  it.each(NAMES)('%s is a solid ink in every theme, the same in both dark blocks', (name) => {
    const inks = THEMES.map((theme) => resolveColor(`var(--blok-${name}-text-deep)`, theme));

    inks.forEach((ink) => expect(ink).toMatch(/^rgb\(/));
    expect(inks[1]).toBe(inks[2]);
  });

  it.each(NAMES)('%s text reads at 4.5:1 or more on every fill, in both themes', (text) => {
    for (const fill of NAMES) {
      // The callout's solid fill, and the table cell's see-through one.
      for (const token of [`--blok-${fill}-fill-soft`, `--blok-${fill}-fill-soft-overlay`]) {
        for (const theme of ['light', 'dark'] as const) {
          const ink = onPage(`--blok-${text}-text-deep`, theme);

          expect(contrast(ink, onPage(token, theme)), `${theme} ${text} on ${token}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('keeps the marker text colors as they are, for text with no fill', () => {
    expect(resolveColor('var(--blok-pink-text-soft)', 'light')).toBe('rgb(193, 76, 138)');
    expect(resolveColor('var(--blok-orange-text-soft)', 'light')).toBe('rgb(210, 123, 45)');
  });
});
