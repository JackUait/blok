import type { BlockIconName } from './block-icons';

export interface ToolRef {
  /** The key the tool is registered under, and the `type` of its saved blocks. */
  tool: string;
  /** The tool's export in the bundle's tools entry. */
  exportName: string;
}

export interface BuiltInBlock extends ToolRef {
  /** `tool` is also the block's key under home.blocksCard.blocks. */
  icon: BlockIconName;
}

/**
 * The blocks a writer can add, in the order the card shows them. The card's
 * big number is this list's length.
 */
export const BUILT_IN_BLOCKS: readonly BuiltInBlock[] = [
  { tool: 'paragraph', exportName: 'Paragraph', icon: 'IconText20' },
  { tool: 'header', exportName: 'Header', icon: 'IconH120' },
  { tool: 'list', exportName: 'List', icon: 'IconListBulleted20' },
  { tool: 'table', exportName: 'Table', icon: 'IconTable20' },
  { tool: 'toggle', exportName: 'Toggle', icon: 'IconToggleList20' },
  { tool: 'callout', exportName: 'Callout', icon: 'IconCallout20' },
  { tool: 'database', exportName: 'Database', icon: 'IconDatabase20' },
  { tool: 'divider', exportName: 'Divider', icon: 'IconMinus20' },
  { tool: 'spacer', exportName: 'Spacer', icon: 'IconSpacer20' },
  { tool: 'table_of_contents', exportName: 'TableOfContents', icon: 'IconTableOfContents20' },
  { tool: 'quote', exportName: 'Quote', icon: 'IconQuote20' },
  { tool: 'code', exportName: 'Code', icon: 'IconCodeBlock20' },
  { tool: 'image', exportName: 'Image', icon: 'IconImage20' },
  { tool: 'column_list', exportName: 'ColumnList', icon: 'IconColumns20' },
  { tool: 'tabs', exportName: 'TabsTool', icon: 'IconTabs20' },
  { tool: 'embed', exportName: 'Embed', icon: 'IconGlobe20' },
  { tool: 'bookmark', exportName: 'Bookmark', icon: 'IconBookmark20' },
  { tool: 'page', exportName: 'Page', icon: 'IconPage20' },
  { tool: 'page-link', exportName: 'PageLink', icon: 'IconPageLink20' },
  { tool: 'file', exportName: 'File', icon: 'IconFile20' },
  { tool: 'audio', exportName: 'Audio', icon: 'IconMusic20' },
  { tool: 'video', exportName: 'Video', icon: 'IconVideo20' },
];

/** Registered in the editor but not listed: Database, Columns and Tabs save their parts as these. */
export const CHILD_TOOLS: readonly ToolRef[] = [
  { tool: 'database-row', exportName: 'DatabaseRow' },
  { tool: 'database-comment', exportName: 'DatabaseComment' },
  { tool: 'column', exportName: 'Column' },
  { tool: 'tab', exportName: 'TabTool' },
];
