import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseFragment, serialize } from '../../../src/html';
import { Parser } from '../../../src/html/parser';

// The servers run this parser on an interpreter, where a call per word is the main cost of prose.
describe('text runs', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['a paragraph', '<p>'],
    ['a table cell', '<table><tbody><tr><td>'],
    ['a caption', '<table><caption>'],
  ])('reach the tree in one step in %s, however many words they hold', (_place, open) => {
    const text = vi.spyOn(Parser.prototype, 'onCharacter');
    const whitespace = vi.spyOn(Parser.prototype, 'onWhitespaceCharacter');
    const prose = `word${' more\nwords'.repeat(100)}`;
    const html = serialize(parseFragment(`${open}${prose}`));

    expect(html).toContain(prose);
    expect(text.mock.calls.length + whitespace.mock.calls.length).toBe(1);
  });
});
