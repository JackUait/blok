/**
 * Notion v3 parser output for the paste lab's Lane B causes. Each expectation
 * comes from a real capture's expected tree (named in the test).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { parseNotionBlocksV3 } from '../../../../../src/components/modules/paste/notion-blocks-v3';

type NotionValue = Record<string, unknown>;

const value = (id: string, type: string, extra: NotionValue = {}): NotionValue => ({
  id,
  version: 1,
  type,
  parent_id: 'page',
  parent_table: 'block',
  alive: true,
  ...extra,
});

/** One subtree holding every value; the first is the selected root. */
const tree = (...values: NotionValue[]): string => JSON.stringify({
  blocks: [{
    blockId: values[0].id,
    blockSubtree: { __version__: 3, block: Object.fromEntries(values.map((v) => [v.id, { value: v }])) },
  }],
});

const title = (...segments: unknown[][]): { title: unknown[] } => ({ title: segments });

const dataOf = (raw: string, id: string): Record<string, unknown> | undefined =>
  parseNotionBlocksV3(raw)?.find((block) => block.id === id)?.data;

describe('parseNotionBlocksV3: paste lab causes', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  describe('header_4 (notion/blocks/h4, notion/block/toggle-h4/run)', () => {
    it('maps header_4 to a level 4 heading', () => {
      expect(parseNotionBlocksV3(tree(value('h', 'header_4', { properties: title(['Heading four']) })))).toEqual([
        { id: 'h', tool: 'header', data: { text: 'Heading four', level: 4 } },
      ]);
    });

    it('keeps a toggle heading four toggleable', () => {
      expect(dataOf(tree(value('h', 'header_4', { properties: title(['T']), format: { toggleable: true } })), 'h')).toEqual({
        text: 'T', level: 4, isToggleable: true,
      });
    });
  });

  describe('code (notion/advanced/code-mermaid, notion/marks/code/eq, notion/option/code/lang/docker)', () => {
    it('leaves lineNumbers to the code tool default', () => {
      expect(dataOf(tree(value('c', 'code', { properties: { ...title(['x']), language: [['Mermaid']] } })), 'c')).toEqual({
        code: 'x', language: 'mermaid',
      });
    });

    it('writes an inline equation inside code as its LaTeX, not the placeholder glyph', () => {
      const raw = tree(value('c', 'code', { properties: { ...title(['Mark '], ['⁍', [['e', 'x^2']]], [' end']), language: [['JavaScript']] } }));

      expect(dataOf(raw, 'c')).toEqual({ code: 'Mark x^2 end', language: 'javascript' });
    });

    it('maps the Docker language name to dockerfile', () => {
      expect(dataOf(tree(value('c', 'code', { properties: { ...title(['x']), language: [['Docker']] } })), 'c')?.language).toBe('dockerfile');
    });
  });

  describe('block colors (notion/colors/*, notion/option/*/color/*)', () => {
    it.each([
      ['text', 'red', { text: 'x', textColor: 'red' }],
      ['text', 'yellow_background', { text: 'x', backgroundColor: 'yellow' }],
      ['sub_header', 'blue', { text: 'x', level: 2, textColor: 'blue' }],
      ['header', 'blue_background', { text: 'x', level: 1, backgroundColor: 'blue' }],
      ['header_4', 'red', { text: 'x', level: 4, textColor: 'red' }],
      ['toggle', 'green_background', { text: 'x', backgroundColor: 'green' }],
      ['bulleted_list', 'purple', { text: 'x', style: 'unordered', textColor: 'purple' }],
      ['numbered_list', 'pink_background', { text: 'x', style: 'ordered', backgroundColor: 'pink' }],
      ['to_do', 'orange', { text: 'x', style: 'checklist', checked: false, textColor: 'orange' }],
      ['text', 'teal', { text: 'x', textColor: 'green' }],
      ['text', 'default', { text: 'x' }],
    ])('%s with block_color %s', (type, color, data) => {
      expect(dataOf(tree(value('b', type, { properties: title(['x']), format: { block_color: color } })), 'b')).toEqual(data);
    });

    it('reads Notion teal as green in a text color mark (notion/inline/color/green)', () => {
      expect(dataOf(tree(value('t', 'text', { properties: title(['Color '], ['green', [['h', 'teal']]]) })), 't')?.text)
        .toBe('Color <mark style="color: var(--blok-color-green-text)">green</mark>');
    });

    it('reads teal_background as green on a callout', () => {
      expect(dataOf(tree(value('c', 'callout', { properties: title(['x']), format: { page_icon: '💡', block_color: 'teal_background' } })), 'c'))
        .toEqual({ emoji: '💡', textColor: null, backgroundColor: 'green' });
    });
  });

  describe('tables (notion/table/header-row, notion/option/table/*)', () => {
    const rows = (rowFormat?: Record<string, unknown>): NotionValue[] => [
      value('r1', 'table_row', { properties: { a: [['H1']], b: [['H2']] } }),
      value('r2', 'table_row', { properties: { a: [['a1']], b: [['b1']] }, ...(rowFormat ? { format: rowFormat } : {}) }),
    ];
    const table = (format: Record<string, unknown>, rowFormat?: Record<string, unknown>): string =>
      tree(value('t', 'table', { content: ['r1', 'r2'], format: { table_block_column_order: ['a', 'b'], ...format } }), ...rows(rowFormat));

    it('reads Notion column_header as the header row and row_header as the header column', () => {
      expect(dataOf(table({ table_block_column_header: true, table_block_row_header: false }), 't')).toMatchObject({
        withHeadings: true, withHeadingColumn: false,
      });
      expect(dataOf(table({ table_block_column_header: false, table_block_row_header: true }), 't')).toMatchObject({
        withHeadings: false, withHeadingColumn: true,
      });
    });

    it('colors a column\'s cells with the picker hex (Q13c)', () => {
      const content = dataOf(table({ table_block_column_format: { b: { color: 'blue_background' } } }), 't')?.content;

      expect(content).toEqual([
        [{ blocks: ['r1:a'] }, { blocks: ['r1:b'], color: '#e7f3f8' }],
        [{ blocks: ['r2:a'] }, { blocks: ['r2:b'], color: '#e7f3f8' }],
      ]);
    });

    it('colors a row\'s text, and a column color wins where they cross', () => {
      expect(dataOf(table({}, { block_color: 'red' }), 't')?.content).toEqual([
        [{ blocks: ['r1:a'] }, { blocks: ['r1:b'] }],
        [{ blocks: ['r2:a'], textColor: '#d44c47' }, { blocks: ['r2:b'], textColor: '#d44c47' }],
      ]);
      expect(dataOf(table({ table_block_column_format: { b: { color: 'blue_background' } } }, { block_color: 'red_background' }), 't')?.content).toEqual([
        [{ blocks: ['r1:a'] }, { blocks: ['r1:b'], color: '#e7f3f8' }],
        [{ blocks: ['r2:a'], color: '#fdebec' }, { blocks: ['r2:b'], color: '#e7f3f8' }],
      ]);
    });
  });

  describe('column widths (notion/advanced/columns-2, notion/option/columns/unequal)', () => {
    const columns = (...ratios: number[]): string => tree(
      value('cl', 'column_list', { content: ratios.map((_, i) => `c${i}`) }),
      ...ratios.map((ratio, i) => value(`c${i}`, 'column', { parent_id: 'cl', format: { column_ratio: ratio } }))
    );

    it('drops equal ratios', () => {
      expect(dataOf(columns(0.5, 0.5), 'c0')).toEqual({});
      expect(dataOf(columns(1 / 3, 1 / 3, 1 / 3), 'c2')).toEqual({});
    });

    it('keeps unequal ratios', () => {
      expect(dataOf(columns(0.3, 0.7), 'c0')).toEqual({ widthRatio: 0.3 });
      expect(dataOf(columns(0.3, 0.7), 'c1')).toEqual({ widthRatio: 0.7 });
    });
  });

  describe('media (notion/option/*/align/*, notion/option/*/caption, notion/media/image)', () => {
    const src = 'https://images.unsplash.com/photo-1';

    it('keeps a center alignment the source names', () => {
      expect(dataOf(tree(value('i', 'image', { properties: { source: [[src]] }, format: { block_alignment: 'center' } })), 'i'))
        .toEqual({ url: src, alignment: 'center' });
    });

    it('keeps a caption without forcing it visible', () => {
      expect(dataOf(tree(value('i', 'image', { properties: { source: [[src]], caption: [['Image caption']] } })), 'i'))
        .toEqual({ url: src, caption: 'Image caption' });
    });

    it('keeps an audio caption', () => {
      const url = 'https://example.test/a.mp3';

      expect(dataOf(tree(value('a', 'audio', { properties: { source: [[url]], caption: [['Audio caption']] } })), 'a'))
        .toEqual({ url, caption: 'Audio caption' });
    });

    it('keeps an embed\'s alignment and caption', () => {
      const raw = tree(value('e', 'embed', {
        properties: { source: [['https://codepen.io/team/codepen/pen/PNaGbb']], caption: [['Embed caption']] },
        format: { block_alignment: 'left' },
      }));

      expect(dataOf(raw, 'e')).toMatchObject({ service: 'codepen', alignment: 'left', caption: 'Embed caption' });
    });

    it('sizes an embed like a pasted link does, from the service registry (notion/media/all)', () => {
      const raw = tree(value('f', 'figma', { properties: { source: [['https://www.figma.com/file/LKQ4FJ4bTnCSjedbRpk931/Sample-File']] } }));

      expect(dataOf(raw, 'f')).toMatchObject({ service: 'figma', width: 580, height: 400 });
    });

    it('keeps a caption on a YouTube video that becomes an embed', () => {
      const raw = tree(value('v', 'video', { properties: { source: [['https://www.youtube.com/watch?v=dQw4w9WgXcQ']], caption: [['YouTube caption']] } }));

      expect(dataOf(raw, 'v')).toMatchObject({ service: 'youtube', caption: 'YouTube caption' });
    });
  });

  describe('callout icon (notion/colors/callout-no-icon, notion/option/callout/icon/native-icon)', () => {
    it('keeps a callout without an icon iconless', () => {
      expect(dataOf(tree(value('c', 'callout', { properties: title(['x']), format: { block_color: 'brown_background' } })), 'c'))
        .toEqual({ emoji: '', textColor: null, backgroundColor: 'brown' });
    });

    it('does not store a Notion icon path as the emoji', () => {
      expect(dataOf(tree(value('c', 'callout', { properties: title(['x']), format: { page_icon: '/icons/heart_red.svg' } })), 'c')?.emoji)
        .toBe('');
    });
  });

  describe('inline content (notion/inline/all, notion/inline/mention-link-preview)', () => {
    it('writes an inline equation as Blok\'s equation mark', () => {
      expect(dataOf(tree(value('t', 'text', { properties: title(['Euler '], ['⁍', [['e', 'e^{i\\pi}+1=0']]], [' done.']) })), 't')?.text)
        .toBe('Euler <span data-latex="e^{i\\pi}+1=0"></span> done.');
    });

    it('writes a date as Blok\'s date mention', () => {
      expect(dataOf(tree(value('t', 'text', { properties: title(['‣', [['d', { type: 'date', start_date: '2026-12-12' }]]]) })), 't')?.text)
        .toBe('<time data-blok-date="2026-12-12">December 12, 2026</time>');
    });

    it('keeps a date range, its times and a relative format', () => {
      const date = {
        type: 'datetimerange', start_date: '2026-12-12', start_time: '09:00', end_date: '2026-12-13', end_time: '17:30',
        date_format: 'relative', time_zone: 'Europe/Moscow',
      };

      expect(dataOf(tree(value('t', 'text', { properties: title(['‣', [['d', date]]]) })), 't')?.text).toBe(
        '<time data-blok-date="2026-12-12T09:00/2026-12-13T17:30" data-blok-date-format="relative">December 12, 2026 09:00 → December 13, 2026 17:30</time>'
      );
    });

    it('writes a link mention as a link with its title', () => {
      const raw = tree(value('t', 'text', { properties: title(['See '], ['‣', [['lm', { href: 'https://example.com/', title: 'Example Domain' }]]], [' end']) }));

      expect(dataOf(raw, 't')?.text).toBe('See <a href="https://example.com/">Example Domain</a> end');
    });
  });
});
