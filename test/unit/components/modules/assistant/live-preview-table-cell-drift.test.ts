/**
 * The Ask AI live preview draws its own table cells so core does not import the
 * table tool. Its cells must pad like the real ones, or the hand-off jumps.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const src = (path: string): string => readFileSync(resolve(__dirname, '../../../../../src', path), 'utf-8');

const classList = (source: string, name: string): string[] => {
  const body = new RegExp(`const ${name} = \\[([^\\]]*(?:\\[[^\\]]*\\][^\\]]*)*)\\];`).exec(source)?.[1] ?? '';

  return [...body.matchAll(/'([^']+)'/g)].map((m) => m[1]);
};

const box = (classes: string[]): string[] => classes.filter((c) => /^(p[tbsexy]?|min-h)-/.test(c)).sort();

describe('live preview table cells', () => {
  it('pad and size like the real table cells', () => {
    const real = box(classList(src('tools/table/table-core.ts'), 'CELL_CLASSES'));
    const preview = box(classList(src('components/modules/assistant/live-preview.ts'), 'TABLE_CELL_CLASSES'));

    expect(real.length).toBeGreaterThan(0);
    expect(preview).toEqual(real);
  });
});
