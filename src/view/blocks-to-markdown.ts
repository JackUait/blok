/**
 * `blocksToMarkdown` — synchronous, DOM-free Markdown serialization of a saved
 * Blok document. The twin of the editor's clipboard serializer
 * (`src/markdown/blocks-to-markdown.ts`): both delegate every block-level
 * decision to `blocks-to-markdown-core.ts` and differ only in how they read a
 * block's inline HTML — a live DOM there, src/html here.
 *
 * PURITY CONTRACT: only pure imports (src/shared/*, src/view/*, src/html).
 */
import type { ChildNode as HtmlChildNode, TextNode as HtmlTextNode } from '../html';

import { ANNOTATION_ATTR, ANNOTATION_SUBTITLE_ATTR } from '../shared/annotation-mark';
import { EQUATION_SOURCE_ATTR } from '../shared/equation-mark';
import {
  HARD_BREAK,
  RAW_TEXT,
  codeSpan,
  annotationFootnote,
  inlineEquation,
  inlineLosses,
  markdownDestination,
  markdownTextEscaper,
  serializeBlocksToMarkdown,
  withMarkdownTitle,
  writeMarkdownPart
} from '../markdown/blocks-to-markdown-core';
import type { FootnoteSink, InlineBackend, MarkdownDegradation, MarkdownPart, SerializableBlock, TextEscaper } from '../markdown/blocks-to-markdown-core';
import { walkBlocks } from './block-walk';
import { buildDocumentModel, contentIdsOf, keepsShape, normalizeViewBlock, parentIdOf } from './document-model';
import type { ViewBlock } from './document-model';
import { viewDataToHtml } from './rich-text-input';
import { needsTokenizing, parseInlineFragment } from './html-text';

import type { LooseOutputData, OutputData } from '../../types';
import type { BlocksToHtmlOptions } from './blocks-to-html';
import { isPagePointer } from '../shared/page-pointer';
import { PAGE_REFERENCE_ATTR, PAGE_REFERENCE_FALLBACK } from '../shared/page-reference';

export type { MarkdownDegradation } from '../markdown/blocks-to-markdown-core';

/** The Markdown of a document plus everything that could not be carried across. */
export interface MarkdownSerializationResult {
  /** The serialized document. */
  markdown: string;
  /** Constructs that were dropped or emitted lossily, in document order. */
  warnings: MarkdownDegradation[];
}

/** Receives the name of every inline construct the walk had to unwrap. */
type LossReporter = (construct: string) => void;

/** Host page metadata and links, as `blocksToHtml` takes them. */
type PageOptions = Pick<BlocksToHtmlOptions, 'pageInfo' | 'pageHref'>;

/** Everything the Markdown exporters take. */
type MarkdownOptions = Pick<BlocksToHtmlOptions, 'pageInfo' | 'pageHref' | 'title'>;

/**
 * Read an attribute off an element.
 * @param node - the node to read
 * @param name - attribute name
 */
const attr = (node: HtmlChildNode, name: string): string | null => {
  if (!('attrs' in node)) {
    return null;
  }

  return node.attrs.find((candidate) => candidate.name === name)?.value ?? null;
};

/** A block that stands for another page: what is under it is not shown. */
const isLeafPage = (block: ViewBlock): boolean => block.type === 'page-link' || isPagePointer(block.type, block.data);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isBlank = (text: string): boolean => text.trim() === '';

/** Where text is written: the top level, or an element whose Markdown waits for its children's. */
interface Scope {
  /** Escapes the text of the scope's children. */
  childEscape: TextEscaper;
  /** Whether the children's Markdown so far is whitespace only. */
  blank: boolean;
}

interface OpenElement extends Scope {
  node: HtmlChildNode;
  /** Escapes the element's own text, like `alt`; its children may use another. */
  escape: TextEscaper;
  /** Where the children's Markdown starts in the output. */
  start: number;
}

/** How an element wraps its children's Markdown. */
interface Closing {
  /** Whether the element's Markdown is whitespace only. */
  blank: boolean;
  /** Written before the children. */
  prefix?: string;
  /** Written after the children. */
  suffix?: string;
  /** Written instead of the children. */
  whole?: string;
}

