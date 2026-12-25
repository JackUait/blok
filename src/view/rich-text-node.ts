import { parseFragment, serializeOuter } from '../html';
import type { ChildNode } from '../html';
import type { InlineNode } from '../shared/rich-text/inline-tree';
import { inlineTreeToSegments } from '../shared/rich-text/html-to-segments';
import type { RichText } from '../../types/rich-text';

/**
 * The parsed nodes as an inline tree. An explicit stack, not recursion: stored
 * markup can nest deeper than the call stack.
 */
const toNodes = (nodes: ChildNode[]): InlineNode[] => {
  const root: InlineNode[] = [];
  const stack: Array<{ nodes: ChildNode[]; out: InlineNode[] }> = [ { nodes, out: root } ];

  /** The node's inline node, with its children's list left for the stack to fill. */
  const toNode = (node: ChildNode): InlineNode | null => {
    if (node.nodeName === '#text' && 'value' in node) {
      return { kind: 'text', value: node.value };
    }
    if (!('tagName' in node)) {
      return null;
    }

    const children: InlineNode[] = [];

    stack.push({ nodes: node.childNodes, out: children });

    return {
      kind: 'element',
      tag: node.tagName,
      attrs: Object.fromEntries(node.attrs.map(attr => [attr.name, attr.value])),
      children,
      // Read only for opaque tags; writing it for every element of a deep chain is quadratic.
      get outerHtml(): string {
        return serializeOuter(node);
      },
    };
  };

  while (stack.length > 0) {
    const level = stack.pop() as { nodes: ChildNode[]; out: InlineNode[] };

    level.nodes.forEach((node) => {
      const inline = toNode(node);

      if (inline !== null) {
        level.out.push(inline);
      }
    });
  }

  return root;
};

/** Inline HTML → parser-neutral tree, without a DOM (Node, server runtime). */
export const parseInlineHtmlNode = (html: string): InlineNode[] => toNodes(parseFragment(html).childNodes);

/** HTML that opens no tag and no reference, and holds nothing the parser rewrites. LOCKSTEP with the servers: plain-html.json. */
const OWN_TEXT = /^[^<&\n\r\0]+$/;

/** Inline HTML → canonical segments, without a DOM. */
export const htmlToSegmentsNode = (html: string): RichText =>
  (OWN_TEXT.test(html) ? [{ text: html }] : inlineTreeToSegments(parseInlineHtmlNode(html)));
