/**
 * `htmlToBlocks` — DOM-free HTML → Blok document conversion, the inverse of
 * `blocksToHtml` and the twin of `markdownToBlocks`.
 *
 * Reads HTML with src/html rather than a DOM, so it runs in bare Node, workers,
 * RSC and — the reason it exists — the Jint engine the `Blok.Server` NuGet
 * package embeds, which has no `document`, `window` or `DOMParser`.
 *
 * It deliberately covers the STRUCTURAL subset a document body is made of:
 * headings, paragraphs, lists, tables, images, links, code, blockquotes,
 * toggles, dividers, and the tabs `blocksToHtml` writes. Anything outside that
 * subset is reported through
 * {@link HtmlImportResult.warnings} rather than dropped in silence — a caller
 * storing the result has to be able to tell what did not survive.
 *
 * PURITY CONTRACT: only pure imports (src/shared/*, src/view/*, src/html, and the
 * DOM-free leaves of src/markdown + src/components/utils/sanitize-url and
 * default-page-colors).
 */
import { NS, parse, serialize } from '../html';
import type { ChildNode as HtmlChildNode, Element as HtmlElement, ParentNode as HtmlParentNode, TextNode as HtmlTextNode } from '../html';

import type { OutputBlockData } from '../../types';
import type { ImageAlignment } from '../../types/tools/image';
import type { PageIcon } from '../../types/tools/page';
import { INLINE_TEXT_SANITIZE } from '../shared/inline-text-sanitize';
import { safeImageSrc } from '../components/utils/sanitize-url';
import { isInvisibleBackground, isNearBlackText } from '../components/utils/default-page-colors';
import { isSafeCssColor } from '../shared/css-color';
import { normalizeFenceLang } from '../markdown/fence-language';
import type { MarkdownDegradation } from '../markdown/blocks-to-markdown-core';
import { sanitizeHtmlFragment } from './sanitize';
import { outputBlocksToSegments } from '../shared/rich-text/block-data';
import { CURRENT_RICH_TEXT_FIELDS } from '../shared/rich-text/fields';
import { htmlToSegmentsNode } from './rich-text-node';
import { splitPageTitle } from '../shared/page-title-icon';
import { PAGE_REFERENCE_ATTR } from '../shared/page-reference';

export type { MarkdownDegradation } from '../markdown/blocks-to-markdown-core';

/** Blocks parsed out of HTML, plus everything the HTML could not carry into them. */
export interface HtmlImportResult {
  /** Blocks ready for `blok.blocks.render()`, `insertMany()`, or storage. */
  blocks: OutputBlockData[];
  /** Constructs that arrived degraded or not at all, in document order. */
  warnings: MarkdownDegradation[];
  /** The lifted page title. Only with `title: true` and a leading `<h1>`. */
  title?: string;
  /** The lifted page icon: a leading emoji and a space, or a leading `<img>`. */
  icon?: PageIcon;
}

/** Options for {@link htmlToBlocks} and {@link htmlToBlocksWithReport}. */
export interface HtmlImportOptions {
  /** Lift a leading `<h1>` out of the blocks as the page title. Default `false`. */
  title?: boolean;
}

/**
 * Tags whose content is machinery, not prose. Removed without a warning: a
 * caller told that a stylesheet did not become a block learns nothing.
 */
const SILENTLY_REMOVED = new Set(['script', 'style', 'template', 'link', 'meta', 'base', 'param', 'source', 'track', 'col', 'colgroup']);

/**
 * Tags that carry content Blok has no block for. Removed WITH a warning naming
 * the tag — this is the class of loss the whole report exists for.
 */
const DROPPED_WITH_WARNING = new Set([
  'iframe', 'video', 'audio', 'object', 'embed', 'canvas', 'svg', 'math',
  'form', 'input', 'button', 'select', 'textarea', 'output', 'progress',
  'meter', 'dialog', 'map', 'area', 'frame', 'frameset', 'applet', 'noscript',
]);

/** Containers with no meaning of their own: unwrapped, children converted in place. */
const TRANSPARENT = new Set([
  'div', 'section', 'article', 'main', 'header', 'footer', 'nav', 'center',
  'hgroup', 'picture', 'address', 'fieldset', 'body', 'html',
]);

/**
 * Inline tags that survive into a block's stored `text`. Mirrors
 * {@link INLINE_TEXT_SANITIZE}, which is what actually enforces it.
 */
const KEPT_INLINE = new Set(['br', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'a', 'code', 'sup', 'sub', 'mark', 'span']);

/**
 * Inline tags the sanitizer unwraps whose MEANING goes with them — `<kbd>K</kbd>`
 * and `K` do not say the same thing. Reported once per occurrence. Purely
 * presentational inline markup (`span`, `font`, `label`) is unwrapped without a
 * warning: its text survives intact, so nothing a reader can point at is lost.
 */
const LOSSY_INLINE = new Set(['ins', 'abbr', 'q', 'cite', 'kbd', 'samp', 'var', 'small', 'big', 'ruby', 'rt']);

/** Tags read as inline content when they appear beside text. */
const INLINE_TAGS = new Set([
  ...KEPT_INLINE, ...LOSSY_INLINE,
  'font', 'label', 'strike', 'tt', 'nobr', 'wbr', 'bdi', 'bdo', 'data', 'time', 'dfn',
]);

const HEADING = /^h([1-6])$/;

/** One step of a conversion; it may queue more steps with {@link later}. */
type Step = () => void;

/**
 * The steps still to run, last first. Converting a child is queued rather than
 * called, so deep nesting cannot overflow the call stack.
 */
type Steps = Step[];

/** Everything one conversion shares. */
interface Ctx {
  nextId: () => string;
  warnings: MarkdownDegradation[];
  blocks: OutputBlockData[];
  /** Set while a table cell converts: a table met there is flattened. */
  inCell: boolean;
  steps: Steps;
  /** Whether each element already searched holds an `img`; kept so a deep chain is searched once. */
  holdsImage: WeakMap<HtmlChildNode, boolean>;
  /** Whether each node already searched holds only text and inline HTML elements. */
  onlyInline: WeakMap<HtmlChildNode, boolean>;
  /**
   * Positions in `blocks` of the blocks that may still lack a parent, in order.
   * Containers adopt innermost first, so each adoption takes a tail of it.
   */
  unparented: number[];
}

/**
 * Queue steps to run, in order, once the current step returns. A converter
 * does all its direct work before it queues anything, so a caller can tell
 * from `ctx.steps.length` whether what follows has to wait too.
 * @param ctx - conversion state
 * @param steps - steps to queue
 */
const later = (ctx: Ctx, ...steps: Step[]): void => {
  ctx.steps.push(...steps);
};

/**
 * Run a step and everything it queues, depth first: what a step queues runs
 * before the steps queued before it, so blocks come out in document order.
 * @param ctx - conversion state
 * @param first - the first step
 */
const runSteps = (ctx: Ctx, first: Step): void => {
  const { steps } = ctx;

  steps.push(first);

  while (steps.length > 0) {
    const step = steps.pop() as Step;
    const queuedFrom = steps.length;

    step();

    // A step queues in document order; flip what it queued so the first runs next.
    const span = { low: queuedFrom, high: steps.length - 1 };

    while (span.low < span.high) {
      const swap = steps[span.low];

      steps[span.low] = steps[span.high];
      steps[span.high] = swap;
      span.low += 1;
      span.high -= 1;
    }
  }
};

/**
 * Record one degradation.
 * @param ctx - conversion state
 * @param construct - the tag or construct that degraded
 * @param action - `dropped` when nothing was emitted, `degraded` when something lossy was
 * @param detail - plain-language explanation
 */
const warn = (ctx: Ctx, construct: string, action: 'dropped' | 'degraded', detail: string): void => {
  ctx.warnings.push({ construct, action, detail });
};

/**
 * Ids are scoped to one conversion, so two documents converted in the same
 * millisecond cannot collide through a shared counter.
 */
const createIdGenerator = (): () => string => {
  const prefix = `html-${Date.now().toString(36)}`;
  const state = { counter: 0 };

  return () => `${prefix}-${(state.counter++).toString(36)}`;
};

/**
 * @param node - node to test
 */
const isElement = (node: HtmlChildNode): node is HtmlElement => 'tagName' in node;

