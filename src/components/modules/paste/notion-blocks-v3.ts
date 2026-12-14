/**
 * Parser for Notion's proprietary lossless clipboard flavor
 * `text/_notion-blocks-v3-production`.
 *
 * When you copy blocks in Notion's web app, the clipboard carries — alongside
 * `text/plain` and `text/html` — a JSON "record-map" under this MIME type that
 * preserves EVERY block's state (checked, language, collapsed, icon, colour,
 * nesting…).  The HTML flavour cannot carry that state, so this JSON is the
 * high-fidelity migration source for Notion-web → Blok-web paste.
 *
 * IMPORTANT: this is Notion's INTERNAL record-map, NOT the public REST API.
 * Type names are internal (`text`, `header`, `sub_header`, `sub_sub_header`,
 * `to_do`, `bulleted_list`…), rich-text is nested flag-arrays (NOT
 * `annotations:{bold:true}`), and `checked` is `[["Yes"|"No"]]` (NOT boolean).
 * See docs/plans/2026-06-22-notion-paste-migration-design.md §0.1.
 *
 * The output is a flat array of {@link NotionParsedBlock} (the same
 * `{ id, tool, data, parentId }` shape the Blok clipboard handler consumes),
 * which the two-pass `BlokDataHandler.insertBlokBlocks` builder turns into a
 * correctly-nested block tree.
 */

import { COLOR_PRESETS, colorVarName } from '../../shared/color-presets';
import { DEFAULT_EMOJI } from '../../../tools/callout/constants';
import { DEFAULT_LANGUAGE, LANGUAGES } from '../../../tools/code/constants';
import { matchEmbedService } from '../../../tools/link/registry';
import { PAGE_REFERENCE_ATTR, PAGE_REFERENCE_FALLBACK } from '../../../shared/page-reference';

export { NOTION_BLOCKS_V3_MIME } from './constants';

/**
 * A single Blok-ready block produced from the Notion record-map.
 * Shape-compatible with the clipboard handler's `BlokClipboardBlock`.
 */
export interface NotionParsedBlock {
  id: string;
  tool: string;
  data: Record<string, unknown>;
  parentId?: string | null;
}

/** A Notion record-map block `value` (loosely typed — fields are optional). */
interface NotionValue {
  id: string;
  type: string;
  content?: string[];
  properties?: Record<string, unknown>;
  format?: Record<string, unknown>;
  [key: string]: unknown;
}

/** Opt-in block tools the mapping falls back from when the host lacks them. */
type NotionHostTool = 'page' | 'page-link' | 'bookmark' | 'table_of_contents' | 'tabs' | 'breadcrumb';

/** Result of mapping one Notion value: tool + data, or `null` to skip-promote. */
interface Mapped {
  tool: string;
  data: Record<string, unknown>;
}

/**
 * Parse the `text/_notion-blocks-v3-production` clipboard payload into a flat
 * array of Blok-ready blocks.  Returns `null` when the payload is not valid
 * JSON or does not look like the Notion record-map (so callers can fall back
 * to the HTML path). Unregistered page tools fall back to Notion links; an
 * unregistered table of contents is dropped.
 */
