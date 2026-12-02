/**
 * Per-tag inline renderers for the view path.
 *
 * `renderers` is keyed by BLOCK tool, so it cannot reach a mark inside a
 * block's text. Some marks need to: an equation persists a LaTeX source and
 * nothing else (its KaTeX markup is derived and deliberately not saved), so a
 * DOM-free renderer can only print the source unless the consumer is given a
 * place to turn it into markup — `katex.renderToString(latex)` in a server
 * render, a mention chip, an internal-link card.
 *
 * Runs AFTER sanitization, over the surviving tree: a renderer never sees an
 * element the allowlist removed, and its output is inserted as-is (trusted, the
 * same contract as a block `renderers` entry).
 *
 * PURITY CONTRACT: src/html usage stays confined to `src/view/`.
 */
import { parseFragment, serialize } from '../html';
import type { ChildNode as HtmlChildNode, Element as HtmlElement, ParentNode as HtmlParentNode } from '../html';

import { eachNode } from './html-text';

/**
 * One sanitized inline element, as handed to a {@link ViewInlineRenderer}.
 */
export interface ViewInlineElement {
  /** Lowercase tag name. */
  tag: string;
  /** Attributes that survived sanitization. */
  attrs: Record<string, string>;
  /** The element's sanitized inner HTML. */
  html: string;
  /** The element's plain text (entity-decoded). */
  text: string;
}

/**
 * A custom renderer for one inline tag: `(element) => html`. Return `undefined`
 * to leave the element as sanitized, a string to REPLACE it (an empty string
 * drops it). The returned markup is inserted as-is — it is not re-sanitized, so
 * treat it the way you treat a block renderer's output.
 */
export type ViewInlineRenderer = (element: ViewInlineElement) => string | undefined | null;

/**
 * Whether the node is an element.
 * @param node - child node
 */
const isElementNode = (node: HtmlChildNode): node is HtmlElement => {
  return 'tagName' in node;
};

/**
 * Concatenated text of a subtree (entity-decoded by the parser).
 * @param node - element
 */
const textOf = (node: HtmlElement): string => {
  const parts: string[] = [];

  eachNode(node.childNodes, (child) => {
    if (child.nodeName === '#text' && 'value' in child) {
      parts.push(child.value);
    }

    return isElementNode(child);
  });

  return parts.join('');
};

/** The parser only reads the context element, so one is built once and shared. */
const DIV_CONTEXT = parseFragment('<div></div>').childNodes[0] as HtmlElement;

/**
 * Parse a fragment in a `<div>` context — the context the sanitizer uses, so
 * the same markup produces the same tree.
 * @param html - fragment markup
 */
const parseInDivContext = (html: string): HtmlParentNode => parseFragment(DIV_CONTEXT, html);

/**
 * Apply per-tag inline renderers to a SANITIZED fragment.
 * @param html - sanitized inline HTML
 * @param renderers - tag → renderer map (lowercase tag names)
 * @returns the fragment with matched elements replaced by their renderer output
 */
export const applyInlineRenderers = (
  html: string,
  renderers: Record<string, ViewInlineRenderer>
): string => {
  if (html === '') {
    return html;
  }

  const fragment = parseInDivContext(html);

  /*
   * Visits every element in document order, replacing matched ones. Iterates by
   * index because a replacement can change the child count, and keeps an
   * explicit stack: stored markup can nest deeper than the call stack.
   */
  const stack: Array<{ parent: HtmlParentNode; index: number }> = [ { parent: fragment, index: 0 } ];

  while (stack.length > 0) {
    const level = stack[stack.length - 1];
    const { parent, index } = level;

    if (index >= parent.childNodes.length) {
      stack.pop();
      continue;
    }

    const node = parent.childNodes[index];

    if (!isElementNode(node)) {
      level.index = index + 1;
      continue;
    }

    const renderer = renderers[node.tagName.toLowerCase()];
    // html and text are read on demand: building them for every element of a deep chain is quadratic.
    const rendered = renderer === undefined
      ? undefined
      : renderer({
        tag: node.tagName.toLowerCase(),
        attrs: Object.fromEntries(node.attrs.map((attr) => [attr.name, attr.value])),
        get html(): string {
          return serialize(node);
        },
        get text(): string {
          return textOf(node);
        },
      });

    if (typeof rendered !== 'string') {
      // Untouched: descend, then continue past this element.
      level.index = index + 1;
      stack.push({ parent: node, index: 0 });
      continue;
    }

    // Replaced: splice the rendered markup in as nodes and skip past it —
    // a renderer's output is final and is never fed back through the hooks.
    const replacement = parseInDivContext(rendered).childNodes;

    for (const child of replacement) {
      child.parentNode = parent;
    }
    parent.childNodes.splice(index, 1, ...replacement);
    level.index = index + replacement.length;
  }

  return serialize(fragment);
};