/**
 * The Markdown of a node that does not wrap its children's, or null for one
 * that does.
 */
const serializeLeaf = (node: HtmlChildNode, escape: TextEscaper, pages: PageOptions): string | null => {
  if (node.nodeName === '#text') {
    return escape((node as HtmlTextNode).value);
  }

  if (!('childNodes' in node)) {
    return '';
  }

  /**
   * An inline equation reads as its SOURCE, never as its children: those are a
   * KaTeX rendering cache. See the law in `src/shared/equation-mark.ts`.
   */
  const latex = attr(node, EQUATION_SOURCE_ATTR);

  if (latex !== null) {
    return inlineEquation(latex);
  }

  const pageId = node.nodeName === 'a' ? attr(node, PAGE_REFERENCE_ATTR) : null;

  if (pageId) {
    const info = pages.pageInfo?.(pageId);
    const allowed = info !== null && info !== undefined && info.access !== 'none';
    const title = allowed && typeof info.title === 'string' && info.title.trim() !== ''
      ? info.title
      : PAGE_REFERENCE_FALLBACK;
    const label = markdownTextEscaper(title)(title);
    const rawHref = allowed ? pages.pageHref?.(pageId) : undefined;
    const href = typeof rawHref === 'string' && rawHref !== '' ? markdownDestination(rawHref, 'href') : null;

    return href === null ? label : `[${label}](${href})`;
  }

  return null;
};

/**
 * How an element wraps its children's Markdown.
 * @param open - the element, once its children are written
 * @param inner - reads the children's Markdown
 */
const closeElement = (open: OpenElement, inner: () => string, onLoss: LossReporter, onFootnote?: FootnoteSink): Closing => {
  const { node, escape, blank } = open;
  const hint = node.nodeName === 'span' ? attr(node, ANNOTATION_ATTR) : null;

  // A hint becomes a footnote: the marker follows the phrase. Mirrors the DOM twin.
  if (hint !== null && hint !== '' && onFootnote !== undefined) {
    const marker = onFootnote(annotationFootnote(hint, attr(node, ANNOTATION_SUBTITLE_ATTR)));

    return { blank: blank && isBlank(marker), suffix: marker };
  }

  switch (node.nodeName) {
    case 'br':
      return { blank: isBlank(HARD_BREAK), whole: HARD_BREAK };
    case 'b':
    case 'strong':
      return blank ? { blank } : { blank, prefix: '**', suffix: '**' };
    case 'i':
    case 'em':
      return blank ? { blank } : { blank, prefix: '*', suffix: '*' };
    case 'code':
      // The fence depends on the text inside, so the code span is built whole.
      return blank ? { blank } : { blank, whole: codeSpan(inner()) };
    case 's':
    case 'del':
    case 'strike':
      return blank ? { blank } : { blank, prefix: '~~', suffix: '~~' };
    case 'a': {
      const href = markdownDestination(attr(node, 'href') ?? '', 'href');

      return href ? { blank: false, prefix: '[', suffix: `](${href})` } : { blank };
    }
    /**
     * An image has no child nodes, so the `default` branch serializes it to
     * nothing and the image is lost. `alt` is text, escaped like a link's
     * label; `src` goes through the same URL check as `href`.
     */
    case 'img': {
      const src = markdownDestination(attr(node, 'src') ?? '', 'src');

      return src ? { blank: false, whole: `![${escape(attr(node, 'alt') ?? '')}](${src})` } : { blank: true, whole: '' };
    }
    default:
      inlineLosses(node.nodeName, attr(node, 'style')).forEach(onLoss);

      return { blank };
  }
};

/**
 * Serialize nodes to inline Markdown. Mirrors the tag handling of the DOM
 * backend exactly — the parity test fails on any divergence. An explicit
 * stack, and one output list written in order: stored markup can nest deeper
 * than the call stack, and rebuilding the inner string at every level would be
 * quadratic.
 * @param nodes - nodes to walk
 * @param onLoss - receives every unwrapped inline construct
 * @param escape - escapes text node values
 */
