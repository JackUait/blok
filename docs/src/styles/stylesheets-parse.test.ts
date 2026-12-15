import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

// A broken rule passes every unit test and only fails the production build.
describe('docs stylesheets', () => {
  const dir = __dirname;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.css'))) {
    it(`${file} parses`, () => {
      expect(() => postcss.parse(readFileSync(join(dir, file), 'utf8'), { from: file })).not.toThrow();
    });
  }
});
