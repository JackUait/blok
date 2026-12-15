// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cssUrlMatches } from '../../../../src/shared/agent/css-urls';

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// The regex the scanner replaces; it is the reference for what a match is.
const CSS_URL = /url\(\s*(['"]?)([^'")]*)\1\s*\)/gi;
const byRegex = (css: string): string[] => [...css.matchAll(CSS_URL)].map(match => match[2]);

describe('cssUrlMatches', () => {
  it.each([
    ['background: url(a.png)'],
    ['background: URL( "a.png" ) , url(\'b.png\')'],
    ['url(  a b  )'],
    ['url(\'a)b\') url(c.png)'],
    ['url("a\'b") url(d)'],
    ['url(\'url(x\')'],
    ['url(url(a))'],
    ['url('],
    ['url(" x'],
    ['url( a.png )'],
  ])('matches what the regex matches in %j', (css) => {
    expect(cssUrlMatches(css).urls).toEqual(byRegex(css));
  });

  it('matches the regex on random CSS', () => {
    const pieces = ['url(', 'URL(', ' ', '\t', '\'', '"', ')', '(', 'a', '/', ':'];
    const seed = { value: 1 };
    const random = (): number => {
      seed.value = (seed.value * 48271) % 2147483647;

      return seed.value;
    };

    for (let round = 0; round < 5000; round++) {
      const css = Array.from({ length: random() % 12 }, () => pieces[random() % pieces.length]).join('');

      expect(cssUrlMatches(css).urls, css).toEqual(byRegex(css));
    }
  });

  it('counts every url( name, matched or not', () => {
    expect(cssUrlMatches('url(a) url(\'b) URL(c)').names).toBe(3);
  });
});
