// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { blocksToMarkdownWithReport } from '../../../src/view/blocks-to-markdown';

interface Entry {
  id?: string;
  type: string;
  parent?: string;
  content?: string[];
  data: Record<string, unknown>;
}

const text = (value: string): Record<string, unknown> => ({ text: [{ text: value }] });

/** Every block right after its parent, and in the order the parent lists. */
const inOrder: Entry[] = [
  { id: 'a', type: 'paragraph', data: text('One * two') },
  { id: 'l', type: 'list', data: { ...text('Item'), style: 'unordered' }, content: ['l1', 'l2'] },
  { id: 'l1', type: 'list', parent: 'l', data: { ...text('Under'), style: 'ordered' }, content: ['l11'] },
  { id: 'l11', type: 'paragraph', parent: 'l1', data: text('Deep') },
  { id: 'l2', type: 'paragraph', parent: 'l', data: text('# Second') },
  { id: 'c', type: 'callout', data: { emoji: '💡' }, content: ['c1'] },
  { id: 'c1', type: 'paragraph', parent: 'c', data: { text: [{ text: 'Bold', marks: { bold: true } }, { text: ' & plain' }] } },
  { id: 't', type: 'toggle', data: text('Toggle'), content: ['t1', 't2'] },
  { id: 't1', type: 'header', parent: 't', data: { ...text('Head'), level: 2 } },
  { id: 't2', type: 'quote', parent: 't', data: text('Said\nso') },
  { id: 'z', type: 'paragraph', data: text('Last') },
];

const frozen = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }

  return value;
};

const read = (blocks: Entry[]): ReturnType<typeof blocksToMarkdownWithReport> => blocksToMarkdownWithReport({ blocks });

describe('Markdown of a document whose blocks are not in reading order', () => {
  it('is the Markdown of the same blocks in order', () => {
    const roots = inOrder.filter(block => block.parent === undefined);
    const below = inOrder.filter(block => block.parent !== undefined);

    expect(read([...roots, ...below.reverse()])).toEqual(read(inOrder));
    expect(read(inOrder).markdown).toBe([
      'One * two', '- Item\n    1. Under\n\n        Deep\n\n    \\# Second', '> [!CALLOUT]\n> \n> **Bold** & plain',
      '**Toggle**\n\n## Head\n\n> Said  \n> so', 'Last',
    ].join('\n\n'));
  });

  it.each<[string, Entry[], string]>([
    ['a parent that is not there', [{ id: 'a', type: 'paragraph', parent: 'gone', data: text('A') }], 'A'],
    ['a child only its parent names', [{ id: 't', type: 'toggle', data: text('T'), content: ['a'] }, { id: 'a', type: 'paragraph', data: text('A') }], '**T**\n\nA'],
    ['a child listed in another place', [
      { id: 't', type: 'toggle', data: text('T'), content: ['b', 'a'] },
      { id: 'a', type: 'paragraph', parent: 't', data: text('A') }, { id: 'b', type: 'paragraph', parent: 't', data: text('B') },
    ], '**T**\n\nB\n\nA'],
    ['one id twice', [{ id: 'a', type: 'paragraph', data: text('A') }, { id: 'a', type: 'paragraph', data: text('B') }], 'A'],
    ['a block under a page', [{ id: 'p', type: 'page', data: { pageId: 'x' } }, { id: 'a', type: 'paragraph', parent: 'p', data: text('A') }], 'Page'],
    ['a list saved with items', [{ id: 'l', type: 'list', data: { style: 'unordered', items: ['x', 'y'] } }], '- x\n- y'],
    ['a stray block in tabs', [
      { id: 't', type: 'tabs', data: {}, content: ['a'] }, { id: 'a', type: 'paragraph', parent: 't', data: text('A') },
    ], 'A'],
    ['a comment', [{ id: 'c', type: 'database-comment', data: text('C') }, { id: 'a', type: 'paragraph', data: text('A') }], 'A'],
  ])('reads %s', (_name, blocks, markdown) => {
    expect(read(blocks).markdown).toBe(markdown);
  });

  it('writes nothing into the document, which an agent session shares with it', () => {
    const more: Entry[] = [
      { id: 'g', type: 'table', data: { withHeadings: true, content: [[{ blocks: ['g1'] }, { blocks: ['a1'] }]] }, content: ['g1', 'a1'] },
      { id: 'g1', type: 'paragraph', parent: 'g', data: text('Cell') },
      { id: 'a1', type: 'tabs', parent: 'g', data: {}, content: ['s'] },
      { id: 's', type: 'paragraph', parent: 'a1', data: text('Stray') },
      { id: 'w', type: 'warning', data: { title: 'W', message: 'M' } },
      { id: 'o', type: 'list', data: { items: [{ content: 'x', items: [{ content: 'y', items: [] }] }] } },
      { id: 'd', type: 'database', data: { schema: [{ id: 'n', name: 'Name', type: 'title' }] }, content: ['r'] },
      { id: 'r', type: 'database-row', parent: 'd', data: { properties: { n: 'Row' } } },
    ];

    expect(() => read(frozen(inOrder))).not.toThrow();
    expect(() => read(frozen([...inOrder, ...more]))).not.toThrow();
  });

  it('names a listed child that is not there', () => {
    const { warnings } = read([{ id: 't', type: 'toggle', data: text('T'), content: ['gone'] }]);

    expect(warnings.some(({ detail }) => detail.includes('1'))).toBe(true);
  });
});
