/** `new`: arrived with the newest release. Turn these into `ready` when the release after it is cut. */
export type FeatureStatus = 'ready' | 'new';

export interface RoadmapFeature {
  title: string;
  text: string;
  status: FeatureStatus;
  /** The app has to connect something before this works. */
  needsSetup?: boolean;
}

export interface RoadmapArea {
  id: string;
  title: string;
  features: RoadmapFeature[];
}

export interface ComingFeature {
  title: string;
  text: string;
  status: 'building' | 'planned';
}

export interface Comparison {
  title: string;
  blok: string;
  notion: string;
  /** Notion's own public page that says so. */
  source: string;
}

export const COMING: ComingFeature[] = [
  { title: 'Faster long pages', text: 'Typing, undo and sync stay quick in very long documents.', status: 'building' },
  { title: 'Lighter reading pages', text: 'People who only read no longer download the editing code.', status: 'building' },
  { title: 'Comments on text and blocks', text: 'Today only database rows have comments.', status: 'planned' },
  { title: 'Synced blocks', text: 'The same block in several places. Edit one and all change.', status: 'planned' },
];

export const COMPARISONS: Comparison[] = [
  { title: 'Table cells', blok: 'Lists, images, toggles and code inside a cell', notion: 'Inline content only, in simple tables', source: 'https://developers.notion.com/guides/data-apis/notion-flavored-markdown' },
  { title: 'Interface languages', blok: '69', notion: '22 options', source: 'https://www.notion.com/help/change-your-language' },
  { title: 'Right-to-left text in tables', blok: 'Detected inside table cells', notion: 'Not auto-detected in simple tables', source: 'https://www.notion.com/help/change-your-language' },
  { title: 'Offline in a web browser', blok: 'Edits are kept through a reload, once your app sets it up', notion: 'Needs the desktop or mobile app', source: 'https://www.notion.com/help/use-pages-offline' },
];

