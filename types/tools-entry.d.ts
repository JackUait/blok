/**
 * Type definitions for @bloklabs/core/tools entry point
 * Re-exports all built-in tools for easy importing
 */

import { BlockToolConstructable } from './tools/block-tool';
import { InlineToolConstructable } from './tools/inline-tool';

// Tool-authoring helpers: bind a tool class to a type-checked settings object.
export { defineTool, ExtractToolConfig } from './tools/define-tool';

/**
 * Reconciles a container block's child holders into its own child container.
 *
 * This is the reconciler every first-party container tool (toggle, callout,
 * column, column_list) and every framework block adapter runs from `rendered()`
 * — call it from your own container tool so nested children behave identically.
 * It is idempotent and cheap: run it on every render.
 *
 * What it does per child, in order:
 * - already a direct child of `container` — left alone;
 * - stranded in a nested container that ENCLOSES `container` — reclaimed, and
 *   inserted at its model position rather than appended last. Core anchors a
 *   newly inserted first child as the container block's DOM *sibling*, so
 *   without this the child renders one level out — permanently, when the
 *   container's slot had not been created yet at insert time;
 * - inside `previousSlot` — reclaimed the same way. Pass the slot your block
 *   mounted into last time when it has been replaced (a slot removed on
 *   collapse takes the holders with it);
 * - inside any other nested container (a sibling container, or deeper inside
 *   this one) — left alone, so containers never steal each other's holders;
 * - anywhere else (detached, or at the document root) — mounted at its model
 *   position.
 * @example
 * class MyCard {
 *   rendered() {
 *     mountChildBlocks(this.slot, this.api.blocks.getChildren(this.blockId));
 *   }
 * }
 * @param container - the element child holders belong in. Mark it with
 *   `data-blok-nested-blocks` so the rest of the editor treats it as a
 *   container.
 * @param children - the container block's children in model order, e.g. from
 *   `api.blocks.getChildren(blockId)`.
 * @param previousSlot - the slot this block mounted into before `container`,
 *   if it has been replaced.
 */
export function mountChildBlocks(
  container: HTMLElement,
  children: { holder: HTMLElement }[],
  previousSlot?: Element | null,
): void;

/**
 * Starts loading the data the built-in callout emoji picker needs, so its
 * first open does not wait on the network.
 *
 * The picker loads its emoji list (and, for non-English locales, translated
 * emoji names) lazily. Editable callouts already start this on their own once
 * the page is idle. Call this earlier, for example after login or on a route
 * change, to have the data ready before any callout is on screen.
 *
 * Safe to call many times: each load runs once and is shared. A failed load
 * stays silent and is retried the next time the picker opens. Not needed when
 * you pass your own `emojiPicker` in the Callout config.
 * @example
 * import { preloadEmojiData } from '@bloklabs/core/tools';
 *
 * preloadEmojiData('ru');
 * @param locale - the Blok locale code the editor runs in, e.g. `'ru'` or
 *   `'zh-TW'` (not `'auto'`). Defaults to `'en'`, which loads no translations.
 *   A code without emoji translations loads the emoji list only.
 */
export function preloadEmojiData(locale?: string): void;

