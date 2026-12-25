// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { blocksToHtml } from '../../../src/view/blocks-to-html';

const LEVELS = 4000;

const levels = (item: (level: number) => Record<string, unknown>): { blocks: never[] } => ({
  blocks: Array.from({ length: LEVELS }, (_, level) => item(level)) as never[],
});

const byParent = levels((level) => ({
  id: `n${level}`,
  parent: level === 0 ? undefined : `n${level - 1}`,
  type: 'list',
  data: { style: 'unordered', text: `level ${level}` },
}));

const byDepth = levels((level) => ({
  id: `n${level}`,
  type: 'list',
  data: { style: 'unordered', text: `level ${level}`, depth: level },
}));

const nested = Array.from({ length: LEVELS }, (_, level) => `<ul><li>level ${level}`).join('') + '</li></ul>'.repeat(LEVELS);

describe('blocksToHtml with a deep outline', () => {
  it.each([
    ['parents', byParent],
    ['saved depths', byDepth],
  ])(`writes ${LEVELS} levels nested by %s`, (_, document) => {
    // Not toBe: a failure would print both documents.
    expect(blocksToHtml(document) === nested).toBe(true);
  });

  it('keeps the options of a flat list on every level', () => {
    const html = blocksToHtml(byParent, { blockIds: true, toolAttributes: true });

    expect(html.match(/data-blok-id="n\d+"/g)).toHaveLength(LEVELS);
    expect(html.match(/<ul data-blok-tool="list">/g)).toHaveLength(LEVELS);
  });

  it('ends when two blocks with one id put a list inside itself', () => {
    const list = (id: string, text: string, parent?: string): Record<string, unknown> => ({ id, parent, type: 'list', data: { style: 'unordered', text } });
    const document = { blocks: [list('a', 'one'), list('b', 'two', 'a'), list('a', 'three', 'b')] as never[] };

    expect(blocksToHtml(document)).toBe('<ul><li>one<ul><li>two<ul><li>three</li></ul></li></ul></li></ul>');
  });

  it('closes and opens lists as the depth and the style change', () => {
    const list = (text: string, depth: number, style = 'unordered'): Record<string, unknown> => ({ type: 'list', data: { style, text, depth } });
    const document = { blocks: [list('a', 1), list('b', 2), list('c', 9), list('d', 2, 'ordered'), list('e', 0), list('f', 0, 'ordered')] as never[] };

    expect(blocksToHtml(document)).toBe(
      '<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul><ol><li>d</li></ol></li><li>e</li></ul><ol><li>f</li></ol>',
    );
  });

  it('keeps the items whose saved depth is not a whole number', () => {
    const list = (text: string, depth: number): Record<string, unknown> => ({ type: 'list', data: { style: 'unordered', text, depth } });
    const document = { blocks: [list('a', 0), list('b', 1.5), list('c', 0.5)] as never[] };

    expect(blocksToHtml(document)).toBe('<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>');
  });
});
