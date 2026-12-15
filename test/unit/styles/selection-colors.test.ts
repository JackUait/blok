import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
    const values = declarations('--blok-blue-fill-selection-overlay');

    expect(values.length).toBeGreaterThanOrEqual(3);
    // 0x24 / 255 = 0.14
    expect(new Set(values)).toEqual(new Set(['#2383e224']));
  });

  it('paints the lasso with the plate colour', () => {
    const lasso = readFileSync(resolve(__dirname, '../../../src/components/modules/rectangleSelection.ts'), 'utf8');

    expect(lasso).toContain('bg-blue-fill-selection-overlay');
    expect(declarations('--color-blue-fill-selection-overlay')).toEqual(['var(--blok-blue-fill-selection-overlay)']);
  });

  it('paints text selection at 0.28 in every theme', () => {
    // The native-selection opt-out's Highlight is the host's color, not a theme's.
    const values = declarations('--blok-blue-fill-text-selection-overlay').filter((value) => value !== 'Highlight');

    expect(values.length).toBeGreaterThanOrEqual(3);
    // 0x47 / 255 = 0.28
    expect(new Set(values)).toEqual(new Set(['#2383e247']));
  });

  it('paints the native colour when the host asks for it', () => {
    expect(css).toMatch(/:where\(\[data-blok-native-selection\]\)\s*\{\s*--blok-blue-fill-text-selection-overlay:\s*Highlight;/);
  });

  it('paints the fake selection Notion gray, light and dark', () => {
    const values = declarations('--blok-gray-fill-soft-overlay');
    const shadows = readFileSync(resolve(__dirname, '../../../src/components/selection/fake-background/shadows.ts'), 'utf8');

    expect(values[0]).toBe('#2a1c0012');
    expect(new Set(values)).toEqual(new Set(['#2a1c0012', '#ffffeb1a']));
    expect(shadows).toContain('var(--blok-gray-fill-soft-overlay');
  });
});
