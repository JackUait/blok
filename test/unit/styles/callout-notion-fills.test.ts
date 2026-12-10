import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Callout fills and the uncolored callout's line are Notion's callout values
 * (measured live 2026-12-10). They are their own tokens: the shared
 * --blok-color-*-bg presets also paint text highlights and must not move.
 */

const css = readFileSync(resolve(__dirname, '../../../src/styles/colors.css'), 'utf8');

const LIGHT: Record<string, string> = {
  gray: '#f9f8f7', brown: '#f5ede9', orange: '#fbebde', yellow: '#f9f3dc', green: '#e8f1ec',
  blue: '#e5f2fc', purple: '#f3ebf9', pink: '#fae9f1', red: '#fce9e7',
};
const DARK: Record<string, string> = {
  gray: '#383836', brown: '#45362d', orange: '#53361f', yellow: '#504425', green: '#263d30',
  blue: '#233850', purple: '#3c2d47', pink: '#4e2b3c', red: '#502c29',
};

const values = (token: string): string[] =>
  [...css.matchAll(new RegExp(`${token}:\\s*([^;]+);`, 'g'))].map((match) => match[1].trim().toLowerCase());

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('callout fill tokens', () => {
  it.each(Object.keys(LIGHT))('%s is Notion\'s fill in light, the dark media query and the dark theme', (name) => {
    expect(values(`--blok-callout-${name}-bg`)).toEqual([LIGHT[name], DARK[name], DARK[name]]);
  });

  it('the uncolored callout\'s line is Notion\'s warm line in every theme', () => {
    expect(values('--blok-callout-default-border')).toEqual([
      'rgba(28, 19, 1, 0.11)',
      'rgba(255, 255, 235, 0.1)',
      'rgba(255, 255, 235, 0.1)',
    ]);
  });
});