export function parseNotionBlocksV3(
  json: string,
  hasTool?: (tool: NotionHostTool) => boolean
): NotionParsedBlock[] | null {
  const parsed = safeJsonParse(json);

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const blocks = (parsed as { blocks?: unknown }).blocks;

  if (!Array.isArray(blocks)) {
    return null;
  }

  // Merge every subtree's block map into one id → value lookup, and remember
  // the top-level (selected) order from the `blocks` array.
  const byId = new Map<string, NotionValue>();

  blocks.forEach((entry) => {
    const map = (entry as { blockSubtree?: { block?: Record<string, { value?: NotionValue }> } })
      ?.blockSubtree?.block;

    if (map === undefined || map === null) {
      return;
    }

    Object.keys(map).forEach((id) => {
      const value = map[id]?.value;

      if (value !== undefined && value !== null && typeof value === 'object') {
        byId.set(id, value);
      }
    });
  });

  // Require record-map structure: at least one resolvable block value.
  if (byId.size === 0) {
    return null;
  }

  const topLevelOrder = blocks
    .map((entry) => (entry as { blockId?: string })?.blockId)
    .filter((id): id is string => typeof id === 'string');

  const result: NotionParsedBlock[] = [];
  const visited = new Set<string>();

  /**
   * Depth-first emit in document order. `parentId` is the id of the nearest
   * EMITTED ancestor (null at the top), so skip-promoted wrappers (page/tab)
   * lift their children to the grandparent without leaving a dangling parent.
   * `inTabs` marks a direct child of a mapped tab container: Notion stores each
   * tab as a paragraph whose text is the label and whose children are the content.
   */
  const walk = (id: string, parentId: string | null, inTabs = false): void => {
    if (visited.has(id)) {
      return;
    }

    const value = byId.get(id);

    if (value === undefined) {
      return;
    }

    visited.add(id);

    // Tables expand into a grid block plus one paragraph block per cell, and
    // consume their `table_row` children — handle them before the leaf mapping.
    if (value.type === 'table') {
      expandTable(value, parentId, byId, visited, result);

      return;
    }

    const mapped = inTabs && value.type === 'text' ? mapTab(value) : mapValue(value, byId, hasTool);
    const children = Array.isArray(value.content) ? value.content : [];

    if (mapped === null) {
      // Structural wrapper (or a tab container without the tabs tool): drop it, promote its children.
      children.forEach((childId) => walk(childId, parentId));

      return;
    }

    const block: NotionParsedBlock = { id, tool: mapped.tool, data: mapped.data };

    if (parentId !== null) {
      block.parentId = parentId;
    }

    result.push(block);

    // Blok's callout keeps its body in CHILD blocks, so the callout's own inline
    // title line becomes a child paragraph (emitted before its `content`
    // children), matching what a native callout copy carries.
    if (value.type === 'callout') {
      const calloutTitle = richText(value.properties?.title, byId);

      if (calloutTitle.length > 0) {
        result.push({ id: `${id}:callout-body`, tool: 'paragraph', data: { text: calloutTitle }, parentId: id });
      }
    }

    children.forEach((childId) => walk(childId, id, mapped.tool === 'tabs'));
  };

  topLevelOrder.forEach((id) => {
    // A top-level block with no resolvable value has an EMPTY subtree — Notion
    // ships linked databases, collection views and link-to-page references this
    // way (their data lives on another page, omitted from the clipboard). Emit
    // a bookmark to the Notion page so the block is not silently dropped.
    if (!byId.has(id)) {
      result.push({ id, tool: 'bookmark', data: { url: notionPageUrl(id) } });

      return;
    }

    walk(id, null);
  });

  return result;
}

/**
 * Expand a Notion `table` into a Blok table block (a grid of cell references)
 * plus one paragraph block per cell — Blok stores cell content as child blocks
 * referenced by id, not inline.  The owning `table_row` children are marked
 * visited so the walker never emits them separately.
 */
function expandTable(
  table: NotionValue,
  parentId: string | null,
  byId: Map<string, NotionValue>,
  visited: Set<string>,
  result: NotionParsedBlock[]
): void {
  const tableId = table.id;
  const format = table.format ?? {};
  const rowIds = (Array.isArray(table.content) ? table.content : []).filter(
    (rowId): rowId is string => typeof rowId === 'string'
  );
  const columnOrder = resolveColumnOrder(format.table_block_column_order, rowIds, byId);
  const cells: NotionParsedBlock[] = [];
  const content: { blocks: string[] }[][] = rowIds.map((rowId) => {
    visited.add(rowId);

    const rowProperties = byId.get(rowId)?.properties ?? {};

    return columnOrder.map((columnId) => {
      const cellId = `${rowId}:${columnId}`;

      cells.push({ id: cellId, tool: 'paragraph', data: { text: richText(rowProperties[columnId], byId) }, parentId: tableId });

      return { blocks: [cellId] };
    });
  });

  const tableBlock: NotionParsedBlock = {
    id: tableId,
    tool: 'table',
    data: {
      withHeadings: format.table_block_row_header === true,
      withHeadingColumn: format.table_block_column_header === true,
      content,
    },
  };

  if (parentId !== null) {
    tableBlock.parentId = parentId;
  }

  result.push(tableBlock);
  cells.forEach((cell) => result.push(cell));
}

/**
 * The column id order for a table: the explicit `table_block_column_order`, or
 * (when absent) the property keys of the first populated row.
 */