const serializeNodes = (
  nodes: HtmlChildNode[],
  onLoss: LossReporter,
  escape: TextEscaper,
  pages: PageOptions,
  onFootnote?: FootnoteSink
): string => {
  const out: string[] = [];
  const scopes: Scope[] = [ { childEscape: escape, blank: true } ];
  const pending: Array<{ children: HtmlChildNode[]; index: number }> = [ { children: nodes, index: 0 } ];

  /** Wrap the innermost open element's children, once they are all written. */
  const finish = (): void => {
    const closed = scopes.pop() as OpenElement;
    const closing = closeElement(closed, () => out.slice(closed.start).join(''), onLoss, onFootnote);
    const parent = scopes[scopes.length - 1];

    if (closing.whole !== undefined) {
      out.length = closed.start;
      out.push(closing.whole);
    }
    if (closing.prefix !== undefined) {
      out[closed.start - 1] = closing.prefix;
    }
    if (closing.suffix !== undefined) {
      out.push(closing.suffix);
    }
    parent.blank = parent.blank && closing.blank;
  };

  /** Write a node, or open it when its Markdown waits for its children's. */
  const enter = (node: HtmlChildNode): void => {
    const scope = scopes[scopes.length - 1];
    const leaf = serializeLeaf(node, scope.childEscape, pages);

    if (leaf !== null) {
      out.push(leaf);
      scope.blank = scope.blank && isBlank(leaf);

      return;
    }
    if (!('childNodes' in node)) {
      return;
    }
    // A slot for the prefix a wrapper writes once the children are known.
    out.push('');
    const open: OpenElement = {
      node,
      escape: scope.childEscape,
      childEscape: node.nodeName === 'code' ? RAW_TEXT : scope.childEscape,
      start: out.length,
      blank: true,
    };

    scopes.push(open);
    pending.push({ children: node.childNodes, index: 0 });
  };

  while (pending.length > 0) {
    const level = pending[pending.length - 1];

    if (level.index < level.children.length) {
      enter(level.children[level.index++]);
      continue;
    }
    pending.pop();
    if (pending.length > 0) {
      finish();
    }
  }

  return out.join('');
};

/** Reads inline HTML through src/html. Runs anywhere, including bare Node and Jint. */
const htmlInlineBackend = (pages: PageOptions): InlineBackend => ({
  /**
   * Convert a fragment of inline HTML (a block's `text`) into inline Markdown.
   * @param html - inline HTML string
   * @param onLoss - receives every unwrapped inline construct
   */
  inlineToMarkdown(html: string, onLoss: LossReporter = (): void => {}, onFootnote?: FootnoteSink): string {
    const source = html ?? '';
    const escape = markdownTextEscaper(source);

    /**
     * A field the tokenizer would not change is one text node, so it is
     * escaped directly. Reads inline HTML through its own `parseFragment`
     * rather than through `htmlTextContent`, so it needs the guard of its own.
     */
    if (!needsTokenizing(source)) {
      return escape(source);
    }

    return serializeNodes(parseInlineFragment(source).childNodes, onLoss, escape, pages, onFootnote);
  },
});

interface OpenBlock {
  id: string;
  content: string[];
  /** How many children were read. */
  read: number;
}

/**
 * What {@link flattenModel} gives, in one walk, for a document saved the way the editor and the
 * servers save it: current blocks, each right after its parent and in the order its parent lists.
 * Undefined for any other, which needs the model.
 * @param data - saved document
 */
