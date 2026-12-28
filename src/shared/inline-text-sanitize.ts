/**
 * Shared sanitizer rules for inline content that must survive across block
 * tools (paragraph, header, …) and, crucially, across "Turn into" conversion.
 *
 * Conversion re-sanitizes the source HTML with the TARGET tool's `text` field
 * config (see block-mutation.ts). If a tool's `text` config omits inline tags,
 * bold/italic/links/code/color are silently stripped on conversion. To match
 * Notion (formatting is preserved when you change a block's type), every text
 * tool spreads {@link INLINE_TEXT_SANITIZE} into its `text` sanitize config.
 */
import type { SanitizerConfig } from '../../types';
import type { TagConfig } from '../../types/configs/sanitizer-config';
import { ANNOTATION_ATTR, ANNOTATION_SUBTITLE_ATTR } from './annotation-mark';
import { EQUATION_SOURCE_ATTR } from './equation-mark';
import { preserveDateMention } from './date-mention';
import { isPersonMention, preservePersonMention } from './person-mention';
import { preservePageReferenceAnchor } from './page-reference';
import { pureRule } from './pure-sanitize-rules';

/**
 * CSS properties that may remain on color-bearing inline elements (<mark>).
 * Everything else is stripped to prevent style-based injection via pasted HTML.
 */
const ALLOWED_COLOR_STYLE_PROPS = new Set(['color', 'background-color']);

/**
 * Function rule preserving an inline element's color/background-color styles
 * while removing every other CSS property. Mirrors the Marker inline tool so
 * colored text survives save, paste, and conversion identically.
 * @param node - the cleaner's copy of the node, in its sandbox document
 * @returns attribute config keeping `style` only when a color remains
 */
export const preserveColorStyles = (node: Element): { [attr: string]: boolean | string } => {
  // A MathML or SVG copy has no CSSStyleDeclaration; drop its style.
  const style = (node as Partial<HTMLElement>).style;

  if (style === undefined) {
    return {};
  }

  const props = Array.from({ length: style.length }, (_, i) => style.item(i));

  for (const prop of props) {
    if (!ALLOWED_COLOR_STYLE_PROPS.has(prop)) {
      style.removeProperty(prop);
    }
  }

  return style.length > 0 ? { style: true } : {};
};

/**
 * Function rule preserving inline equation spans: `data-latex` is kept, and the
 * span's children are REPLACED with that source.
 *
 * Rewriting the children is the load-bearing half. Stripping the KaTeX tags is
 * not enough — the cleaner unwraps a rejected tag and keeps its text, so the
 * MathML layer, the `<annotation>` and the hidden HTML layer all collapse into
 * one run of text (`E=mc^2` persists as `E=mc2E=mc^2E=mc2`). See the law in
 * `src/shared/equation-mark.ts`. The node handed to a rule belongs to
 * the cleaner's detached sandbox document, never to the live editor, so this
 * mutates a copy — the same way {@link preserveColorStyles} prunes styles.
 *
 * Decorative / unknown spans return `false` rather than `{}`: the cleaner only
 * unwraps a node when its rule is `false`/`undefined`. Returning `{}` keeps the
 * tag (just stripping its attributes), which would leak every `<span>` through
 * as a bare `<span>` — `text` tools allow `span` ONLY to round-trip equations,
 * so a span without `data-latex` must be unwrapped, not emptied.
 * @param node - the cleaner's copy of the node, in its sandbox document
 * @returns attribute config keeping `data-latex` when present, else `false` to drop the tag
 */
export const preserveEquationSpan = (node: Element): { [attr: string]: boolean | string } | false => {
  const latex = node.getAttribute(EQUATION_SOURCE_ATTR);

  if (latex === null) {
    return false;
  }

  if (node.textContent !== latex) {
    // eslint-disable-next-line no-param-reassign -- intentional: rewrites the cleaner's detached sandbox node, never the live editor
    node.textContent = latex;
  }

  return { [EQUATION_SOURCE_ATTR]: true };
};

/**
 * The one `span` rule for text fields: an annotation span keeps its two
 * attributes, an equation span follows {@link preserveEquationSpan}, and any
 * other span is unwrapped.
 * @param node - the cleaner's copy of the node, in its sandbox document
 * @returns attribute config for a kept span, else `false` to drop the tag
 */
export const preserveInlineSpan = (node: Element): { [attr: string]: boolean | string } | false => {
  if (isPersonMention(node)) {
    return preservePersonMention(node);
  }

  const text = node.getAttribute(ANNOTATION_ATTR);

  // Empty, not blank: the servers apply the same test and have no JS trim().
  if (text === null || text === '') {
    return preserveEquationSpan(node);
  }

  const subtitle = node.getAttribute(ANNOTATION_SUBTITLE_ATTR);

  return subtitle !== null && subtitle !== ''
    ? { [ANNOTATION_ATTR]: true, [ANNOTATION_SUBTITLE_ATTR]: true }
    : { [ANNOTATION_ATTR]: true };
};

/**
 * A `span` rule for a pipeline that does not use {@link INLINE_TEXT_SANITIZE}
 * (the paste passes): an annotation span and a person mention are kept
 * whatever the tools say, and any other span follows the rule the tools gave.
 * @param ordinaryRule - the span rule the pipeline would otherwise apply
 */
export const protectAnnotationSpan = (
  ordinaryRule: SanitizerConfig[string] | undefined
): ((node: Element) => TagConfig) => (node) => {
  const text = node.getAttribute(ANNOTATION_ATTR);

  if ((text !== null && text !== '') || isPersonMention(node)) {
    return preserveInlineSpan(node);
  }

  if (typeof ordinaryRule === 'function') {
    return ordinaryRule(node);
  }

  // 'plaintext' marks a data field, not a tag; as a tag rule it unwraps the span.
  return ordinaryRule === 'plaintext' ? false : ordinaryRule ?? false;
};

/**
 * Tag → rule map for inline formatting that text-bearing block tools allow in
 * their `text` field. Spread this into a tool's `text` sanitize config so the
 * marks produced by the inline tools (bold, italic, underline, strikethrough,
 * link, inline code, superscript/subscript, marker color, equation) round-trip through save and
 * "Turn into" conversion the way they do in Notion.
 */
export const INLINE_TEXT_SANITIZE = {
  br: true,
  strong: {},
  b: {},
  em: {},
  i: {},
  u: {},
  s: {},
  del: {},
  a: pureRule(preservePageReferenceAnchor),
  code: {},
  sup: {},
  sub: {},
  mark: pureRule(preserveColorStyles),
  span: pureRule(preserveInlineSpan),
  time: pureRule(preserveDateMention),
} as unknown as SanitizerConfig;