function resolveColumnOrder(
  order: unknown,
  rowIds: string[],
  byId: Map<string, NotionValue>
): string[] {
  if (Array.isArray(order) && order.length > 0) {
    return order.filter((columnId): columnId is string => typeof columnId === 'string');
  }

  for (const rowId of rowIds) {
    const properties = byId.get(rowId)?.properties;
    const keys = properties === undefined || properties === null ? [] : Object.keys(properties);

    if (keys.length > 0) {
      return keys;
    }
  }

  return [];
}

/**
 * Map one Notion block value to a Blok tool + data, or `null` for structural
 * wrappers that should be dropped while their children are promoted.
 */
function mapValue(
  value: NotionValue,
  byId: Map<string, NotionValue>,
  hasTool?: (tool: NotionHostTool) => boolean
): Mapped | null {
  const props = value.properties ?? {};
  const text = richText(props.title, byId);

  switch (value.type) {
    case 'text':
      return { tool: 'paragraph', data: { text } };
    case 'header':
      return mapHeader(text, 1, value.format);
    case 'sub_header':
      return mapHeader(text, 2, value.format);
    case 'sub_sub_header':
      return mapHeader(text, 3, value.format);
    case 'quote':
      return { tool: 'quote', data: value.format?.quote_size === 'large' ? { text, size: 'large' } : { text } };
    case 'divider':
      return { tool: 'divider', data: {} };
    case 'code':
      return {
        tool: 'code',
        data: { code: plainText(props.title), language: mapLanguage(props.language), lineNumbers: false },
      };
    case 'to_do':
      return { tool: 'list', data: { text, style: 'checklist', checked: isChecked(props.checked) } };
    case 'bulleted_list':
      return { tool: 'list', data: { text, style: 'unordered' } };
    case 'numbered_list':
      return { tool: 'list', data: { text, style: 'ordered' } };
    case 'toggle':
      return { tool: 'toggle', data: { text } };
    case 'column_list':
      return { tool: 'column_list', data: {} };
    case 'column': {
      const ratio = value.format?.column_ratio;

      return { tool: 'column', data: typeof ratio === 'number' && ratio !== 1 ? { widthRatio: ratio } : {} };
    }
    case 'table_row':
      // Consumed by `expandTable`; a stray row should never surface as a block.
      return null;
    case 'equation':
      return { tool: 'code', data: { code: plainText(props.title), language: 'latex', lineNumbers: false } };
    case 'bookmark':
      return mapBookmark(props, value.format ?? {}, text);
    case 'image':
      return mapMediaFile('image', props, value.format ?? {}, text, value.id);
    case 'file':
      return mapMediaFile('file', props, value.format ?? {}, text, value.id);
    case 'video':
      return mapVideo(props, value.format ?? {}, text, value.id);
    case 'audio':
      return mapAudio(props, value.format ?? {}, text, value.id);
    case 'pdf':
      return mapMediaFile('file', props, value.format ?? {}, text, value.id);
    // Standalone service embeds carry their URL in `source` / `display_source`;
    // resolve via the embed registry, falling back to a bookmark.
    case 'drive':
    case 'embed':
    case 'tweet':
    case 'gist':
    case 'codepen':
    case 'figma':
    case 'maps':
    case 'miro':
    case 'loom':
    case 'typeform':
    case 'invision':
    case 'framer':
    case 'whimsical':
    case 'abstract':
      return mapEmbedOrBookmark(props, value.format ?? {}, text);
    case 'callout': {
      const format = value.format ?? {};
      const emoji = typeof format.page_icon === 'string' && format.page_icon.length > 0 ? format.page_icon : DEFAULT_EMOJI;
      const { textColor, backgroundColor } = parseBlockColor(format.block_color);

      // No inline `text`: Blok's callout stores its body in CHILD blocks, so the
      // callout's title line is emitted as a child paragraph by `walk` (and a
      // stray `data.text` would be silently discarded by the callout tool).
      return { tool: 'callout', data: { emoji, textColor, backgroundColor } };
    }
    case 'page':
      return hasTool?.('page') === false
        ? pageReferenceFallback(value.id, text, hasTool)
        : { tool: 'page', data: { pageId: value.id } };
    case 'tab':
      // Without the tabs tool, drop the wrapper and promote its children.
      return hasTool?.('tabs') === false ? null : { tool: 'tabs', data: {} };
    case 'transclusion_container':
      // Synced-block original: Blok has no synced primitive, so flatten it —
      // drop the wrapper and promote its children to the same level.
      return null;
    case 'transclusion_reference':
      // Synced-block duplicate: a pointer only; the referenced content is not
      // in the clipboard. Drop it rather than leave a stray empty paragraph.
      return null;
    case 'alias': {
      const pointer = value.format?.alias_pointer;

      if (isPlainObject(pointer) && pointer.table === 'block' && typeof pointer.id === 'string' && pointer.id.trim() !== '') {
        return hasTool?.('page-link') === false
          ? pageReferenceFallback(pointer.id, text, hasTool)
          : { tool: 'page-link', data: { pageId: pointer.id } };
      }

      return null;
    }
    case 'table_of_contents':
      return hasTool?.('table_of_contents') === false ? null : mapTableOfContents(value.format);
    case 'breadcrumb':
      // Saves nothing: the trail is the page's place in the host.
      return hasTool?.('breadcrumb') === false ? null : { tool: 'breadcrumb', data: {} };
    case 'copy_indicator':
    case 'link_to_page':
      return null;
    default:
      // Unmapped types fall back to a paragraph carrying their title text.
      return { tool: 'paragraph', data: { text } };
  }
}

