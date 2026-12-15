/**
 * @module Tools
 * Re-exports all built-in tools for easy importing.
 *
 * @example
 * // Import specific tools
 * import { Paragraph, Header, List, Toggle, Bold, Italic, Link, Marker } from '@bloklabs/core/tools';
 *
 * // Use in Blok configuration (flat config style)
 * new Blok({
 *   tools: {
 *     paragraph: Paragraph,
 *     header: { class: Header, levels: [1, 2, 3] },
 *     list: List,
 *     bold: Bold,
 *     italic: Italic,
 *     link: Link,
 *   }
 * });
 */

// Block tools
export { Paragraph } from './paragraph';
export { Header } from './header';
export { ListItem as List } from './list';
export { Table } from './table';
export { ToggleItem as Toggle } from './toggle';
export { CalloutTool as Callout } from './callout';
export { DatabaseTool as Database } from './database';
export { DatabaseRowTool as DatabaseRow } from './database-row';
export { DatabaseCommentTool as DatabaseComment } from './database-comment';
export { DividerTool as Divider } from './divider';
export { SpacerTool as Spacer } from './spacer';
export { TableOfContentsTool as TableOfContents } from './table-of-contents';
export { Quote } from './quote';
export { CodeTool as Code } from './code';
export { MathTool as BlockEquation } from './math';
export { ImageTool as Image } from './image';
export { FileTool as File } from './file';
export { AudioTool as Audio } from './audio';
export { VideoTool as Video } from './video';
export { ColumnList } from './column-list';
export { Column } from './column';
export { Columns } from './columns';
export { TabsTool } from './tabs';
export { TabTool } from './tab';
export { Tabs } from './tabs-group';
export { Embed } from './link/embed';
export { Bookmark } from './link/bookmark';
export { PageTool as Page } from './page';
export { PageLink } from './page-link';
export { BreadcrumbTool as Breadcrumb } from './breadcrumb';

// Embed-registry lookup. The registry itself stays private — these two are the
// whole contract a host needs to turn a stored legacy URL into exactly the
// `{ service, embed, kind }` a live paste would have produced.
export { matchEmbedService, buildEmbedUrl } from './link/registry';
export type { EmbedMatch, EmbedServiceType } from './link/registry';

// Lets a host warm the callout emoji picker's lazy data before any callout exists.
// Not from './callout/emoji-picker': core import()s the picker, and esbuild then
// ships a statically imported lazy target in every consumer bundle.
export { preloadEmojiData } from '../components/utils/emoji/emoji-prefetch';

// Tool-authoring helpers
export { defineTool } from './define-tool';
export { mountChildBlocks } from './nested-blocks';
export { isBlockType } from './is-block-type';
export { blocksOfType } from './blocks-of-type';

// Inline tools
export { BoldInlineTool as Bold } from '../components/inline-tools/inline-tool-bold';
export { ItalicInlineTool as Italic } from '../components/inline-tools/inline-tool-italic';
export { LinkInlineTool as Link } from '../components/inline-tools/inline-tool-link';
export { ConvertInlineTool as Convert } from '../components/inline-tools/inline-tool-convert';
export { MarkerInlineTool as Marker } from '../components/inline-tools/inline-tool-marker';
export { UnderlineInlineTool as Underline } from '../components/inline-tools/inline-tool-underline';
export { StrikethroughInlineTool as Strikethrough } from '../components/inline-tools/inline-tool-strikethrough';
export { CodeInlineTool as InlineCode } from '../components/inline-tools/inline-tool-code';
export { EquationInlineTool as Equation } from '../components/inline-tools/inline-tool-equation';
export { ClearFormatInlineTool as ClearFormat } from '../components/inline-tools/inline-tool-clear-format';
export { SupSubInlineTool as SupSub } from '../components/inline-tools/inline-tool-sup-sub';
// Opt-in: a host registers it as `annotation`. Not in defaultInlineTools.
export { AnnotationInlineTool as Annotation } from '../components/inline-tools/inline-tool-annotation';

// Default tools configuration for convenience
// Note: inlineToolbar defaults to true, so it doesn't need to be specified
export const defaultBlockTools = {
  paragraph: { preserveBlank: true },
  header: {},
  list: {},
  table: {},
  toggle: {},
  callout: {},
  database: {},
  'database-row': {},
  'database-comment': {},
  divider: {},
  spacer: {},
  table_of_contents: {},
  quote: {},
  code: { inlineToolbar: false },
  math: { inlineToolbar: false },
  image: {},
  file: {},
  audio: {},
  video: {},
  column_list: {},
  column: {},
  tabs: {},
  tab: {},
  embed: {},
  bookmark: {},
} as const;

// Key order mirrors INLINE_TOOL_ORDER (minus the internal convertTo) so this
// list reads the way the toolbar renders. The toolbar sorts by that constant
// regardless, so a stray order here changes nothing but the reading.
export const defaultInlineTools = {
  marker: {},
  bold: {},
  italic: {},
  underline: {},
  clearFormat: {},
  link: {},
  strikethrough: {},
  inlineCode: {},
  equation: {},
  supSub: {},
} as const;
