/**
 * Notion's text-range clipboard flavors. Payload shapes and expectations are
 * taken from paste lab captures (named in each test).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  NOTION_MULTI_TEXT_MIME,
  NOTION_TEXT_MIME,
  parseNotionMultiTextRange,
  parseNotionTextRange,
} from '../../../../../src/components/modules/paste/notion-text-range';

const textRange = (editing: unknown[], startIndex: number, endIndex: number): string =>
  JSON.stringify({ blockType: 'text', editing, selection: { startIndex, endIndex }, action: 'copy' });

const block = (id: string, type: string, properties: Record<string, unknown>, extra: Record<string, unknown> = {}): unknown => ({
  blockId: id,
  blockSubtree: { __version__: 3, block: { [id]: { value: { id, version: 1, type, properties, parent_id: 'page', parent_table: 'block', alive: true, ...extra } } } },
});

const point = (copiedText: unknown[], id: string, attribute = 'title'): unknown => ({
  copiedText,
  textIndex: 0,
  attributePath: ['properties', attribute],
  pointerPath: [{ table: 'block', id: 'page' }, { table: 'block', id }],
});

const multiRange = (blocks: unknown[], start: unknown, end: unknown): string => JSON.stringify({
  blockSelection: { blocks, action: 'copy', wasContiguousSelection: true },
  multiTextSelection: { start, end },
  action: 'copy',
});

describe('Notion text ranges', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('names the two flavors', () => {
    expect(NOTION_TEXT_MIME).toBe('text/_notion-text-production');
    expect(NOTION_MULTI_TEXT_MIME).toBe('text/_notion-multi-text-production');
  });

  describe('parseNotionTextRange (one block)', () => {
    it('keeps the marks of the selected slice (notion/inline/range)', () => {
      const editing = [['Plain then '], ['bold', [['b']]], [' then '], ['italic', [['i']]], [' then '], ['strike', [['s']]]];

      expect(parseNotionTextRange(textRange(editing, 10, 24))).toBe(' <b>bold</b> then <i>ita</i>');
    });

    it('cuts a link to the selected words (notion/inline/range/a)', () => {
      const editing = [['Range '], ['linked words', [['a', 'https://example.com/r']]], [' end']];

      expect(parseNotionTextRange(textRange(editing, 3, 12))).toBe('ge <a href="https://example.com/r">linked</a>');
    });

    it('counts an equation as one character and keeps it whole (notion/inline/range/eq)', () => {
      const editing = [['Range '], ['⁍', [['e', 'x^2']]], [' end']];

      expect(parseNotionTextRange(textRange(editing, 3, 9))).toBe('ge <span data-latex="x^2"></span> e');
    });

    it('cuts a color mark (notion/inline/range/fg)', () => {
      const editing = [['Range '], ['red words', [['h', 'red']]], [' end']];

      expect(parseNotionTextRange(textRange(editing, 3, 12))).toBe('ge <mark style="color: var(--blok-color-red-text)">red wo</mark>');
    });

    it('rejects a payload that is not a text range', () => {
      expect(parseNotionTextRange('nope')).toBeNull();
      expect(parseNotionTextRange(JSON.stringify({ editing: [['x']] }))).toBeNull();
      expect(parseNotionTextRange(JSON.stringify({ editing: 'x', selection: { startIndex: 0, endIndex: 1 } }))).toBeNull();
    });
  });

  describe('parseNotionMultiTextRange (across blocks)', () => {
    it('parses the selected blocks, already cut by Notion (notion/block/todo/cross)', () => {
      const raw = multiRange(
        [block('t', 'to_do', { title: [['one']] }), block('p', 'text', { title: [['Beta']] })],
        point([['one']], 't'),
        point([['Beta']], 'p')
      );

      expect(parseNotionMultiTextRange(raw)).toEqual([
        { id: 't', tool: 'list', data: { text: 'one', style: 'checklist', checked: false } },
        { id: 'p', tool: 'paragraph', data: { text: 'Beta' } },
      ]);
    });

    it('starts with a plain line when the range starts in a caption (notion/block/file/cross)', () => {
      const raw = multiRange(
        [block('f', 'file', { title: [['dummy.pdf']], source: [['https://x.test/dummy.pdf']], caption: [['ion']] }), block('p', 'text', { title: [['Beta']] })],
        point([['ion']], 'f', 'caption'),
        point([['Beta']], 'p')
      );

      expect(parseNotionMultiTextRange(raw)).toEqual([
        { id: 'f', tool: 'paragraph', data: { text: 'ion' } },
        { id: 'p', tool: 'paragraph', data: { text: 'Beta' } },
      ]);
    });

    it('rejects a payload with no block selection', () => {
      expect(parseNotionMultiTextRange('{}')).toBeNull();
      expect(parseNotionMultiTextRange('[')).toBeNull();
    });
  });
});
