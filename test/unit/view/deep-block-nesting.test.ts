// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  blocksToHtml,
  blocksToMarkdown,
  blocksToPlainText,
  movePageBlocks,
  outlineFromOutputData,
  pageIndex,
} from '../../../src/view';
import type { BlocksToHtmlOptions } from '../../../src/view';
import type { LooseOutputData, OutputData } from '../../../types';

const DEPTH = 4_000;
// A loaded CI runner needs room.
const TIMEOUT = 60_000;

type Links = 'parent' | 'content';

/** Blocks nested one in another, linked from the child's side or the parent's. */
const chain = (type: string, depth = DEPTH, links: Links = 'parent', data: Record<string, unknown> = {}): OutputData => ({
  blocks: Array.from({ length: depth }, (_, index) => ({
    id: `b${index}`,
    type,
    data: { text: `t${index}`, ...data },
    ...(links === 'parent' && index > 0 ? { parent: `b${index - 1}` } : {}),
    ...(links === 'content' && index < depth - 1 ? { content: [ `b${index + 1}` ] } : {}),
  })),
});

const inCell = (document: OutputData): OutputData => ({
  blocks: [
    { id: 'table', type: 'table', data: { content: [ [ { blocks: [ 'b0' ] } ] ] } },
    ...document.blocks.map((block, index) => (index === 0 ? { ...block, parent: 'table' } : block)),
  ],
});

const texts = (separator: string): string => Array.from({ length: DEPTH }, (_, index) => `t${index}`).join(separator);

/** Compared as a boolean: a failed diff of megabytes hangs the reporter. */
const same = (actual: string, expected: string): boolean => actual === expected;

const details = (index: number): string => `<details><summary>t${index}</summary>`;