/**
 * @param node - node to test
 */
const isText = (node: HtmlChildNode): node is HtmlTextNode => node.nodeName === '#text';

/**
 * @param node - element to read
 * @param name - attribute name
 */
const attr = (node: HtmlElement, name: string): string | undefined =>
  node.attrs.find((candidate) => candidate.name === name)?.value;

/**
 * @param node - node whose children are wanted
 */
const childrenOf = (node: HtmlChildNode): HtmlChildNode[] =>
  'childNodes' in node ? node.childNodes : [];

/**
 * Visit every node under `nodes` in document order. A stack, not recursion:
 * deep nesting would overflow the call stack.
 * @param nodes - nodes to walk
 * @param visit - called on each node; return false to skip its children
 */
const walkTree = (nodes: HtmlChildNode[], visit: (node: HtmlChildNode) => boolean): void => {
  const levels: Array<{ nodes: HtmlChildNode[]; next: number }> = [ { nodes, next: 0 } ];

  while (levels.length > 0) {
    const level = levels[levels.length - 1];

    if (level.next === level.nodes.length) {
      levels.pop();
      continue;
    }

    const node = level.nodes[level.next];

    level.next += 1;

    if (visit(node) && 'childNodes' in node && node.childNodes.length > 0) {
      levels.push({ nodes: node.childNodes, next: 0 });
    }
  }
};

/**
 * Raw text of a subtree, entities already decoded by the tokenizer.
 * @param nodes - nodes to read
 */
const rawText = (nodes: HtmlChildNode[]): string => {
  const parts: string[] = [];

  walkTree(nodes, (node) => {
    if (isText(node)) {
      parts.push(node.value);
    }

    return true;
  });

  return parts.join('');
};

/**
 * Serialize loose nodes by lending them a fragment to hang off. The serializer
 * only ever reads `childNodes`, so the borrowed parent costs one
 * object rather than a re-parse.
 * @param nodes - nodes to serialize
 */
const serializeNodes = (nodes: HtmlChildNode[]): string =>
  serialize({ nodeName: '#document-fragment', childNodes: nodes });

/**
 * Report the inline tags a sanitize pass is about to unwrap along with their
 * meaning. Walks before sanitizing, because afterwards there is nothing left to
 * see.
 * @param ctx - conversion state
 * @param nodes - the inline nodes about to be serialized
 */
const reportLossyInline = (ctx: Ctx, nodes: HtmlChildNode[]): void => {
  walkTree(nodes, (node) => {
    if (isElement(node) && LOSSY_INLINE.has(node.tagName)) {
      warn(ctx, node.tagName, 'degraded', `<${node.tagName}> is unwrapped; its text is kept but Blok has no inline mark for it`);
    }

    return true;
  });
};

/**
 * Inline nodes as the HTML string Blok stores in a block's `text`.
 * @param ctx - conversion state
 * @param nodes - inline nodes
 */
const inlineHtml = (ctx: Ctx, nodes: HtmlChildNode[]): string => {
  reportLossyInline(ctx, nodes);

  return sanitizeHtmlFragment(serializeNodes(nodes), INLINE_TEXT_SANITIZE).trim();
};

/**
 * @param ctx - conversion state
 * @param type - block type
 * @param data - block data
 */
const push = (ctx: Ctx, type: string, data: Record<string, unknown>): OutputBlockData => {
  const block: OutputBlockData = { id: ctx.nextId(), type, data };

  ctx.unparented.push(ctx.blocks.length);
  ctx.blocks.push(block);

  return block;
};

/**
 * Whether a node is inline content rather than a block of its own. An unknown
 * tag counts as a block, so a wrapper nobody has heard of still gets reported
 * instead of being silently folded into a paragraph.
 * @param node - node to classify
 */
const isInline = (node: HtmlChildNode): boolean => {
  if (isText(node)) {
    return true;
  }

  return isElement(node) && INLINE_TAGS.has(node.tagName);
};

/**
 * An element's inline style, keyed by property. Both halves are lower-cased,
 * so a declaration only has to be compared one way.
 * @param element - element to read
 */
const styleOf = (element: HtmlElement): Map<string, string> => {
  const declarations = (attr(element, 'style') ?? '').toLowerCase().split(';');

  return new Map(declarations.flatMap((declaration): Array<[string, string]> => {
    const colon = declaration.indexOf(':');

    return colon === -1 ? [] : [[declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim()]];
  }));
};

const PERCENT = /^(\d+(?:\.\d+)?)%$/;

/**
 * A CSS width as `ImageData.width` stores it — a percent of the container,
 * 10–100. Anything else reads as no width at all, a px length included: the
 * container is not knowable from the HTML, and dividing by a guessed one puts
 * the result outside the range the field allows.
 * @param raw - a declaration value or an attribute value
 */
const percentWidth = (raw: string | undefined): number | null => {
  const match = PERCENT.exec((raw ?? '').trim());

  if (match === null) {
    return null;
  }

  const percent = Math.round(Number(match[1]));

  return percent >= 10 && percent <= 100 ? percent : null;
};

/**
 * The left and right margins in force, the shorthand resolved the way CSS
 * reads it and the longhands laid over it.
 * @param style - the element's inline style
 */
const marginSides = (style: Map<string, string>): { left: string; right: string } => {
  const parts = (style.get('margin') ?? '').split(/\s+/).filter((part) => part !== '');
  const sides = parts[1] ?? parts[0] ?? '';

  return {
    left: style.get('margin-left') ?? parts[3] ?? sides,
    right: style.get('margin-right') ?? sides,
  };
};

/**
 * Alignment the margins imply: two `auto` sides centre the box, one `auto`
 * side pushes it to the other one.
 * @param style - the element's inline style
 */
const marginAlignment = (style: Map<string, string>): ImageAlignment | null => {
  const { left, right } = marginSides(style);

  if (left === 'auto') {
    return right === 'auto' ? 'center' : 'right';
  }

  return right === 'auto' ? 'left' : null;
};

/** The `align` values that map onto an {@link ImageAlignment}; `justify` and `middle` do not. */
const LEGACY_ALIGN = new Map<string, ImageAlignment>([['left', 'left'], ['center', 'center'], ['right', 'right']]);

/**
 * Horizontal alignment of an image, read from the CSS that carries it and only
 * then from the presentational attribute that CSS would have overridden.
 * @param element - the `img` element
 * @param style - the element's inline style
 */
const imageAlignment = (element: HtmlElement, style: Map<string, string>): ImageAlignment | null => {
  const float = style.get('float');

  if (float === 'left' || float === 'right') {
    return float;
  }

  const legacy = (attr(element, 'align') ?? '').trim().toLowerCase();

  return marginAlignment(style) ?? LEGACY_ALIGN.get(legacy) ?? null;
};

/**
 * An image's block data, or null when the source is missing or unsafe.
 * @param element - the `img` element
 * @param caption - caption text overriding the element's own alt
 */
const imageData = (element: HtmlElement, caption?: string): Record<string, unknown> | null => {
  const src = (attr(element, 'src') ?? '').trim();
  const url = src === '' ? null : safeImageSrc(src);

  if (url === null) {
    return null;
  }

  const text = caption ?? attr(element, 'alt') ?? '';
  const style = styleOf(element);
  const data: Record<string, unknown> = text === '' ? { url } : { url, caption: text, alt: text };
  const width = percentWidth(style.get('width')) ?? percentWidth(attr(element, 'width'));
  const alignment = imageAlignment(element, style);

  if (width !== null) {
    data.width = width;
  }

  if (alignment !== null) {
    data.alignment = alignment;
  }

  return data;
};

/**
 * Emit an image block, reporting an image whose source cannot be used.
 * @param ctx - conversion state
 * @param element - the `img` element
 * @param caption - caption text overriding the element's own alt
 */
const emitImage = (ctx: Ctx, element: HtmlElement, caption?: string): void => {
  const data = imageData(element, caption);

  if (data === null) {
    warn(ctx, 'img', 'dropped', 'The image has no usable src; Blok cannot store an image without one');

    return;
  }

  push(ctx, 'image', data);
};

/**
 * Emit every image a subtree holds, for a caller whose own field is built from
 * text nodes alone and would otherwise drop them without a trace.
 * @param ctx - conversion state
 * @param nodes - nodes to search
 */
