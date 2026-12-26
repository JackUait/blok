// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import known from './copied-code-known.json';
import { copiesIn, readSources } from './copied-code';

const HELP = 'Move the shared part to one module and use it from both places. See .claude/rules/reuse.md.';
const body = `(value: string): string => {
  const parts = value.split(',').map((part) => part.trim());
  const kept = parts.filter((part) => part !== '' && part !== 'none');

  return kept.length === 0 ? 'none' : kept.join(', ');
}`;
const look = 'display: flex; gap: 4px; padding: 2px; border-radius: 3px; color: var(--blok-text);';

describe('copied code law', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('finds the same function in two files, whatever its name and comments', () => {
    expect(copiesIn([
      { path: 'src/a.ts', text: `export const clean = ${body};` },
      { path: 'src/b.ts', text: `const tidy = ${body.replace('return', '// A note.\n  return')};` },
      { path: 'src/c.ts', text: 'export const other = (): number => 1;' },
    ])).toEqual(['src/a.ts#clean | src/b.ts#tidy']);
  });

  it('finds the same style rule in two sheets, in any order', () => {
    expect(copiesIn([
      { path: 'src/a.css', text: `.a { ${look} }` },
      { path: 'src/b.css', text: `@media print { .b { ${look.split('; ').reverse().join('; ')} } }` },
    ])).toEqual(['src/a.css#.a | src/b.css#.b']);
  });

  it('allows two like functions in one file', () => {
    expect(copiesIn([{ path: 'src/a.ts', text: `const one = ${body};\nconst two = ${body};` }])).toEqual([]);
  });

  it('no function or style rule in src is a new copy of one in another file', () => {
    const copies = copiesIn(readSources());

    expect(copies.filter((copy) => !known.includes(copy)), HELP).toEqual([]);
    expect(known.filter((copy) => !copies.includes(copy)), 'These copies are gone. Remove them from copied-code-known.json.').toEqual([]);
  }, 60_000);
});