describe('the view at thousands of nested blocks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('blocksToHtml', () => {
    it.each([ 50, 300 ])('runs callbacks in reading order across %i levels', (depth) => {
      const { blocks } = chain('toggle', depth);
      const note = (id: string, parent?: string): OutputData['blocks'][number] => ({ id, type: 'note', data: {}, parent });
      const cell = (id: string): OutputData['blocks'] => [
        { id: `${id}-table`, type: 'table', data: { content: [ [ `${id}-before`, { blocks: [ id ] }, `${id}-after` ] ] }, parent: `b${depth - 1}` },
        note(id, `${id}-table`),
      ];
      const seen: string[] = [];

      blocksToHtml({
        blocks: [
          note('first'),
          blocks[0],
          note('top', 'b0'),
          ...blocks.slice(1),
          note('deep', `b${depth - 1}`),
          ...cell('cell'),
          note('after', 'b0'),
          { id: 'quote', type: 'quote', data: { text: '<a href="https://quote">q</a>' }, parent: 'b0' },
          note('last'),
        ].map((block) => ({ ...block, data: { ...block.data, id: block.id } })),
      }, {
        renderers: {
          note: (data) => {
            seen.push(String(data.id));

            return '';
          },
        },
        transformUrl: (url) => {
          seen.push(url);

          return url;
        },
      });

      expect(seen).toEqual([ 'first', 'top', 'deep', 'cell', 'after', 'https://quote', 'last' ]);
    }, TIMEOUT);

    it('never draws the children of a block that shows none', () => {
      const document = chain('toggle', 300);
      const leaf = vi.fn(() => '<x-leaf></x-leaf>');

      document.blocks.push(
        { id: 'grid', type: 'table', data: { content: [ [ 'cell' ] ] }, parent: 'b299' },
        { id: 'leaf', type: 'leaf', data: {}, parent: 'grid' }
      );

      expect(blocksToHtml(document, { renderers: { leaf } })).not.toContain('x-leaf');
      expect(leaf).not.toHaveBeenCalled();
    }, TIMEOUT);

    it('draws nothing for a custom renderer without a return value', () => {
      const document = { blocks: [ { id: 'a', type: 'toggle', data: { text: 'A' } }, { id: 'b', type: 'box', data: {}, parent: 'a' } ] };
      const html = Reflect.apply(blocksToHtml, undefined, [ document, { renderers: { box: () => undefined } } ]);

      expect(html).toBe('<details><summary>A</summary></details>');
    });

    it('keeps rendering after a custom renderer catches a failed child', () => {
      const document = chain('toggle', 3);

      document.blocks.unshift({ id: 'box', type: 'box', data: {} });
      document.blocks[1] = { ...document.blocks[1], parent: 'box' };
      document.blocks.push({ id: 'bad', type: 'bad', data: {}, parent: 'b2' });

      const failures = { left: 1 };
      const html = blocksToHtml(document, {
        renderers: {
          box: (_data, ctx) => {
            try {
              return ctx.renderChildren();
            } catch {
              return ctx.renderChildren();
            }
          },
          bad: () => {
            if (failures.left > 0) {
              failures.left -= 1;
              throw new Error('bad');
            }

            return 'ok';
          },
        },
      });

      expect(html).toBe('<details><summary>t0</summary><details><summary>t1</summary><details><summary>t2</summary>ok</details></details></details>');
    });

    it('calls a custom renderer once per block, however deep it sits', () => {
      const document = chain('toggle', 300);
      const leaf = vi.fn(() => '<x-leaf></x-leaf>');

      document.blocks.push({ id: 'leaf', type: 'leaf', data: {}, parent: 'b299' });

      expect(blocksToHtml(document, { renderers: { leaf } })).toContain('<summary>t299</summary><x-leaf></x-leaf></details>');
      expect(leaf).toHaveBeenCalledTimes(1);
    }, TIMEOUT);

    it('drops a block that a deep table cell puts inside itself', () => {
      const document = chain('toggle', 300);

      document.blocks.push({ id: 'loop', type: 'table', data: { content: [ [ { blocks: [ 'b0' ] } ] ] }, parent: 'b299' });

      expect(blocksToHtml(document)).toBe(
        `${Array.from({ length: 300 }, (_, index) => details(index)).join('')}<table><tbody><tr><td></td></tr></tbody></table>${'</details>'.repeat(300)}`
      );
    }, TIMEOUT);
  });

  it.each<[string, LooseOutputData, string]>([
    [ 'toggles', chain('toggle'), '\n\n' ],
    [ 'toggles linked by content only', chain('toggle', DEPTH, 'content'), '\n\n' ],
    [ 'lists', chain('list'), '\n' ],
    [ 'toggles in a table cell', inCell(chain('toggle')), '\n' ],
  ])('reads the plain text of %s', (_, document, separator) => {
    expect(same(blocksToPlainText(document), texts(separator))).toBe(true);
  }, TIMEOUT);

  it('reads the outline of nested headings', () => {
    expect(outlineFromOutputData(chain('header', DEPTH, 'parent', { level: 2 }))).toHaveLength(DEPTH);
  }, TIMEOUT);

  it('indexes nested toggles, in a table cell too', () => {
    const link = { text: '<a data-blok-page-id="p">P</a>' };

    expect(pageIndex(chain('toggle', DEPTH, 'parent', link)).references).toHaveLength(DEPTH);
    expect(pageIndex(inCell(chain('toggle', DEPTH, 'parent', link))).references).toHaveLength(DEPTH);
  }, TIMEOUT);

  it('leaves out a comment thread with thousands of nested replies', () => {
    const { blocks } = chain('toggle');

    expect(blocksToPlainText({ blocks: [ { type: 'paragraph', data: { text: 'kept' } }, { ...blocks[0], type: 'database-comment' }, ...blocks.slice(1) ] })).toBe('kept');
  }, TIMEOUT);

  it('writes nested lists as Markdown', () => {
    // Markdown indents each level, so its size grows with the square of the depth.
    const depth = 1_500;
    const lines = blocksToMarkdown(chain('list', depth)).split('\n');

    expect(lines.filter((line) => line.trim() !== '')).toHaveLength(depth);
  }, TIMEOUT);

  it('moves a nested tree to another page', () => {
    const blocks = Array.from({ length: DEPTH }, (_, index) => ({
      id: `b${index}`,
      type: 'toggle',
      data: { text: 't' },
      ...(index > 0 ? { parent: `b${index - 1}` } : {}),
      ...(index < DEPTH - 1 ? { content: [ `b${index + 1}` ] } : {}),
    }));
    const target = { blocks: [ { id: 'last', type: 'paragraph', data: { text: '' } } ] };
    const there = movePageBlocks({ blocks }, target, [ 'b0' ], { parentId: null, afterId: 'last' });

    expect(there.movedIds).toHaveLength(DEPTH);
    // Back after the tree itself, so its last descendant is looked up too.
    const back = movePageBlocks(target, { blocks }, [ 'last' ], { parentId: null, afterId: 'b0' });

    expect(back.target.blocks[DEPTH].id).toBe('last');
  }, TIMEOUT);
});

