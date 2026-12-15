import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calloutColorStyle } from '../../../src/tools/callout/colors';
import { normalizeColor, resolveThemed } from './helpers/notion-color';

/**
 * Callout fills and the uncolored callout's line are Notion's callout values
 * (measured live 2026-12-10).
 */

const LIGHT: Record<string, string> = {
  gray: '#f9f8f7', brown: '#f5ede9', orange: '#fbebde', yellow: '#f9f3dc', green: '#e8f1ec',
  blue: '#e5f2fc', purple: '#f3ebf9', pink: '#fae9f1', red: '#fce9e7',
};
const DARK: Record<string, string> = {
  gray: '#383836', brown: '#45362d', orange: '#53361f', yellow: '#504425', green: '#263d30',
  blue: '#233850', purple: '#3c2d47', pink: '#4e2b3c', red: '#502c29',
};

/** Light, system dark and forced dark values of a `var(...)`. */
const themed = (reference: string): string[] => resolveThemed([reference, reference, reference]);

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('callout fill tokens', () => {
  it.each(Object.keys(LIGHT))('%s is Notion\'s fill in light, the dark media query and the dark theme', (name) => {
    const { backgroundColor } = calloutColorStyle(null, name);

    expect(themed(backgroundColor)).toEqual([LIGHT[name], DARK[name], DARK[name]].map(normalizeColor));
  });

  it('the uncolored callout\'s line is Notion\'s warm line in every theme', () => {
    const { border } = calloutColorStyle(null, null);
    const line = border.replace(/^1px solid /, '');

    expect(themed(line)).toEqual([
      'rgba(28, 19, 1, 0.11)',
      'rgba(255, 255, 235, 0.102)',
      'rgba(255, 255, 235, 0.102)',
    ]);
  });
});