/** The outline itself is rebuilt from the pasted headings; only a palette colour carries over. */
function mapTableOfContents(format: Record<string, unknown> | undefined): Mapped {
  const { textColor, backgroundColor } = parseBlockColor(format?.block_color);

  return {
    tool: 'table_of_contents',
    data: {
      ...(textColor !== null ? { textColor } : {}),
      ...(backgroundColor !== null ? { backgroundColor } : {}),
    },
  };
}

/** Map a tab's label paragraph to a Blok tab. A tab icon is an emoji, so an image URL is dropped. */
function mapTab(value: NotionValue): Mapped {
  const title = plainText(value.properties?.title);
  const icon = value.format?.page_icon;

  return {
    tool: 'tab',
    data: typeof icon === 'string' && icon !== '' && !icon.includes('/') ? { title, icon } : { title },
  };
}

/** Keep a page reference navigable when its opt-in block tool is absent. */
function pageReferenceFallback(
  id: string,
  text: string,
  hasTool?: (tool: NotionHostTool) => boolean
): Mapped {
  const url = notionPageUrl(id);

  if (hasTool?.('bookmark') !== false) {
    return { tool: 'bookmark', data: { url, ...(text.length > 0 ? { title: text } : {}) } };
  }

  return { tool: 'paragraph', data: { text: `<a href="${escapeAttr(url)}">${text || PAGE_REFERENCE_FALLBACK}</a>` } };
}

/** Parse JSON, returning `null` instead of throwing on malformed input. */
function safeJsonParse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/** Map a Notion bookmark to the Blok bookmark tool (or a text fallback). */
function mapBookmark(
  props: Record<string, unknown>,
  format: Record<string, unknown>,
  text: string
): Mapped {
  const url = firstHttpUrl(props.link);

  if (url === null) {
    return { tool: 'paragraph', data: { text } };
  }

  const data: Record<string, unknown> = { url };
  const bookmarkTitle = plainText(props.title);
  const description = plainText(props.description);

  if (bookmarkTitle.length > 0) {
    data.title = bookmarkTitle;
  }

  if (description.length > 0) {
    data.description = description;
  }

  if (typeof format.bookmark_cover === 'string') {
    data.image = format.bookmark_cover;
  }

  if (typeof format.bookmark_icon === 'string') {
    data.favicon = format.bookmark_icon;
  }

  return { tool: 'bookmark', data };
}

/**
 * Map a Notion image/file to the Blok image/file tool when it has a usable
 * http(s) URL.  Notion-uploaded media uses `attachment:` refs that require auth
 * and carry no loadable URL, so those fall back to a filename paragraph.
 */
