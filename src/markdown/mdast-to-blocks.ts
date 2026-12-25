import type { Root, Nodes, List, ListItem, PhrasingContent, Table, Blockquote, RootContent, Definition } from '../../types/data-formats/markdown-tree';
import type { OutputBlockData } from '../../types/data-formats/output-data';
import type { InternalMarkdownImportConfig } from './types';
import type { CellPlacement } from '../tools/table/types';
import { safeImageSrc } from '../components/utils/sanitize-url';
import { isBareBreak, phrasingToHtml } from './phrasing-to-html';
import type { DefinitionMap, PageIdFor } from './phrasing-to-html';
import { BREAK, literalTree, phrasingToTree } from './phrasing-to-tree';
import type { InlineNode } from '../shared/rich-text/inline-tree';
import { inlineTreeToSegments } from '../shared/rich-text/html-to-segments';
import { normalizeFenceLang } from './fence-language';
import { ALERT_STYLE, matchAlert, type AlertKind } from './alerts';

/** Everything one `mdastToBlocks` call shares with every node handler. */
interface ConvertContext {
  config: InternalMarkdownImportConfig;
  generateId: () => string;
  definitions: DefinitionMap;
  /** Turns links to pages the host knows into mentions. HTML form only: the paste reads that form. */
  pageIdFor?: PageIdFor;
  /** Writes a rich field in the shape the caller asked for. */
  write: (value: Rich) => unknown;
}

/**
 * A rich field in two forms: the HTML tools store, and the tree segments are
 * read from, so segments never need an HTML parser. Each is built when read:
 * one import writes only one of them.
 */
interface Rich {
  readonly html: string;
  readonly tree: InlineNode[];
}

const EMPTY: Rich = { html: '', tree: [] };

function rich(html: () => string, tree: () => InlineNode[]): Rich {
  const built: { html?: string; tree?: InlineNode[] } = {};

  return {
    get html() {
      return built.html ??= html();
    },
    get tree() {
      return built.tree ??= tree();
    },
  };
}

function phrasing(nodes: PhrasingContent[], { definitions, pageIdFor }: ConvertContext): Rich {
  return rich(() => phrasingToHtml(nodes, definitions, pageIdFor), () => phrasingToTree(nodes, definitions));
}

function literal(text: string): Rich {
  return rich(() => escapeHtml(text), () => literalTree(text));
}

/** Lines joined by hard breaks. */
function lines(parts: Rich[]): Rich {
  return rich(
    () => parts.map(part => part.html).join('<br>'),
    () => parts.flatMap((part, index) => (index === 0 ? part.tree : [BREAK, ...part.tree]))
  );
}

/**
 * Trims the leading text run, as `html.trim()` does: a node that emitted no
 * HTML (an unsafe image, a footnote ref) leaves its neighbours adjacent.
 * @param tree - nodes to trim from the front
 */
function trimStartRun(tree: InlineNode[]): InlineNode[] {
  const [first, ...rest] = tree;

  if (first === undefined || first.kind !== 'text') {
    return tree;
  }

  const value = first.value.trimStart();

  return value === '' ? trimStartRun(rest) : [{ ...first, value }, ...rest];
}

function trimEndRun(tree: InlineNode[]): InlineNode[] {
  const last = tree[tree.length - 1];

  if (last === undefined || last.kind !== 'text') {
    return tree;
  }

  const value = last.value.trimEnd();
  const rest = tree.slice(0, -1);

  return value === '' ? trimEndRun(rest) : [...rest, { ...last, value }];
}

/** `html.trim()` on both forms. Escaping never turns whitespace into markup. */
function trim(value: Rich): Rich {
  return rich(() => value.html.trim(), () => trimEndRun(trimStartRun(value.tree)));
}

/**
 * Creates a scoped ID generator. Each call to mdastToBlocks gets a fresh generator.
 */
function createIdGenerator(): () => string {
  const prefix = `md-${Date.now().toString(36)}`;
  const state = { counter: 0 };

  return () => `${prefix}-${(state.counter++).toString(36)}`;
}