// Block tools published as declare-classes: each name is both the runtime
// value and the instance type, with a single construct signature so
// `class Custom extends Tool {}` compiles (no TS2510).
export { Paragraph, ParagraphConstructorOptions, ParagraphConstructable } from './tools/paragraph';
export { Header, HeaderConstructorOptions, HeaderConstructable } from './tools/header';
export { List, ListConstructorOptions, ListConstructable } from './tools/list';
export { Table, TableConstructorOptions, TableConstructable } from './tools/table';
export { Toggle, ToggleConstructorOptions, ToggleConstructable } from './tools/toggle';
export { Divider, DividerConstructorOptions, DividerConstructable } from './tools/divider';
export { Spacer, SpacerConstructorOptions, SpacerConstructable } from './tools/spacer';
export { TableOfContents, TableOfContentsConstructorOptions } from './tools/table-of-contents';
export { Callout, CalloutConstructorOptions, CalloutConstructable } from './tools/callout';
export { Quote, QuoteConstructorOptions, QuoteConstructable } from './tools/quote';
export { ColumnList, ColumnListConstructorOptions, ColumnListConstructable } from './tools/column-list';
export { Column, ColumnConstructorOptions, ColumnConstructable } from './tools/column';
export { TabsTool, TabsConstructorOptions } from './tools/tabs';
export { TabTool, TabConstructorOptions } from './tools/tab';
export { Database, DatabaseConstructorOptions } from './tools/database';
// DatabaseRow is the block tool class, distinct from the DatabaseRow row-shape interface in types/tools/database.d.ts
export { DatabaseRow, DatabaseRowConstructorOptions } from './tools/database-row';
export { DatabaseComment, DatabaseCommentConstructorOptions, DatabaseCommentData, DatabaseCommentMention, DatabaseCommentAttachment } from './tools/database-comment';
export { Image, ImageConstructorOptions } from './tools/image';
export { File, FileConstructorOptions } from './tools/file';
export { Audio, AudioConstructorOptions } from './tools/audio';
export { Video, VideoConstructorOptions } from './tools/video';
export { Code, CodeConstructorOptions } from './tools/code';
export { Embed, EmbedConstructorOptions } from './tools/embed';
export { Bookmark, BookmarkConstructorOptions } from './tools/bookmark';
export { Page, PageConstructorOptions } from './tools/page';
export { PageLink, PageLinkConstructorOptions } from './tools/page-link';
export { Breadcrumb, BreadcrumbConstructorOptions } from './tools/breadcrumb';
export { BlockEquation, BlockEquationConstructorOptions } from './tools/math';
/**
 * Columns group manifest: a single registration handle that expands to the
 * `column_list` and `column` block tools. Register as `tools: { columns: Columns }`.
 */
export const Columns: BlockToolConstructable & {
  readonly provides: { readonly [blockType: string]: BlockToolConstructable };
};
/**
 * Tabs group manifest: a single registration handle that expands to the
 * `tabs` and `tab` block tools. Register as `tools: { tabs: Tabs }`.
 */
export const Tabs: BlockToolConstructable & {
  readonly provides: { readonly [blockType: string]: BlockToolConstructable };
};

// Re-export data and config types for convenience
export { HeaderData, HeaderToolData, HeaderConfig } from './tools/header';
export { ParagraphData, ParagraphToolData, ParagraphConfig } from './tools/paragraph';
export { ListData, ListToolData, ListConfig, ListStyle } from './tools/list';
export { TableData, TableConfig, CellContent } from './tools/table';
export { ToggleData, ToggleToolData, ToggleConfig } from './tools/toggle';
export { DividerData } from './tools/divider';
export { SpacerData } from './tools/spacer';
export { TableOfContentsData } from './tools/table-of-contents';
export { CalloutData, CalloutConfig } from './tools/callout';
export { QuoteData, QuoteToolData } from './tools/quote';
export { DatabaseData, DatabaseConfig, DatabaseAdapter, DatabaseViewConfig, DatabaseRowData, ViewPropertySetting, ViewCalculation, CalculationFn, LoadLimit, OpenPagesIn, DatabaseViewSettingKey } from './tools/database';
export { ImageData, ImageConfig, ImageUploader, ImageAlignment, ImageSize, ImageFrame, ImageCrop, ImageCropShape, ImageRotation, ImageFilterPreset, ImageFilterDefinition, ImageAdjust } from './tools/image';
export { FileData, FileConfig, FileUploader, FileUploadContext, FileUploadResult } from './tools/file';
export { AudioData, AudioConfig, AudioUploader, AudioUploadContext, AudioAlignment } from './tools/audio';
export { VideoData, VideoConfig, VideoUploader, VideoUploadContext, VideoAlignment } from './tools/video';
export { CodeData } from './tools/code';
export { EmbedData, EmbedKind, EmbedAlignment, EmbedMatch, EmbedServiceType } from './tools/embed';
// Embed-registry lookup for migrating stored links; the registry data stays private.
export { matchEmbedService, buildEmbedUrl } from './tools/embed';
export { BookmarkData, BookmarkConfig, BookmarkMeta } from './tools/bookmark';
export { PageData, PageConfig, PageCreateInit, PageCreateResult, PageInfo, PageIcon, PageCover, PageCache, PageSearchResult, PageTrashed, PageView } from './tools/page';
export { PageLinkData } from './tools/page-link';
export { BreadcrumbData } from './tools/breadcrumb';
export { MathData } from './tools/math';
export { MediaSource } from './tools/media-source';
export { MediaUploadError, MediaUploadErrorCode, UploadErrorHandler } from './tools/upload-error';
export { ColumnListData } from './tools/column-list';
export { ColumnData } from './tools/column';
export { TabsData } from './tools/tabs';
export { TabData } from './tools/tab';

