import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const root = resolve(__dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');

describe('Vue BlokEditor published types', () => {
  it('declares every event the component emits', () => {
    const source = read('packages/vue/src/BlokEditor.ts');
    const emitsBlock = source.slice(source.indexOf('emits: {'), source.indexOf('},', source.indexOf('emits: {')));
    const runtime = [...emitsBlock.matchAll(/'([a-z:-]+)':/g)].map((match) => match[1]);
    const published = read('packages/vue/types/index.d.ts');

    expect(runtime.length).toBeGreaterThan(0);
    expect(runtime.filter((name) => !published.includes(`(event: '${name}'`))).toEqual([]);
  });

  it('keeps callbacks surfaced as emits out of the props', () => {
    const published = read('packages/vue/types/index.d.ts');

    expect(published).toMatch(/Omit<UseBlokConfig,[^>]*'onContrastChange'/);
  });
});