/**
 * Collect every link/image definition in the tree.
 *
 * A definition may sit anywhere — after the references that use it, or inside a
 * blockquote or list item — so the whole tree is walked before any node is
 * converted. Mirrors the prepass in `markdownToHtml.ts`.
 */
function collectDefinitions(tree: Root): DefinitionMap {
  const definitions = new Map<string, Definition>();

  /**
   * Visit one node and its children.
   * @param node - the node to visit
   */
  const visit = (node: RootContent): void => {
    if (node.type === 'definition') {
      definitions.set(node.identifier, node);
    }

    if ('children' in node && Array.isArray(node.children)) {
      node.children.forEach(visit);
    }
  };

  tree.children.forEach(visit);

  return definitions;
}

/**
 * Convert an mdast tree to an array of Blok OutputBlockData.
 */
export function mdastToBlocks(tree: Root, config: InternalMarkdownImportConfig = {}, richText: 'html' | 'segments' = 'html'): OutputBlockData[] {
  const ctx: ConvertContext = {
    config,
    generateId: createIdGenerator(),
    definitions: collectDefinitions(tree),
    ...(config.pageIdFromHref === undefined ? {} : { pageIdFor: config.pageIdFromHref }),
    write: richText === 'html' ? value => value.html : value => inlineTreeToSegments(value.tree),
  };

  return convertNodes(tree.children, ctx, 0);
}

function convertNodes(
  nodes: RootContent[],
  ctx: ConvertContext,
  listDepth: number,
): OutputBlockData[] {
  const blocks: OutputBlockData[] = [];

  for (const node of nodes) {
    pushAll(blocks, convertNode(node, ctx, listDepth) ?? []);
  }

  return blocks;
}

/**
 * Append items one by one. `push(...items)` passes each item as an argument
 * and throws a RangeError past ~125k of them.
 * @param target - the array to grow
 * @param items - the items to append
 */
function pushAll<T>(target: T[], items: readonly T[]): void {
  for (const item of items) {
    target.push(item);
  }
}

function convertNode(
  node: RootContent,
  ctx: ConvertContext,
  listDepth: number,
): OutputBlockData[] | null {
  // 1. Check toolMap first
  if (ctx.config.toolMap?.[node.type]) {
    return handleToolMap(node, ctx);
  }

  // 2. Built-in handlers
  const builtInResult = handleBuiltInNode(node, ctx, listDepth);

  if (builtInResult !== undefined) {
    return builtInResult;
  }

  // 3. onUnknownNode hook
  if (ctx.config.onUnknownNode) {
    return tryOnUnknownNode(ctx.config.onUnknownNode, node);
  }

  // 4. Fallback: extract any text content as paragraph
  if ('value' in node && typeof node.value === 'string') {
    return [makeParagraph(literal(node.value), ctx)];
  }

  return null;
}

/**
 * The `title` a fence's meta carries (`title="a.ts"`, `title='a.ts'`,
 * `title=a.ts`), or undefined when there is none.
 *
 * The parser has already decoded backslash escapes in the meta, so an escaped
 * quote is a bare one by now. A quoted title therefore ends at the first
 * matching quote followed by a space or the end: that keeps `a"b.ts` whole and
 * still stops before a later `frame="none"`.
 * @param meta - the fence's meta string
 */
function fenceTitle(meta: string | null | undefined): string | undefined {
  const match = /(?:^|\s)title=(?:"(.*?)"(?=\s|$)|'(.*?)'(?=\s|$)|(\S+))/.exec(meta ?? '');
  const title = match?.[1] ?? match?.[2] ?? match?.[3] ?? '';

  return title === '' ? undefined : title;
}

/**
 * Handle built-in node types. Returns undefined if node type is not built-in.
 */
