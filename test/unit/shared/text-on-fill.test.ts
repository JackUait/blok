import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TEXT_ON_FILL_INKS } from '../../../src/shared/text-on-fill';

const css = readFileSync(resolve(__dirname, '../../../src/styles/colors.css'), 'utf8');

const values = (token: string): string[] =>
  [...css.matchAll(new RegExp(`${token}:\\s*([^;]+);`, 'g'))].map((match) => match[1].trim().toLowerCase());

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('TEXT_ON_FILL_INKS', () => {
  it.each(Object.keys(TEXT_ON_FILL_INKS))('%s matches the colors.css tokens in light and dark', (name) => {
    const [light, dark] = values(`--blok-color-${name}-text-on-fill`);

    expect(TEXT_ON_FILL_INKS[name]).toEqual({ light, dark });
  });

  it('covers every preset', () => {
    expect(Object.keys(TEXT_ON_FILL_INKS)).toEqual(['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red']);
  });
});