const emitNestedImages = (ctx: Ctx, nodes: HtmlChildNode[]): void => {
  walkTree(nodes, (node) => {
    if (isElement(node) && node.tagName === 'img') {
      emitImage(ctx, node);

      return false;
    }

    return true;
  });
};

/**
 * One fact about a node, from the same fact about its children, for the node
 * and every node below it. Every node answered is kept in `memo`, so the
 * wrappers of a deep chain cost one walk.
 * @param memo - answers so far
 * @param node - node to answer
 * @param summarize - a node's answer, once its children are answered
 */
const subtreeFact = (
  memo: WeakMap<HtmlChildNode, boolean>,
  node: HtmlChildNode,
  summarize: (node: HtmlChildNode, children: HtmlChildNode[]) => boolean
): boolean => {
  // Post-order: a node is answered once its children are.
  const pending: Array<{ node: HtmlChildNode; entered: boolean }> = [ { node, entered: false } ];

  while (pending.length > 0) {
    const top = pending[pending.length - 1];
    const children = childrenOf(top.node);

    if (memo.has(top.node)) {
      pending.pop();
    } else if (top.entered) {
      pending.pop();
      memo.set(top.node, summarize(top.node, children));
    } else {
      top.entered = true;
      children.forEach((child) => pending.push({ node: child, entered: false }));
    }
  }

  return memo.get(node) === true;
};

/**
 * Whether an `img` sits anywhere under a node. An inline wrapper holding one —
 * `<a>`, or the sized `<span>` a Docs export writes — has to be taken apart,
 * because the inline sanitizer keeps the wrapper and strips the image.
 * @param ctx - conversion state
 * @param node - node to search
 */
const hasImage = (ctx: Ctx, node: HtmlChildNode): boolean =>
  subtreeFact(ctx.holdsImage, node, (parent, children) =>
    children.some((child) => (isElement(child) && child.tagName === 'img') || ctx.holdsImage.get(child) === true));

/**
 * Whether a node is text, or an inline HTML element with only such nodes below.
 * The inline sanitizer takes apart an inline element holding a block, and
 * revisits around it, so only such a subtree merges the same way at any depth.
 * @param ctx - conversion state
 * @param node - node to search
 */
const isOnlyInline = (ctx: Ctx, node: HtmlChildNode): boolean =>
  subtreeFact(ctx.onlyInline, node, (parent, children) =>
    isText(parent)
    || (isElement(parent) && parent.namespaceURI === NS.HTML && INLINE_TAGS.has(parent.tagName)
      && children.every((child) => ctx.onlyInline.get(child) === true)));

/**
 * Report the link an image wrapper carries, which the image it wraps cannot
 * keep — Blok's image block has no link field.
 * @param ctx - conversion state
 * @param element - the inline element wrapping an image
 */
const reportImageLink = (ctx: Ctx, element: HtmlElement): void => {
  if (element.tagName === 'a' && (attr(element, 'href') ?? '').trim() !== '') {
    warn(ctx, 'a', 'degraded', 'A link around an image is dropped and the image kept; Blok\'s image block has no link field');
  }
};

/**
 * Wrappers the inline sanitizer always merges into an identical wrapper
 * around them: tags it treats as mergeable, minus the ones reported once
 * per occurrence, which a merge would report fewer times.
 */
const MERGED_WHEN_NESTED = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'del', 'a', 'code', 'sup', 'sub', 'mark', 'span']);

const sameAttributes = (left: HtmlElement, right: HtmlElement): boolean =>
  left.attrs.length === right.attrs.length && left.attrs.every((attribute, index) => {
    const other = right.attrs[index];

    return attribute.name === other.name && attribute.value === other.value
      && attribute.namespace === other.namespace && attribute.prefix === other.prefix;
  });

/**
 * Whether the sanitizer would unwrap `inner` sitting directly in `wrapper`:
 * same tag and attributes, and nothing that makes each occurrence count
 * (an id, or a page reference on a link).
 */
const mergesInto = (inner: HtmlChildNode, wrapper: HtmlElement): boolean =>
  isElement(inner)
  && inner.tagName === wrapper.tagName
  && inner.namespaceURI === wrapper.namespaceURI
  && MERGED_WHEN_NESTED.has(wrapper.tagName)
  && !wrapper.attrs.some((attribute) => attribute.name.toLowerCase() === 'id' || attribute.name === PAGE_REFERENCE_ATTR)
  && sameAttributes(inner, wrapper);

/**
 * The wrapper's clone around an inline part, so `<b>text <img></b>` keeps its
 * bold on the text. The clone borrows the wrapper's tag and attributes, which
 * is all the serializer reads. A part that already is one identical wrapper
 * with only inline content is kept as it is: the sanitizer would unwrap the
 * inner copy anyway, and wrapping again at every level of a deep chain is
 * quadratic.
 * @param ctx - conversion state
 * @param wrapper - the inline element being taken apart
 * @param inline - the part's nodes
 */
const rewrap = (ctx: Ctx, wrapper: HtmlElement, inline: HtmlChildNode[]): HtmlChildNode =>
  inline.length === 1 && mergesInto(inline[0], wrapper) && isOnlyInline(ctx, inline[0]) ? inline[0] : { ...wrapper, childNodes: inline };

/** One piece a run of inline nodes splits into, in document order. */
type InlineSegment = { image: HtmlElement } | { block: HtmlElement } | { inline: HtmlChildNode[] };

/** One link of a {@link SegmentList}. */
interface SegmentLink {
  segment: InlineSegment;
  prev: SegmentLink | null;
  next: SegmentLink | null;
}

/**
 * What every inline part of a list, past the first segment, is: one node an
 * identical wrapper merges away, and that node, or null when not all are.
 * Undefined while there is none.
 */
type PartLook = HtmlElement | null | undefined;


/** The node an inline part is, when an identical wrapper around it merges away. */
const partLook = (ctx: Ctx, inline: HtmlChildNode[]): HtmlElement | null => {
  const node = inline.length === 1 ? inline[0] : undefined;

  return node !== undefined && isElement(node) && mergesInto(node, node) && isOnlyInline(ctx, node) ? node : null;
};

const joinLooks = (look: PartLook, other: PartLook): PartLook => {
  if (look === undefined) {
    return other;
  }
  if (other === undefined) {
    return look;
  }

  return look !== null && other !== null && mergesInto(other, look) ? look : null;
};

/**
 * The parts a run splits into, linked, so a wrapper can take over the middle
 * of its children's parts without walking them when re-wrapping would leave
 * every one as it is.
 */
class SegmentList {
  public head: SegmentLink | null = null;
  public tail: SegmentLink | null = null;
  /** Inline parts past the first segment, and what they all are. */
  public later = 0;
  public look: PartLook = undefined;

  public append(ctx: Ctx, segment: InlineSegment): void {
    const link: SegmentLink = { segment, prev: this.tail, next: null };

    if ('inline' in segment && this.tail !== null) {
      this.later += 1;
      this.look = joinLooks(this.look, partLook(ctx, segment.inline));
    }
    this.link(link, link);
  }

  /**
   * Take over the links from `first` (a boundary) to `last` (a boundary) of
   * another list, with the inline parts between them and what they all are.
   */
  public adopt(first: SegmentLink, last: SegmentLink, inlineParts: number, look: PartLook): void {
    // The parts sit between boundaries, so here too none is the first segment.
    this.later += inlineParts;
    this.look = inlineParts > 0 ? joinLooks(this.look, look) : this.look;
    this.link(first, last);
  }

  public segments(): InlineSegment[] {
    const segments: InlineSegment[] = [];

    for (const cursor = { link: this.head }; cursor.link !== null; cursor.link = cursor.link.next) {
      segments.push(cursor.link.segment);
    }

    return segments;
  }

  private link(first: SegmentLink, last: SegmentLink): void {
    /* eslint-disable no-param-reassign -- relinking the chain being added */
    first.prev = this.tail;
    last.next = null;
    /* eslint-enable no-param-reassign */
    if (this.tail === null) {
      this.head = first;
    } else {
      this.tail.next = first;
    }
    this.tail = last;
  }
}

/**
 * Split a run of inline nodes on the images inside it, so a paragraph that
 * mixes prose and an image yields both rather than losing the image to the
 * inline sanitizer, which has no `img` rule.
 * @param ctx - conversion state
 * @param nodes - inline nodes
 */
