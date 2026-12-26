import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

import * as view from '../src/view';

it('has the read-only view and the language helpers', () => {
  expect(Object.keys(view).sort()).toEqual(['BlokView', 'getDirection', 'normalizeLocale', 'useBlokView']);
  expect(view.getDirection('ar')).toBe('rtl');
});

/** A page that loads the package through an import map would stop on a new bare import. */
it('keeps the main entry free of imports it did not have', () => {
  const main = readFileSync(join(__dirname, '../src/index.ts'), 'utf-8');

  expect(main).not.toMatch(/@bloklabs\/core\/(view|locales)|\.\/(view|BlokView|useBlokView)'/);
});