export const AREAS: RoadmapArea[] = [
  {
    id: 'writing',
    title: 'Writing',
    features: [
      { title: 'Text and six heading levels', text: 'Titles in six sizes. Any heading can fold the text under it.', status: 'ready' },
      { title: 'Lists, to-dos and toggles', text: 'Bulleted, numbered and to-do lists, plus lines that open and close.', status: 'ready' },
      { title: 'Quotes and callouts', text: 'A callout is a colored box with an icon that holds other blocks.', status: 'ready' },
      { title: 'Code blocks', text: 'Highlighted code, with Blok guessing the language. LaTeX and Mermaid show as a preview.', status: 'ready' },
      { title: 'Text styles', text: 'Bold, italic, underline, strikethrough, code, superscript, subscript and nine colors.', status: 'ready' },
      { title: 'Formulas in a sentence', text: 'Write math in the middle of a line.', status: 'ready' },
      { title: 'Notes on a phrase', text: 'A dotted underline that opens a short note.', status: 'ready' },
      { title: 'Markdown as you type', text: 'Type # or ** and get a heading or bold text.', status: 'ready' },
      { title: 'Emoji', text: 'Type a colon and a name, or browse the picker.', status: 'ready' },
      { title: 'Table of contents', text: 'A live list of headings that marks the part being read.', status: 'ready' },
      { title: 'Block equation', text: 'A formula on its own line.', status: 'new' },
      { title: 'Dates in text', text: 'Type @today to add a date you can change later.', status: 'new' },
      { title: 'People in text', text: 'Mention a person with @ and see their card.', status: 'new', needsSetup: true },
      { title: 'To-do owner and due date', text: 'A task shows who does it and by when.', status: 'new', needsSetup: true },
    ],
  },
  {
    id: 'editing',
    title: 'Moving and editing',
    features: [
      { title: 'The / menu', text: 'Search and insert any block, with a small picture of each.', status: 'ready' },
      { title: 'Turn into', text: 'Change a block to another type and keep its content.', status: 'ready' },
      { title: 'Drag and drop', text: 'Move blocks by the handle. Hold Option or Alt to copy.', status: 'ready' },
      { title: 'Select across blocks', text: 'Select text through several blocks, or draw a box around them.', status: 'ready' },
      { title: 'Undo and redo', text: 'Steps back through text, moves and structure.', status: 'ready' },
      { title: 'Find and replace', text: 'Also looks inside closed toggles.', status: 'ready' },
      { title: 'Links to a block', text: 'Copy an address that opens the page at that block.', status: 'ready' },
      { title: 'Style many blocks at once', text: 'One shortcut makes every selected block bold or colored.', status: 'new' },
      { title: 'Suggested blocks', text: 'The last four blocks you used come first in the / menu.', status: 'new' },
    ],
  },
  {
    id: 'layout',
    title: 'Tables and layout',
    features: [
      { title: 'Blocks inside table cells', text: 'Cells hold lists, images, toggles and code.', status: 'ready' },
      { title: 'Merge and split cells', text: 'Join cells into one, or take them apart.', status: 'ready' },
      { title: 'Cell colors and alignment', text: 'Color cells and align them left, center or right.', status: 'ready' },
      { title: 'Paste a grid into cells', text: 'Copy cells from another table straight into the ones you pick.', status: 'ready' },
      { title: 'Wide tables', text: 'Scroll to the page edge, fit to width, or open full screen.', status: 'ready' },
      { title: 'Columns', text: 'Put two to five columns side by side and drag to resize.', status: 'ready' },
      { title: 'Tabs', text: 'Sections behind tabs, across the top or down the side.', status: 'ready' },
      { title: 'Nine alignment spots', text: 'Top, middle and bottom too.', status: 'new' },
    ],
  },
  {
    id: 'media',
    title: 'Images, video and files',
    features: [
      { title: 'Image editor', text: 'Crop, rotate, straighten, adjust light and add ready looks.', status: 'ready' },
      { title: 'Draw on images', text: 'Pen, highlighter, text, arrows, shapes, spotlight and magnifier.', status: 'ready' },
      { title: 'Video player', text: 'Speed, loop, theater and picture-in-picture.', status: 'ready' },
      { title: 'Audio player', text: 'A drawn waveform with a cover, or one compact row.', status: 'ready' },
      { title: 'File previews', text: 'Read PDF, Word, Excel, PowerPoint, Markdown and code without a download.', status: 'ready' },
      { title: 'Embeds', text: 'YouTube, Figma, Google Docs, Spotify and more than 100 other services.', status: 'ready' },
      { title: 'Bookmarks', text: 'A link becomes a card with a title, text and picture.', status: 'ready', needsSetup: true },
      { title: 'Full-width images', text: 'Stretch a picture across the page.', status: 'new' },
    ],
  },
  {
    id: 'databases',
    title: 'Databases',
    features: [
      { title: '11 views', text: 'Table, board, gallery, list, calendar, timeline, chart, feed, form, map and dashboard.', status: 'ready' },
      { title: '24 property types', text: 'From text, dates and people to relations, rollups, formulas and buttons.', status: 'ready' },
      { title: 'Filters, sorts and groups', text: 'Nest filters, sort by several columns, group and sub-group.', status: 'ready' },
      { title: 'Every row is a page', text: 'Open it at the side, in the center or full page.', status: 'ready' },
      { title: 'Templates and starters', text: 'Start rows from a template, or a whole database from 21 ready ones.', status: 'ready' },
      { title: 'Sub-items and dependencies', text: 'Rows inside rows, and arrows between tasks that shift dates together.', status: 'ready' },
      { title: 'Comments on rows', text: 'Threads, replies, mentions and resolve.', status: 'ready' },
      { title: 'Simple automations', text: 'When a page is added or edited, set a property.', status: 'ready' },
      { title: 'CSV in and out', text: 'Import, merge and export.', status: 'ready' },
      { title: 'Drop files on a view', text: 'Files become rows, or fill a Files cell.', status: 'new' },
      { title: 'Edit rows from another document', text: 'Change linked rows where you see them.', status: 'new', needsSetup: true },
    ],
  },
  {
    id: 'pages',
    title: 'Pages',
    features: [
      { title: 'Pages inside pages', text: 'Nest a page, or link to one that exists.', status: 'ready', needsSetup: true },
      { title: 'Page title, icon and cover', text: 'A header above the text.', status: 'ready' },
      { title: 'Page peek', text: 'Hover a page link to see what is inside.', status: 'ready', needsSetup: true },
      { title: 'Turn a block into a page', text: 'A line of text becomes a page of its own.', status: 'new', needsSetup: true },
      { title: 'Breadcrumbs', text: 'See where a page sits and browse from there.', status: 'new', needsSetup: true },
      { title: 'Drop into another page', text: 'Drag a block onto a page link to move it there.', status: 'new', needsSetup: true },
    ],
  },
  {
    id: 'together',
    title: 'Working together',
    features: [
      { title: 'Live editing', text: 'Everyone edits the same document and sees each other’s cursors.', status: 'ready', needsSetup: true },
      { title: 'Undo only your own changes', text: 'Your undo never takes back someone else’s work.', status: 'ready' },
      { title: 'Offline edits', text: 'Unsent edits survive a reload and are sent later.', status: 'ready', needsSetup: true },
      { title: 'Version history data', text: 'List, compare and restore versions. Your app draws the screen.', status: 'ready', needsSetup: true },
      { title: 'Access control', text: 'Your app decides who can open and edit each document.', status: 'ready', needsSetup: true },
      { title: 'Change access without a disconnect', text: 'Give or take away editing while the page stays open.', status: 'new', needsSetup: true },
    ],
  },
  {
    id: 'ai',
    title: 'AI and agents',
    features: [
      { title: 'Ask AI', text: 'Write and edit from a prompt. You see changes as they land and can discard them.', status: 'ready', needsSetup: true },
      { title: 'Any model', text: '27 named providers, plus anything that speaks the OpenAI format.', status: 'ready', needsSetup: true },
      { title: 'MCP server', text: 'AI agents open, read and edit documents. For Node, .NET, Go and Rust.', status: 'ready' },
      { title: 'Your own agent', text: 'An API to write into the page, stop halfway and undo.', status: 'ready' },
    ],
  },
  {
    id: 'inout',
    title: 'In and out',
    features: [
      { title: 'Saved as JSON', text: 'Typed blocks you can store, search and check.', status: 'ready' },
      { title: 'Paste from anywhere', text: 'Notion, Google Docs, Word, Excel, ChatGPT and Gemini.', status: 'ready' },
      { title: 'Markdown and HTML, both ways', text: 'With a report of anything that could not be kept.', status: 'ready' },
      { title: 'Show pages without the editor', text: 'Turn saved data into HTML, also on a server.', status: 'ready' },
      { title: 'Move from Editor.js', text: 'Converts saved documents and helps change your code.', status: 'ready' },
    ],
  },
  {
    id: 'access',
    title: 'Look, language and access',
    features: [
      { title: '69 languages', text: 'Ten of them read right to left.', status: 'ready' },
      { title: 'Light and dark', text: 'Follows the system, or your app.', status: 'ready' },
      { title: 'Your colors', text: 'Restyle Blok with CSS variables.', status: 'ready' },
      { title: 'Screen readers and less motion', text: 'Actions are spoken, and motion follows the system setting.', status: 'ready' },
      { title: 'High contrast', text: 'Stronger colors for people who need them.', status: 'new' },
      { title: 'Phone editing', text: 'A tool bar over the keyboard, pull-up menus and drag by touch.', status: 'new' },
    ],
  },
  {
    id: 'stack',
    title: 'Your stack',
    features: [
      { title: 'React, Vue and Angular', text: 'Official components, or plain JavaScript without a framework.', status: 'ready' },
      { title: 'Your own blocks', text: 'Build blocks and text tools with typed settings.', status: 'ready' },
      { title: 'Servers', text: 'For .NET, Go and Rust, in Docker, or started with npx.', status: 'ready' },
      { title: 'Upload helpers', text: 'S3, R2, Supabase, Cloudinary or your own address.', status: 'ready', needsSetup: true },
      { title: 'Svelte and Solid', text: 'Official components for Svelte 5 and Solid 2 and 1.9.', status: 'new' },
    ],
  },
];