function mapMediaFile(
  tool: 'image' | 'file',
  props: Record<string, unknown>,
  format: Record<string, unknown>,
  text: string,
  id: string
): Mapped {
  const url = firstHttpUrl(props.source, format.display_source);

  if (url === null) {
    return attachmentFallback(id, props, text);
  }

  if (tool === 'image') {
    const data: Record<string, unknown> = { url };
    const alignment = mediaAlignment(format.block_alignment);

    if (alignment !== null) {
      data.alignment = alignment;
    }

    Object.assign(data, captionFields(props.caption));

    const alt = plainText(props.alt_text);

    if (alt.length > 0) {
      data.alt = alt;
    }

    const crop = mapImageCrop(format.image_edit_metadata);

    if (crop !== null) {
      data.crop = crop;
    }

    return { tool: 'image', data };
  }

  const data: Record<string, unknown> = { url };
  const fileName = plainText(props.title);

  if (fileName.length > 0) {
    data.fileName = fileName;
  }

  Object.assign(data, captionFields(props.caption));

  return { tool: 'file', data };
}

/** A left/right block alignment (the default `center` is omitted), else `null`. */
function mediaAlignment(value: unknown): 'left' | 'right' | null {
  return value === 'left' || value === 'right' ? value : null;
}

/** A visible plain-text caption as block-data fields, or `{}` when absent. */
function captionFields(caption: unknown): Record<string, unknown> {
  const text = plainText(caption);

  return text.length > 0 ? { caption: text, captionVisible: true } : {};
}

/**
 * Convert a Notion percent-space crop region (`{x,y,width,height,unit:'%'}`) to
 * Blok's `{x,y,w,h[,shape]}` (same percent space — a key rename). A full-frame
 * crop is a no-op and is skipped; a non-`None` mask becomes a crop shape.
 */
function mapImageCrop(meta: unknown): Record<string, unknown> | null {
  if (meta === null || typeof meta !== 'object') {
    return null;
  }

  const crop = (meta as { crop?: unknown }).crop;

  if (crop === null || typeof crop !== 'object') {
    return null;
  }

  const { x, y, width, height, unit } = crop as Record<string, unknown>;

  if (unit !== '%' || typeof x !== 'number' || typeof y !== 'number' || typeof width !== 'number' || typeof height !== 'number') {
    return null;
  }

  // A full-frame crop changes nothing — don't emit it.
  if (x === 0 && y === 0 && width === 100 && height === 100) {
    return null;
  }

  const result: Record<string, unknown> = { x, y, w: width, h: height };
  const mask = (meta as { mask?: unknown }).mask;

  if (mask === 'circle' || mask === 'ellipse') {
    result.shape = mask;
  }

  return result;
}

/** Map a Notion video to an embed (provider match) or a direct video block. */
function mapVideo(props: Record<string, unknown>, format: Record<string, unknown>, text: string, id: string): Mapped {
  const url = firstHttpUrl(props.source, format.display_source);

  if (url === null) {
    return attachmentFallback(id, props, text);
  }

  const embed = resolveEmbed(url);

  if (embed !== null) {
    return embed;
  }

  const data: Record<string, unknown> = { url };
  const alignment = mediaAlignment(format.block_alignment);

  if (alignment !== null) {
    data.alignment = alignment;
  }

  Object.assign(data, captionFields(props.caption));

  return { tool: 'video', data };
}

/**
 * Map a Notion service-embed block (drive, tweet, gist, figma, codepen…) to a
 * resolved embed (provider match) or a bookmark carrying the live URL.
 */
function mapEmbedOrBookmark(props: Record<string, unknown>, format: Record<string, unknown>, text: string): Mapped {
  const url = firstHttpUrl(props.source, format.display_source);

  if (url === null) {
    return { tool: 'paragraph', data: { text } };
  }

  return resolveEmbed(url) ?? { tool: 'bookmark', data: { url } };
}

/** Map a Notion heading to a Blok header, preserving its toggleable state. */
function mapHeader(text: string, level: number, format: Record<string, unknown> | undefined): Mapped {
  // Notion's clipboard record-map carries only whether a heading is toggleable,
  // not its per-instance collapsed state, so toggle headings default to open.
  return format?.toggleable === true
    ? { tool: 'header', data: { text, level, isToggleable: true } }
    : { tool: 'header', data: { text, level } };
}

/**
 * Map a Notion audio block to the Blok audio tool when it has a usable http(s)
 * URL. Notion-uploaded audio uses `attachment:` refs with no loadable URL, so
 * those fall back to a Notion-link bookmark (like image/file/video).
 */
