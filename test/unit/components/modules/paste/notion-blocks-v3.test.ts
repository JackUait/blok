import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

import Blok from '../../../../../src/blok';
import { defaultTools } from '../../../../../src/full';
import { Bookmark } from '../../../../../src/tools/link/bookmark';
import { PageTool } from '../../../../../src/tools/page';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { API, OutputData } from '../../../../../types';

import {
  parseNotionBlocksV3,
  NOTION_BLOCKS_V3_MIME,
} from '../../../../../src/components/modules/paste/notion-blocks-v3';
import { htmlOf } from '../../../helpers/saved-as-html';
import { loadPasteEngine } from '../../../helpers/paste-engine';

/**
 * Page-root id used by the real fixture. Top-level blocks point their
 * `parent_id` at this id, which is itself NOT in the pasted set — so they
 * become roots (parentId omitted).
 */
const PAGE = '2c0c2586-eb6d-807c-bafd-c7f973fd5fce';

type NotionValue = Record<string, unknown>;

/** Build one Notion block `value` with sensible record-map defaults. */
function value(id: string, type: string, extra: NotionValue = {}): NotionValue {
  return {
    id,
    version: 1,
    type,
    parent_id: PAGE,
    parent_table: 'block',
    alive: true,
    ...extra,
  };
}

/** Pack one or more `value`s into a single subtree (root = first value). */
function subtreeOf(values: NotionValue[]): unknown {
  const block: Record<string, { value: NotionValue }> = {};

  values.forEach((v) => {
    block[v.id as string] = { value: v };
  });

  return { blockId: values[0].id, blockSubtree: { __version__: 3, block } };
}

/**
 * Build a `text/_notion-blocks-v3-production` payload where each argument is a
 * top-level SIBLING block (its own subtree entry) — the common case.
 */
function v3(...values: NotionValue[]): string {
  return JSON.stringify({
    blocks: values.map((v) => subtreeOf([v])),
    action: 'paste',
    wasContiguousSelection: true,
  });
}

/**
 * Build a payload with a single subtree: `root` followed by its descendants
 * (all packed into one subtree map, as Notion ships nested blocks).
 */
function v3Tree(...values: NotionValue[]): string {
  return JSON.stringify({
    blocks: [subtreeOf(values)],
    action: 'paste',
    wasContiguousSelection: true,
  });
}

/** Convenience: build a `properties.title` rich-text array. */
function title(...segments: unknown[][]): { title: unknown[] } {
  return { title: segments };
}