const splitOnImages = (ctx: Ctx, nodes: HtmlChildNode[]): InlineSegment[] => {
  /** One run being split: the top level, or the children of a wrapper that holds an image. */
  interface SplitFrame {
    wrapper: HtmlElement | undefined;
    nodes: HtmlChildNode[];
    next: number;
    segments: SegmentList;
    run: HtmlChildNode[];
  }

  /**
   * Close the run of inline nodes collected so far.
   * @param frame - run being split
   */
  const flush = (frame: SplitFrame): void => {
    if (frame.run.length > 0) {
      frame.segments.append(ctx, { inline: frame.run.splice(0) });
    }
  };

  /**
   * Fold parts from `first` to `last` into the enclosing run one by one,
   * re-wrapping the inline ones so `<b>text <img></b>` keeps its bold on the text.
   */
  const absorbEach = (frame: SplitFrame, wrapper: HtmlElement, first: SegmentLink, last: SegmentLink): void => {
    for (const cursor = { link: first as SegmentLink | null }; cursor.link !== null; cursor.link = cursor.link === last ? null : cursor.link.next) {
      const part = cursor.link.segment;

      if ('inline' in part) {
        frame.run.push(rewrap(ctx, wrapper, part.inline));
      } else {
        flush(frame);
        frame.segments.append(ctx, part);
      }
    }
  };

  /**
   * Fold a wrapper's own parts into the enclosing run. The first and last
   * inline parts join the enclosing run; the ones between boundaries are
   * moved over whole when re-wrapping would keep each as it is, since doing
   * it part by part at every level of a deep chain is quadratic.
   * @param frame - the enclosing run
   * @param wrapper - the inline element being taken apart
   * @param parts - what its children split into
   */
  const absorb = (frame: SplitFrame, wrapper: HtmlElement, parts: SegmentList): void => {
    const { head, tail } = parts;

    if (head === null || tail === null) {
      return;
    }

    const leads = 'inline' in head.segment;
    const first = leads ? head.next : head;

    if (leads) {
      absorbEach(frame, wrapper, head, head);
    }
    if (first === null) {
      return;
    }

    const trails = 'inline' in tail.segment;
    const last = trails ? tail.prev as SegmentLink : tail;
    const fast = parts.look !== undefined && parts.look !== null && mergesInto(parts.look, wrapper);

    if (fast) {
      flush(frame);
      frame.segments.adopt(first, last, parts.later - (trails ? 1 : 0), parts.look);
    } else {
      absorbEach(frame, wrapper, first, last);
    }
    if (trails) {
      absorbEach(frame, wrapper, tail, tail);
    }
  };

  const top: SplitFrame = { wrapper: undefined, nodes, next: 0, segments: new SegmentList(), run: [] };
  // A stack, not recursion: deep nesting would overflow the call stack.
  const frames: SplitFrame[] = [ top ];

  /** Close the innermost run and hand its parts to the run around it. */
  const finish = (): void => {
    const frame = frames.pop() as SplitFrame;

    flush(frame);

    if (frame.wrapper !== undefined) {
      absorb(frames[frames.length - 1], frame.wrapper, frame.segments);
    }
  };

  while (frames.length > 0) {
    const frame = frames[frames.length - 1];
    const node = frame.next < frame.nodes.length ? frame.nodes[frame.next] : undefined;

    if (node === undefined) {
      finish();
      continue;
    }

    frame.next += 1;

    if (isElement(node) && node.tagName === 'img') {
      flush(frame);
      frame.segments.append(ctx, { image: node });
    } else if (isElement(node) && !INLINE_TAGS.has(node.tagName)) {
      // Hoisted whole rather than walked: `convertElement` is the only place
      // that knows an element is dropped, so walking past it drops it silently.
      flush(frame);
      frame.segments.append(ctx, { block: node });
    } else if (isElement(node) && hasImage(ctx, node)) {
      reportImageLink(ctx, node);
      frames.push({ wrapper: node, nodes: node.childNodes, next: 0, segments: new SegmentList(), run: [] });
    } else {
      frame.run.push(node);
    }
  }

  return top.segments.segments();
};

/**
 * Emit the non-text segments of an inline run, for a caller that has already
 * taken the text for a field of its own.
 * @param ctx - conversion state
 * @param segments - what the run split into
 */
const emitSegmentMedia = (ctx: Ctx, segments: InlineSegment[]): void => {
  const hoists = segments.some((segment) => 'block' in segment);

  for (const segment of segments) {
    if ('block' in segment) {
      convertNodes(ctx, [segment.block]);
    } else if ('image' in segment && hoists) {
      later(ctx, () => emitImage(ctx, segment.image));
    } else if ('image' in segment) {
      emitImage(ctx, segment.image);
    }
  }
};

/**
 * Emit the blocks a run of inline content amounts to: one paragraph, or a
 * paragraph/image sequence when images are mixed in.
 * @param ctx - conversion state
 * @param nodes - inline nodes
 * @param type - block type for the text segments
 * @param extra - extra data merged into each text block
 */
const emitInlineRun = (
  ctx: Ctx,
  nodes: HtmlChildNode[],
  type = 'paragraph',
  extra: Record<string, unknown> = {}
): void => {
  const segments = splitOnImages(ctx, nodes);
  // Once a hoisted block is queued, everything after it must wait too.
  const hoists = segments.some((segment) => 'block' in segment);

  for (const segment of segments) {
    if ('block' in segment) {
      convertNodes(ctx, [segment.block]);
      continue;
    }

    const emit = (): void => {
      if ('image' in segment) {
        emitImage(ctx, segment.image);

        return;
      }

      const text = inlineHtml(ctx, segment.inline);

      if (text !== '') {
        push(ctx, type, { text, ...extra });
      }
    };

    if (hoists) {
      later(ctx, emit);
    } else {
      emit();
    }
  }
};

/**
 * The language a `pre` declares, through its own class or its `code` child's.
 * @param element - the `pre` element
 */