function mapAudio(props: Record<string, unknown>, format: Record<string, unknown>, text: string, id: string): Mapped {
  const url = firstHttpUrl(props.source, format.display_source);

  if (url === null) {
    return attachmentFallback(id, props, text);
  }

  const data: Record<string, unknown> = { url };
  const fileName = plainText(props.title);

  if (fileName.length > 0) {
    // `title` is the player's visible label; `fileName` drives the download name.
    data.title = fileName;
    data.fileName = fileName;
  }

  return { tool: 'audio', data };
}

/** Resolve a URL against the embed registry into Blok embed data, or `null`. */
function resolveEmbed(url: string): Mapped | null {
  const match = matchEmbedService(url);

  if (match === null) {
    return null;
  }

  return { tool: 'embed', data: { service: match.service, source: url, embed: match.embedUrl, kind: match.kind } };
}

/** First candidate that resolves to an http(s) URL (string or rich-text array). */
function firstHttpUrl(...candidates: unknown[]): string | null {
  for (const candidate of candidates) {
    const raw = typeof candidate === 'string' ? candidate : plainText(candidate);
    const trimmed = raw.trim();

    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed;
    }
  }

  return null;
}

/** Whether a Notion `checked` property (`[["Yes"|"No"]]`) is checked. */
function isChecked(checked: unknown): boolean {
  return Array.isArray(checked) && Array.isArray(checked[0]) && checked[0][0] === 'Yes';
}

/** Pre-built lower-cased display-name → language-id lookup for code blocks. */
const LANGUAGE_BY_NAME = new Map(LANGUAGES.map((l) => [l.name.toLowerCase(), l.id]));

/** Map a Notion `language` property (`[["JavaScript"]]`) to a Blok language id. */
function mapLanguage(language: unknown): string {
  if (!Array.isArray(language) || !Array.isArray(language[0]) || typeof language[0][0] !== 'string') {
    return DEFAULT_LANGUAGE;
  }

  return LANGUAGE_BY_NAME.get(language[0][0].toLowerCase()) ?? DEFAULT_LANGUAGE;
}

/** Concatenate a rich-text array into raw plain text (no escaping, no markup). */
function plainText(title: unknown): string {
  if (!Array.isArray(title)) {
    return '';
  }

  return title.map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join('');
}

function richText(title: unknown, byId?: Map<string, NotionValue>): string {
  if (!Array.isArray(title)) {
    return '';
  }

  return title.map((seg) => segmentHtml(seg, byId)).join('');
}

/** Convert one rich-text segment `[text, [[flag, …args], …]]` to HTML. */
function segmentHtml(segment: unknown, byId?: Map<string, NotionValue>): string {
  if (!Array.isArray(segment)) {
    return '';
  }

  const raw = typeof segment[0] === 'string' ? segment[0] : '';
  const annotations = Array.isArray(segment[1]) ? segment[1] : [];

  // Colour flags ('h') collapse into ONE <mark>; content flags replace the
  // placeholder glyph: 'e' equation, 'p' page mention, 'd' date, 'u' user
  // mention. Every other flag wraps the resulting content from the inside out.
  const contentFlags = ['e', 'p', 'd', 'u'];
  const isColour = (a: unknown): boolean => Array.isArray(a) && a[0] === 'h';
  const isContent = (a: unknown): boolean => Array.isArray(a) && contentFlags.includes(a[0] as string);
  const inner = annotations
    .filter((a) => !isColour(a) && !isContent(a))
    .reduce<string>((html, annotation) => wrapMark(annotation, html), segmentContent(raw, annotations, byId));
  const style = buildColourStyle(annotations.filter(isColour));

  return style.length > 0 ? `<mark style="${style}">${inner}</mark>` : inner;
}

