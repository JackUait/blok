/** Block tools by the name saved data uses, then by their export in tools.mjs. */
const BLOCKS = {
  paragraph: 'Paragraph',
  header: 'Header',
  list: 'List',
  quote: 'Quote',
  callout: 'Callout',
  code: 'Code',
  toggle: 'Toggle',
};

const MORE_BLOCKS = {
  table: 'Table',
  database: 'Database',
  'database-row': 'DatabaseRow',
  'database-comment': 'DatabaseComment',
  divider: 'Divider',
  table_of_contents: 'TableOfContents',
  image: 'Image',
  video: 'Video',
  audio: 'Audio',
  file: 'File',
  bookmark: 'Bookmark',
  tabs: 'TabsTool',
  tab: 'TabTool',
  column_list: 'ColumnList',
  column: 'Column',
};

const INLINE = {
  bold: 'Bold',
  italic: 'Italic',
  underline: 'Underline',
  strikethrough: 'Strikethrough',
  inlineCode: 'InlineCode',
  equation: 'Equation',
  supSub: 'SupSub',
  link: 'Link',
  marker: 'Marker',
  clearFormat: 'ClearFormat',
};

export const TOOL_EXPORTS: string[] = [...Object.values(BLOCKS), ...Object.values(MORE_BLOCKS), ...Object.values(INLINE)];

export type ToolList = Record<string, Record<string, unknown>>;

/** Without this an empty line between two paragraphs is dropped on save. */
const PARAGRAPH = { preserveBlank: true };

const pick = (tools: Record<string, unknown>, names: Record<string, string>): ToolList =>
  Object.fromEntries(Object.entries(names).map(([key, name]) => [key, { class: tools[name] }]));

/** The same set and settings as `allTools` in Blok's full bundle, which the site build leaves out. */
export const tryTools = (tools: Record<string, unknown>): ToolList => {
  const blocks = pick(tools, BLOCKS);

  Object.entries(blocks).forEach(([key, tool]) => {
    tool.inlineToolbar = key !== 'code';
  });
  blocks.paragraph.config = PARAGRAPH;

  return { ...blocks, ...pick(tools, INLINE) };
};

/** Every block a demo shows. Demos are read-only, so they need no inline tools. */
export const demoTools = (tools: Record<string, unknown>, database: Record<string, unknown>): ToolList => {
  const blocks = pick(tools, { ...BLOCKS, ...MORE_BLOCKS });

  blocks.paragraph.config = PARAGRAPH;
  blocks.database.config = database;

  return blocks;
};