describe('plain text of a custom container', () => {
  const document: LooseOutputData = {
    blocks: [
      { id: 'a', type: 'toggle', data: { text: 'Title' } },
      { id: 'b', type: 'paragraph', data: { text: 'One' }, parent: 'a' },
      { id: 'c', type: 'paragraph', data: { text: 'Two' }, parent: 'a' },
    ],
  };
  const renderers: BlocksToHtmlOptions['renderers'] = {
    toggle: (data, ctx) => `<x-toggle>${ctx.sanitizeInline(String(data.text))}${ctx.renderChildren()}</x-toggle>`,
    toggleList: (data, ctx) => `<x-toggle>${ctx.plainText(String(data.title))}${ctx.renderChildren()}</x-toggle>`,
  };

  it('holds the children once when the renderer draws them', () => {
    expect(blocksToPlainText(document, { renderers })).toBe('Title\n\nOne\n\nTwo');
  });

  it('holds the children once when the renderer does not draw them', () => {
    expect(blocksToPlainText(document, { renderers: { toggle: (data) => String(data.text) } })).toBe('Title\n\nOne\n\nTwo');
  });

  it('holds the blocks of a legacy toggle list once', () => {
    const data = { title: 'Title', body: { blocks: [ { type: 'paragraph', data: { text: 'One' } } ] } };

    expect(blocksToPlainText({ blocks: [ { type: 'toggleList', data } ] }, { renderers })).toBe('Title\n\nOne');
    expect(blocksToPlainText({ blocks: [
      { id: 't', type: 'table', data: { content: [ [ { blocks: [ 'a' ] } ] ] } },
      { id: 'a', type: 'toggleList', data, parent: 't' },
    ] }, { renderers })).toBe('Title\nOne');
  });

  describe('for a database', () => {
    const database: LooseOutputData = {
      blocks: [
        { id: 'db', type: 'database', data: { title: 'DB' } },
        { id: 'tabs', type: 'tabs', data: {}, parent: 'db' },
        { id: 'tab', type: 'tab', data: { title: 'Tab one' }, parent: 'tabs' },
        { id: 'in-tab', type: 'paragraph', data: { text: 'inside tab' }, parent: 'tab' },
        { id: 'row', type: 'database-row', data: {}, parent: 'db' },
        { id: 'in-row', type: 'paragraph', data: { text: 'row body' }, parent: 'row' },
        { id: 'template', type: 'database-row', data: { template: true }, parent: 'db' },
        { id: 'in-template', type: 'paragraph', data: { text: 'template body' }, parent: 'template' },
      ],
    };

    it('holds every child the renderer draws, once', () => {
      const own: BlocksToHtmlOptions['renderers'] = {
        database: (data, ctx) => `<section>${String(data.title)}${ctx.renderChildren()}</section>`,
      };

      expect(blocksToPlainText(database, { renderers: own })).toBe('DB\n\nTab one\n\ninside tab\n\nrow body\n\ntemplate body');
      expect(blocksToHtml(database, { renderers: own })).toMatch(/Tab one.*inside tab.*row body.*template body/);
    });

    it('leaves out the layout tabs and templates the renderer does not draw', () => {
      expect(blocksToPlainText(database, { renderers: { database: (data) => String(data.title) } })).toBe('DB\n\nrow body');
    });
  });

  it('lets a renderer tell whether the block has children', () => {
    const toggle = (data: Record<string, unknown>, ctx: { renderChildren(): string }): string =>
      `${String(data.text)}${ctx.renderChildren() === '' ? ' (empty)' : ''}`;

    expect(blocksToPlainText(document, { renderers: { toggle } })).toBe('Title\n\nOne\n\nTwo');
    expect(blocksToPlainText({ blocks: [ document.blocks[0] ] }, { renderers: { toggle } })).toBe('Title (empty)');
  });
});
