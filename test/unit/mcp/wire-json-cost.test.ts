// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import { textNestsDeeperThan, wellFormed } from '../../../src/shared/mcp/wire-json';

/** The plain reading of the rule: one character at a time. */
const nestsDeeper = (text: string, limit: number): boolean => {
  let depth = 0;
  let inString = false;

  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];

    if (inString) {
      at += char === '\\' ? 1 : 0;
      inString = char !== '"';
    } else if (char === '"') {
      inString = true;
    } else {
      depth += '{['.includes(char) ? 1 : 0;
      depth -= '}]'.includes(char) ? 1 : 0;
    }
    if (depth > limit) {
      return true;
    }
  }

  return false;
};

describe('reading a large JSON text', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('finds the same depth as a character by character reading', () => {
    const pieces = ['{', '[', '}', ']', '"', '"', '\\', '\\"', 'a', ':', '😀', '\ud800'];
    let seed = 7;
    const next = (count: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;

      return Math.floor(seed / 65536) % count;
    };

    for (let round = 0; round < 5000; round += 1) {
      const text = Array.from({ length: next(30) }, () => pieces[next(pieces.length)]).join('');
      const limit = next(4);

      expect([text, limit, textNestsDeeperThan(text, limit)]).toEqual([text, limit, nestsDeeper(text, limit)]);
    }
  });

  // The ports' JavaScript engines pay for each step.
  it('does not read well-formed strings one unit at a time', () => {
    const value = { text: 'a😀'.repeat(1000) };
    const text = JSON.stringify(value);
    const units = vi.spyOn(String.prototype, 'charCodeAt');

    expect(wellFormed(value)).toEqual(value);
    expect(textNestsDeeperThan(text, 48)).toBe(false);
    expect(units.mock.calls.length).toBeLessThan(50);
  });

  it('reads a string of very many escaped quotes', () => {
    expect(textNestsDeeperThan(`["${'\\"['.repeat(200_000)}",[]]`, 1)).toBe(true);
    expect(textNestsDeeperThan(`["${'\\"['.repeat(200_000)}",[]]`, 2)).toBe(false);
  });

  it('keeps keys as data', () => {
    const value: unknown = JSON.parse('{"__proto__":{"a\\ud800":1},"2":[],"1":"\\udc00x"}');

    expect(JSON.stringify(wellFormed(value))).toBe('{"1":"\ufffdx","2":[],"__proto__":{"a\ufffd":1}}');
  });
});
