import { describe, expect, it } from 'vitest';
import { readNormalCss } from './helpers/read-main-css';

/**
 * Notion's selection blues, the same in light and dark (measured 2026-12-15):
 * block plate and lasso 0.14, text selection 0.28.
 * The fake selection a menu keeps is Notion's gray (USER 2026-12-15):
 * gray.background.secondaryTranslucent, #2a1c0012 light and #ffffeb1a dark.
 */

const css = readNormalCss();

const declarations = (token: string): string[] =>
  [...css.matchAll(new RegExp(`${token}:\\s*([^;]+);`, 'g'))].map((match) => match[1].trim());

describe('selection colours follow Notion in both themes', () => {
  it('paints the block plate at 0.14 in every theme', () => {
    const values = declarations('--blok-selection');

    expect(values.length).toBeGreaterThanOrEqual(3);
    expect(new Set(values)).toEqual(new Set(['rgba(35, 131, 226, 0.14)']));
  });

  it('paints the lasso with the plate colour', () => {
    const values = declarations('--blok-selection-highlight');

    expect(values.length).toBeGreaterThanOrEqual(1);
    expect(new Set(values)).toEqual(new Set(['var(--blok-selection)']));
  });

  it('paints text selection at 0.28 in every theme, unless the host asks for the native colour', () => {
    const values = declarations('--blok-selection-inline').filter((value) => value !== 'Highlight');

    expect(values.length).toBeGreaterThanOrEqual(3);
    expect(new Set(values)).toEqual(new Set(['rgba(35, 131, 226, 0.28)']));
  });

  it('paints the fake selection Notion gray, light and dark', () => {
    const values = declarations('--blok-selection-fake');

    expect(values).toEqual(['rgba(42, 28, 0, 0.07)', 'rgba(255, 255, 235, 0.1)', 'rgba(255, 255, 235, 0.1)']);
  });
});
