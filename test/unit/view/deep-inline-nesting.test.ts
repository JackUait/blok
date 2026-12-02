// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { blocksToHtml } from '../../../src/view/blocks-to-html';
import { blocksToMarkdown } from '../../../src/view/blocks-to-markdown';
import { htmlTextContent, proseTextContent } from '../../../src/view/html-text';
import { htmlToBlocks } from '../../../src/view/html-to-blocks';
import { pageIndex } from '../../../src/view/page-index';
import { remapPageDocument } from '../../../src/view/page-document-remap';
import { restoreHeadingAnchors } from '../../../src/view/restore-heading-anchors';
import { sanitizeHtmlFragment } from '../../../src/view/sanitize';
import { blocksToViewNodes, type ViewNode } from '../../../src/view/view-nodes';
import { htmlToSegmentsNode } from '../../../src/view/rich-text-node';
import { PAGE_REFERENCE_ATTR } from '../../../src/shared/page-reference';

/*
 * Servers read stored fields with these functions, and a field can hold any
 * markup. A walker that recursed once per level overflowed the stack well
 * below this depth.
 */
const DEPTH = 50_000;

// Each level differs, so inline normalization cannot merge the chain away.
const spans = (inner: string): string =>
  `${Array.from({ length: DEPTH }, (_, i) => `<span data-blok-annotation="a${i}">`).join('')}${inner}`;
const marks = (inner: string): string =>
  `${Array.from({ length: DEPTH }, (_, i) => `<mark style="color: #${i.toString(16).padStart(6, '0')}">`).join('')}${inner}`;
const bolds = (inner: string): string => `${'<b>'.repeat(DEPTH)}${inner}`;

const CHAINS = [
  { name: 'distinct spans', build: spans },
  { name: 'distinct marks', build: marks },
  { name: 'bold', build: bolds },
];

const paragraph = (text: string): { blocks: Array<{ id: string; type: string; data: { text: string } }> } => ({
  blocks: [ { id: 'p1', type: 'paragraph', data: { text } } ],
});

/** The text and the deepest path of a view tree, walked without recursion. */
const readView = (nodes: ViewNode[]): { text: string; depth: number } => {
  const stack = nodes.map((node) => ({ node, depth: 1 })).reverse();
  let text = '';
  let depth = 0;

  for (let entry = stack.pop(); entry !== undefined; entry = stack.pop()) {
    depth = Math.max(depth, entry.depth);
    if ('text' in entry.node) {
      text += entry.node.text;
    } else {
      for (let i = entry.node.children.length - 1; i >= 0; i--) {
        stack.push({ node: entry.node.children[i], depth: entry.depth + 1 });
      }
    }
  }

  return { text, depth };
};

describe('view readers on deeply nested inline markup', { timeout: 120_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe.each(CHAINS)('$name', ({ build }) => {
    it('htmlTextContent reads the text', () => {
      expect(htmlTextContent(build('x'))).toBe('x');
      expect(proseTextContent(build('x'))).toBe('x');
    });

    it('sanitizeHtmlFragment keeps the text', () => {
      expect(sanitizeHtmlFragment(build('x'), { b: true, span: true, mark: true })).toContain('x');
    });

    it('htmlToBlocks reads one paragraph', () => {
      const blocks = htmlToBlocks(`<p>${build('x')}</p>`);

      expect(blocks.map((block) => block.type)).toEqual([ 'paragraph' ]);
    });

    it('htmlToSegmentsNode reads the text', () => {
      expect(JSON.stringify(htmlToSegmentsNode(build('x')))).toContain('"x"');
    });

    it('blocksToHtml writes the text', () => {
      expect(blocksToHtml(paragraph(build('<a href="https://example.com/">x</a>')))).toContain('>x</a>');
    });

    it('blocksToMarkdown writes the text', () => {
      expect(blocksToMarkdown(paragraph(build('x')))).toContain('x');
    });

    it('blocksToViewNodes keeps the text', () => {
      const { text, depth } = readView(blocksToViewNodes(paragraph(build('x'))));

      expect(text).toBe('x');
      expect(depth).toBeGreaterThan(1);
    });

    it('pageIndex finds a page reference under the chain', () => {
      const index = pageIndex(paragraph(build(`<a ${PAGE_REFERENCE_ATTR}="target">t</a>`)));

      expect(index.references.map((reference) => reference.pageId)).toContain('target');
    });

    it('restoreHeadingAnchors reads links under the chain', () => {
      expect(() => restoreHeadingAnchors(paragraph(build('<a href="#h">x</a>')))).not.toThrow();
    });

    it('remapPageDocument rewrites a page reference under the chain', () => {
      const data = paragraph(build(`<a ${PAGE_REFERENCE_ATTR}="old">t</a>`));
      const remapped = remapPageDocument(data, { blockIds: new Map([ [ 'p1', 'p2' ] ]), pageIds: new Map([ [ 'old', 'new' ] ]) });

      expect(JSON.stringify(remapped)).toContain(`${PAGE_REFERENCE_ATTR}=\\"new\\"`);
    });
  });
});
