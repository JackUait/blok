import { describe, expect, it, vi } from 'vitest';
import { readBlokConfig } from '../src/provide-blok.js';
import type { UseBlokConfig } from '../src/types.js';

class A {}
class B {}

const tools = (entries: Record<string, unknown>): UseBlokConfig['tools'] => entries as UseBlokConfig['tools'];

describe('readBlokConfig', () => {
  it('lets a defined value win, and an undefined one fall back', () => {
    const defaults: Partial<UseBlokConfig> = { theme: 'dark', minHeight: 50 };

    expect(readBlokConfig(defaults, { theme: 'light' }, 'theme')).toBe('light');
    expect(readBlokConfig(defaults, { minHeight: undefined }, 'minHeight')).toBe(50);
    expect(readBlokConfig(defaults, { hideToolbar: false }, 'hideToolbar')).toBe(false);
  });

  it('merges tools by name', () => {
    expect(readBlokConfig({ tools: tools({ a: A, b: A }) }, { tools: tools({ b: B }) }, 'tools')).toEqual({ a: A, b: B });
  });

  it('merges migrations by block type', () => {
    const [one, two, three] = [vi.fn(), vi.fn(), vi.fn()];
    const migrations = (entries: Record<string, unknown>): UseBlokConfig['migrations'] => entries as UseBlokConfig['migrations'];

    expect(
      readBlokConfig({ migrations: migrations({ a: one, b: one }) }, { migrations: migrations({ b: two, c: three }) }, 'migrations')
    ).toEqual({ a: one, b: two, c: three });
  });

  it('keeps the original object when only one side sets it', () => {
    const own = tools({ a: A });

    expect(readBlokConfig({}, { tools: own }, 'tools')).toBe(own);
    expect(readBlokConfig({ tools: own }, {}, 'tools')).toBe(own);
  });
});