const codeLanguage = (element: HtmlElement): string => {
  const code = element.childNodes.find((node): node is HtmlElement => isElement(node) && node.tagName === 'code');
  const classes = `${attr(element, 'class') ?? ''} ${code === undefined ? '' : attr(code, 'class') ?? ''}`;
  const match = /(?:^|\s)(?:language|lang|highlight)-([\w+#-]+)/.exec(classes);
  const raw = match?.[1] ?? '';

  return normalizeFenceLang(raw) ?? (raw === '' ? 'plain text' : raw);
};

/**
 * Convert a `pre` into a code block.
 * @param ctx - conversion state
 * @param element - the `pre` element
 * @param filename - the file name a wrapping figure gave it
 */
const emitCode = (ctx: Ctx, element: HtmlElement, filename?: string): void => {
  push(ctx, 'code', {
    code: rawText(element.childNodes).replace(/\n$/, ''),
    language: codeLanguage(element),
    ...(filename === undefined || filename === '' ? {} : { filename }),
  });
  // `rawText` reads text nodes only, so an image inside the block follows it
  // rather than disappearing.
  emitNestedImages(ctx, element.childNodes);
};

/** Elements a blockquote unwraps into its own text, the way a browser lays them out. */
const QUOTE_UNWRAPPED = new Set([...TRANSPARENT, 'p']);

/**
 * Group a blockquote's children into the runs its text is built from: adjacent
 * inline nodes read as one run, a paragraph or wrapper contributes its own
 * children, and anything else stays whole so `splitOnImages` hoists it out
 * rather than folding it into a field that cannot hold it.
 * @param nodes - the blockquote's children
 */
const quoteRuns = (nodes: HtmlChildNode[]): HtmlChildNode[][] => {
  const runs: HtmlChildNode[][] = [];
  const pending: { run: HtmlChildNode[] } = { run: [] };

  /** Close the run of inline nodes collected so far. */
  const flush = (): void => {
    if (pending.run.length > 0) {
      runs.push(pending.run);
      pending.run = [];
    }
  };

  for (const node of nodes) {
    if (isInline(node)) {
      pending.run.push(node);
      continue;
    }

    flush();
    runs.push(isElement(node) && (QUOTE_UNWRAPPED.has(node.tagName) || HEADING.test(node.tagName))
      ? node.childNodes
      : [node]);
  }

  flush();

  return runs;
};

/**
 * Convert a blockquote. Its paragraphs join with `<br>`, matching the Markdown
 * importer — Blok's quote holds one inline field, not a block list. What that
 * field cannot hold follows the quote as blocks of its own, and a quote left
 * with no text at all is not emitted.
 * @param ctx - conversion state
 * @param element - the `blockquote` element
 */
const emitQuote = (ctx: Ctx, element: HtmlElement): void => {
  const segments = quoteRuns(element.childNodes).flatMap((run) => splitOnImages(ctx, run));
  const text = segments
    .flatMap((segment) => 'inline' in segment ? [inlineHtml(ctx, segment.inline)] : [])
    .filter((part) => part !== '')
    .join('<br>');

  if (text !== '') {
    push(ctx, 'quote', { text, size: 'default' });
  }

  emitSegmentMedia(ctx, segments);
};

/**
 * Give every block emitted since `before` that has no parent yet the given one.
 * @param ctx - conversion state
 * @param before - block count when the children started
 * @param parent - the parent block
 */
const adoptSince = (ctx: Ctx, before: number, parent: OutputBlockData): void => {
  const { blocks, unparented } = ctx;

  // A block a container already adopted left this list then, so nesting costs each block once.
  while (unparented.length > 0 && unparented[unparented.length - 1] >= before) {
    const block = blocks[unparented.pop() as number];

    block.parent ??= parent.id;
  }
};

/**
 * Convert `details` into a toggle whose body blocks reference it as `parent`.
 * A toggle's title is one inline field, so an image the summary carries opens
 * the body instead, where it stays attached to the toggle.
 * @param ctx - conversion state
 * @param element - the `details` element
 */
const emitToggle = (ctx: Ctx, element: HtmlElement): void => {
  const summary = element.childNodes.find((node): node is HtmlElement => isElement(node) && node.tagName === 'summary');
  const segments = summary === undefined ? [] : splitOnImages(ctx, summary.childNodes);
  const toggle = push(ctx, 'toggle', {
    text: inlineHtml(ctx, segments.flatMap((segment) => 'inline' in segment ? segment.inline : [])),
  });

  const body = element.childNodes.filter((node) => node !== summary);
  const before = ctx.blocks.length;

  emitSegmentMedia(ctx, segments);
  convertNodes(ctx, body);
  later(ctx, () => adoptSince(ctx, before, toggle));
};

/**
 * @param node - node to test
 * @param name - the marker attribute
 */
const hasMarker = (node: HtmlChildNode, name: string): node is HtmlElement =>
  isElement(node) && attr(node, name) !== undefined;

/**
 * Convert one `section[data-blok-tab]` into a tab block and its content. The
 * title is the section's first element only when it carries the title marker,
 * so a real H4 opening an untitled tab stays a header.
 * @param ctx - conversion state
 * @param section - the tab's section
 * @param tabs - the tabs block
 */
const emitTab = (ctx: Ctx, section: HtmlElement, tabs: OutputBlockData): void => {
  const first = section.childNodes.find(isElement);
  const heading = first !== undefined && hasMarker(first, 'data-blok-tab-title') ? first : undefined;
  const iconNode = heading?.childNodes.find((node) => hasMarker(node, 'data-blok-tab-icon'));
  const icon = iconNode === undefined ? '' : rawText([iconNode]).trim();
  const title = heading === undefined ? '' : rawText(heading.childNodes.filter((node) => node !== iconNode)).trim();
  // Matches the tab tool, which never saves an empty icon.
  const tab = push(ctx, 'tab', icon === '' ? { title } : { title, icon });

  tab.parent = tabs.id;

  const before = ctx.blocks.length;

  convertNodes(ctx, section.childNodes.filter((node) => node !== heading));
  later(ctx, () => adoptSince(ctx, before, tab));
};

/**
 * Convert Blok's own `div[data-blok-tabs]`. Only its direct tab sections become
 * tabs: a tabs block may hold nothing else. Other content follows the tabs
 * block at its level. With no tab section at all the div is unwrapped, since
 * the tool never adds tabs to a loaded empty tabs block.
 * @param ctx - conversion state
 * @param element - the tabs element
 */
const emitTabs = (ctx: Ctx, element: HtmlElement): void => {
  const sections = element.childNodes.filter(
    (node): node is HtmlElement => hasMarker(node, 'data-blok-tab') && node.tagName === 'section'
  );

  if (sections.length === 0) {
    flatten(ctx, element);

    return;
  }

  const tabs = push(ctx, 'tabs', attr(element, 'data-blok-tabs-layout') === 'side' ? { layout: 'side' } : {});

  for (const section of sections) {
    later(ctx, () => emitTab(ctx, section, tabs));
  }

  const tabNodes = new Set<HtmlChildNode>(sections);
  const rest = element.childNodes.filter((node) => !tabNodes.has(node) && node.nodeName !== '#comment');

  if (rest.some((node) => isElement(node) || rawText([node]).trim() !== '')) {
    later(ctx, () => {
      warn(ctx, 'tabs', 'degraded', 'Content that is not a tab is moved out after the tabs block; a tabs block holds only tabs');
      convertNodes(ctx, rest);
    });
  }
};

/** One list item, split into the parts a Blok list block is built from. */
interface ListItemParts {
  inline: HtmlChildNode[];
  blocks: HtmlChildNode[];
  nested: HtmlElement[];
  checkbox: HtmlElement | undefined;
}

/**
 * Split a list item's children into its own text, its nested lists, and the
 * block-level content that becomes sibling blocks after it.
 * @param item - the `li` element
 */
const splitListItem = (item: HtmlElement): ListItemParts => {
  const parts: ListItemParts = { inline: [], blocks: [], nested: [], checkbox: undefined };

  for (const node of item.childNodes) {
    if (isElement(node) && (node.tagName === 'ul' || node.tagName === 'ol')) {
      parts.nested.push(node);
      continue;
    }

    if (isElement(node) && node.tagName === 'input' && attr(node, 'type') === 'checkbox') {
      parts.checkbox = node;
      continue;
    }

    if (isInline(node)) {
      parts.inline.push(node);
      continue;
    }

    parts.blocks.push(node);
  }

  /**
   * An item written as `<li><p>text</p></li>` says the same thing as
   * `<li>text</li>`, so its lone paragraph becomes the item's text rather than
   * a stray block after it.
   */
  const [first] = parts.blocks;

  if (rawText(parts.inline).trim() === '' && first !== undefined && isElement(first) && first.tagName === 'p') {
    parts.inline = first.childNodes;
    parts.blocks = parts.blocks.slice(1);
  }

  return parts;
};

/**
 * Convert a `ul`/`ol` into Blok's flat list blocks.
 * @param ctx - conversion state
 * @param element - the list element
 * @param depth - nesting level, 0 at the root
 */
const emitList = (ctx: Ctx, element: HtmlElement, depth: number): void => {
  const ordered = element.tagName === 'ol';
  const bulletStyle = ordered ? 'ordered' : 'unordered';
  const start = Number(attr(element, 'start'));
  const firstItem = element.childNodes.find(
    (node): node is HtmlElement => isElement(node) && node.tagName === 'li'
  );

  /**
   * Convert one child of the list.
   * @param node - an item, or a list nested beside the items
   */
  const emitChild = (node: HtmlElement): void => {
    /**
     * A `ul`/`ol` that is a SIBLING of the items rather than a child of one:
     * what HTML5 parsing makes of the unclosed-`li` nesting legacy editors
     * emit. A browser renders it one level in, so it is imported that way.
     */
    if (node.tagName === 'ul' || node.tagName === 'ol') {
      emitList(ctx, node, depth + 1);

      return;
    }

    if (node.tagName !== 'li') {
      return;
    }

    const parts = splitListItem(node);
    const style = parts.checkbox === undefined ? bulletStyle : 'checklist';

    /**
     * An item's text is one field, so an image the inline nodes carry cannot
     * stay in it. It is lifted out and emitted after the item, the way a block
     * child of the item already is.
     */
    const segments = splitOnImages(ctx, parts.inline);
    const data: Record<string, unknown> = {
      text: inlineHtml(ctx, segments.flatMap((segment) => 'inline' in segment ? segment.inline : [])),
      style,
      depth,
    };

    if (parts.checkbox !== undefined) {
      data.checked = attr(parts.checkbox, 'checked') !== undefined;
    }

    if (ordered && node === firstItem && Number.isInteger(start)) {
      data.start = start;
    }

    push(ctx, 'list', data);
    emitSegmentMedia(ctx, segments);
    convertNodes(ctx, parts.blocks);

    for (const nested of parts.nested) {
      emitList(ctx, nested, depth + 1);
    }
  };

  for (const node of element.childNodes) {
    if (isElement(node)) {
      later(ctx, () => emitChild(node));
    }
  }
};

/** A cell as Blok stores it. */
interface GridCell extends CellStyle {
  blocks: string[];
  colspan?: number;
  rowspan?: number;
  mergedInto?: [number, number];
}

/** Cell colours and placement read back from a cell's inline style. */
interface CellStyle {
  color?: string;
  textColor?: string;
  placement?: string;
}

const CELL_VERTICAL = new Set(['top', 'middle', 'bottom']);

/**
 * Horizontal placement from `text-align`. Placement left/right are the grid's
 * start/end: physical `left`/`right` swap in an RTL grid, while the logical
 * forms (`start`/`end`, and the end-side var `blocksToHtml` writes) never do.
 * @param value - the `text-align` value
 * @param rtl - whether the grid runs right to left
 */
const horizontalPlacement = (value: string | undefined, rtl: boolean): string | undefined => {
  switch ((value ?? '').replace(/\s+/g, '')) {
    case 'center':
      return 'center';
    case 'start':
      return 'left';
    case 'end':
    case 'var(--_blok-end-side,right)':
      return 'right';
    case 'left':
      return rtl ? 'right' : 'left';
    case 'right':
      return rtl ? 'left' : 'right';
    default:
      return undefined;
  }
};

/**
 * Read a cell's colours and placement from its inline style, the inverse of
 * `tableCellStyle` in emitters.ts. Colours keep their exact value, so a Blok
 * round trip is lossless; unsafe ones are dropped.
 * @param cell - the `td`/`th` element
 * @param rtl - whether the grid runs right to left
 */
const readCellStyle = (cell: HtmlElement, rtl: boolean): CellStyle => {
  const declarations = new Map<string, string>();

  // Split by hand: a property regex would match `color` inside `border-color`.
  for (const declaration of (attr(cell, 'style') ?? '').split(';')) {
    const colon = declaration.indexOf(':');

    if (colon > 0) {
      declarations.set(declaration.slice(0, colon).trim().toLowerCase(), declaration.slice(colon + 1).trim());
    }
  }

  const style: CellStyle = {};
  const background = declarations.get('background-color') ?? declarations.get('background');
  const text = declarations.get('color');

  // Same filter as the editor's cell paste (readPastedCellStyle): external
  // tables put the page's white bg and black text on every cell. No Blok
  // preset hits it, so Blok's own output still round-trips. The `black`
  // keyword is checked here too: isNearBlackText reads only hex and rgb().
  if (isSafeCssColor(background) && !isInvisibleBackground(background)) {
    style.color = background;
  }

  if (isSafeCssColor(text) && text.trim().toLowerCase() !== 'black' && !isNearBlackText(text)) {
    style.textColor = text;
  }

  const horizontal = horizontalPlacement(declarations.get('text-align')?.toLowerCase(), rtl) ?? 'left';
  const verticalValue = declarations.get('vertical-align')?.toLowerCase() ?? '';
  const vertical = CELL_VERTICAL.has(verticalValue) ? verticalValue : 'top';

  if (horizontal !== 'left' || vertical !== 'top') {
    style.placement = `${vertical}-${horizontal}`;
  }

  return style;
};

/**
 * Whether the nearest inline `direction` or `dir` at or above the table says
 * right to left; on one element the inline style wins. A cell's own `dir` is
 * its text's, not the grid's, so start at the table. Mirrors the editor's
 * `pastedGridDirection` (a DOM helper /view cannot import).
 * @param table - the `table` element
 */
const isRtlGrid = (table: HtmlElement): boolean => {
  const cursor: { node: HtmlParentNode | null } = { node: table };

  while (cursor.node !== null && 'tagName' in cursor.node) {
    // Lookbehind keeps flex-direction out.
    const styled = /(?<![a-z-])direction\s*:\s*(rtl|ltr)\b/i.exec(attr(cursor.node, 'style') ?? '')?.[1];
    const value = (styled ?? attr(cursor.node, 'dir'))?.trim().toLowerCase();

    if (value === 'rtl' || value === 'ltr') {
      return value === 'rtl';
    }
    cursor.node = cursor.node.parentNode;
  }

  return false;
};

/**
 * Column widths and `stretched` from the data attributes `blocksToHtml`
 * stamps. Widths that do not fit the grid are dropped rather than guessed.
 * @param table - the `table` element
 * @param width - the grid's column count
 */
const readTableLayout = (table: HtmlElement, width: number): { colWidths?: number[]; stretched?: boolean } => {
  const layout: { colWidths?: number[]; stretched?: boolean } = {};
  const widths = attr(table, 'data-blok-col-widths')?.split(',').map(Number) ?? [];

  if (widths.length === width && widths.every((value) => Number.isFinite(value) && value > 0)) {
    layout.colWidths = widths;
  }

  if (attr(table, 'data-blok-stretched') === 'true') {
    layout.stretched = true;
  }

  return layout;
};

/**
 * Every `tr` under a table, in document order, reading through
 * `thead`/`tbody`/`tfoot`.
 * @param element - the `table` element
 */
const tableRows = (element: HtmlElement): HtmlElement[] => {
  const rows: HtmlElement[] = [];

  /**
   * @param nodes - nodes to walk
   */
  const walk = (nodes: HtmlChildNode[]): void => {
    for (const node of nodes) {
      if (!isElement(node)) {
        continue;
      }

      if (node.tagName === 'tr') {
        rows.push(node);
        continue;
      }

      if (node.tagName === 'thead' || node.tagName === 'tbody' || node.tagName === 'tfoot') {
        walk(node.childNodes);
      }
    }
  };

  walk(element.childNodes);

  return rows;
};

/**
 * @param row - a `tr` element
 */
const rowCells = (row: HtmlElement): HtmlElement[] =>
  row.childNodes.filter((node): node is HtmlElement => isElement(node) && (node.tagName === 'td' || node.tagName === 'th'));

/**
 * Read a span attribute, clamped to something a grid can be built from.
 * @param cell - the cell element
 * @param name - `colspan` or `rowspan`
 */
const spanOf = (cell: HtmlElement, name: 'colspan' | 'rowspan'): number => {
  const value = Number.parseInt(attr(cell, name) ?? '', 10);

  return Number.isInteger(value) && value > 1 ? Math.min(value, 1000) : 1;
};

/**
 * Convert a table into a table block plus the cell blocks it references, which
 * are siblings carrying `parent` = the table's id.
 * @param ctx - conversion state
 * @param element - the `table` element
 */
const emitTable = (ctx: Ctx, element: HtmlElement): void => {
  const rows = tableRows(element);
  const caption = element.childNodes.find((node): node is HtmlElement => isElement(node) && node.tagName === 'caption');

  if (caption !== undefined) {
    warn(ctx, 'caption', 'degraded', 'A table caption leads the table as a paragraph; Blok\'s table has no caption field');
    emitInlineRun(ctx, caption.childNodes);
  }

  later(ctx, () => emitGrid(ctx, element, rows));
};

/**
 * The table block itself: every cell converts in order, then the grid is filled in.
 * @param ctx - conversion state
 * @param element - the `table` element
 * @param rows - its rows
 */
const emitGrid = (ctx: Ctx, element: HtmlElement, rows: HtmlElement[]): void => {
  const table = push(ctx, 'table', {});
  const rtl = isRtlGrid(element);
  const grid: Array<Array<GridCell | undefined>> = rows.map(() => []);

  /**
   * @param index - row index to guarantee exists
   */
  const rowAt = (index: number): Array<GridCell | undefined> => {
    while (grid.length <= index) {
      grid.push([]);
    }

    return grid[index];
  };

  /**
   * Reserve the area a spanning cell covers, so the cells after it in later
   * rows land in the column they actually occupy.
   * @param origin - [row, column] of the merge origin
   * @param colspan - columns the origin covers
   * @param rowspan - rows the origin covers
   */
  const cover = (origin: [number, number], colspan: number, rowspan: number): void => {
    const [originRow, originColumn] = origin;
    const offsets = Array.from({ length: rowspan }, (_, r) => r)
      .flatMap((r) => Array.from({ length: colspan }, (_, c) => [r, c] as const))
      .filter(([r, c]) => r !== 0 || c !== 0);

    for (const [r, c] of offsets) {
      rowAt(originRow + r)[originColumn + c] = { blocks: [], mergedInto: [originRow, originColumn] };
    }
  };

  /**
   * The ids of the blocks a cell converted to, from block `before` on.
   * @param before - block count when the cell started
   */
  const cellBlockIds = (before: number): string[] => {
    const owned = ctx.blocks.slice(before);

    for (const block of owned) {
      block.parent ??= table.id;
    }

    return owned
      .filter((block) => block.parent === table.id)
      .map((block) => block.id)
      .filter((id): id is string => id !== undefined);
  };

  rows.forEach((row, rowIndex) => {
    const cursor = { column: 0 };

    /**
     * Convert one cell, then place it in the first column of its row that a
     * cell above does not already cover.
     * @param cell - the `td`/`th` element
     */
    const placeCell = (cell: HtmlElement): void => {
      while (rowAt(rowIndex)[cursor.column] !== undefined) {
        cursor.column += 1;
      }

      const colspan = spanOf(cell, 'colspan');
      const rowspan = spanOf(cell, 'rowspan');
      const before = ctx.blocks.length;

      convertCell(ctx, cell);
      later(ctx, () => {
        rowAt(rowIndex)[cursor.column] = {
          blocks: cellBlockIds(before),
          ...readCellStyle(cell, rtl),
          ...(colspan > 1 ? { colspan } : {}),
          ...(rowspan > 1 ? { rowspan } : {}),
        };

        cover([rowIndex, cursor.column], colspan, rowspan);
        cursor.column += colspan;
      });
    };

    for (const cell of rowCells(row)) {
      later(ctx, () => placeCell(cell));
    }
  });

  later(ctx, () => {
    table.data = gridData(element, rows, grid);
  });
};

/**
 * The table block's data, once every cell is placed.
 * @param element - the `table` element
 * @param rows - its rows
 * @param grid - the placed cells
 */
const gridData = (element: HtmlElement, rows: HtmlElement[], grid: Array<Array<GridCell | undefined>>): Record<string, unknown> => {
  const width = grid.reduce((widest, row) => Math.max(widest, row.length), 0);
  const content = grid.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? { blocks: [] }));
  const headRow = element.childNodes.some((node) => isElement(node) && node.tagName === 'thead' && rowCells(node).length + tableRows(node).length > 0);
  const allTh = (row: HtmlElement): boolean => {
    const cells = rowCells(row);

    return cells.length > 0 && cells.every((cell) => cell.tagName === 'th');
  };

  const withHeadingColumn = rows.length > 1 && rows.every((row) => rowCells(row)[0]?.tagName === 'th');
  const firstRow: HtmlElement | undefined = rows[0];
  // A first row of one th is what a heading column alone looks like (one
  // column, or a full-width colspan), so only a thead marks it a heading row.
  const headingColumnExplainsFirstRow = withHeadingColumn && firstRow !== undefined && rowCells(firstRow).length === 1;

  return {
    withHeadings: headRow || (rows.length > 1 && firstRow !== undefined && allTh(firstRow) && !headingColumnExplainsFirstRow),
    withHeadingColumn,
    content,
    ...readTableLayout(element, width),
  };
};