describe('parseNotionBlocksV3', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  describe('guards', () => {
    it('returns null for non-JSON input', () => {
      expect(parseNotionBlocksV3('<p>not json</p>')).toBeNull();
      expect(parseNotionBlocksV3('')).toBeNull();
    });

    it('returns null for JSON that is not the record-map shape', () => {
      expect(parseNotionBlocksV3(JSON.stringify({ foo: 1 }))).toBeNull();
      // A Blok clipboard array must NOT be claimed by the Notion parser.
      expect(parseNotionBlocksV3(JSON.stringify([{ id: 'a', tool: 'paragraph', data: {} }]))).toBeNull();
    });

    it('exports the correct MIME flavour constant', () => {
      expect(NOTION_BLOCKS_V3_MIME).toBe('text/_notion-blocks-v3-production');
    });
  });

  describe('leaf text blocks', () => {
    it('maps a plain `text` block to a paragraph', () => {
      const out = parseNotionBlocksV3(v3(value('a', 'text', { properties: title(['hello world']) })));

      expect(out).toEqual([{ id: 'a', tool: 'paragraph', data: { text: 'hello world' } }]);
    });

    it('maps an empty `text` block (no properties) to an empty paragraph', () => {
      const out = parseNotionBlocksV3(v3(value('a', 'text')));

      expect(out).toEqual([{ id: 'a', tool: 'paragraph', data: { text: '' } }]);
    });

    // Notion stores a Shift+Enter soft line break as a literal `\n` inside the
    // segment text. A raw newline collapses to a space when set as innerHTML, so
    // it must become a `<br>` — otherwise multi-line text flattens onto one line.
    it('converts a soft line break (\\n) in segment text to <br>', () => {
      const out = parseNotionBlocksV3(v3(value('a', 'text', { properties: title(['first\nsecond']) })));

      expect(out?.[0].data.text).toBe('first<br>second');
    });

    it('maps header / sub_header / sub_sub_header to header levels 1/2/3', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('h1', 'header', { properties: title(['Big']) }),
          value('h2', 'sub_header', { properties: title(['Mid']) }),
          value('h3', 'sub_sub_header', { properties: title(['Small']) })
        )
      );

      expect(out).toEqual([
        { id: 'h1', tool: 'header', data: { text: 'Big', level: 1 } },
        { id: 'h2', tool: 'header', data: { text: 'Mid', level: 2 } },
        { id: 'h3', tool: 'header', data: { text: 'Small', level: 3 } },
      ]);
    });

    it('maps a `quote` block', () => {
      const out = parseNotionBlocksV3(v3(value('q', 'quote', { properties: title(['wisdom']) })));

      expect(out).toEqual([{ id: 'q', tool: 'quote', data: { text: 'wisdom' } }]);
    });

    it('maps a `divider` block', () => {
      const out = parseNotionBlocksV3(v3(value('d', 'divider')));

      expect(out).toEqual([{ id: 'd', tool: 'divider', data: {} }]);
    });
  });

  describe('rich-text annotations', () => {
    it('wraps bold / italic / strike / code / underline', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('a', 'text', {
            properties: title(
              ['B', [['b']]],
              ['I', [['i']]],
              ['S', [['s']]],
              ['C', [['c']]],
              ['U', [['_']]]
            ),
          })
        )
      );

      expect(out?.[0].data.text).toBe('<b>B</b><i>I</i><s>S</s><code>C</code><u>U</u>');
    });

    it('renders a link annotation as an anchor', () => {
      const out = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['site', [['a', 'https://x.test/']]]) }))
      );

      expect(out?.[0].data.text).toBe('<a href="https://x.test/">site</a>');
    });

    it('keeps safe link schemes (mailto, tel, relative, anchor)', () => {
      const hrefs = ['mailto:a@b.test', 'tel:+123', '/page', './rel', '#frag'];

      hrefs.forEach((href) => {
        const out = parseNotionBlocksV3(v3(value('a', 'text', { properties: title(['x', [['a', href]]]) })));

        expect(out?.[0].data.text).toBe(`<a href="${href}">x</a>`);
      });
    });

    it('drops the anchor for dangerous href schemes (XSS guard)', () => {
      const dangerous = [
        'javascript:alert(1)',
        'JavaScript:alert(1)',
        '  javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'vbscript:msgbox(1)',
      ];

      dangerous.forEach((href) => {
        const out = parseNotionBlocksV3(v3(value('a', 'text', { properties: title(['click', [['a', href]]]) })));

        // No anchor is emitted; the visible text is preserved (and escaped).
        expect(out?.[0].data.text).toBe('click');
      });
    });

    it('escapes HTML-special characters in text', () => {
      const out = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['a < b & "c"']) }))
      );

      expect(out?.[0].data.text).toBe('a &lt; b &amp; "c"');
    });

    it('joins multiple plain segments', () => {
      const out = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['foo'], [' '], ['bar']) }))
      );

      expect(out?.[0].data.text).toBe('foo bar');
    });
  });

  describe('block equation', () => {
    it('becomes a Block equation when the host registered one', () => {
      const out = parseNotionBlocksV3(v3(value('e', 'equation', { properties: title(['E = mc^2']) })), (tool) => tool === 'math');

      expect(out).toEqual([{ id: 'e', tool: 'math', data: { latex: 'E = mc^2' } }]);
    });

    it('stays a LaTeX code block without one', () => {
      const out = parseNotionBlocksV3(v3(value('e', 'equation', { properties: title(['E = mc^2']) })), () => false);

      expect(out?.[0]).toMatchObject({ tool: 'code', data: { code: 'E = mc^2', language: 'latex' } });
    });
  });

  describe('code blocks', () => {
    it('maps language display-name to lowercase id and keeps plain text', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('c', 'code', {
            properties: { ...title(['const x = 1;']), language: [['JavaScript']] },
          })
        )
      );

      expect(out).toEqual([
        { id: 'c', tool: 'code', data: { code: 'const x = 1;', language: 'javascript' } },
      ]);
    });

    it('falls back to "plain text" for an unknown language', () => {
      const out = parseNotionBlocksV3(
        v3(value('c', 'code', { properties: { ...title(['x']), language: [['Brainfuck']] } }))
      );

      expect((out?.[0].data as { language: string }).language).toBe('plain text');
    });

    it('does not HTML-escape code content (it is plain text, not markup)', () => {
      const out = parseNotionBlocksV3(
        v3(value('c', 'code', { properties: { ...title(['a < b && c']), language: [['Plain Text']] } }))
      );

      expect((out?.[0].data as { code: string }).code).toBe('a < b && c');
    });
  });

  describe('list blocks', () => {
    it('maps a checked to_do to a checklist item', () => {
      const out = parseNotionBlocksV3(
        v3(value('t', 'to_do', { properties: { ...title(['done']), checked: [['Yes']] } }))
      );

      expect(out).toEqual([{ id: 't', tool: 'list', data: { text: 'done', style: 'checklist', checked: true } }]);
    });

    it('maps an unchecked / property-less to_do to an unchecked checklist item', () => {
      const out = parseNotionBlocksV3(v3(value('t', 'to_do')));

      expect(out).toEqual([{ id: 't', tool: 'list', data: { text: '', style: 'checklist', checked: false } }]);
    });

    it('maps a to_do\'s task assignees and due date', () => {
      const out = parseNotionBlocksV3(v3(value('t', 'to_do', {
        properties: {
          ...title(['ship']),
          'notion://tasks/assign_property': [['‣', [['u', 'user-1']]], [',', []], ['‣', [['u', 'user-2']]]],
          'notion://tasks/due_date_property': [['‣', [['d', { type: 'date', start_date: '2026-12-24' }]]]],
        },
      })));

      expect(out).toEqual([{ id: 't', tool: 'list', data: {
        text: 'ship', style: 'checklist', checked: false, assignees: [{ id: 'user-1' }, { id: 'user-2' }], due: '2026-12-24',
      } }]);
    });

    it('ignores malformed task properties', () => {
      const out = parseNotionBlocksV3(v3(value('t', 'to_do', {
        properties: { 'notion://tasks/assign_property': 'x', 'notion://tasks/due_date_property': [['‣', [['d', { start_date: 5 }]]]] },
      })));

      expect(out).toEqual([{ id: 't', tool: 'list', data: { text: '', style: 'checklist', checked: false } }]);
    });

    it('maps bulleted_list to an unordered list item', () => {
      const out = parseNotionBlocksV3(v3(value('b', 'bulleted_list', { properties: title(['item']) })));

      expect(out).toEqual([{ id: 'b', tool: 'list', data: { text: 'item', style: 'unordered' } }]);
    });

    it('maps numbered_list to an ordered list item', () => {
      const out = parseNotionBlocksV3(v3(value('n', 'numbered_list', { properties: title(['item']) })));

      expect(out).toEqual([{ id: 'n', tool: 'list', data: { text: 'item', style: 'ordered' } }]);
    });
  });

  describe('callout (phase 2)', () => {
    // Blok's callout stores its body in CHILD blocks (CalloutData has no `text`
    // field), so the callout's inline title line must become a child paragraph —
    // an inline `data.text` would be silently discarded by the callout tool.
    it('maps icon + background colour and emits the title as a child paragraph', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('cl', 'callout', {
            properties: title(['note']),
            format: { page_icon: '💡', block_color: 'gray_background' },
          })
        )
      );

      expect(out).toEqual([
        { id: 'cl', tool: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: 'gray' } },
        { id: 'cl:callout-body', tool: 'paragraph', data: { text: 'note' }, parentId: 'cl' },
      ]);
    });

    it('maps a text colour (no `_background` suffix)', () => {
      const out = parseNotionBlocksV3(
        v3(value('cl', 'callout', { properties: title(['x']), format: { page_icon: '⚠️', block_color: 'blue' } }))
      );

      expect(out?.[0].data).toEqual({ emoji: '⚠️', textColor: 'blue', backgroundColor: null });
    });

    it('shows no icon and leaves colours null when format is absent', () => {
      const out = parseNotionBlocksV3(v3(value('cl', 'callout', { properties: title(['x']) })));

      expect(out?.[0].data).toEqual({ emoji: '', textColor: null, backgroundColor: null });
    });

    it('treats default_background as no colour', () => {
      const out = parseNotionBlocksV3(
        v3(value('cl', 'callout', { properties: title(['x']), format: { page_icon: '💡', block_color: 'default_background' } }))
      );

      expect(out?.[0].data).toEqual({ emoji: '💡', textColor: null, backgroundColor: null });
    });

    it('clamps a callout colour outside Blok\'s preset palette to null', () => {
      const out = parseNotionBlocksV3(
        v3(value('cl', 'callout', { properties: title(['x']), format: { page_icon: '💡', block_color: 'cyan_background' } }))
      );

      expect(out?.[0].data).toEqual({ emoji: '💡', textColor: null, backgroundColor: null });
    });

    it('omits the body child paragraph when the callout has no title text', () => {
      const out = parseNotionBlocksV3(v3(value('cl', 'callout', { format: { page_icon: '💡' } })));

      expect(out).toEqual([
        { id: 'cl', tool: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: null } },
      ]);
    });

    it('nests the inline title AND body blocks as children, title first', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('cl', 'callout', { properties: title(['Note']), format: { page_icon: '💡' }, content: ['c1'] }),
          value('c1', 'text', { properties: title(['body']), parent_id: 'cl' })
        )
      );

      expect(out).toEqual([
        { id: 'cl', tool: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: null } },
        { id: 'cl:callout-body', tool: 'paragraph', data: { text: 'Note' }, parentId: 'cl' },
        { id: 'c1', tool: 'paragraph', data: { text: 'body' }, parentId: 'cl' },
      ]);
    });
  });

  describe('colour rich-text marks (phase 2)', () => {
    it('maps a background-colour mark to a styled <mark>', () => {
      const out = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['hi', [['h', 'orange_background']]]) }))
      );

      expect(out?.[0].data.text).toBe('<mark style="background-color: var(--blok-orange-fill-soft-overlay)">hi</mark>');
    });

    it('maps a text-colour mark to a styled <mark>', () => {
      const out = parseNotionBlocksV3(v3(value('a', 'text', { properties: title(['hi', [['h', 'blue']]]) })));

      expect(out?.[0].data.text).toBe('<mark style="color: var(--blok-blue-text-soft)">hi</mark>');
    });

    it('collapses text + background colour into a single <mark>', () => {
      const out = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['hi', [['h', 'orange_background'], ['h', 'orange']]]) }))
      );

      expect(out?.[0].data.text).toBe(
        '<mark style="color: var(--blok-orange-text-soft); background-color: var(--blok-orange-fill-soft-overlay)">hi</mark>'
      );
    });

    it('ignores the "default" and "default_background" colour tokens', () => {
      const plain = parseNotionBlocksV3(v3(value('a', 'text', { properties: title(['hi', [['h', 'default']]]) })));
      const plainBg = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['hi', [['h', 'default_background']]]) }))
      );

      expect(plain?.[0].data.text).toBe('hi');
      expect(plainBg?.[0].data.text).toBe('hi');
    });

    it('wraps colour outside other inline marks', () => {
      const out = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['hi', [['b'], ['h', 'blue']]]) }))
      );

      expect(out?.[0].data.text).toBe('<mark style="color: var(--blok-blue-text-soft)"><b>hi</b></mark>');
    });
  });

  describe('inline equation & page mention (phase 5)', () => {
    it('renders an inline equation as Blok\'s equation mark carrying the LaTeX', () => {
      const out = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['x is '], ['⁍', [['e', 'x^2']]]) }))
      );

      expect(out?.[0].data.text).toBe('x is <span data-latex="x^2"></span>');
    });

    it('escapes HTML-special characters inside the equation LaTeX', () => {
      const out = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['⁍', [['e', 'a < b & c']]]) }))
      );

      expect(out?.[0].data.text).toBe('<span data-latex="a &lt; b &amp; c"></span>');
    });

    it('still applies formatting marks around an inline equation', () => {
      const out = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['⁍', [['e', 'x^2'], ['b']]]) }))
      );

      expect(out?.[0].data.text).toBe('<b><span data-latex="x^2"></span></b>');
    });

    it('keeps the page ID instead of a title or URL when the page is in the payload', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('p1', 'text', { properties: title(['see '], ['‣', [['p', 'pg']]]) }),
          value('pg', 'page', { properties: title(['My Page']) })
        )
      );

      expect(out?.[0].data.text).toBe('see <a data-blok-page-id="pg">Page</a>');
    });

    it('does not save the referenced page title as inline content', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('p1', 'text', { properties: title(['‣', [['p', 'pg']]]) }),
          value('pg', 'page', { properties: title(['A & B <x>']) })
        )
      );

      expect(out?.[0].data.text).toBe('<a data-blok-page-id="pg">Page</a>');
    });

    it('keeps the ID of an unresolved page mention without leaking the glyph', () => {
      const out = parseNotionBlocksV3(
        v3(value('p1', 'text', { properties: title(['see '], ['‣', [['p', 'missing']]]) }))
      );

      expect(out?.[0].data.text).toBe('see <a data-blok-page-id="missing">Page</a>');
    });

    it('reads the page ID from a three-element mention', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('a', 'text', {
            properties: title(
              ['‣', [['p', 'b0f73136-810b-4d02-8d9d-feebc2fa5eb2', '6ca10a2a-d599-486f-8f8f-560b1615b563']]],
              [' ']
            ),
          })
        )
      );

      expect(out?.[0].data.text).toBe(
        '<a data-blok-page-id="b0f73136-810b-4d02-8d9d-feebc2fa5eb2">Page</a> '
      );
    });

    it('keeps a three-element mention when the page is in the payload', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('p1', 'text', { properties: title(['‣', [['p', 'pg', 'space-id']]]) }),
          value('pg', 'page', { properties: title(['Linked']) })
        )
      );

      expect(out?.[0].data.text).toBe('<a data-blok-page-id="pg">Page</a>');
    });

    it('escapes a page ID inside the reference attribute', () => {
      const out = parseNotionBlocksV3(v3(value('p1', 'text', {
        properties: title(['‣', [['p', 'pg" data-extra="x']]]),
      })));

      expect(out?.[0].data.text).toBe('<a data-blok-page-id="pg&quot; data-extra=&quot;x">Page</a>');
    });
  });

  describe('Notion-internal page references', () => {
    it('maps a top-level sub-page to an owning page pointer', () => {
      const out = parseNotionBlocksV3(
        v3(value('33cc2586-eb6d-80f3-841e-d78fd95462d6', 'page', { properties: title(['Test']) }))
      );

      expect(out).toEqual([{
        id: '33cc2586-eb6d-80f3-841e-d78fd95462d6',
        tool: 'page',
        data: { pageId: '33cc2586-eb6d-80f3-841e-d78fd95462d6' },
      }]);
    });

    it('maps a captured link-to-page alias to its non-owning target', () => {
      const fixture = readFileSync(
        resolve(dirname(fileURLToPath(import.meta.url)), '../../../../fixtures/notion/link-to-page.blocks-v3.json'),
        'utf8'
      );

      expect(parseNotionBlocksV3(fixture)).toEqual([{
        id: 'link-block-id',
        tool: 'page-link',
        data: { pageId: 'target-page-id' },
      }]);
    });

    it('drops a link-to-page alias with a whitespace-only target ID', () => {
      const out = parseNotionBlocksV3(v3(value('link-block-id', 'alias', {
        format: { alias_pointer: { table: 'block', id: '   ', spaceId: 'redacted-space-id' } },
      })));

      expect(out).toEqual([]);
    });

    it('does not infer a target from an alias block without a block pointer', () => {
      const out = parseNotionBlocksV3(v3(value('link-block-id', 'alias', {
        format: { alias_pointer: { table: 'collection', id: 'target-id' } },
      })));

      expect(out).toEqual([]);
    });

    it('maps a top-level block with an EMPTY subtree (linked database) to a bookmark', () => {
      // Linked databases / collection views ship with an empty subtree — only
      // the blockId is present. Pack one resolvable sibling so the v3 path wins.
      const payload = JSON.stringify({
        blocks: [
          { blockId: '333c2586-eb6d-8023-a921-f68d8701ba2e', blockSubtree: { __version__: 3, block: {} } },
          subtreeOf([value('t1', 'text', { properties: title(['after']) })]),
        ],
        action: 'paste',
        wasContiguousSelection: true,
      });

      const out = parseNotionBlocksV3(payload)!;

      expect(out[0].tool).toBe('bookmark');
      expect(out[0].data.url).toBe('https://www.notion.so/333c2586eb6d8023a921f68d8701ba2e');
      expect(out[1].data.text).toBe('after');
    });
  });

  describe('nesting', () => {
    it('emits descendants in document order with parentId set, root without', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('tg', 'toggle', { properties: title(['Parent']), content: ['c1'] }),
          value('c1', 'text', { properties: title(['child']), parent_id: 'tg' })
        )
      );

      expect(out).toEqual([
        { id: 'tg', tool: 'toggle', data: { text: 'Parent' } },
        { id: 'c1', tool: 'paragraph', data: { text: 'child' }, parentId: 'tg' },
      ]);
    });

    it('orders sibling children by the parent content array, not map order', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('tg', 'toggle', { properties: title(['P']), content: ['second', 'first'] }),
          value('first', 'text', { properties: title(['1']), parent_id: 'tg' }),
          value('second', 'text', { properties: title(['2']), parent_id: 'tg' })
        )
      );

      expect(out!.map((b) => b.id)).toEqual(['tg', 'second', 'first']);
    });
  });

  describe('columns (phase 3)', () => {
    it('maps column_list + columns with ratios and nested content', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('cl', 'column_list', { content: ['col1', 'col2'] }),
          value('col1', 'column', { format: { column_ratio: 0.7 }, content: ['p1'], parent_id: 'cl' }),
          value('col2', 'column', { format: { column_ratio: 0.3 }, content: ['p2'], parent_id: 'cl' }),
          value('p1', 'text', { properties: title(['left']), parent_id: 'col1' }),
          value('p2', 'text', { properties: title(['right']), parent_id: 'col2' })
        )
      );

      expect(out).toEqual([
        { id: 'cl', tool: 'column_list', data: {} },
        { id: 'col1', tool: 'column', data: { widthRatio: 0.7 }, parentId: 'cl' },
        { id: 'p1', tool: 'paragraph', data: { text: 'left' }, parentId: 'col1' },
        { id: 'col2', tool: 'column', data: { widthRatio: 0.3 }, parentId: 'cl' },
        { id: 'p2', tool: 'paragraph', data: { text: 'right' }, parentId: 'col2' },
      ]);
    });

    it('omits widthRatio for an equal / absent ratio', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('cl', 'column_list', { content: ['col'] }),
          value('col', 'column', { content: [], parent_id: 'cl' })
        )
      );

      expect(out).toEqual([
        { id: 'cl', tool: 'column_list', data: {} },
        { id: 'col', tool: 'column', data: {}, parentId: 'cl' },
      ]);
    });
  });

  /**
   * Notion's API documents a `tab` block as an empty container whose direct
   * children are paragraphs: each paragraph's text is a tab label, its icon
   * the tab icon, and its children the tab content. The internal record-map
   * names a paragraph `text`.
   */
  describe('tabs', () => {
    it('maps a tab container to tabs and each label paragraph to a tab owning its content', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('tb', 'tab', { content: ['l1', 'l2'] }),
          value('l1', 'text', { properties: title(['Over'], ['view', [['b']]]), format: { page_icon: '📋' }, content: ['c1'], parent_id: 'tb' }),
          value('l2', 'text', { properties: title(['A & <b>']), content: ['c2'], parent_id: 'tb' }),
          value('c1', 'text', { properties: title(['first']), parent_id: 'l1' }),
          value('c2', 'bulleted_list', { properties: title(['second']), parent_id: 'l2' })
        )
      );

      expect(out).toEqual([
        { id: 'tb', tool: 'tabs', data: {} },
        { id: 'l1', tool: 'tab', data: { title: 'Overview', icon: '📋' }, parentId: 'tb' },
        { id: 'c1', tool: 'paragraph', data: { text: 'first' }, parentId: 'l1' },
        { id: 'l2', tool: 'tab', data: { title: 'A & <b>' }, parentId: 'tb' },
        { id: 'c2', tool: 'list', data: { text: 'second', style: 'unordered' }, parentId: 'l2' },
      ]);
    });

    it('keeps a custom image icon off the tab, which only holds an emoji', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('tb', 'tab', { content: ['l1'] }),
          value('l1', 'text', { properties: title(['One']), format: { page_icon: 'https://example.com/icon.png' }, parent_id: 'tb' })
        )
      );

      expect(out).toEqual([
        { id: 'tb', tool: 'tabs', data: {} },
        { id: 'l1', tool: 'tab', data: { title: 'One' }, parentId: 'tb' },
      ]);
    });

    it('maps a paragraph nested deeper in a tab as an ordinary paragraph', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('tb', 'tab', { content: ['l1'] }),
          value('l1', 'text', { properties: title(['One']), content: ['c1'], parent_id: 'tb' }),
          value('c1', 'text', { properties: title(['body']), content: ['c2'], parent_id: 'l1' }),
          value('c2', 'text', { properties: title(['deeper']), parent_id: 'c1' })
        )
      );

      expect(out?.map((block) => block.tool)).toEqual(['tabs', 'tab', 'paragraph', 'paragraph']);
    });

    it('flattens the tabs into labels and content when the tabs tool is not registered', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('tb', 'tab', { content: ['l1'] }),
          value('l1', 'text', { properties: title(['One']), content: ['c1'], parent_id: 'tb' }),
          value('c1', 'text', { properties: title(['body']), parent_id: 'l1' })
        ),
        (tool) => tool !== 'tabs'
      );

      expect(out).toEqual([
        { id: 'l1', tool: 'paragraph', data: { text: 'One' } },
        { id: 'c1', tool: 'paragraph', data: { text: 'body' }, parentId: 'l1' },
      ]);
    });
  });

  describe('tables (phase 3)', () => {
    it('expands a table into a grid referencing per-cell paragraph blocks', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('tb', 'table', {
            content: ['r1', 'r2'],
            format: { table_block_column_order: ['A', 'B'], table_block_column_header: true },
          }),
          value('r1', 'table_row', { properties: { A: [['H1']], B: [['H2']] }, parent_id: 'tb' }),
          value('r2', 'table_row', { properties: { A: [['a']], B: [['b']] }, parent_id: 'tb' })
        )
      );

      expect(out).toEqual([
        {
          id: 'tb',
          tool: 'table',
          data: {
            withHeadings: true,
            withHeadingColumn: false,
            content: [
              [{ blocks: ['r1:A'] }, { blocks: ['r1:B'] }],
              [{ blocks: ['r2:A'] }, { blocks: ['r2:B'] }],
            ],
          },
        },
        { id: 'r1:A', tool: 'paragraph', data: { text: 'H1' }, parentId: 'tb' },
        { id: 'r1:B', tool: 'paragraph', data: { text: 'H2' }, parentId: 'tb' },
        { id: 'r2:A', tool: 'paragraph', data: { text: 'a' }, parentId: 'tb' },
        { id: 'r2:B', tool: 'paragraph', data: { text: 'b' }, parentId: 'tb' },
      ]);
    });

    it('fills missing cells with empty paragraphs and defaults headings off', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('tb', 'table', { content: ['r1'], format: { table_block_column_order: ['A', 'B'] } }),
          value('r1', 'table_row', { properties: { A: [['x']] }, parent_id: 'tb' })
        )
      );

      const table = out!.find((b) => b.id === 'tb')!;

      expect((table.data as { withHeadings: boolean }).withHeadings).toBe(false);
      expect((table.data as { content: unknown }).content).toEqual([[{ blocks: ['r1:A'] }, { blocks: ['r1:B'] }]]);
      expect(out!.find((b) => b.id === 'r1:B')!.data).toEqual({ text: '' });
    });

    it('derives column order from row properties when format is absent', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('tb', 'table', { content: ['r1'] }),
          value('r1', 'table_row', { properties: { A: [['x']], B: [['y']] }, parent_id: 'tb' })
        )
      );

      expect((out!.find((b) => b.id === 'tb')!.data as { content: unknown }).content).toEqual([
        [{ blocks: ['r1:A'] }, { blocks: ['r1:B'] }],
      ]);
    });

    it('never emits a table_row as its own block', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('tb', 'table', { content: ['r1'], format: { table_block_column_order: ['A'] } }),
          value('r1', 'table_row', { properties: { A: [['x']] }, parent_id: 'tb' })
        )
      );

      expect(out!.some((b) => b.id === 'r1')).toBe(false);
    });
  });

  describe('media & embeds (phase 4)', () => {
    it('maps an equation to a latex code block', () => {
      const out = parseNotionBlocksV3(v3(value('eq', 'equation', { properties: title(['E = mc^2']) })));

      expect(out).toEqual([
        { id: 'eq', tool: 'code', data: { code: 'E = mc^2', language: 'latex', lineNumbers: false } },
      ]);
    });

    it('maps a bookmark with title, description, cover and favicon', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('bm', 'bookmark', {
            properties: { link: [['https://x.test/a']], title: [['Title']], description: [['Desc']] },
            format: { bookmark_icon: 'https://x.test/ico.png', bookmark_cover: 'https://x.test/cov.jpg' },
          })
        )
      );

      expect(out).toEqual([
        {
          id: 'bm',
          tool: 'bookmark',
          data: {
            url: 'https://x.test/a',
            title: 'Title',
            description: 'Desc',
            image: 'https://x.test/cov.jpg',
            favicon: 'https://x.test/ico.png',
          },
        },
      ]);
    });

    it('maps a bookmark with only a link', () => {
      const out = parseNotionBlocksV3(v3(value('bm', 'bookmark', { properties: { link: [['https://x.test/']] } })));

      expect(out).toEqual([{ id: 'bm', tool: 'bookmark', data: { url: 'https://x.test/' } }]);
    });

    it('maps an external (http) image to an image block', () => {
      const out = parseNotionBlocksV3(
        v3(value('im', 'image', { properties: { source: [['https://x.test/i.png']], title: [['i.png']] } }))
      );

      expect(out).toEqual([{ id: 'im', tool: 'image', data: { url: 'https://x.test/i.png' } }]);
    });

    it('falls back to a Notion-link bookmark for an attachment image (no usable URL)', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('im', 'image', {
            properties: { source: [['attachment:uuid:logo.png']], title: [['logo.png']] },
            format: { display_source: 'attachment:uuid:logo.png' },
          })
        )
      );

      expect(out).toEqual([
        { id: 'im', tool: 'bookmark', data: { url: 'https://www.notion.so/im', title: 'logo.png' } },
      ]);
    });

    it('derives the bookmark title from the attachment source when an image has no title', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('im', 'image', {
            properties: { source: [['attachment:uuid:photo%20final.png']] },
            format: { display_source: 'attachment:uuid:photo%20final.png' },
          })
        )
      )!;

      expect(out[0]).toEqual({
        id: 'im',
        tool: 'bookmark',
        data: { url: 'https://www.notion.so/im', title: 'photo final.png' },
      });
    });

    it('maps an external (http) file to a file block with its name', () => {
      const out = parseNotionBlocksV3(
        v3(value('f', 'file', { properties: { source: [['https://x.test/doc.pdf']], title: [['doc.pdf']] } }))
      );

      expect(out).toEqual([{ id: 'f', tool: 'file', data: { url: 'https://x.test/doc.pdf', fileName: 'doc.pdf' } }]);
    });

    it('falls back to a Notion-link bookmark for an attachment file', () => {
      const out = parseNotionBlocksV3(
        v3(value('f', 'file', { properties: { source: [['attachment:uuid:doc.pdf']], title: [['doc.pdf']] } }))
      );

      expect(out).toEqual([
        { id: 'f', tool: 'bookmark', data: { url: 'https://www.notion.so/f', title: 'doc.pdf' } },
      ]);
    });

    it('maps a YouTube video to a resolved embed block', () => {
      const out = parseNotionBlocksV3(
        v3(value('v', 'video', { properties: { source: [['https://www.youtube.com/watch?v=ABC123']] } }))
      );

      expect(out?.[0]).toMatchObject({
        id: 'v',
        tool: 'embed',
        data: { service: 'youtube', source: 'https://www.youtube.com/watch?v=ABC123', embed: 'https://www.youtube.com/embed/ABC123' },
      });
    });

    it('maps a direct (non-provider) video URL to a video block', () => {
      const out = parseNotionBlocksV3(
        v3(value('v', 'video', { properties: { source: [['https://cdn.test/clip.mp4']] } }))
      );

      expect(out).toEqual([{ id: 'v', tool: 'video', data: { url: 'https://cdn.test/clip.mp4' } }]);
    });

    it('maps a Google Drive doc to a resolved embed block', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('dr', 'drive', {
            properties: { source: [['https://docs.google.com/document/d/DOC123/preview']] },
            format: { display_source: 'https://docs.google.com/document/d/DOC123/preview' },
          })
        )
      );

      expect(out?.[0]).toMatchObject({ id: 'dr', tool: 'embed', data: { source: expect.stringContaining('DOC123') } });
    });
  });

  describe('standalone service embeds (phase 6)', () => {
    it('maps a tweet embed block to a resolved embed', () => {
      const out = parseNotionBlocksV3(
        v3(value('e1', 'tweet', { properties: { source: [['https://twitter.com/jack/status/20']] } }))
      );

      expect(out?.[0]).toMatchObject({
        id: 'e1',
        tool: 'embed',
        data: { service: 'twitter', source: 'https://twitter.com/jack/status/20', kind: 'script' },
      });
    });

    it('maps a figma embed via format.display_source', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('e2', 'figma', {
            properties: {},
            format: { display_source: 'https://www.figma.com/file/abc/Design' },
          })
        )
      );

      expect(out?.[0]).toMatchObject({ id: 'e2', tool: 'embed', data: { service: 'figma' } });
    });

    it('falls back to a bookmark for an unmatched generic embed url', () => {
      const out = parseNotionBlocksV3(
        v3(value('e3', 'embed', { properties: { source: [['https://example.com/x']] } }))
      );

      expect(out).toEqual([{ id: 'e3', tool: 'bookmark', data: { url: 'https://example.com/x' } }]);
    });

    it('falls back to an empty paragraph for an embed with no http source', () => {
      const out = parseNotionBlocksV3(v3(value('e4', 'codepen')));

      expect(out).toEqual([{ id: 'e4', tool: 'paragraph', data: { text: '' } }]);
    });
  });

  describe('audio blocks (phase 6)', () => {
    it('maps an external (http) audio block to an audio tool with a visible title and filename', () => {
      const out = parseNotionBlocksV3(
        v3(value('au', 'audio', { properties: { source: [['https://cdn.test/song.mp3']], title: [['song.mp3']] } }))
      );

      // `title` drives the player's visible label; `fileName` drives the download name.
      expect(out).toEqual([
        { id: 'au', tool: 'audio', data: { url: 'https://cdn.test/song.mp3', title: 'song.mp3', fileName: 'song.mp3' } },
      ]);
    });

    it('maps an external audio block without a title to just a url', () => {
      const out = parseNotionBlocksV3(
        v3(value('au', 'audio', { properties: { source: [['https://cdn.test/clip.mp3']] } }))
      );

      expect(out).toEqual([{ id: 'au', tool: 'audio', data: { url: 'https://cdn.test/clip.mp3' } }]);
    });

    it('falls back to a Notion-link bookmark for an attachment audio (no usable URL)', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('au', 'audio', {
            properties: { source: [['attachment:uuid:track.mp3']], title: [['track.mp3']] },
            format: { display_source: 'attachment:uuid:track.mp3' },
          })
        )
      );

      expect(out).toEqual([
        { id: 'au', tool: 'bookmark', data: { url: 'https://www.notion.so/au', title: 'track.mp3' } },
      ]);
    });
  });

  describe('pdf blocks (phase 6)', () => {
    it('maps an external pdf to a file block', () => {
      const out = parseNotionBlocksV3(
        v3(value('pd', 'pdf', { properties: { source: [['https://x.test/spec.pdf']], title: [['spec.pdf']] } }))
      );

      expect(out).toEqual([{ id: 'pd', tool: 'file', data: { url: 'https://x.test/spec.pdf', fileName: 'spec.pdf' } }]);
    });

    it('falls back to a Notion-link bookmark for an attachment pdf', () => {
      const out = parseNotionBlocksV3(
        v3(value('pd', 'pdf', { properties: { source: [['attachment:uuid:spec.pdf']], title: [['spec.pdf']] } }))
      );

      expect(out).toEqual([
        { id: 'pd', tool: 'bookmark', data: { url: 'https://www.notion.so/pd', title: 'spec.pdf' } },
      ]);
    });
  });

  describe('inline date & user mention (phase 6)', () => {
    it('renders an inline date as Blok\'s date mention without leaking the placeholder glyph', () => {
      const out = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['due '], ['‣', [['d', { type: 'date', start_date: '2026-06-22' }]]]) }))
      );

      expect(out?.[0].data.text).toBe('due <time data-blok-date="2026-06-22">June 22, 2026</time>');
    });

    it('renders a date range with start/end and times', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('a', 'text', {
            properties: title([
              '‣',
              [['d', { type: 'daterange', start_date: '2026-06-22', start_time: '09:00', end_date: '2026-06-23', end_time: '17:00' }]],
            ]),
          })
        )
      );

      expect(out?.[0].data.text).toBe(
        '<time data-blok-date="2026-06-22T09:00/2026-06-23T17:00">June 22, 2026 09:00 → June 23, 2026 17:00</time>'
      );
    });

    it('still applies formatting marks around an inline date', () => {
      const out = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['‣', [['d', { type: 'date', start_date: '2026-06-22' }], ['b']]]) }))
      );

      expect(out?.[0].data.text).toBe('<b><time data-blok-date="2026-06-22">June 22, 2026</time></b>');
    });

    it('drops a malformed date mention (non-object / missing arg) without leaking the glyph', () => {
      const stringArg = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['x '], ['‣', [['d', 'oops']]]) }))
      );
      const noArg = parseNotionBlocksV3(
        v3(value('b', 'text', { properties: title(['y '], ['‣', [['d']]]) }))
      );

      expect(stringArg?.[0].data.text).toBe('x ');
      expect(noArg?.[0].data.text).toBe('y ');
    });

    it('drops an unresolvable user mention without leaking the placeholder glyph', () => {
      const out = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['hi '], ['‣', [['u', 'user-uuid']]]) }))
      );

      expect(out?.[0].data.text).toBe('hi ');
    });

    it('preserves the underlying text of a comment mark (no glyph, keeps content)', () => {
      const out = parseNotionBlocksV3(
        v3(value('a', 'text', { properties: title(['commented', [['m', 'discussion-uuid']]]) }))
      );

      expect(out?.[0].data.text).toBe('commented');
    });
  });

  describe('heading toggleable state (phase 6)', () => {
    it('marks a toggleable heading as a collapsible container with its children nested', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('h', 'sub_sub_header', { properties: title(['Toggle H3']), format: { toggleable: true }, content: ['c1'] }),
          value('c1', 'text', { properties: title(['body']), parent_id: 'h' })
        )
      );

      expect(out).toEqual([
        { id: 'h', tool: 'header', data: { text: 'Toggle H3', level: 3, isToggleable: true } },
        { id: 'c1', tool: 'paragraph', data: { text: 'body' }, parentId: 'h' },
      ]);
    });

    it('leaves a non-toggleable heading as a plain header', () => {
      const out = parseNotionBlocksV3(v3(value('h', 'header', { properties: title(['Plain']) })));

      expect(out).toEqual([{ id: 'h', tool: 'header', data: { text: 'Plain', level: 1 } }]);
    });
  });

  describe('quote size (phase 6)', () => {
    it('maps a large quote to size:large', () => {
      const out = parseNotionBlocksV3(
        v3(value('q', 'quote', { properties: title(['big']), format: { quote_size: 'large' } }))
      );

      expect(out).toEqual([{ id: 'q', tool: 'quote', data: { text: 'big', size: 'large' } }]);
    });

    it('omits size for a default quote', () => {
      const out = parseNotionBlocksV3(v3(value('q', 'quote', { properties: title(['normal']) })));

      expect(out).toEqual([{ id: 'q', tool: 'quote', data: { text: 'normal' } }]);
    });
  });

  describe('media alignment / caption / crop (phase 6)', () => {
    it('preserves the image alignment Notion names, center too', () => {
      const left = parseNotionBlocksV3(
        v3(value('im', 'image', { properties: { source: [['https://x.test/i.png']] }, format: { block_alignment: 'left' } }))
      );
      const center = parseNotionBlocksV3(
        v3(value('im', 'image', { properties: { source: [['https://x.test/i.png']] }, format: { block_alignment: 'center' } }))
      );

      expect(left).toEqual([{ id: 'im', tool: 'image', data: { url: 'https://x.test/i.png', alignment: 'left' } }]);
      expect(center).toEqual([{ id: 'im', tool: 'image', data: { url: 'https://x.test/i.png', alignment: 'center' } }]);
    });

    it('preserves image caption and alt text', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('im', 'image', {
            properties: { source: [['https://x.test/i.png']], caption: [['a caption']], alt_text: [['alt words']] },
          })
        )
      );

      expect(out).toEqual([
        {
          id: 'im',
          tool: 'image',
          data: { url: 'https://x.test/i.png', caption: 'a caption', alt: 'alt words' },
        },
      ]);
    });

    it('converts a percent crop region, renaming width/height to w/h', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('im', 'image', {
            properties: { source: [['https://x.test/i.png']] },
            format: { image_edit_metadata: { crop: { x: 16.5, y: 0, unit: '%', width: 77.5, height: 100 }, mask: 'None' } },
          })
        )
      );

      expect(out).toEqual([
        { id: 'im', tool: 'image', data: { url: 'https://x.test/i.png', crop: { x: 16.5, y: 0, w: 77.5, h: 100 } } },
      ]);
    });

    it('maps a circle crop mask to a crop shape', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('im', 'image', {
            properties: { source: [['https://x.test/i.png']] },
            format: { image_edit_metadata: { crop: { x: 10, y: 10, unit: '%', width: 80, height: 80 }, mask: 'circle' } },
          })
        )
      );

      expect((out?.[0].data as { crop: unknown }).crop).toEqual({ x: 10, y: 10, w: 80, h: 80, shape: 'circle' });
    });

    it('ignores a full-frame (no-op) crop', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('im', 'image', {
            properties: { source: [['https://x.test/i.png']] },
            format: { image_edit_metadata: { crop: { x: 0, y: 0, unit: '%', width: 100, height: 100 }, mask: 'None' } },
          })
        )
      );

      expect(out).toEqual([{ id: 'im', tool: 'image', data: { url: 'https://x.test/i.png' } }]);
    });

    it('preserves caption + alignment on a direct video block', () => {
      const out = parseNotionBlocksV3(
        v3(
          value('v', 'video', {
            properties: { source: [['https://cdn.test/clip.mp4']], caption: [['clip cap']] },
            format: { block_alignment: 'right' },
          })
        )
      );

      expect(out).toEqual([
        { id: 'v', tool: 'video', data: { url: 'https://cdn.test/clip.mp4', alignment: 'right', caption: 'clip cap' } },
      ]);
    });

    it('preserves caption on a file block', () => {
      const out = parseNotionBlocksV3(
        v3(value('f', 'file', { properties: { source: [['https://x.test/doc.pdf']], title: [['doc.pdf']], caption: [['the doc']] } }))
      );

      expect(out).toEqual([
        { id: 'f', tool: 'file', data: { url: 'https://x.test/doc.pdf', fileName: 'doc.pdf', caption: 'the doc' } },
      ]);
    });
  });

  describe('synced blocks & structure-only drops (phase 6)', () => {
    it('flattens a synced container, promoting its children to the same level', () => {
      const out = parseNotionBlocksV3(
        v3Tree(
          value('sc', 'transclusion_container', { content: ['c1', 'c2'] }),
          value('c1', 'text', { properties: title(['one']), parent_id: 'sc' }),
          value('c2', 'text', { properties: title(['two']), parent_id: 'sc' })
        )
      );

      expect(out).toEqual([
        { id: 'c1', tool: 'paragraph', data: { text: 'one' } },
        { id: 'c2', tool: 'paragraph', data: { text: 'two' } },
      ]);
    });

    it('drops a synced reference (pointer-only) without emitting a block', () => {
      const out = parseNotionBlocksV3(v3(value('sr', 'transclusion_reference')));

      expect(out).toEqual([]);
    });

    it('maps a table of contents to the Blok tool, ignoring its stray title', () => {
      const out = parseNotionBlocksV3(v3(value('x', 'table_of_contents', { properties: title(['ignored']) })));

      expect(out).toEqual([{ id: 'x', tool: 'table_of_contents', data: {} }]);
    });

    it('keeps a table of contents colour that is in Blok\'s palette, and only that key', () => {
      const out = parseNotionBlocksV3(
        v3(value('x', 'table_of_contents', { format: { block_color: 'gray_background' } })),
        () => true
      );

      expect(out).toEqual([{ id: 'x', tool: 'table_of_contents', data: { backgroundColor: 'gray' } }]);
    });

    it('drops a table of contents when the host has not registered the tool', () => {
      const out = parseNotionBlocksV3(
        v3(value('x', 'table_of_contents', { properties: title(['ignored']) })),
        (tool) => tool !== 'table_of_contents'
      );

      expect(out).toEqual([]);
    });

    it('turns a breadcrumb into a Breadcrumb block, which reads its trail from the host', () => {
      const out = parseNotionBlocksV3(v3(value('x', 'breadcrumb', { properties: title(['ignored']) })));

      expect(out).toEqual([{ id: 'x', tool: 'breadcrumb', data: {} }]);
    });

    it('drops a breadcrumb when the host has not registered the tool', () => {
      const out = parseNotionBlocksV3(
        v3(value('x', 'breadcrumb', { properties: title(['ignored']) })),
        (tool) => tool !== 'breadcrumb'
      );

      expect(out).toEqual([]);
    });

    it.each(['copy_indicator', 'link_to_page'])(
      'drops the structure-only block type "%s" instead of leaving a stray paragraph',
      (type) => {
        const out = parseNotionBlocksV3(v3(value('x', type, { properties: title(['ignored']) })));

        expect(out).toEqual([]);
      }
    );
  });

  describe('against the real captured fixture', () => {
    const fixture = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../../../../fixtures/notion/demo-page.blocks-v3.json'),
      'utf8'
    );

    it('parses without throwing and returns a non-empty flat array', () => {
      const out = parseNotionBlocksV3(fixture);

      expect(out).not.toBeNull();
      expect(Array.isArray(out)).toBe(true);
      expect(out!.length).toBeGreaterThan(100);
    });

    it('assigns a tool name to every parsed block', () => {
      const out = parseNotionBlocksV3(fixture)!;

      out.forEach((b) => {
        expect(typeof b.tool).toBe('string');
        expect(b.tool.length).toBeGreaterThan(0);
        expect(typeof b.id).toBe('string');
      });
    });
  });
});