function handleBuiltInNode(
  node: RootContent,
  ctx: ConvertContext,
  listDepth: number,
): OutputBlockData[] | null | undefined {
  if (node.type === 'paragraph') {
    return handleParagraph(node.children, ctx);
  }

  if (node.type === 'heading') {
    return [makeBlock('header', { text: ctx.write(phrasing(node.children, ctx)), level: node.depth }, ctx.generateId)];
  }

  if (node.type === 'thematicBreak') {
    return [makeBlock('divider', {}, ctx.generateId)];
  }

  if (node.type === 'list') {
    return handleList(node, ctx, listDepth);
  }

  if (node.type === 'blockquote') {
    return handleBlockquote(node, ctx, listDepth);
  }

  if (node.type === 'table') {
    return handleTable(node, ctx);
  }

  if (node.type === 'code') {
    const rawLang = node.lang ?? '';
    const filename = fenceTitle(node.meta);
    // Export writes a titled plain-text block as `text`; only then is it plain text.
    const lang = filename !== undefined && rawLang === 'text' ? '' : rawLang;

    return [makeBlock('code', {
      code: node.value,
      // Unknown languages keep their raw label rather than collapsing to
      // "plain text" — the fence still says what the snippet is.
      language: normalizeFenceLang(lang) ?? (lang || 'plain text'),
      ...(filename === undefined ? {} : { filename }),
    }, ctx.generateId)];
  }

  if (node.type === 'math') {
    return [ctx.config.mathBlock === true
      ? makeBlock('math', { latex: node.value }, ctx.generateId)
      : makeBlock('code', { code: node.value, language: 'latex' }, ctx.generateId)];
  }

  if (node.type === 'html') {
    // A `<br>` alone on its line is a blank line, not markup to show.
    return handleFallback(node, ctx, isBareBreak(node.value) ? EMPTY : literal(node.value));
  }

  return undefined;
}

/** Source and alt text of the single image a paragraph consists of. */
interface StandaloneImage {
  url: string;
  alt: string;
}

/**
 * Pair a URL with its alt text once the URL is known safe.
 *
 * @param rawUrl - the URL written in the Markdown
 * @param alt - the image's alt text, if any
 */
function safeStandaloneImage(rawUrl: string, alt: string | null | undefined): StandaloneImage | null {
  const url = safeImageSrc(rawUrl);

  return url === null ? null : { url, alt: alt ?? '' };
}

/**
 * The image a paragraph consists of, ignoring whitespace around it.
 *
 * Returns null when the paragraph mixes an image with other content, when a
 * reference-style image has no definition, and when the URL carries an unsafe
 * scheme — all three keep the plain-paragraph behaviour.
 *
 * @param children - the paragraph's phrasing children
 * @param definitions - definitions a reference-style image resolves against
 */
function soleImage(children: PhrasingContent[], definitions: DefinitionMap): StandaloneImage | null {
  const meaningful = children.filter((child) => child.type !== 'text' || child.value.trim() !== '');

  if (meaningful.length !== 1) {
    return null;
  }

  return imageOf(meaningful[0], definitions);
}

/** The safe image a phrasing node shows, or null when it is not one. */
function imageOf(node: PhrasingContent, definitions: DefinitionMap): StandaloneImage | null {
  if (node.type === 'image') {
    return safeStandaloneImage(node.url, node.alt);
  }

  if (node.type === 'imageReference') {
    const definition = definitions.get(node.identifier);

    return definition === undefined ? null : safeStandaloneImage(definition.url, node.alt);
  }

  return null;
}

/**
 * Image block for a paragraph that holds nothing but an image.
 *
 * The `![…]` slot is alt text, so it lands in `alt` only. The export writes
 * `data.alt` there, never the caption; copying it into `caption` would show
 * the alt as a visible caption the author never wrote. Plain text: the view
 * emitter escapes it on output.
 *
 * @param image - the resolved source and alt text
 * @param generateId - block id generator
 */
function makeImage(image: StandaloneImage, generateId: () => string): OutputBlockData {
  const data: Record<string, unknown> = { url: image.url };

  if (image.alt !== '') {
    data.alt = image.alt;
  }

  return makeBlock('image', data, generateId);
}