const flattenInOrder = (data: OutputData | LooseOutputData | null | undefined): SerializableBlock[] | undefined => {
  const out: SerializableBlock[] = [];
  const ids = new Set<string>();
  /** The parents above the next block. */
  const open: OpenBlock[] = [];
  /** Close every block below `parentId`. False when a child its `content` lists never came. */
  const closeTo = (parentId: string | null): boolean => {
    while (open.length > 0 && open[open.length - 1].id !== parentId) {
      const closed = open.pop();

      if (closed !== undefined && closed.read < closed.content.length) {
        return false;
      }
    }

    return parentId === null || open.length > 0;
  };

  for (const raw of (Array.isArray(data?.blocks) ? data.blocks : []) as unknown[]) {
    const block = normalizeViewBlock(raw);

    if (block === null || !isRecord(raw)) {
      return undefined;
    }
    block.data = viewDataToHtml(raw, block.data);
    if (!keepsShape(block) || (block.id !== undefined && ids.has(block.id))) {
      return undefined;
    }
    const [parentId, content] = [parentIdOf(raw), contentIdsOf(raw)];

    if (!closeTo(parentId)) {
      return undefined;
    }
    const parent = open[open.length - 1];
    const listed = parent !== undefined && parent.content.length > 0;

    if (listed && parent.content[parent.read++] !== block.id) {
      return undefined;
    }
    out.push({ parentId, tool: block.type, data: block.data, indent: open.length, ...(block.id !== undefined && { id: block.id }) });
    // A page shows no blocks below it, and an id-less block cannot be a parent.
    if (content.length > 0 && (block.id === undefined || isLeafPage(block))) {
      return undefined;
    }
    if (block.id === undefined) {
      continue;
    }
    ids.add(block.id);
    if (!isLeafPage(block)) {
      open.push({ id: block.id, content, read: 0 });
    }
  }

  return closeTo(null) ? out : undefined;
};

/**
 * Flatten a saved document into the core's block list, in reading order —
 * top-level blocks then their structural descendants — stamping each block's
 * `indent` with its parent-chain depth.
 * @param data - saved document
 */
const flattenDocument = (data: OutputData | LooseOutputData | null | undefined): SerializableBlock[] =>
  flattenInOrder(data) ?? flattenModel(data);

const flattenModel = (data: OutputData | LooseOutputData | null | undefined): SerializableBlock[] => {
  const model = buildDocumentModel(data, { content: true });
  const out: SerializableBlock[] = [];
  const seen = new Set<string>();

  walkBlocks(model.topLevel, { parentId: null, indent: 0 }, (block, { parentId, indent }: { parentId: string | null; indent: number }) => {
    const context = { parentId: block.id ?? null, indent: indent + 1 };

    if (block.id !== undefined) {
      if (seen.has(block.id)) {
        return { children: [], context };
      }
      seen.add(block.id);
    }

    const leafPage = isLeafPage(block);
    const unresolvedChildIds = leafPage ? [] : model.unresolvedContentOf(block.id);

    const flat: SerializableBlock = { parentId, tool: block.type, data: block.data, indent };

    if (block.id !== undefined) {
      flat.id = block.id;
    }
    if (unresolvedChildIds.length > 0) {
      flat.unresolvedChildIds = unresolvedChildIds;
    }
    out.push(flat);

    return { children: leafPage ? [] : model.childrenOf(block.id), context };
  });

  return out;
};

/**
 * Serialize a saved Blok document to Markdown, synchronously and DOM-free.
 * @param data - saved document (strict or loose wire shape; nullish tolerated)
 * @returns Markdown ('' for empty/malformed documents)
 */
export const blocksToMarkdown = (
  data: OutputData | LooseOutputData | null | undefined,
  options: MarkdownOptions = {}
): string => blocksToMarkdownWithReport(data, options).markdown;

/**
 * Serialize a saved Blok document to Markdown and report what degraded.
 *
 * Markdown cannot express every Blok construct — a callout becomes a
 * blockquote, columns flatten, a spacer disappears. A consumer handing the
 * result to something that cannot ask a follow-up question (an AI client, an
 * export) needs to know which of those happened, which is what the report is
 * for; the Markdown itself is identical to {@link blocksToMarkdown}.
 * @param data - saved document (strict or loose wire shape; nullish tolerated)
 * @returns the Markdown and its degradations
 */
export const blocksToMarkdownWithReport = (
  data: OutputData | LooseOutputData | null | undefined,
  options: MarkdownOptions = {}
): MarkdownSerializationResult => {
  const report = serializeBlocksToMarkdown(flattenDocument(data), htmlInlineBackend(options), options.pageInfo, options.pageHref);

  return options.title === true
    ? { ...report, markdown: withMarkdownTitle(report.markdown, data?.title, data?.icon) }
    : report;
};

/** The Markdown of some whole trees of a saved document, for {@link joinMarkdownParts}. */
export const treesToMarkdownPart = (blocks: OutputData['blocks']): MarkdownPart =>
  writeMarkdownPart(flattenDocument({ blocks }), htmlInlineBackend({}));