/** Equation and page flags replace Notion's placeholder glyph. */
function segmentContent(raw: string, annotations: unknown[], byId?: Map<string, NotionValue>): string {
  const latex = flagArg(annotations, 'e');

  if (latex !== null) {
    return `<code>${escapeHtml(latex)}</code>`;
  }

  const pageId = flagArg(annotations, 'p');

  if (pageId !== null) {
    return pageMentionContent(pageId, raw, byId);
  }

  const date = dateArg(annotations);

  if (date !== null) {
    return escapeHtml(formatNotionDate(date));
  }

  // A user mention ('u'), or a malformed date mention ('d' with a missing /
  // non-object arg), carries no renderable content — drop it rather than leak
  // the raw placeholder glyph.
  if (hasFlag(annotations, 'u') || hasFlag(annotations, 'd')) {
    return '';
  }

  // Soft line breaks (Shift+Enter) live as literal `\n` in the segment text; a
  // raw newline collapses to a space as innerHTML, so each becomes a `<br>` to
  // keep multi-line text from flattening onto one line. (Code blocks keep real
  // newlines: they read text via `plainText`, never this rich-text path.)
  return newlinesToBr(escapeHtml(raw));
}

/** The string argument of the first `[flag, arg, …]` annotation, or `null`. */
function flagArg(annotations: unknown[], flag: string): string | null {
  for (const annotation of annotations) {
    if (Array.isArray(annotation) && annotation[0] === flag && typeof annotation[1] === 'string') {
      return annotation[1];
    }
  }

  return null;
}

/** Whether any annotation carries the given flag. */
function hasFlag(annotations: unknown[], flag: string): boolean {
  return annotations.some((annotation) => Array.isArray(annotation) && annotation[0] === flag);
}

/** The object argument of an inline date (`'d'`) annotation, or `null`. */
function dateArg(annotations: unknown[]): Record<string, unknown> | null {
  for (const annotation of annotations) {
    if (Array.isArray(annotation) && annotation[0] === 'd' && isPlainObject(annotation[1])) {
      return annotation[1];
    }
  }

  return null;
}

/** Whether a value is a non-null, non-array object. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Format a Notion inline date object to plain text. Blok has no inline date
 * pill, so a single date, a date+time, or a range render as text.
 */
function formatNotionDate(date: Record<string, unknown>): string {
  const part = (dateKey: string, timeKey: string): string => {
    const day = typeof date[dateKey] === 'string' ? date[dateKey] : '';
    const time = typeof date[timeKey] === 'string' ? date[timeKey] : '';

    if (day.length === 0) {
      return '';
    }

    return time.length > 0 ? `${day} ${time}` : day;
  };

  return [part('start_date', 'start_time'), part('end_date', 'end_time')].filter((p) => p.length > 0).join(' → ');
}

/**
 * The canonical Notion URL for a block/page id. Notion's share URLs use the id
 * with dashes stripped; `www.notion.so/<id>` resolves regardless of workspace.
 */
function notionPageUrl(id: string): string {
  return `https://www.notion.so/${id.replace(/-/g, '')}`;
}

/**
 * Fallback for uploaded media (image / video / audio / file / pdf) whose binary
 * is NOT on the clipboard: Notion exports private attachments as
 * `attachment:<uuid>:<filename>` references with no fetchable URL, in BOTH the
 * JSON and HTML flavours. Rather than drop the block to a bare filename
 * paragraph, emit a bookmark to the block's Notion location so it is not
 * silently lost and the user can open the source to re-download the file. The
 * filename becomes the bookmark title.
 */
function attachmentFallback(id: string, props: Record<string, unknown>, text: string): Mapped {
  const fileName = text.length > 0 ? text : attachmentName(props.source);
  const data: Record<string, unknown> = { url: notionPageUrl(id) };

  if (fileName.length > 0) {
    data.title = fileName;
  }

  return { tool: 'bookmark', data };
}