/**
 * Convert a paragraph's phrasing children to blocks.
 * A lone image becomes an image block; inlineMath splits the paragraph into
 * latex code blocks.
 */
function handleParagraph(children: PhrasingContent[], ctx: ConvertContext): OutputBlockData[] {
  const image = soleImage(children, ctx.definitions);

  if (image !== null) {
    return [makeImage(image, ctx.generateId)];
  }

  const hasInlineMath = children.some(c => c.type === 'inlineMath');

  if (!hasInlineMath) {
    return [makeParagraph(phrasing(children, ctx), ctx)];
  }

  return splitOnInlineMath(children, ctx);
}

function splitOnInlineMath(children: PhrasingContent[], ctx: ConvertContext): OutputBlockData[] {
  const blocks: OutputBlockData[] = [];
  const segments = groupByInlineMath(children);

  for (const segment of segments) {
    if (segment.type === 'math') {
      blocks.push(makeBlock('code', { code: segment.value, language: 'latex' }, ctx.generateId));
      continue;
    }

    const text = trim(phrasing(segment.nodes, ctx));

    if (text.html !== '') {
      blocks.push(makeParagraph(text, ctx));
    }
  }

  return blocks;
}

type MathSegment = { type: 'math'; value: string } | { type: 'text'; nodes: PhrasingContent[] };

function groupByInlineMath(children: PhrasingContent[]): MathSegment[] {
  const segments: MathSegment[] = [];
  const textNodes: PhrasingContent[] = [];

  for (const child of children) {
    if (child.type !== 'inlineMath') {
      textNodes.push(child);
      continue;
    }

    if (textNodes.length > 0) {
      segments.push({ type: 'text', nodes: [...textNodes] });
      textNodes.length = 0;
    }

    segments.push({ type: 'math', value: child.value ?? '' });
  }

  if (textNodes.length > 0) {
    segments.push({ type: 'text', nodes: textNodes });
  }

  return segments;
}

function tryOnUnknownNode(
  onUnknownNode: (node: Nodes) => OutputBlockData[] | null,
  node: RootContent,
): OutputBlockData[] | null {
  try {
    return onUnknownNode(node);
  } catch (e) {
    console.warn(`markdownToBlocks: onUnknownNode threw for node type "${node.type}"`, e);

    return null;
  }
}

function handleToolMap(
  node: RootContent,
  ctx: ConvertContext,
): OutputBlockData[] {
  const toolMap = ctx.config.toolMap;

  if (!toolMap) {
    return [];
  }

  const entry = toolMap[node.type];

  try {
    const block: OutputBlockData = {
      id: ctx.generateId(),
      type: entry.tool,
      data: entry.data(node),
    };

    if (entry.children) {
      const childBlocks = entry.children(
        node,
        (childNodes) => convertNodes(childNodes as RootContent[], ctx, 0),
      );

      return [block, ...childBlocks];
    }

    return [block];
  } catch (e) {
    console.warn(`markdownToBlocks: toolMap handler threw for node type "${node.type}"`, e);

    return [];
  }
}

function handleList(
  list: List,
  ctx: ConvertContext,
  depth: number,
): OutputBlockData[] {
  const blocks: OutputBlockData[] = [];
  // Blok's list is flat: a non-list block already emitted for this list ends
  // the numbering run (ListMarkerCalculator stops counting at a foreign
  // block), so the items after it must carry their own `start`.
  // Kept as a flag, not rescanned per item, so a long list stays linear.
  const run = { interrupted: false };

  for (const [index, item] of list.children.entries()) {
    const itemBlocks = handleListItem(item, list, ctx, depth, index, run.interrupted);

    run.interrupted = run.interrupted || itemBlocks.some((block) => block.type !== 'list');
    pushAll(blocks, itemBlocks);
  }

  return blocks;
}

function resolveListStyle(isChecklist: boolean, ordered: boolean | null | undefined): string {
  if (isChecklist) {
    return 'checklist';
  }

  return ordered ? 'ordered' : 'unordered';
}