// ---------------------------------------------------------------------------
// Block type → data registry (#10)
// ---------------------------------------------------------------------------

import { LooseOutputData, OutputBlockData, OutputData } from './data-formats/output-data';
import { ParagraphData as _ParagraphData } from './tools/paragraph';
import { HeaderData as _HeaderData } from './tools/header';
import { ListData as _ListData } from './tools/list';
import { TableData as _TableData } from './tools/table';
import { ToggleData as _ToggleData } from './tools/toggle';
import { CalloutData as _CalloutData } from './tools/callout';
import { QuoteData as _QuoteData } from './tools/quote';
import { DividerData as _DividerData } from './tools/divider';
import { SpacerData as _SpacerData } from './tools/spacer';
import { TableOfContentsData as _TableOfContentsData } from './tools/table-of-contents';
import { CodeData as _CodeData } from './tools/code';
import { DatabaseData as _DatabaseData, DatabaseRowData as _DatabaseRowData } from './tools/database';
import { DatabaseCommentData as _DatabaseCommentData } from './tools/database-comment';
import { ImageData as _ImageData } from './tools/image';
import { FileData as _FileData } from './tools/file';
import { AudioData as _AudioData } from './tools/audio';
import { VideoData as _VideoData } from './tools/video';
import { ColumnListData as _ColumnListData } from './tools/column-list';
import { ColumnData as _ColumnData } from './tools/column';
import { TabsData as _TabsData } from './tools/tabs';
import { TabData as _TabData } from './tools/tab';
import { EmbedData as _EmbedData } from './tools/embed';
import { BookmarkData as _BookmarkData } from './tools/bookmark';
import { PageData as _PageData } from './tools/page';
import { PageLinkData as _PageLinkData } from './tools/page-link';
import { BreadcrumbData as _BreadcrumbData } from './tools/breadcrumb';
import { MathData as _MathData } from './tools/math';

/**
 * Registry mapping a block's saved `type` string to the shape of its `data`.
 *
 * This is the type→data link the saved-data surface otherwise lacks: without
 * it, `OutputBlockData['data']` is `Record<string, unknown>` and every read
 * site re-implements a `block.type === 'x'` check plus a `data as XData` cast.
 * {@link isBlockType} narrows off this map so those casts disappear.
 *
 * Rich text fields are typed `RichText`. That holds for documents saved by
 * this version or converted with `migrateToRichText`. An older stored
 * document can still hold HTML strings there.
 *
 * The interface is **augmentable** — register a custom tool's data shape via
 * declaration merging and {@link isBlockType} will narrow to it:
 *
 * @example
 * declare module '@bloklabs/core/tools' {
 *   interface BlokBlockDataMap {
 *     'my-widget': { widgetId: string };
 *   }
 * }
 */
export interface BlokBlockDataMap {
  paragraph: _ParagraphData;
  header: _HeaderData;
  list: _ListData;
  table: _TableData;
  toggle: _ToggleData;
  callout: _CalloutData;
  quote: _QuoteData;
  divider: _DividerData;
  spacer: _SpacerData;
  table_of_contents: _TableOfContentsData;
  code: _CodeData;
  database: _DatabaseData;
  'database-row': _DatabaseRowData;
  'database-comment': _DatabaseCommentData;
  image: _ImageData;
  file: _FileData;
  audio: _AudioData;
  video: _VideoData;
  column_list: _ColumnListData;
  column: _ColumnData;
  tabs: _TabsData;
  tab: _TabData;
  embed: _EmbedData;
  bookmark: _BookmarkData;
  page: _PageData;
  'page-link': _PageLinkData;
  breadcrumb: _BreadcrumbData;
  math: _MathData;
}

