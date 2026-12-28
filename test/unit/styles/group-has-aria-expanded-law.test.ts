/**
 * No `has-*` class watches `aria-expanded`. Every menu button writes that attribute, and
 * WebKit then walks the whole page for one such class: 6 ms a write at 4,000 blocks.
 * Mark the button whose menu the class is about with `data-popover-open` and watch that.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '../../../src');
const WATCHES = /has-(\[[^\s'"`]*)?aria-expanded/;

const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);

  return statSync(path).isDirectory() ? walk(path) : [path];
});

describe('no has-* class watches aria-expanded', () => {
  it('in any file of src', () => {
    const files = walk(SRC).filter((path) => /\.(ts|tsx|css)$/.test(path));

    expect(files.length).toBeGreaterThan(500);
    expect(files.filter((path) => WATCHES.test(readFileSync(path, 'utf-8'))).map((path) => relative(SRC, path))).toEqual([]);
  });

  it.each([
    ['group-has-[[aria-expanded=true]]/code:flex', true],
    ['has-aria-expanded:flex', true],
    ['has-[[data-popover-open]]:flex aria-expanded:flex', false],
  ])('tells %s', (classes, expected) => {
    expect(WATCHES.test(classes)).toBe(expected);
  });
});