function handleListItem(
  item: ListItem,
  list: List,
  ctx: ConvertContext,
  depth: number,
  index: number,
  runInterrupted: boolean,
): OutputBlockData[] {
  const blocks: OutputBlockData[] = [];
  const isChecklist = item.checked !== null && item.checked !== undefined;
  const style = resolveListStyle(isChecklist, list.ordered);

  // Extract text from the first paragraph child
  const paragraphChild = item.children.find(
    (c): c is Extract<typeof c, { type: 'paragraph' }> => c.type === 'paragraph',
  );
  const text = paragraphChild ? phrasing(paragraphChild.children, ctx) : EMPTY;

  const data: Record<string, unknown> = { text: ctx.write(text), style, depth };

  if (isChecklist) {
    data.checked = item.checked;
  }

  const startValue = (list.start ?? 1) + index;

  if (list.ordered && (index === 0 ? startValue !== 1 : runInterrupted)) {
    data.start = startValue;
  }

  const listItem = makeBlock('list', data, ctx.generateId);

  blocks.push(listItem);

  // Everything else in the item hangs under it, in document order.
  // Skipped by identity, not by type: a SECOND paragraph is real content.
  // depth + 1 must match the parent chain, or the list tool moves the indent.
  for (const child of item.children) {
    if (child === paragraphChild) {
      continue;
    }

    pushAll(blocks, convertNode(child, ctx, depth + 1) ?? []);
  }

  // Blocks that already have a parent (a callout body, table cells) keep it.
  const own = blocks.slice(1).filter((block) => block.parent === undefined);

  if (own.length > 0) {
    for (const block of own) {
      block.parent = listItem.id;
    }
    listItem.content = own.map((block) => block.id).filter((id): id is string => id !== undefined);
  }

  return blocks;
}

/** Callout emoji and background preset per GitHub alert kind. */
/**
 * A quote's text is one inline field, so only paragraphs join into it. Any
 * other child (code, list, nested quote) becomes its own block in place,
 * splitting the quote around it, so nothing is dropped.
 */
function handleBlockquote(bq: Blockquote, ctx: ConvertContext, listDepth: number): OutputBlockData[] {
  const alert = matchAlert(bq);

  if (alert !== null) {
    return handleAlert(alert.kind, alert.children, ctx);
  }

  const blocks: OutputBlockData[] = [];
  const parts: Rich[] = [];
  const flush = (): void => {
    if (parts.length > 0) {
      blocks.push(makeBlock('quote', { text: ctx.write(lines(parts)), size: 'default' }, ctx.generateId));
      parts.length = 0;
    }
  };

  for (const child of bq.children) {
    if (child.type === 'paragraph') {
      parts.push(phrasing(child.children, ctx));
      continue;
    }

    flush();
    // A list in a quote in a list item still hangs under that item.
    pushAll(blocks, convertNode(child, ctx, listDepth) ?? []);
  }

  // An empty `>` still makes a quote.
  if (blocks.length === 0 && parts.length === 0) {
    parts.push(EMPTY);
  }

  flush();

  return blocks;
}

/**
 * A GitHub alert becomes a callout whose body is its child blocks. Every
 * top-level body block points at the callout, and `content` holds their order.
 */
function handleAlert(kind: AlertKind, children: RootContent[], ctx: ConvertContext): OutputBlockData[] {
  const callout = makeBlock('callout', { ...ALERT_STYLE[kind], textColor: null }, ctx.generateId);
  const converted = convertNodes(children, ctx, 0);
  // A callout keeps its text in children, so an empty one still needs a paragraph.
  const body = converted.length > 0 ? converted : [makeParagraph(EMPTY, ctx)];
  const own = body.filter((block) => block.parent === undefined);

  for (const block of own) {
    block.parent = callout.id;
  }

  callout.content = own.map((block) => block.id).filter((id): id is string => id !== undefined);

  return [callout, ...body];
}

