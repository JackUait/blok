import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { readMainCss } from './helpers/read-main-css';
import { resolveThemed } from './helpers/notion-color';

const css = readMainCss();

const declarations = (token: string): string[] =>
  [...css.matchAll(new RegExp(`${token}:\\s*([^;]+);`, 'g'))].map(match => match[1].trim());

const spread = (rgb: string): number => {
  const channels = (rgb.match(/\d+/g) ?? []).slice(0, 3).map(Number);

  return Math.max(...channels) - Math.min(...channels);
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('block control ink (--blok-icon-soft)', () => {
  it('is a solid neutral grey in every theme, with no blue cast', () => {
    const values = resolveThemed(Array<string>(3).fill('var(--blok-icon-soft)'));

    values.forEach(value => {
      expect(value).toMatch(/^rgb\(/);
      expect(spread(value)).toBeLessThanOrEqual(12);
    });
  });

  it('is exposed as the text-icon-soft utility', () => {
    expect(declarations('--color-icon-soft')).toEqual(['var(--blok-icon-soft)']);
  });
});
