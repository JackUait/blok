/**
 * Code that loads on demand goes through one loader, src/components/utils/on-demand.ts.
 * It shares one download and tries again after a failure.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '../../../src');
/** `pending ??= import(...)`, also when the import sits in a Promise.all. */
const OWN_LOADER = /\?\?=\s*(?:Promise\.all\(\[\s*)?import\(/;

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);

  return entry.isDirectory() ? sources(path) : [path].filter((file) => file.endsWith('.ts'));
});

describe('on-demand law', () => {
  it('recognizes a loader written by hand', () => {
    expect(OWN_LOADER.test('state.pending ??= import("./x")')).toBe(true);
    expect(OWN_LOADER.test('state.pending ??= Promise.all([\n  import("./x"),')).toBe(true);
  });

  it('no file keeps its own download state', () => {
    const own = sources(SRC).filter((file) => OWN_LOADER.test(readFileSync(file, 'utf8'))).map((file) => relative(SRC, file));

    expect(own).toEqual([]);
  });
});