/**
 * Convert one cell's content. A cell holds blocks, so a paragraph, list or
 * image inside it converts normally; a nested table, at any depth, is
 * flattened by {@link emitNestedTable}.
 * @param ctx - conversion state
 * @param cell - the `td`/`th` element
 */
const convertCell = (ctx: Ctx, cell: HtmlElement): void => {
  const before = ctx.blocks.length;

  convertNodes({ ...ctx, inCell: true }, cell.childNodes);
  later(ctx, () => {
    if (ctx.blocks.length === before) {
      push(ctx, 'paragraph', { text: '' });
    }
  });
};

/**
 * A table inside a cell becomes its cells' content, in row order, as the
 * editor's paste does: `table` is a restricted cell tool, and its cells would
 * need a second level of parenting Blok's grid cannot express.
 * @param ctx - conversion state
 * @param table - the nested `table` element
 */
const emitNestedTable = (ctx: Ctx, table: HtmlElement): void => {
  warn(ctx, 'table', 'degraded', 'A nested table is flattened into the cell\'s paragraphs; a Blok cell holds blocks, not another grid');

  for (const innerCell of tableRows(table).flatMap(rowCells)) {
    later(ctx, () => emitInlineRun(ctx, innerCell.childNodes));
  }
};

/**
 * Convert a `figure`: an image with its caption when it holds one, otherwise
 * just its children.
 * @param ctx - conversion state
 * @param element - the `figure` element
 */