/** Extract the human filename from an `attachment:<uuid>:<filename>` source. */
function attachmentName(source: unknown): string {
  const firstSegment: unknown = Array.isArray(source) ? source[0] : undefined;
  const first: unknown = Array.isArray(firstSegment) ? firstSegment[0] : undefined;

  if (typeof first !== 'string') {
    return '';
  }

  const match = /^attachment:[^:]+:(.+)$/.exec(first);

  if (match === null) {
    return '';
  }

  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function pageMentionContent(pageId: string, _raw: string, _byId?: Map<string, NotionValue>): string {
  return `<a ${PAGE_REFERENCE_ATTR}="${escapeAttr(pageId)}">${PAGE_REFERENCE_FALLBACK}</a>`;
}

/** A parsed Notion colour token: a preset name applied as text or background. */
interface NotionColour {
  mode: 'text' | 'bg';
  name: string;
}

/**
 * Parse a Notion colour token (`orange`, `gray_background`, `default`) into a
 * preset name + mode, or `null` for the no-colour `default` token.
 */
function parseNotionColour(token: unknown): NotionColour | null {
  if (typeof token !== 'string' || token.length === 0 || token === 'default') {
    return null;
  }

  const suffix = '_background';
  const colour: NotionColour = token.endsWith(suffix)
    ? { mode: 'bg', name: token.slice(0, -suffix.length) }
    : { mode: 'text', name: token };

  // `default` / `default_background` mean "no tint" — surface as no colour.
  return colour.name === 'default' ? null : colour;
}

/** Build a `<mark>` style string from one or more Notion colour flags. */
function buildColourStyle(colourFlags: unknown[]): string {
  const colours = colourFlags
    .map((flag) => parseNotionColour(Array.isArray(flag) ? flag[1] : undefined))
    .filter((colour): colour is NotionColour => colour !== null);
  const text = colours.find((colour) => colour.mode === 'text');
  const background = colours.find((colour) => colour.mode === 'bg');
  const parts: string[] = [];

  if (text) {
    parts.push(`color: ${colorVarName(text.name, 'text')}`);
  }

  if (background) {
    parts.push(`background-color: ${colorVarName(background.name, 'bg')}`);
  }

  return parts.join('; ');
}

/** The set of colour preset names Blok recognises (its callout/marker palette). */
const BLOK_COLOR_NAMES = new Set(COLOR_PRESETS.map((preset) => preset.name));

/**
 * Map a Notion `block_color` to callout `{ textColor, backgroundColor }` names.
 * Names outside Blok's preset palette collapse to `null`: the callout tool
 * builds `var(--blok-color-<name>-…)` from the name verbatim, so an unrecognised
 * name yields an undefined custom property that silently drops the colour AND
 * the callout's border. Notion's palette already aligns with Blok's, so this is
 * a safety clamp rather than a remap.
 */
function parseBlockColor(token: unknown): { textColor: string | null; backgroundColor: string | null } {
  const colour = parseNotionColour(token);

  if (colour === null || !BLOK_COLOR_NAMES.has(colour.name)) {
    return { textColor: null, backgroundColor: null };
  }

  return colour.mode === 'text'
    ? { textColor: colour.name, backgroundColor: null }
    : { textColor: null, backgroundColor: colour.name };
}

/** Wrap inner HTML with the Blok inline tag for a single Notion mark flag. */
function wrapMark(annotation: unknown, inner: string): string {
  if (!Array.isArray(annotation)) {
    return inner;
  }

  switch (annotation[0]) {
    case 'b':
      return `<b>${inner}</b>`;
    case 'i':
      return `<i>${inner}</i>`;
    case 's':
      return `<s>${inner}</s>`;
    case 'c':
      return `<code>${inner}</code>`;
    case '_':
      return `<u>${inner}</u>`;
    case 'a': {
      const href = safeHref(annotation[1]);

      return href === null ? inner : `<a href="${escapeAttr(href)}">${inner}</a>`;
    }
    default:
      // 'h' (colour), 'e' (equation) and 'p' (page mention) are handled before
      // wrapping (in segmentHtml / segmentContent), not here.
      return inner;
  }
}

/**
 * Validate a link href against a scheme allow-list, returning the trimmed URL
 * or `null` for dangerous schemes (`javascript:`, `data:`, `vbscript:`…).
 * A malicious Notion clipboard payload could otherwise smuggle a script URI
 * into `data.text`, which the link tool's sanitizer preserves verbatim.
 */
function safeHref(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }

  const trimmed = raw.trim();

  // http(s), mailto, tel, and relative/anchor links only.
  return /^(?:https?:|mailto:|tel:|#|\/|\.\/|\.\.\/)/i.test(trimmed) ? trimmed : null;
}

/** Escape `&`, `<`, `>` for HTML text content. */
function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Replace literal line breaks (`\n`, `\r\n`, `\r`) with `<br>`. Run AFTER HTML
 * escaping so the inserted tags are not themselves escaped.
 */
function newlinesToBr(html: string): string {
  return html.replace(/\r\n?|\n/g, '<br>');
}

/** Escape a string for use inside a double-quoted HTML attribute. */
function escapeAttr(text: string): string {
  return escapeHtml(text).replace(/"/g, '&quot;');
}
