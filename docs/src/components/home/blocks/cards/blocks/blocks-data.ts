import type { BlockIconName } from './block-icons';

export interface BuiltInBlock {
  /** The tool's key in Blok's `defaultBlockTools`, and its key under home.blocksCard.blocks. */
  tool: string;
  icon: BlockIconName;
}

/**
 * Every block Blok ships, in the order the card shows them. The card's big
 * number is this list's length. blocks-data.test.ts fails when the list and
 * Blok's own `defaultBlockTools` differ.
 */
export const BUILT_IN_BLOCKS: readonly BuiltInBlock[] = [
  { tool: 'paragraph', icon: 'IconText20' },
  { tool: 'header', icon: 'IconH120' },
  { tool: 'list', icon: 'IconListBulleted20' },
  { tool: 'table', icon: 'IconTable20' },
  { tool: 'toggle', icon: 'IconToggleList20' },
  { tool: 'callout', icon: 'IconCallout20' },
  { tool: 'database', icon: 'IconDatabase20' },
  { tool: 'database-row', icon: 'IconDatabase20' },
  { tool: 'database-comment', icon: 'IconDatabase20' },
  { tool: 'divider', icon: 'IconMinus20' },
  { tool: 'spacer', icon: 'IconSpacer20' },
  { tool: 'table_of_contents', icon: 'IconTableOfContents20' },
  { tool: 'quote', icon: 'IconQuote20' },
  { tool: 'code', icon: 'IconCodeBlock20' },
  { tool: 'image', icon: 'IconImage20' },
  { tool: 'column_list', icon: 'IconColumns20' },
  { tool: 'column', icon: 'IconColumns20' },
  { tool: 'tabs', icon: 'IconTabs20' },
  { tool: 'tab', icon: 'IconTabs20' },
  { tool: 'embed', icon: 'IconGlobe20' },
  { tool: 'bookmark', icon: 'IconBookmark20' },
  { tool: 'file', icon: 'IconFile20' },
  { tool: 'audio', icon: 'IconMusic20' },
  { tool: 'video', icon: 'IconVideo20' },
];