const emitFigure = (ctx: Ctx, element: HtmlElement): void => {
  const parts = element.childNodes.filter((node) => isElement(node) || rawText([node]).trim() !== '');
  const [label, pre] = parts;

  /** The view's code shape: a figcaption naming the file, then the `pre`. */
  if (parts.length === 2 && isElement(label) && label.tagName === 'figcaption' && isElement(pre) && pre.tagName === 'pre') {
    emitCode(ctx, pre, rawText(label.childNodes).trim());

    return;
  }

  const images: HtmlElement[] = [];
  const found: { caption: HtmlElement | undefined } = { caption: undefined };

  walkTree(element.childNodes, (node) => {
    if (!isElement(node)) {
      return false;
    }

    if (node.tagName === 'img') {
      images.push(node);

      return false;
    }

    if (node.tagName === 'figcaption') {
      found.caption ??= node;

      return false;
    }

    return true;
  });

  if (images.length !== 1) {
    convertNodes(ctx, element.childNodes);

    return;
  }

  const { caption } = found;
  // A caption is one plain-text field: an image inside it follows the figure.
  const segments = caption === undefined ? [] : splitOnImages(ctx, caption.childNodes);
  const text = rawText(segments.flatMap((segment) => 'inline' in segment ? segment.inline : [])).trim();

  emitImage(ctx, images[0], text === '' ? undefined : text);
  emitSegmentMedia(ctx, segments);
};

/**
 * Convert an element with no block handler of its own: recurse when it holds
 * block content, read it as a paragraph when it holds only inline content.
 * @param ctx - conversion state
 * @param element - the element to flatten
 */
const flatten = (ctx: Ctx, element: HtmlElement): void => {
  if (element.childNodes.some((node) => !isInline(node))) {
    convertNodes(ctx, element.childNodes);

    return;
  }

  emitInlineRun(ctx, element.childNodes);
};

/**
 * Convert one element.
 * @param ctx - conversion state
 * @param element - the element to convert
 */
const convertElement = (ctx: Ctx, element: HtmlElement): void => {
  const tag = element.tagName;

  if (SILENTLY_REMOVED.has(tag)) {
    return;
  }

  if (DROPPED_WITH_WARNING.has(tag)) {
    warn(ctx, tag, 'dropped', `<${tag}> and its contents are dropped; Blok has no block for it`);

    return;
  }

  const heading = HEADING.exec(tag);

  if (heading !== null) {
    emitInlineRun(ctx, element.childNodes, 'header', { level: Number(heading[1]) });

    return;
  }

  if (tag === 'div' && attr(element, 'data-blok-tabs') !== undefined) {
    emitTabs(ctx, element);

    return;
  }

  switch (tag) {
    case 'p':
      emitInlineRun(ctx, element.childNodes);

      return;
    case 'hr':
      push(ctx, 'divider', {});

      return;
    case 'br':
      return;
    case 'img':
      emitImage(ctx, element);

      return;
    case 'pre':
      emitCode(ctx, element);

      return;
    case 'blockquote':
      emitQuote(ctx, element);

      return;
    case 'ul':
    case 'ol':
      emitList(ctx, element, 0);

      return;
    case 'table':
      if (ctx.inCell) {
        emitNestedTable(ctx, element);
      } else {
        emitTable(ctx, element);
      }

      return;
    case 'details':
      emitToggle(ctx, element);

      return;
    case 'figure':
      emitFigure(ctx, element);

      return;
    case 'dl':
      warn(ctx, 'dl', 'degraded', 'A definition list becomes plain paragraphs; Blok has no term/definition block');
      convertNodes(ctx, element.childNodes);

      return;
    case 'aside':
      warn(ctx, 'aside', 'degraded', '<aside> becomes plain blocks; Blok\'s callout is not inferred from markup');
      convertNodes(ctx, element.childNodes);

      return;
    default:
      break;
  }

  if (TRANSPARENT.has(tag) || tag === 'li' || tag === 'dt' || tag === 'dd' || tag === 'summary' || tag === 'figcaption') {
    flatten(ctx, element);

    return;
  }

  warn(ctx, tag, 'degraded', `<${tag}> has no Blok block; its content is flattened into paragraphs`);
  flatten(ctx, element);
};