function handleTable(table: Table, ctx: ConvertContext): OutputBlockData[] {
  const blocks: OutputBlockData[] = [];
  const tableId = ctx.generateId();
  const content: TableCell[][] = [];

  /**
   * GFM requires a header row, so the exporter writes an EMPTY one for a table
   * without headings. Read it back as "no heading row" instead of a blank row.
   */
  const [head] = table.children;
  const headless = table.children.length > 1 && head.children.every((cell) => cell.children.length === 0);
  const rows = headless ? table.children.slice(1) : table.children;

  for (const row of rows) {
    const rowContent = processTableRow(row.children, table.align, tableId, blocks, ctx);

    content.push(rowContent);
  }

  const tableBlock: OutputBlockData = {
    id: tableId,
    type: 'table',
    data: {
      withHeadings: !headless,
      withHeadingColumn: false,
      content,
    },
  };

  // Table block first, then cell blocks
  return [tableBlock, ...blocks];
}

interface TableCell {
  blocks: string[];
  placement?: CellPlacement;
}

/** Left (or unset) is the default placement, so it is left out. */
const ALIGN_PLACEMENT: Partial<Record<string, CellPlacement>> = {
  center: 'top-center',
  right: 'top-right',
};

function processTableRow(
  cells: Table['children'][number]['children'],
  align: Table['align'],
  tableId: string,
  blocks: OutputBlockData[],
  ctx: ConvertContext,
): TableCell[] {
  const rowContent: TableCell[] = [];

  for (const [index, cell] of cells.entries()) {
    const cellBlocks = imageCellBlocks(cell.children, ctx) ?? [textCellBlock(cell.children, ctx)];

    cellBlocks.forEach(block => blocks.push({ ...block, parent: tableId }));

    const cellBlockIds = cellBlocks.map(block => block.id ?? '');
    const placement = ALIGN_PLACEMENT[align?.[index] ?? ''];

    rowContent.push(placement === undefined ? { blocks: cellBlockIds } : { blocks: cellBlockIds, placement });
  }

  return rowContent;
}

function textCellBlock(children: PhrasingContent[], ctx: ConvertContext): OutputBlockData {
  const text = phrasing(children, ctx);

  /** The exporter marks a blank heading row with a lone `<br>` (see `tableToMarkdown`). */
  return makeParagraph(text.html === '<br>' ? EMPTY : text, ctx);
}

/**
 * A cell's blocks when it shows an image: the image as its own block, with the
 * text around it as paragraphs. Null when the cell has no image. Kept inline,
 * the image is split out at save time under an id no live block has.
 */
function imageCellBlocks(children: PhrasingContent[], ctx: ConvertContext): OutputBlockData[] | null {
  if (!children.some(child => imageOf(child, ctx.definitions) !== null)) {
    return null;
  }

  const result: OutputBlockData[] = [];
  const run: PhrasingContent[] = [];

  const flush = (): void => {
    if (run.some(child => child.type !== 'text' || child.value.trim() !== '')) {
      result.push(textCellBlock([...run], ctx));
    }
    run.length = 0;
  };

  for (const child of children) {
    const image = imageOf(child, ctx.definitions);

    if (image === null) {
      run.push(child);
      continue;
    }

    flush();
    result.push(makeImage(image, ctx.generateId));
  }

  flush();

  return result;
}

function handleFallback(
  node: RootContent,
  ctx: ConvertContext,
  fallbackText: Rich,
): OutputBlockData[] | null {
  // Try onUnknownNode first for unmapped block types
  if (ctx.config.onUnknownNode) {
    const result = tryOnUnknownNode(ctx.config.onUnknownNode, node);

    // null means "skip this node" — respect the caller's decision
    // non-null means the hook handled it
    if (result === null) {
      return null;
    }

    return result;
  }

  return [makeParagraph(fallbackText, ctx)];
}

function makeParagraph(text: Rich, ctx: ConvertContext): OutputBlockData {
  return makeBlock('paragraph', { text: ctx.write(text) }, ctx.generateId);
}

function makeBlock(type: string, data: Record<string, unknown>, generateId: () => string): OutputBlockData {
  return {
    id: generateId(),
    type,
    data,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
