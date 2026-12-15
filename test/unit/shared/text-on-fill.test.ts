import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TEXT_ON_FILL_INKS } from '../../../src/shared/text-on-fill';

interface OwnToken { name: string; light: string; dark: string }

const ownTokens = JSON.parse(
  readFileSync(resolve(__dirname, '../../../scripts/blok-own-color-tokens.json'), 'utf8')
) as OwnToken[];

const values = (token: string): string[] => {
  const entry = ownTokens.find(({ name }) => name === token);

  return entry === undefined ? [] : [entry.light.toLowerCase(), entry.dark.toLowerCase()];
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('TEXT_ON_FILL_INKS', () => {
  it.each(Object.keys(TEXT_ON_FILL_INKS))('%s matches the --blok-<name>-text-deep own token in light and dark', (name) => {
    const [light, dark] = values(`--blok-${name}-text-deep`);

    expect(TEXT_ON_FILL_INKS[name]).toEqual({ light, dark });
  });

  it('covers every preset', () => {
    expect(Object.keys(TEXT_ON_FILL_INKS)).toEqual(['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red']);
  });
});