/**
 * Convert sibling nodes from `start` on, gathering the inline ones between
 * block elements into paragraphs of their own. Stops as soon as a node queues
 * work, and queues the rest after it.
 * @param ctx - conversion state
 * @param nodes - the nodes to convert
 * @param start - index of the first node
 */
const convertFrom = (ctx: Ctx, nodes: HtmlChildNode[], start: number): void => {
  const queuedFrom = ctx.steps.length;
  const run: HtmlChildNode[] = [];

  /**
   * Whether the rest has to wait for queued work; if so, it is queued after it.
   * @param next - index of the first node still to convert
   */
  const yields = (next: number): boolean => {
    if (ctx.steps.length === queuedFrom) {
      return false;
    }
    later(ctx, () => convertFrom(ctx, nodes, next));

    return true;
  };

  const cursor = { at: start };

  while (cursor.at < nodes.length) {
    const node = nodes[cursor.at];

    cursor.at += 1;

    if (node.nodeName === '#comment') {
      continue;
    }

    if (isInline(node)) {
      run.push(node);
      continue;
    }

    if (run.length > 0) {
      emitInlineRun(ctx, run.splice(0));
    }

    if (yields(cursor.at - 1)) {
      return;
    }

    if (isElement(node)) {
      convertElement(ctx, node);
    }

    if (yields(cursor.at)) {
      return;
    }
  }

  if (run.length > 0) {
    emitInlineRun(ctx, run);
  }
};

/**
 * Queue the conversion of a run of sibling nodes.
 * @param ctx - conversion state
 * @param nodes - the nodes to convert
 */
function convertNodes(ctx: Ctx, nodes: HtmlChildNode[]): void {
  later(ctx, () => convertFrom(ctx, nodes, 0));
}

/**
 * Report a `<title>`. It is not imported; only a leading `<h1>` can become the
 * page title, through `title: true`.
 * @param ctx - conversion state
 * @param head - the parsed `head` element
 */
const reportTitle = (ctx: Ctx, head: HtmlChildNode | undefined): void => {
  const title = childrenOf(head ?? { nodeName: '#text' } as HtmlChildNode)
    .find((node): node is HtmlElement => isElement(node) && node.tagName === 'title');

  if (title !== undefined && rawText(title.childNodes).trim() !== '') {
    warn(ctx, 'title', 'dropped', 'The document <title> is not imported; with `title: true` a leading <h1> becomes the page title');
  }
};

/**
 * The first node that is not whitespace or a comment.
 * @param nodes - nodes to scan
 */
const firstContent = (nodes: HtmlChildNode[]): HtmlChildNode | undefined =>
  nodes.find((node) => !(isText(node) && node.value.trim() === '') && node.nodeName !== '#comment');

/**
 * Take a leading `<h1>` out of the body as the page title. Looks inside the
 * `data-blok-interface` wrapper `blocksToHtml` writes with `root: true`.
 * @param body - the parsed body, changed in place
 * @returns the title and icon, or nothing when there is no such heading
 */
const TITLE_MARKS_DROPPED: MarkdownDegradation = {
  construct: 'heading',
  action: 'degraded',
  detail: 'The page title is plain text, so the formatting in the leading heading is dropped',
};

const liftTitle = (body: HtmlElement): { title?: string; icon?: PageIcon; marked?: true } => {
  const outer = firstContent(body.childNodes);
  const wrapped = outer !== undefined && isElement(outer) && outer.tagName === 'div'
    && attr(outer, 'data-blok-interface') !== undefined;
  const container = wrapped ? outer : body;
  const heading = firstContent(container.childNodes);

  if (heading === undefined || !isElement(heading) || heading.tagName !== 'h1') {
    return {};
  }

  const lead = firstContent(heading.childNodes);
  const rawSrc = lead !== undefined && isElement(lead) && lead.tagName === 'img' ? attr(lead, 'src') ?? '' : '';
  const src = rawSrc === '' ? null : safeImageSrc(rawSrc);
  const lifted = splitPageTitle(rawText(heading.childNodes));

  if (lifted.title === '') {
    return {};
  }

  container.childNodes.splice(container.childNodes.indexOf(heading), 1);

  const page = src === null || lifted.icon !== undefined ? lifted : { ...lifted, icon: { type: 'image' as const, url: src } };
  // The icon element blocksToHtml writes (an aria-hidden emoji span or the image) is not formatting.
  const iconElement = lead !== undefined && isElement(lead)
    && ((lead.tagName === 'img' && page.icon?.type === 'image')
      || (lead.tagName === 'span' && attr(lead, 'aria-hidden') === 'true' && page.icon?.type === 'emoji'))
    ? lead
    : undefined;
  const marked = heading.childNodes.some((child) => isElement(child) && child !== iconElement);

  return marked ? { ...page, marked: true } : page;
};

/**
 * Current fields only: a legacy field (`quote.caption`) stays a string.
 * @param type - block type
 */
const currentRichTextFields = (type: string): string[] =>
  Object.prototype.hasOwnProperty.call(CURRENT_RICH_TEXT_FIELDS, type) ? CURRENT_RICH_TEXT_FIELDS[type] : [];

/**
 * Parse HTML into Blok blocks and report what it could not carry into them.
 *
 * Takes either a fragment (`<p>a</p>`) or a whole document — the parser builds the
 * same `html > head + body` tree for both, and only the body is converted.
 *
 * @param html - the HTML source
 * @param options - `title: true` lifts a leading `<h1>` as the page title
 * @returns the blocks and their degradations
 */
export const htmlToBlocksWithReport = (html: string, options: HtmlImportOptions = {}): HtmlImportResult => {
  const ctx: Ctx = { nextId: createIdGenerator(), warnings: [], blocks: [], inCell: false, steps: [], holdsImage: new WeakMap(), onlyInline: new WeakMap(), unparented: [] };
  const document = parse(html);
  const root = document.childNodes.find((node): node is HtmlElement => isElement(node) && node.tagName === 'html');
  const head = root?.childNodes.find((node) => isElement(node) && node.tagName === 'head');
  const body = root?.childNodes.find((node): node is HtmlElement => isElement(node) && node.tagName === 'body');

  reportTitle(ctx, head);

  const { marked, ...page } = options.title === true && body !== undefined ? liftTitle(body) : {};

  // The heading came first, so its warning does too.
  if (marked === true) {
    ctx.warnings.push({ ...TITLE_MARKS_DROPPED });
  }

  if (body !== undefined) {
    runSteps(ctx, () => convertNodes(ctx, body.childNodes));
  }

  return { blocks: outputBlocksToSegments(ctx.blocks, currentRichTextFields, htmlToSegmentsNode), warnings: ctx.warnings, ...page };
};

/**
 * Parse HTML into Blok blocks.
 *
 * Reach for {@link htmlToBlocksWithReport} when the caller has to be told what
 * the HTML could not carry — storing the result without reading the report is
 * how content goes missing quietly.
 *
 * @param html - the HTML source
 * @param options - `title: true` lifts a leading `<h1>` as the page title
 * @returns blocks ready for `blok.blocks.render()` or storage
 */
export const htmlToBlocks = (html: string, options: HtmlImportOptions = {}): OutputBlockData[] =>
  htmlToBlocksWithReport(html, options).blocks;