describe('Notion v3 paste with optional page tools', () => {
  interface TestEditor {
    isReady: Promise<unknown>;
    save: () => Promise<OutputData>;
    destroy: () => void;
    caret: API['caret'];
  }

  let holder: HTMLDivElement;
  let editor: TestEditor | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.append(holder);
  });

  afterEach(() => {
    editor?.destroy();
    holder.remove();
    vi.restoreAllMocks();
  });

  async function pasteV3(instance: TestEditor, raw: string): Promise<OutputData> {
    await instance.isReady;
    const target = Array.from(holder.querySelectorAll<HTMLElement>('[data-blok-id="before"] *'))
      .find(element => element.contentEditable === 'true');

    if (target === undefined) {
      throw new Error('no paragraph input');
    }

    target.setAttribute('contenteditable', 'true');
    target.focus();
    instance.caret.setToBlock('before', 'end');
    const data = {
      'text/_notion-blocks-v3-production': raw,
      'text/html': '<p>HTML fallback</p>',
      'text/plain': 'Notion content',
    };

    await loadPasteEngine();
    target.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
      clipboardData: { getData: (type: string): string => data[type as keyof typeof data] ?? '', types: Object.keys(data) },
    }));
    await new Promise<void>(resolve => { setTimeout(resolve, 0); });
    await new Promise<void>(resolve => { setTimeout(resolve, 0); });

    return instance.save();
  }

  it('pastes sub-pages and aliases as Notion bookmarks when page tools are absent', async () => {
    editor = new Blok({
      holder,
      tools: { paragraph: Paragraph, bookmark: Bookmark },
      data: { blocks: [{ id: 'before', type: 'paragraph', data: { text: '' } }] },
    }) as unknown as TestEditor;
    const raw = v3(
      value('page-id', 'page', { properties: title(['Project']) }),
      value('alias-id', 'alias', { format: { alias_pointer: { table: 'block', id: 'target-id' } } })
    );

    const saved = await pasteV3(editor, raw);

    expect(saved.blocks.filter(block => block.type === 'bookmark').map(block => block.data.url)).toEqual([
      'https://www.notion.so/pageid',
      'https://www.notion.so/targetid',
    ]);
    expect(saved.blocks.some(block => block.type === 'page' || block.type === 'page-link')).toBe(false);
  });

  it('pastes an alias as a non-owning bookmark when only the page tool is registered', async () => {
    editor = new Blok({
      holder,
      tools: { paragraph: Paragraph, bookmark: Bookmark, page: PageTool },
      data: { blocks: [{ id: 'before', type: 'paragraph', data: { text: '' } }] },
    }) as unknown as TestEditor;
    const raw = v3(value('alias-id', 'alias', {
      format: { alias_pointer: { table: 'block', id: 'target-id' } },
    }));

    const saved = await pasteV3(editor, raw);

    expect(saved.blocks.filter(block => block.type !== 'paragraph').map(block => [block.type, block.data.url])).toEqual([
      ['bookmark', 'https://www.notion.so/targetid'],
    ]);
    expect(saved.blocks.some(block => block.type === 'page')).toBe(false);
  });

  it('pastes sub-pages and aliases as links with the default tools and no bookmark', async () => {
    editor = new Blok({
      holder,
      tools: defaultTools,
      data: { blocks: [{ id: 'before', type: 'paragraph', data: { text: '' } }] },
    }) as unknown as TestEditor;
    const raw = v3(
      value('page-id', 'page', { properties: title(['Project']) }),
      value('alias-id', 'alias', { format: { alias_pointer: { table: 'block', id: 'target-id' } } })
    );

    const saved = await pasteV3(editor, raw);

    expect(saved.blocks.filter(block => block.type === 'paragraph').map(block => htmlOf(block.data.text))).toEqual([
      '<a href="https://www.notion.so/pageid">Project</a>',
      '<a href="https://www.notion.so/targetid">Page</a>',
    ]);
    expect(saved.blocks.some(block => block.type === 'page' || block.type === 'page-link' || block.type === 'bookmark')).toBe(false);
  });
});