/**
 * Type guard narrowing a saved block to a known block type, so its `data` is
 * typed via {@link BlokBlockDataMap} instead of `Record<string, unknown>`.
 * Rich text is `RichText` for docs saved by this version or after
 * `migrateToRichText`. Convert an older stored document first.
 *
 * @example
 * for (const block of editor.save().then(d => d.blocks)) {
 *   if (isBlockType(block, 'header')) {
 *     block.data.level; // number — no cast
 *   }
 * }
 *
 * @param block - a saved block (e.g. from `editor.save()`).
 * @param type - a registered block type (a {@link BlokBlockDataMap} key).
 * @returns `true` when `block.type === type`, narrowing `block.data`.
 */
export function isBlockType<K extends keyof BlokBlockDataMap>(
  block: OutputBlockData,
  type: K,
): block is OutputBlockData<K, BlokBlockDataMap[K]>;

/**
 * Collects every saved block of a given type from a document, typing each
 * result's `data` via {@link BlokBlockDataMap} instead of
 * `Record<string, unknown>`. The null-tolerant, collection counterpart of
 * {@link isBlockType} — replaces the `(data?.blocks ?? []).filter(...)` +
 * `data as XData` cast every feature re-does. Narrows off the augmentable
 * registry, so custom tools registered via declaration merging are typed too.
 * Rich text is `RichText` for docs saved by this version or after
 * `migrateToRichText`. Convert an older stored document first.
 *
 * @example
 * const headers = blocksOfType(editor.save(), 'header');
 * headers[0].data.level; // number — no cast
 *
 * @param data - a saved document (e.g. from `editor.save()`); nullish tolerated.
 * @param type - a registered block type (a {@link BlokBlockDataMap} key).
 * @returns the matching blocks, with `data` typed for `type`.
 */
export function blocksOfType<K extends keyof BlokBlockDataMap>(
  data: OutputData | LooseOutputData | null | undefined,
  type: K,
): Array<OutputBlockData<K, BlokBlockDataMap[K]>>;

// Inline tools
export const Bold: InlineToolConstructable;
export const Italic: InlineToolConstructable;
export const Link: InlineToolConstructable;
export const Convert: InlineToolConstructable;
export const Marker: InlineToolConstructable;
export const Strikethrough: InlineToolConstructable;
export const Underline: InlineToolConstructable;
export const InlineCode: InlineToolConstructable;
export const Equation: InlineToolConstructable;
/**
 * The "Note" inline tool: attaches a plain-text note and an optional subtitle
 * to a phrase. Opt-in — register it as `annotation`; it is not in
 * `defaultInlineTools`.
 */
export const Annotation: InlineToolConstructable;

/** Config of the {@link Annotation} tool. */
export interface AnnotationConfig {
  /** Pre-fills the subtitle line of a new hint. */
  defaultSubtitle?: string;
}
export const ClearFormat: InlineToolConstructable;
export const SupSub: InlineToolConstructable;

/**
 * Default block tools configuration
 */
export const defaultBlockTools: {
  readonly paragraph: { readonly preserveBlank: true };
  readonly header: {};
  readonly list: {};
  readonly table: {};
  readonly toggle: {};
  readonly callout: {};
  readonly database: {};
  readonly 'database-row': {};
  readonly 'database-comment': {};
  readonly divider: {};
  readonly spacer: {};
  readonly table_of_contents: {};
  readonly quote: {};
  readonly code: { readonly inlineToolbar: false };
  readonly math: { readonly inlineToolbar: false };
  readonly image: {};
  readonly file: {};
  readonly audio: {};
  readonly video: {};
  readonly column_list: {};
  readonly column: {};
  readonly tabs: {};
  readonly tab: {};
  readonly embed: {};
  readonly bookmark: {};
};

/**
 * Default inline tools configuration
 */
export const defaultInlineTools: {
  readonly bold: {};
  readonly italic: {};
  readonly link: {};
  readonly marker: {};
  readonly strikethrough: {};
  readonly underline: {};
  readonly inlineCode: {};
  readonly equation: {};
  readonly supSub: {};
};
