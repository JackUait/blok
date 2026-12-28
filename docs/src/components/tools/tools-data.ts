// docs/src/components/tools/tools-data.ts

export type ToolType = 'block' | 'inline';

export interface ToolConfigOption {
  option: string;
  type: string;
  default: string;
  description: string;
}

export interface ToolSection {
  id: string;          // e.g. 'paragraph' — used as anchor and testid
  exportName: string;  // exact export name in src/tools/index.ts
  type: ToolType;
  title: string;
  description: string;
  importExample: string;
  configOptions: ToolConfigOption[];
  saveDataShape: string;   // TypeScript interface as code string
  saveDataExample: string; // JSON example as code string
  usageExample: string;
}

export const TOOL_SECTIONS: ToolSection[] = [
  // ── Block Tools ───────────────────────────────────────────────────────────
  {
    id: 'paragraph',
    exportName: 'Paragraph',
    type: 'block',
    title: 'Paragraph',
    description:
      'The default text block. It supports rich inline formatting: bold, italic, links and colour. Empty top-level paragraphs are left out of the saved output unless `preserveBlank` is enabled. Empty paragraphs nested inside another block (callout, toggle, column, …) are always kept.',
    importExample: `import { Paragraph } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'placeholder',
        type: 'string',
        default: '"Write something or press / to select a tool" (localised)',
        description: 'Placeholder text shown when the block is empty and focused.',
      },
      {
        option: 'preserveBlank',
        type: 'boolean',
        default: 'false',
        description:
          'When true, empty paragraph blocks are kept in the saved output. There is one exception. A document that holds a single empty block of the default tool always saves as `blocks: []`, whatever this option says.',
      },
      {
        option: 'styles.size',
        type: 'string',
        default: 'undefined',
        description: 'Custom CSS font-size override (e.g. "18px", "1.25rem").',
      },
      {
        option: 'styles.lineHeight',
        type: 'string',
        default: 'undefined',
        description: 'Custom CSS line-height override (e.g. "1.8", "28px").',
      },
      {
        option: 'styles.marginTop',
        type: 'string',
        default: 'undefined',
        description: 'Custom CSS margin-top override (e.g. "12px", "0.75rem").',
      },
      {
        option: 'styles.marginBottom',
        type: 'string',
        default: 'undefined',
        description: 'Custom CSS margin-bottom override.',
      },
    ],
    saveDataShape: `interface ParagraphData {
  text: RichText;           // Runs of text with marks:
                            // [{ "text": "Hello " }, { "text": "world", "marks": { "bold": true } }]
                            // The tool class itself reads and writes HTML (ParagraphToolData)
  textColor?: string;       // Block colour preset, present when set
  backgroundColor?: string; // Block background colour preset, present when set
}`,
    saveDataExample: `{
  "id": "abc123",
  "type": "paragraph",
  "data": {
    "text": [{ "text": "Hello " }, { "text": "world", "marks": { "bold": true } }]
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Paragraph } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    paragraph: {
      class: Paragraph,
      placeholder: 'Start writing…',
      preserveBlank: false,
    },
  },
});`,
  },
  {
    id: 'header',
    exportName: 'Header',
    type: 'block',
    title: 'Header',
    description:
      'Heading blocks from H1 to H6. It supports several toolbox entries, one per heading level, and keyboard shortcuts (# ## ### etc.).\n\nEvery level also has an optional toggle that collapses and expands its children. The toolbox lists "Toggle heading 1" through "Toggle heading 6", reachable with the markdown shortcuts `>#` through `>######`.\n\nConverting an existing block into a toggle heading adopts its section: use "Turn into" or `blocks.convert` with `isToggleable: true`. Every following sibling becomes a child of the new toggle, up to the next heading of the same or higher rank. This matches Notion.',
    importExample: `import { Header } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'placeholder',
        type: 'string',
        default: 'level name (e.g. "Heading 2", localised)',
        description: 'Placeholder text shown in an empty heading block.',
      },
      {
        option: 'levels',
        type: 'number[]',
        default: '[1,2,3,4,5,6]',
        description: 'Restrict which heading levels are available. A pasted or loaded heading whose level is not in the list takes the nearest allowed level, and the deeper one on a tie. With `[1, 2, 3, 4]`, H5 and H6 become level 4, as in Notion.',
      },
      {
        option: 'defaultLevel',
        type: 'number',
        default: '2',
        description: 'The heading level used when inserting a new header block.',
      },
      {
        option: 'levelOverrides',
        type: 'Record<number, { tag?, name?, size?, marginTop?, marginBottom? }>',
        default: '{}',
        description: 'Per-level overrides for HTML tag, display name, or CSS values.',
      },
      {
        option: 'shortcuts',
        type: 'Record<number, string>',
        default: 'undefined',
        description:
          'Custom markdown prefixes per heading level. If omitted, the default markdown prefixes (#, ## …) are used. Pass an empty object {} to disable the plain heading prefixes.\n\nThe toggle-heading prefixes (`>#` … `>######`) are matched separately and are always active. You cannot configure or disable them here, and they still respect `levels`.',
      },
      {
        option: 'anchorIds',
        type: 'boolean | (text: string, blockId: string) => string',
        default: 'undefined',
        description:
          'Opt-in text-derived anchor ids on rendered headings.\n\n- true uses the built-in slugifier.\n  - It keeps Unicode letters/digits and letter case, strips punctuation and zero-width chars, and joins words with hyphens, e.g. «Обучайте команду» → id "Обучайте-команду".\n- A function lets you generate ids yourself (empty string = no id).\n\nIds stay in sync on text edits and survive level changes. A heading that carries its own data.anchor keeps that instead. Cross-block duplicate dedup is out of scope, so consumers dedup themselves.',
      },
    ],
    saveDataShape: `interface HeaderData {
  text: RichText;           // Heading text as segments (HeaderToolData holds HTML)
  level: number;            // 1–6
  isToggleable?: boolean;   // true when the heading has toggle (collapse/expand)
  textColor?: string;       // Block colour preset, present when set
  backgroundColor?: string; // Block background colour preset, present when set
  anchor?: string;          // Anchor id for in-document links, present when set
}`,
    saveDataExample: `{
  "id": "def456",
  "type": "header",
  "data": {
    "text": [{ "text": "Getting Started" }],
    "level": 2
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Header } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    header: {
      class: Header,
      levels: [1, 2, 3],
      defaultLevel: 2,
      placeholder: 'Enter a heading',
    },
  },
});`,
  },
  {
    id: 'list',
    exportName: 'List',
    type: 'block',
    title: 'List',
    description:
      'Bulleted, numbered, and to-do (checklist) lists with unlimited nesting. Each list item is a separate block. The toolbox shows three entries by default, one for each style. You can convert items between styles with "Turn into" in the block menu.',
    importExample: `import { List } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'defaultStyle',
        type: '"unordered" | "ordered" | "checklist"',
        default: '"unordered"',
        description: 'The list style used when inserting a new list block.',
      },
      {
        option: 'styles',
        type: 'ListStyle[]',
        default: '["unordered","ordered","checklist"]',
        description: 'Restrict which list styles "Turn into" offers.',
      },
      {
        option: 'toolboxStyles',
        type: 'ListStyle[]',
        default: 'all styles',
        description: 'Restrict which list styles appear as separate toolbox entries.',
      },
      {
        option: 'itemColor',
        type: 'string',
        default: 'undefined',
        description: 'Custom CSS color for list item text (e.g. "#3b82f6").',
      },
      {
        option: 'itemSize',
        type: 'string',
        default: 'undefined',
        description: 'Custom CSS font-size for list items (e.g. "18px", "1.25rem").',
      },
    ],
    saveDataShape: `interface ListData {
  text: RichText;     // Item text as segments (ListToolData holds HTML)
  style: 'unordered' | 'ordered' | 'checklist'; // List type
  checked?: boolean;  // Checklist check state
  start?: number;     // First number for ordered lists (root items only); omitted when 1
  depth?: number;     // Nesting depth; omitted for root items (depth 0)
}`,
    saveDataExample: `{
  "id": "ghi789",
  "type": "list",
  "data": {
    "text": [{ "text": "First item" }],
    "style": "unordered"
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { List } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    list: {
      class: List,
      defaultStyle: 'unordered',
    },
  },
});`,
  },
  {
    id: 'table',
    exportName: 'Table',
    type: 'block',
    title: 'Table',
    description:
      'A full-featured table block. Each cell contains its own block editor. A cell accepts any block type except `header`, `table` and `column_list`, which are always restricted inside cells.\n\nThe tool supports merging and splitting cells. That uses `colspan`/`rowspan`, and covered cells are recorded as `mergedInto`.\n- You also get heading rows, heading columns and column resizing.\n- Cell background and text colours are supported too.\n- So are row and column add and delete controls, and copy and paste.\n\nThe block settings menu holds a text density switch, either compact or comfortable.',
    importExample: `import { Table } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'rows',
        type: 'number',
        default: '3',
        description: 'Initial number of rows when a new table is inserted.',
      },
      {
        option: 'cols',
        type: 'number',
        default: '3',
        description: 'Initial number of columns when a new table is inserted.',
      },
      {
        option: 'withHeadings',
        type: 'boolean',
        default: 'false',
        description: 'Whether the first row is styled as a heading row by default.',
      },
      {
        option: 'withHeadingColumn',
        type: 'boolean',
        default: 'false',
        description: 'Whether the first column is styled as a heading column by default.',
      },
      {
        option: 'stretched',
        type: 'boolean',
        default: 'false',
        description: 'When true, the table spans the full editor width by default.',
      },
      {
        option: 'restrictedTools',
        type: 'string[]',
        default: '[]',
        description: 'Additional tool names to prevent from being inserted into table cells.',
      },
    ],
    saveDataShape: `interface TableData {
  withHeadings: boolean;       // First row is a heading row
  withHeadingColumn: boolean;  // First column is a heading column
  stretched?: boolean;
  content: CellContent[][];    // 2D array of cell content
  colWidths?: number[];        // Column widths in pixels
  initialColWidth?: number;    // Per-column width in px captured at creation; new columns get initialColWidth / 2
  textSize?: 'compact' | 'comfortable'; // Cell text density; omitted = 'compact' (small text)
}

// Each cell:
interface CellContent {
  blocks: string[];    // IDs of child blocks in this cell
  id?: string;         // Column id, the same on every cell of the column; minted on load when missing
  rowId?: string;      // Row id, the same on every cell of the row; minted on load when missing
  color?: string;      // Cell background colour
  textColor?: string;  // Cell text colour
  placement?: CellPlacement; // 9-way vertical+horizontal alignment (e.g. 'top-left', 'middle-center')
  colspan?: number;    // Columns this cell spans (origin cells only)
  rowspan?: number;    // Rows this cell spans (origin cells only)
  mergedInto?: [number, number]; // Set when covered by a merge; origin cell at [row, col]
}`,
    saveDataExample: `{
  "id": "jkl012",
  "type": "table",
  "data": {
    "withHeadings": true,
    "withHeadingColumn": false,
    "content": [
      [{ "blocks": ["block1"] }, { "blocks": ["block2"] }],
      [{ "blocks": ["block3"] }, { "blocks": ["block4"] }]
    ]
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Table } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    table: {
      class: Table,
      rows: 3,
      cols: 3,
      withHeadings: true,
    },
  },
});`,
  },
  {
    id: 'toggle',
    exportName: 'Toggle',
    type: 'block',
    title: 'Toggle',
    description:
      'A collapsible toggle block with a clickable arrow. Child blocks are nested inside the toggle and hidden when it is collapsed.\n\nYou toggle it by clicking the arrow icon, or programmatically through the public Block API: `api.blocks.getById(id)?.call("expand")` / `.call("collapse")`. Toggle headings (Header blocks with `isToggleable: true`) accept the same two commands. These are string-addressed commands routed through `BlockAPI.call()`. They are not declared as methods on the exported tool classes.\n\nThe open or collapsed state is personal. Each browser remembers it for itself, and it is never saved. A toggle starts collapsed, except for the person who just created it.',
    importExample: `import { Toggle } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'placeholder',
        type: 'string',
        default: '"Toggle"',
        description: 'Placeholder text shown in an empty toggle block.',
      },
    ],
    saveDataShape: `interface ToggleData {
  text: RichText; // Toggle title as segments (ToggleToolData holds HTML)
}`,
    saveDataExample: `{
  "id": "mno345",
  "type": "toggle",
  "data": {
    "text": [{ "text": "Click to expand" }]
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Toggle } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    toggle: {
      class: Toggle,
      placeholder: 'Toggle heading…',
    },
  },
});`,
  },

  {
    id: 'callout',
    exportName: 'Callout',
    type: 'block',
    title: 'Callout',
    description:
      'A container block for highlighted content with an emoji icon. It supports customisable text and background colours via a colour picker. In the emoji picker, category buttons show their names after a brief hover or on keyboard focus.\n\nChild blocks are nested inside the callout. It is useful for tips, warnings, notes, and other call-to-action content.\n\nEnter adds a line inside the panel. Pressing it again on the empty last line leaves the callout, so the blank line becomes the paragraph below instead of padding the panel out.\n\nThe picker loads its emoji list only when first needed. Editable callouts start that load on their own once the page is idle. To have it ready earlier, call `preloadEmojiData(locale)` from `@bloklabs/core/tools`, for example after login: `preloadEmojiData(\'ru\')`.\n\nThe locale is optional and defaults to `\'en\'`. Calling it more than once is safe. You don\'t need it if you pass your own `emojiPicker`.',
    importExample: `import { Callout } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'emojiPicker',
        type: '(onSelect: (emoji: string) => void) => void',
        default: 'undefined',
        description:
          'Custom emoji picker handler that replaces the built-in picker. Call `onSelect` with the chosen emoji, or "" to clear.',
      },
    ],
    saveDataShape: `interface CalloutData {
  emoji: string;             // Emoji character (e.g. "💡")
  textColor: string | null;  // Colour preset name, or null for default
  backgroundColor: string | null; // Colour preset name, or null for default
}`,
    saveDataExample: `{
  "id": "pqr678",
  "type": "callout",
  "data": {
    "emoji": "💡",
    "textColor": null,
    "backgroundColor": "yellow"
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Callout } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    callout: {
      class: Callout,
    },
  },
});`,
  },

  {
    id: 'database',
    exportName: 'Database',
    type: 'block',
    title: 'Database',
    description:
      'A multi-view database block supporting board (Kanban) and list views. It stores a schema of typed properties (text, select, multiSelect, date, checkbox, etc.) and view configurations. Rows are stored as child `database-row` blocks.\n\nIt supports grouping, drag-and-drop reordering, inline editing, and an optional backend sync adapter. (`sorts` and `filters` are persisted in the view config but are not applied yet.)\n\nDeleting a property moves it to `deletedProperties`, a map keyed by property id. Its row values stay in the rows.\n\nA database made from the toolbox saves an empty map from the start. An older database gets the key on its first delete. Until then, two people deleting at the same moment can keep only one of the two deletes. The other property is then gone with no entry, as before this map existed.\n\nCall these through `block.call(name, { propertyId })`:\n\n- `restoreProperty` brings it back with its values. If another property took its name meanwhile, it gets a " N" suffix.\n- `deletePropertyPermanently` removes the entry and strips its values from every row.\n\nEach one is a single undo step. A locked database refuses a delete, a restore and a permanent delete. So does a linked view with Lock views on.\n\nViews keep their filters, sorts and columns on a deleted property. They use them again after a restore.\n\nA dashboard view (`type: \'dashboard\'`) shows widgets in rows: charts, numbers, tables and lists. Each widget is a view of its own. Its `dashboardViewId` names its dashboard, so it gets no tab. The dashboard\'s `dashboard.rows` holds the layout. Deleting a dashboard deletes its widget views.',
    importExample: `import { Database } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'adapter',
        type: 'DatabaseAdapter',
        default: 'undefined',
        description:
          'Optional backend sync adapter for persisting schema, row, and view changes to an external data source.',
      },
      {
        option: 'peekPush',
        type: "number | 'all'",
        default: '320',
        description:
          'How far the page moves aside when a row opens in a side peek, in px. The page keeps its width. The part the peek still covers scrolls sideways.\n\n`\'all\'` moves it as far as the window allows. People using the editor cannot change it.',
      },
      {
        option: 'phoneRowPage',
        type: "'window' | 'page'",
        default: "'window'",
        description:
          'Where a row\'s page opens on a phone, up to 650px wide.\n\n`\'window\'` lays it over the whole window. `\'page\'` puts it in the place of the blocks, so the bars of your app stay around it.',
      },
      {
        option: 'openFullPage',
        type: '(input: { databaseId: string; viewId: string }) => void',
        default: 'undefined',
        description:
          'Runs when someone clicks ⤢ "Open as full page" on an inline database. Use it to show the database on its own page in your app.\n\nWithout it, the database fills the editor and the URL gets `#<databaseId>?full`. Back returns, and a reload opens it again. Nothing in the document changes.',
      },
    ],
    saveDataShape: `interface DatabaseData {
  title?: string;                      // Database title
  schema: PropertyDefinition[];        // Column definitions (id, name, type, position, config)
  views: DatabaseViewConfig[];         // View configs. A dashboard widget is a view too:
                                       // its dashboardViewId names the dashboard, and it has no tab
  activeViewId: string;                // Currently active view ID
  fullPage?: boolean;                  // The database is a whole page; the page title is its title
  description?: string;               // Inline HTML under the title; shown only when fullPage is true
  deletedProperties?: Record<string, DeletedPropertyDefinition>; // Deleted properties by id:
                                       // PropertyDefinition plus deletedAt (epoch ms) and deletedBy (person id).
                                       // Absent until the first delete on databases made before it existed
}
// Rows are not stored here — they are child database-row blocks.`,
    saveDataExample: `{
  "id": "db001",
  "type": "database",
  "data": {
    "title": "Tasks",
    "schema": [
      { "id": "prop1", "name": "Name", "type": "title", "position": "a0" },
      { "id": "prop2", "name": "Status", "type": "select", "position": "a1" }
    ],
    "views": [
      {
        "id": "v1",
        "name": "Board",
        "type": "board",
        "position": "a0",
        "sorts": [],
        "filters": [],
        "visibleProperties": ["prop1", "prop2"]
      }
    ],
    "activeViewId": "v1"
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Database } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    // Also registers \`database-row\` (its rows) and \`database-comment\`
    // (comments on rows). Name either one yourself to replace it.
    database: {
      class: Database,
    },
  },
});`,
  },
  {
    id: 'database-row',
    exportName: 'DatabaseRow',
    type: 'block',
    title: 'Database Row',
    description:
      'An internal block tool that stores a single database row. It is not user-insertable: rows are created and managed by the parent Database block. Each row stores property values that conform to the parent database schema, plus a position string for ordering.\n\nA row\'s page body is its child blocks. The block menu\'s "Move to" lists these pages, with a search field. It moves the chosen blocks, with their children, to the end of the page body as one undo step. A row whose `pageId` points at a page in another document is not listed.',
    importExample: `import { DatabaseRow } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `interface DatabaseRowData {
  properties: Record<string, PropertyValue>; // Column values keyed by property ID
  position: string;                          // Fractional index for ordering
}
// PropertyValue = string | number | boolean | string[] | OutputData | null`,
    saveDataExample: `{
  "id": "row001",
  "type": "database-row",
  "data": {
    "properties": {
      "prop1": "My Task",
      "prop2": "In Progress"
    },
    "position": "a0"
  }
}`,
    usageExample: `// DatabaseRow is not inserted directly — it is created by the Database tool,
// and registering Database registers it too.
import { Database } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    database: { class: Database },
  },
});`,
  },
  {
    id: 'database-comment',
    exportName: 'DatabaseComment',
    type: 'block',
    title: 'Database Comment',
    description:
      'An internal block tool that stores one comment on a database row. It is not user-insertable and has no toolbox entry. A thread is a `database-comment` child of the row. Its replies are `database-comment` children of the thread.\n\nIt is an annotation, not page content. Blok hides its holder. Views, find, copy, select-all and the HTML, Markdown and plain-text exports skip it. Comment writes do not add undo steps.\n\nRegistering `database` registers this tool automatically. Naming `database-comment` yourself replaces it. A host `comments` hook in the database config replaces the built-in comments.',
    importExample: `import { DatabaseComment } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `interface DatabaseCommentData {
  text: string;          // Plain text, not HTML
  createdAt: number;     // Epoch ms when it was written
  authorId?: string;     // The writer, as the host's people directory knows them
  authorName?: string;   // The writer's display name when it was written
  propertyId?: string;   // Set on a thread about one cell: that property's id
  editedAt?: number;     // Epoch ms of the last edit
  resolved?: boolean;    // Set on a resolved thread
}
// A thread is a child of the row; its replies are children of the thread.`,
    saveDataExample: `{
  "id": "cmt001",
  "type": "database-comment",
  "parent": "row001",
  "data": {
    "text": "Can we ship this on Friday?",
    "createdAt": 1760745600000,
    "authorId": "u1",
    "authorName": "Ada",
    "propertyId": "prop2"
  }
}`,
    usageExample: `// DatabaseComment is not inserted directly. Registering Database
// registers it too, as \`database-comment\`.
import { Database } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    database: { class: Database },
  },
});`,
  },

  {
    id: 'divider',
    exportName: 'Divider',
    type: 'block',
    title: 'Divider',
    description:
      'A horizontal line separator. Renders a semantic `<hr>` element. It has no editable content or settings. You can insert it from the toolbox, or by typing `---` in an empty paragraph.',
    importExample: `import { Divider } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `interface DividerData {
  // Empty — dividers have no configurable properties.
}`,
    saveDataExample: `{
  "id": "div001",
  "type": "divider",
  "data": {}
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Divider } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    divider: {
      class: Divider,
    },
  },
});`,
  },

  {
    id: 'math',
    exportName: 'BlockEquation',
    type: 'block',
    title: 'Block equation',
    description:
      'A math equation on its own line, written in TeX and drawn with KaTeX, as in Notion. Click it, or press Enter while it is selected, to edit the source; the equation redraws as you type. A source that does not parse shows the KaTeX error. Copying it writes `$$` lines, and pasting `$$` Markdown or a Notion equation makes one.',
    importExample: `import { BlockEquation } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `interface MathData {
  latex: string; // the TeX source, without $$ around it
}`,
    saveDataExample: `{
  "id": "eq001",
  "type": "math",
  "data": { "latex": "E = mc^2" }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { BlockEquation } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    math: BlockEquation,
  },
});`,
  },

  {
    id: 'spacer',
    exportName: 'Spacer',
    type: 'block',
    title: 'Spacer',
    description:
      'An adjustable vertical gap. To resize it, drag either edge grip, or focus one and press ArrowUp/ArrowDown. Its main job is lining up content across sibling columns of unequal length, so it replaces piles of empty paragraphs. It is invisible in read-only mode.',
    importExample: `import { Spacer } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `interface SpacerData {
  height?: number; // Gap height in px, clamped to 38–600 (default 38)
}`,
    saveDataExample: `{
  "id": "spc001",
  "type": "spacer",
  "data": {
    "height": 120
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Spacer } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    spacer: {
      class: Spacer,
    },
  },
});`,
  },

  {
    id: 'table_of_contents',
    exportName: 'TableOfContents',
    type: 'block',
    title: 'Table of contents',
    description:
      'A list of the page\'s headings. Each entry links to its heading. Insert it from the toolbox, or type `/toc`.\n\nThe list is built from the page on the fly, so it is never saved. It updates as you add, rename, move, or delete headings. It shows headings at the top level and inside columns and callouts. It skips headings inside toggles, lists, and toggle headings. Entries are indented by heading level, and a skipped level does not add extra indent.\n\nClick an entry, or focus it and press Enter, to scroll to that heading. ArrowUp/ArrowDown, Home, and End move between entries. The entry for the section you are reading is marked with `aria-current="location"`.\n\nWith no headings, the block shows "Add headings to create a table of contents." It works in read-only mode. Pasting a table of contents from Notion creates this block. Markdown export drops it, since the headings export on their own.\n\n`blocksToHtml` (and the server\'s HTML export) renders it as a `<nav>` of links, built from the saved headings. It gives each listed heading an `id` so the links work: its `anchor` when it has one, else its block id. Each entry carries `data-depth`.',
    importExample: `import { TableOfContents } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `interface TableOfContentsData {
  textColor?: string;       // Colour preset name, absent for default
  backgroundColor?: string; // Colour preset name, absent for none
}`,
    saveDataExample: `{
  "id": "toc001",
  "type": "table_of_contents",
  "data": {
    "backgroundColor": "gray"
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { TableOfContents } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    table_of_contents: {
      class: TableOfContents,
    },
  },
});`,
  },

  {
    id: 'quote',
    exportName: 'Quote',
    type: 'block',
    title: 'Quote',
    description:
      'A blockquote with a left border accent. It supports two sizes, default and large. You switch between them in the block settings menu. Pasting a `<blockquote>` element automatically creates a quote block.',
    importExample: `import { Quote } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `interface QuoteData {
  text: RichText;                // Quote text as segments (QuoteToolData holds HTML)
  size: 'default' | 'large';    // Text size variant
}`,
    saveDataExample: `{
  "id": "qot001",
  "type": "quote",
  "data": {
    "text": [{ "text": "The only way to do great work is to love what you do." }],
    "size": "default"
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Quote } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    quote: {
      class: Quote,
    },
  },
});`,
  },

  {
    id: 'code',
    exportName: 'Code',
    type: 'block',
    title: 'Code',
    description:
      'A syntax-highlighted code block with a language picker, an optional line-number gutter, and a copy-to-clipboard button. It highlights 30+ languages with its own built-in highlighter, so there is nothing extra to install. The LaTeX and Mermaid languages include a live preview tab.\n\nThe language and file name sit in a tab on the top edge of the block. While you type, a breadcrumb next to the tab names the code block the caret is in, such as `fibonacci() › if`.\n\nThe language picker groups languages by family, such as Web and Scripting.\n\nPasting markdown fenced code blocks (```) or `<pre>` elements automatically creates a code block. The language comes across whenever the pasted source names it: a fence that opens with ```sql, or a labelled code block copied out of an app such as Gemini.',
    importExample: `import { Code } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `interface CodeData {
  code: string;          // Raw code text (not HTML)
  language: string;      // Language identifier, e.g. "javascript", "plain text"
  lineNumbers?: boolean; // Whether to show line numbers in the gutter
  filename?: string;     // File name shown above the code, e.g. "block.ts"
}`,
    saveDataExample: `{
  "id": "cod001",
  "type": "code",
  "data": {
    "code": "const greeting = 'hello';\\nconsole.log(greeting);",
    "language": "javascript",
    "lineNumbers": true
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Code } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    code: {
      class: Code,
      inlineToolbar: false,
    },
  },
});`,
  },

  {
    id: 'image',
    exportName: 'Image',
    type: 'block',
    title: 'Image',
    description: 'Embed an image by URL, by upload, or by pasting a file.',
    importExample: "import { Image } from '@bloklabs/core/tools';",
    configOptions: [
      {
        option: 'uploader',
        type: 'ImageUploader',
        default: 'undefined',
        description:
          'Consumer-supplied uploader with optional `uploadByFile(file, ctx)` and `uploadByUrl(url, ctx)` methods, each resolving to `{ url, fileName? }`. When omitted, images fall back to a local blob URL (uploadByFile) or the pasted URL (uploadByUrl). An SVG file becomes a `data:image/svg+xml` URL, up to 256 KB.\n\nAdd `shouldUploadUrl(url, ctx)` to decide whether a pasted image URL is uploaded (`true`) or kept (`false`). The editor `uploader` option describes it.',
      },
      {
        option: 'types',
        type: 'string[]',
        default: "['image/*']",
        description:
          'Accepted MIME allowlist. Entries may be exact (`image/png`) or family wildcards (`image/*`). Defaults to any image type.',
      },
      {
        option: 'maxSize',
        type: 'MaxSizeConfig',
        default: '30 MiB',
        description:
          'Max upload size. A number caps every type, in bytes. An object caps each MIME type, with `\'*\'` as the fallback. Pass Infinity for unlimited.',
      },
      {
        option: 'onUploadError',
        type: 'UploadErrorHandler',
        default: 'undefined',
        description:
          'Called when an upload fails. It receives `{ code, tool, message, file?, url?, size?, maxSize?, cause }`.\n\n- Return nothing: the block shows its own message.\n- Return a string: the block shows it instead.\n- Return `false`: the block goes back to its empty state with no error, so you can show a toast.\n\nA rejection from your own uploader arrives as `UPLOAD_FAILED`. The original error is in `cause`.',
      },
      {
        option: 'sources',
        type: "'upload' | 'url' | 'both'",
        default: "'both'",
        description: 'Restrict how an image may be added: file upload only, URL only, or both.',
      },
      {
        option: 'convertGifToVideo',
        type: 'boolean',
        default: 'true',
        description: 'Auto-convert animated GIFs to a looping WebM video block on insert. It only applies when a video tool is registered. GIFs stay image blocks without one. Set false to always keep GIFs as image blocks.',
      },
      {
        option: 'captionPlaceholder',
        type: 'string',
        default: '"Write a caption…"',
        description: 'Placeholder text shown in the caption field.',
      },
      {
        option: 'compress',
        type: 'boolean | ImageCompressionConfig',
        default: 'true',
        description:
          'Re-encode uploaded images before they reach the uploader. It is on by default in a deliberately safe mode: the same format, quality 0.92, and the original dimensions. The result is only used when it saves at least 10%, otherwise the original bytes are uploaded untouched.\n\nPass an object to opt into smaller output. The keys are `format`, `fallbackFormat`, `quality`, `maxWidth` / `maxHeight`, `minSize`, `minSavings` and `transform(file)`.\n\n- `format` takes `\'original\'` | `\'jpeg\'` | `\'webp\'` | `\'avif\'` | `\'auto\'`.\n- `fallbackFormat` is the format to try when the browser cannot encode `format`, before falling back to the source format.\n  - So `{ format: \'avif\', fallbackFormat: \'webp\' }` uploads AVIF where the browser can produce it, and WebP everywhere else.\n- `quality` runs from 0 to 1.\n- `minSize` skips files below it, and defaults to 100 KiB.\n- `minSavings` defaults to 0.1.\n- `transform(file)` plugs in your own encoder.\n\nSet `false` to upload the exact original bytes. Compression never breaks an upload. When it cannot help, the original is used.',
      },
      {
        option: 'reloadAttempts',
        type: 'number',
        default: '5',
        description:
          'How many times a rendered image silently re-fetches its `src` after a load error before showing the broken-image state. Set 0 to disable auto-retry.',
      },
      {
        option: 'filters',
        type: 'Array<ImageFilterPreset | ImageFilterDefinition>',
        default: 'every built-in',
        description:
          'The looks the image editor\'s Looks section offers, in order. Original always comes first.\n\n- A string picks a built-in, such as `\'vivid\'`, `\'noir\'` or `\'film\'`. There are 23.\n- An object `{ name, title, css }` adds your own look. `name` is saved in `filter`, `title` is the label, and `css` is a CSS filter value.\n  - Only `brightness`, `contrast`, `saturate`, `grayscale`, `sepia`, `invert` and `hue-rotate` are kept.\n  - Reusing a built-in name retunes that built-in.\n- `[]` hides the Looks section.\n\nA built-in you leave out still renders on images that already use it. A saved name this editor does not know renders unfiltered and is kept on save.',
      },
    ],
    saveDataShape: `interface ImageData {
  url: string;             // Image source URL — http(s) or blob:
  caption?: string;        // Plain-text caption
  width?: number;          // Width as percent of container, 10–100 (default 100)
  alignment?: 'left' | 'center' | 'right';
  size?: 'sm' | 'md' | 'lg' | 'full'; // Discrete size preset; overrides width when set
  frame?: 'none' | 'border' | 'shadow'; // Decorative frame treatment (default 'none')
  rounded?: boolean;       // Rounded corners (default true)
  captionVisible?: boolean; // Caption visible in the rendered state (default true)
  crop?: ImageCrop;        // Non-destructive crop rectangle, in the turned image's box
  rotation?: 0 | 90 | 180 | 270; // Clockwise quarter turn (omitted for 0)
  flipX?: boolean;         // Mirrored left to right, before rotation
  straighten?: number;     // Fine turn in degrees, -45 to 45, after rotation
  filter?: ImageFilterPreset | string; // A built-in look or a host filter name (omitted for 'none')
  filterStrength?: number; // How strongly filter applies, 0 to 100 (omitted for 100)
  adjust?: { brightness?: number; contrast?: number; saturation?: number }; // Each -100 to 100
  markup?: ImageMarkup[];  // Drawings, shapes and text over the image, back to front
  alt?: string;            // Alt text for screen readers
  fileName?: string;       // Original filename, when known
  naturalWidth?: number;   // Intrinsic pixel width of the source (cached)
  naturalHeight?: number;  // Intrinsic pixel height of the source (cached)
  variants?: { url: string; mimeType: string }[]; // Other formats, best first
}`,
    saveDataExample: `{
  "id": "img001",
  "type": "image",
  "data": {
    "url": "https://example.com/image.png",
    "caption": "A cat",
    "alt": "A cat",
    "alignment": "center"
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Image } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    image: {
      class: Image,
      config: {
        uploader: {
          async uploadByFile(file) {
            const url = await myUpload(file);
            return { url, fileName: file.name };
          },
        },
      },
    },
  },
});`,
  },

  {
    id: 'column_list',
    exportName: 'ColumnList',
    type: 'block',
    title: 'Columns',
    description:
      'A layout block that arranges its children into side-by-side columns. The column list itself holds no content. Each column is a child `column` block, and the blocks you write live inside those columns (via `contentIds`).\n\nYou can create columns three ways:\n- from the toolbox\n- by dragging a block beside another\n- by selecting several blocks and choosing "Turn into columns"\n\nColumn widths are resizable via the separators between columns. You can register both tools at once with the `Columns` group handle: `tools: { columns: Columns }` expands to the `column_list` and `column` tools. The saved JSON still contains `column_list` and `column` blocks.',
    importExample: `import { ColumnList } from '@bloklabs/core/tools';
// …or register both column tools at once with the group handle:
import { Columns } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `interface ColumnListData {
  // No persisted fields. The structure lives in the block's saved \`content\`
  // array (exposed as \`contentIds\` on the in-memory Block), which references
  // the child column blocks.
  // (columnCount and noSeed are transient seed hints, never saved.)
}`,
    saveDataExample: `{
  "id": "col001",
  "type": "column_list",
  "data": {},
  "content": ["column1", "column2"]
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { ColumnList, Column } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    column_list: {
      class: ColumnList,
    },
    column: {
      class: Column,
    },
  },
});`,
  },
  {
    id: 'column',
    exportName: 'Column',
    type: 'block',
    title: 'Column',
    description:
      'A single column inside a column list. It is not user-insertable on its own. The parent `column_list` block creates and manages the columns.\n\nChild blocks are nested inside the column via `contentIds`. The optional `widthRatio` sets the column\'s width relative to its siblings, applied as flex-grow. Omit it for equal width.',
    importExample: `import { Column } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `interface ColumnData {
  widthRatio?: number; // Width relative to siblings (flex-grow). Omitted = equal width.
}
// Child blocks are referenced via the block's saved \`content\` array
// (the in-memory \`contentIds\`), not stored here.`,
    saveDataExample: `{
  "id": "column1",
  "type": "column",
  "data": {
    "widthRatio": 1.5
  },
  "content": ["block1", "block2"]
}`,
    usageExample: `// Column is not inserted directly — it is created by the ColumnList tool.
import { ColumnList, Column } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    column_list: { class: ColumnList },
    column: { class: Column },
  },
});`,
  },
  {
    id: 'tabs',
    exportName: 'TabsTool',
    type: 'block',
    title: 'Tabs',
    description:
      'A block that splits content into tabs. A strip of tabs sits on top, and the open tab\'s content shows in a card below it. The tabs can also stand in a column on the side. Insert it from the toolbox, or type `/tabs`. A new tabs block starts with three tabs: Tab 1, Tab 2, and Tab 3.\n\nEach tab is a child `tab` block, and the blocks you write live inside the tabs (via `contentIds`). The tabs block itself saves only where its tabs stand: `layout: \'side\'` for the side view, and nothing for tabs on top. Which tab is open is UI state, kept per editor, and never saved. A tabs block holds only `tab` blocks. Any other child is moved out to just after it.\n\nTo manage tabs:\n- click "+" to add a tab\n- click the open tab, right-click a tab, or press Shift+F10 or the ContextMenu key on it to open its menu: Rename, Edit icon, and Delete\n- press F2 on a tab to rename it\n- clear a tab\'s name while you rename it, then press Delete or Backspace again to delete the tab. This works only for a tab with no blocks in it\n- drag a tab along the strip to reorder it\n\nTo move the tabs to the side or back on top:\n- open the block menu and pick "Tabs on top" or "Tabs on the side"\n- or pull a tab away from the strip: every tab lifts off as one card, and a tray shows where they can land. Let go over the tray. Let go anywhere else and the tabs return\n\nA block narrower than 480px shows a side view on top. The saved choice does not change. On the side, the "+" becomes an "Add tab" row.\n\nDeleting a tab deletes its content. Deleting the last tab deletes the whole tabs block, and deleting the tabs block deletes every tab.\n\nThe arrow keys, Home, and End move between tabs: Left and Right on top, Up and Down on the side. While you drag a block, rest it on a tab to open that tab, or drop it on the tab to add it at the end of that tab. Find in page opens the tab that holds a match.\n\nYou can register both tools at once with the `Tabs` group handle: `tools: { tabs: Tabs }` expands to the `tabs` and `tab` tools. The saved JSON still contains `tabs` and `tab` blocks.\n\nIt works in read-only mode. Pasting tabs from Notion creates this block. Markdown export writes every tab in order, each under its bold title. `blocksToHtml` writes a `<div data-blok-tabs>` with one `<section data-blok-tab>` per tab, and `htmlToBlocks` reads that HTML back as tabs. A side view is marked `data-blok-tabs-layout="side"`.',
    importExample: `import { TabsTool } from '@bloklabs/core/tools';
// …or register both tab tools at once with the group handle:
import { Tabs } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `interface TabsData {
  // 'side' puts the tabs in a column beside the content.
  // Tabs on top is the default and is saved as no value.
  layout?: 'side';
  // The tabs are the child \`tab\` blocks, referenced by the block's saved
  // \`content\` array (exposed as \`contentIds\` on the in-memory Block).
  // The open tab is UI state and is never saved.
}`,
    saveDataExample: `{
  "id": "tabs001",
  "type": "tabs",
  "data": {},
  "content": ["tab1", "tab2"]
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { TabsTool, TabTool } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    tabs: {
      class: TabsTool,
    },
    tab: {
      class: TabTool,
    },
  },
});`,
  },
  {
    id: 'tab',
    exportName: 'TabTool',
    type: 'block',
    title: 'Tab',
    description:
      'A single tab inside a tabs block. It is not user-insertable on its own. The parent `tabs` block creates and manages its tabs.\n\nThe tab saves its `title` and an optional emoji `icon`, both as plain text. An empty icon is not saved. Child blocks are nested inside the tab via `contentIds`. A tab cannot hold another tabs block.\n\nAn empty tab shows "Empty tab. Click or drop blocks inside." Clicking it adds a paragraph to the tab.',
    importExample: `import { TabTool } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `interface TabData {
  title: string; // Plain text label shown in the tab strip
  icon?: string; // Optional emoji shown before the title
}
// Child blocks are referenced via the block's saved \`content\` array
// (the in-memory \`contentIds\`), not stored here.`,
    saveDataExample: `{
  "id": "tab1",
  "type": "tab",
  "data": {
    "title": "Overview",
    "icon": "📘"
  },
  "content": ["block1", "block2"]
}`,
    usageExample: `// Tab is not inserted directly — it is created by the TabsTool.
import { TabsTool, TabTool } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    tabs: { class: TabsTool },
    tab: { class: TabTool },
  },
});`,
  },

  {
    id: 'embed',
    exportName: 'Embed',
    type: 'block',
    title: 'Embed',
    description:
      'A live interactive iframe for a pasted provider URL (YouTube, Vimeo, Figma, CodePen, and 100+ other services), like Notion\'s "Create embed". It works purely on the client: the URL is matched against a built-in embed registry and resolved into a provider-sanctioned iframe URL.\n\nBy default only registry-matched URLs are embedded. Set the editor-level `linkPaste.allowGenericEmbed: true` to also embed unmatched https URLs in a generic sandboxed iframe (saved with an empty `service`). Such an embed shows a \"Load content from <host>\" button and loads only after the reader clicks it; set `linkPaste.genericEmbedClickToLoad: false` to load it at once.\n\nIt supports resizing, alignment (left/center/right), and an optional caption. A document-style provider such as Google Docs, Sheets, Slides, Forms or Drive, and any site outside the provider list, also gets a bottom handle for adjusting the embed height.\n\nThe "Embedding any URL safely" guide lists what Blok enforces for every frame, and the headers your app should send.',
    importExample: `import { Embed } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `interface EmbedData {
  service: string;        // Registry service key, e.g. "youtube"
  source: string;         // Original pasted URL
  embed: string;          // Resolved provider iframe URL; a generic embed frames source instead
  kind?: 'iframe' | 'script'; // Written on save; render takes it from the registry, not from here
  width?: number;         // Intrinsic width in pixels
  height?: number;        // Intrinsic height in pixels (user-adjustable for document-style providers)
  widthPercent?: number;  // Rendered width as % of the editor column (default 100)
  alignment?: 'left' | 'center' | 'right'; // Placement (default center)
  caption?: string;       // Caption HTML content
  captionVisible?: boolean; // Whether the caption field is shown
}`,
    saveDataExample: `{
  "id": "emb001",
  "type": "embed",
  "data": {
    "service": "youtube",
    "source": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "embed": "https://www.youtube.com/embed/dQw4w9WgXcQ",
    "kind": "iframe",
    "width": 580,
    "height": 320
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Embed } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    embed: {
      class: Embed,
    },
  },
});`,
  },
  {
    id: 'bookmark',
    exportName: 'Bookmark',
    type: 'block',
    title: 'Bookmark',
    description:
      'A static OpenGraph card for a pasted link, like Notion\'s "Create bookmark". It shows the page title, description, preview image, favicon, and domain.\n\nThe metadata comes from an unfurl endpoint that you supply. A backend is mandatory because of CORS. Blok ships only the contract.',
    importExample: `import { Bookmark } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'endpoint',
        type: 'string',
        default: '""',
        description:
          'The unfurl endpoint you supply. Required. It is called as `endpoint?url=<encoded>` and should return `{ success: 1, link, meta: { title, description, image: { url }, favicon, domain } }`. Note that `image` is an object, not a string.',
      },
      {
        option: 'headers',
        type: 'Record<string, string>',
        default: 'undefined',
        description: 'Optional headers (e.g. auth) sent with the metadata request.',
      },
    ],
    saveDataShape: `interface BookmarkData {
  url: string;          // The bookmarked URL
  title?: string;       // Page title
  description?: string; // Page description
  image?: string;       // Preview image URL
  favicon?: string;     // Favicon URL
  domain?: string;      // Page domain, e.g. "example.com"
}`,
    saveDataExample: `{
  "id": "bkm001",
  "type": "bookmark",
  "data": {
    "url": "https://example.com/article",
    "title": "An Interesting Article",
    "description": "A short summary of the page.",
    "image": "https://example.com/preview.png",
    "favicon": "https://example.com/favicon.ico",
    "domain": "example.com"
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Bookmark } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    bookmark: {
      class: Bookmark,
      config: {
        endpoint: 'https://your-backend.example.com/unfurl',
      },
    },
  },
});`,
  },
  {
    id: 'page',
    exportName: 'Page',
    type: 'block',
    title: 'Page',
    description:
      'An owning `page` block saves only `data.pageId`; its body, title, icon, and access live in your host. A `page-link` block and an inline `<a data-blok-page-id="p1">Page</a>` are non-owning references. Neither stores a title, icon, URL, or access verdict.\n\nUse `resolve` for authorized metadata and `subscribe` to refresh it after a host change. The host publishes same-tab notifications after local edits and remote changes. `null` means missing, `undefined` stays neutral, and `{ access: \'none\' }` means denied. A denied page hides its title, shows a lock, and explains No access on click or Enter.\n\nUse `search` to offer only accessible pages for `@` and `[[` insertion. Your host owns global search and backlink screens. Ordinary URL mentions remain URL-backed. Register `Page` and `PageLink` with the same `PageConfig`; only `Page` can call `create` for a new owning page.\n\nFor static HTML, pass `blocksToHtml(data, { pageInfo, pageHref })`. `pageInfo` must supply authorized metadata synchronously. Missing, denied, or unresolved pages never receive a `pageHref` URL.\n\n`href` builds a title-free URL from the opaque ID. `open` handles ordinary clicks and Enter; modified clicks follow the browser link. Blok does not load or save the page body.',
    importExample: `import { Page } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'href',
        type: '(pageId: string) => string',
        default: 'undefined',
        description:
          'Builds the page\'s URL from its id. Blok puts it on the link, so Cmd/Ctrl-click or middle click opens the page in a new tab. Without it the link has no URL. Unsafe schemes such as `javascript:` are dropped.',
      },
      {
        option: 'pageIdFromHref',
        type: '(href: string) => string | null | undefined',
        default: 'undefined',
        description:
          'Turns a URL back into a page id, or returns `null` when the URL is not a page link. Blok passes an absolute URL.\n\nWith it, pasting a page link offers Mention, which inserts an inline reference to the page instead of a plain link. In pasted Markdown or HTML, a link to a known page becomes that page\'s mention on its own when its text is the page\'s title (from `resolve`) or the URL itself. A link with other text stays a link.',
      },
      {
        option: 'open',
        type: '(pageId: string, ctx: { event?: MouseEvent | KeyboardEvent }) => void',
        default: 'undefined',
        description:
          'Opens the page. Blok calls it on a plain left click. Without it, a click follows `href`.\n\nEnter also opens the page when the block is selected from the keyboard (Escape, then the arrow keys). Then `ctx.event` is that key press.\n\nBlok also calls it once right after a user inserts a new page from the toolbox. Then `ctx.event` is empty. It is not called for a page inserted through the API, or when `create` throws.',
      },
      {
        option: 'resolve',
        type: '(pageId: string) => PageInfo | null | undefined | Promise<…>',
        default: 'undefined',
        description:
          'Returns authorized current page metadata. `null` means the page does not exist; `{ access: \'none\' }` hides the title and icon and shows No access; `undefined` leaves a neutral label. A returned title or icon is displayed but never saved in the page block.\n\nThe host must check permissions before returning metadata. `subscribe` triggers another lookup when access or metadata changes.\n\nPaste asks it too. Pasted content can name any page id, so a pasted mention or page link stays one only when the page is already in the document or `resolve` returns it with access. Otherwise it pastes as plain text, or as a plain link when it had a URL. Without `resolve`, only pages already in the document stay.',
      },
      {
        option: 'create',
        type: '(init: { pageId: string; document?: OutputData; title?: string; parentId?: string; row?: PageRow }) => void | { pageId: string } | Promise<…>',
        default: 'undefined',
        description:
          'Makes the page in your app. Blok calls it once per new page, with an id it minted. It is never called on load, paste, undo, redo or a collaborator\'s change, or in read-only mode.\n\nWhen a user picks Page in the toolbox, Blok waits for it. The item shows a spinner, and the block appears once it resolves. Return `{ pageId }` to use your backend\'s id instead of Blok\'s. If it throws, no block is inserted; show the error yourself. Closing the menu while it runs does not cancel the insert.\n\nWhen your code inserts a page through the API without a `pageId`, the block appears at once with Blok\'s id. A different returned id is ignored with a warning, so pass your own `pageId` to `insert` instead. If it throws, the block shows "Page not found". Blok still asks `resolve`, so a page your app made after all shows up.\n\n`init.document`, when present, is the new page\'s starting content. Store it as the page\'s document. "Database - Full page" sends one `database` block with `fullPage: true`. The database finishes its setup when the page opens.\n\nWith `createFromMention`, the `@` menu calls it too. Then `init.title` is the typed text, and `init.parentId` is the page the user chose. No `parentId` means the page this editor shows. Blok mentions the new page and does not open it.\n\nWhen a database row becomes the page, `init.row` holds its properties and comments, and `moveId`: one key for one move, so a request you send twice makes one page. It comes from the user\'s browser. Check the user\'s rights on your server, and take a comment\'s author from your own copy of the row, never from here.',
      },
      {
        option: 'databasePages',
        type: 'boolean',
        default: 'false',
        description:
          'Offers "Database - Full page" in the toolbox\'s Database section. It makes a sub-page that holds a new database and opens it. The link shows a table glyph until the page gets an icon.\n\nIt also adds two items to the block menu:\n\n- "Turn into page" on an inline database moves it, with its rows and their pages, to a new page made by `create`. A link takes its place.\n- "Turn into inline database" on a database page link does the reverse. It needs `loadDocument`. Add `canMoveInto` to refuse a page first: a link\'s page id is block data any collaborator can set.\n\nA board card, or a table row by its grip, dragged out of an inline database onto the page around it becomes a page there. `create` gets the row\'s title and body as `document`, and a link takes the drop slot. A row with comments stays, unless `keepsRowComments` is on, and so does one that changed before `create` answered. The `database:rowNotMoved` event says which, so you can tell the user. `cardsToPages: false` turns only this off.\n\nEach one is a single undo step. The page\'s document stays as it was, so undo can bring the link back.\n\nTurn it on only when `create` stores `document` as the new page\'s content and the `database` tool is registered.',
      },
      {
        option: 'cardsToPages',
        type: 'boolean',
        default: 'true',
        description:
          'Set it to `false` to keep board cards and table rows in their database while the rest of `databasePages` stays on. A drag then shows no slot on the page.',
      },
      {
        option: 'keepsRowComments',
        type: 'boolean',
        default: 'false',
        description:
          'A promise that `create` stores `init.row.comments` with the page, and moves the comments your own `comments` hook keeps for the row. When it cannot, `create` must throw: the row then stays. Without this option a row with comments cannot be dragged onto the page, and "Move to" asks the user first.',
      },
      {
        option: 'discard',
        type: '(pageId: string) => void | Promise<void>',
        default: 'undefined',
        description:
          'Gets a page that `create` made from a block or a database here, when no link to it could be put in. This happens when the block was changed or deleted meanwhile.\n\nNothing here points at the page, and its content is still in this document, so delete it. It is not called when `create` throws, or on undo.',
      },
      {
        option: 'turnIntoPage',
        type: 'boolean',
        default: 'false',
        description:
          'Offers Page in "Turn into", in the block menu and the text toolbar, on one block with text.\n\nThe block\'s text, without formatting, becomes the title. The blocks inside it become the content, with the same ids. The first line of a callout is its title. A link takes the block\'s place as one undo step. Undo leaves the new page as it is.\n\nWhen `create` throws, nothing changes. When only the text changed before `create` answered, `rename` gets the newer text. After any other change, or without `rename`, the block stays, the user sees that it was not converted, and `discard` gets the page.\n\nTurn it on only when `create` stores `title` and `document`.',
      },
      {
        option: 'createFromMention',
        type: 'boolean',
        default: 'false',
        description:
          'Offers a New page section in the `@` menu. It has two items: a sub-page of the current page, and a page under one the user picks. Each makes a page titled with the typed text and mentions it.\n\nTurn it on only when `create` stores `title` and `parentId`.',
      },
      {
        option: 'search',
        type: '(query: string) => Promise<readonly PageSearchResult[]>',
        default: 'undefined',
        description:
          'Offers accessible pages for inline `@` and `[[` references. Filter results by the current user before returning them; Blok does not own global search.\n\nThe `@` menu opens as soon as "@" is typed and asks with an empty query. Answer it with recent pages. While a search runs, the menu shows a spinner and placeholder rows.\n\nThe Link field uses it too. With `href` also set, the field lists these pages in a Pages section. It asks with an empty query when it opens, and with the typed text after a short pause. Picking a page links the selected text to `href(pageId)` as an ordinary link, and the text stays as written.\n\nThe Link to page section lists the results. Each row shows the icon, the title and `path`, the titles of the pages above it. `status: \'draft\'` shows a Draft mark. Six rows show first, then a "more results" row expands the list.\n\nWith `resolve`, Blok checks each result and uses its title, icon, path and status. Nothing found shows only when no section has items.',
      },
      {
        option: 'children',
        type: '(pageId: string | null) => Promise<readonly PageSearchResult[]>',
        default: 'undefined',
        description:
          'Lists the pages directly under a page, for the "Move to" picker in a database row\'s menu. `null` asks for the top-level pages. Filter results by the current user, as for `search`.\n\nWith it, the picker shows a Workspace section under Suggested. It lists the top-level pages as a tree. A row\'s arrow, or the Right and Left arrow keys, opens and closes the pages under it, asked for only when opened. Picking a row moves the database row there.\n\nThe section hides while something is typed. With `resolve`, Blok checks each result as it does for `search`.',
      },
      {
        option: 'subscribe',
        type: '(pageId: string, onChange: () => void) => (() => void) | void',
        default: 'undefined',
        description: 'Calls `onChange` when page metadata or access changes. Blok re-runs `resolve` and uses the returned function to stop listening.',
      },
      {
        option: 'preview',
        type: '(pageId: string) => OutputBlockData[] | null | undefined | Promise<…>',
        default: 'undefined',
        description: 'Supplies authorized opening blocks for the hover preview. Blok requests them only for an accessible page.',
      },
    ],
    saveDataShape: `interface PageData {
  pageId: string;
  kind?: 'database';  // Set by "Database - Full page"
  trashed?: {         // Set by a server restore with CollabRestoreTrashesPages
    at: number;       // Unix ms
    by: string | null;
    formerParentId: string | null;
    formerIndex: number;
  };
}`,
    saveDataExample: `{
  "id": "pg001",
  "type": "page",
  "data": { "pageId": "p1" }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Page, PageLink } from '@bloklabs/core/tools';
import { blocksToHtml } from '@bloklabs/core/view';

const pageUrl = (pageId) => \`/pages/\${pageId}\`;
const pageConfig = {
  href: pageUrl,
  open: (pageId) => router.push(pageUrl(pageId)),
  resolve: (pageId) => myApi.getAuthorizedPageInfo(pageId),
  search: (query) => myApi.searchAccessiblePages(query),
  subscribe: (pageId, onChange) => myApi.subscribePage(pageId, onChange),
};

const editor = new Blok({
  holder: 'editor',
  tools: {
    page: {
      class: Page,
      config: {
        ...pageConfig,
        // Return { pageId } to use your backend's id instead of Blok's.
        create: async ({ pageId }) => ({ pageId: (await myApi.createPage(pageId)).id }),
      },
    },
    'page-link': { class: PageLink, config: pageConfig },
  },
});

const authorizedPageInfo = myApi.getAuthorizedPageInfoSnapshot();
const html = blocksToHtml(savedData, {
  pageInfo: (pageId) => authorizedPageInfo.get(pageId),
  pageHref: pageUrl,
});`,
  },
  {
    id: 'page-link',
    exportName: 'PageLink',
    type: 'block',
    title: 'Page link',
    description:
      'A non-owning reference to a host page. It saves only `data.pageId` and never creates or owns a page. Use it for links to an existing page; an owning `page` block is the page tree edge.\n\nRegister `PageLink` with the same authorized `PageConfig` as `Page`. Missing or denied metadata shows a neutral or locked label without the page title or URL.\n\nWith `search` in its config, the "/" menu offers Link to page. It opens a page list with its own search field. Picking a page inserts the link; Escape inserts nothing.',
    importExample: `import { PageLink } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'search',
        type: '(query: string) => Promise<readonly PageSearchResult[]>',
        default: 'undefined',
        description:
          'Shows Link to page in the "/" menu and lists the pages to pick from. Results work as in `Page`: icon, `path`, a Draft mark, the "more results" row and Nothing found. There is no New page section.\n\n"/" reads this tool\'s config, and `@` reads the `Page` tool\'s config. Pass both the same object.',
      },
    ],
    saveDataShape: `interface PageLinkData {
  pageId: string;
}`,
    saveDataExample: `{
  "id": "ref001",
  "type": "page-link",
  "data": { "pageId": "p1" }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { PageLink } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    'page-link': {
      class: PageLink,
      config: {
        resolve: (pageId) => myApi.getAuthorizedPageInfo(pageId),
        href: (pageId) => \`/pages/\${pageId}\`,
        // Shows Link to page in the "/" menu.
        search: (query) => myApi.searchAccessiblePages(query),
        subscribe: (pageId, onChange) => myApi.subscribePage(pageId, onChange),
      },
    },
  },
});`,
  },
  {
    id: 'breadcrumb',
    exportName: 'Breadcrumb',
    type: 'block',
    title: 'Breadcrumb',
    description:
      'Shows where the page sits: the pages above it, top first, then the page itself, as in Notion. It saves nothing. The pages come from the `trail` hook each time, so a move or a rename shows at once.\n\nPast 4 pages it folds into "…". Clicking "…" lists the hidden pages, the nested ones after a ↳. A plain click on a crumb calls `open`; Cmd or Ctrl click follows `href`.\n\nRegister it with the same `PageConfig` as `Page`. Without `trail` it stays out of the "/" menu.\n\nThe same trail is available outside the editor: `new Breadcrumbs({ holder, trail, pages })` from `@bloklabs/core` draws Notion\'s top bar. With `pages.children`, hovering a crumb lists its sibling pages, and hovering a page with `hasChildren` lists the pages under it. A database page with `views` lists them under "Views" instead, and a click calls `open` with that `viewId`. React, Vue, Svelte, Solid and Angular export it as `Breadcrumbs`.',
    importExample: `import { Breadcrumb } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'trail',
        type: '() => readonly PageSearchResult[] | Promise<readonly PageSearchResult[]>',
        default: 'undefined',
        description:
          'The pages from the top down to the page this editor shows, that page last. Called again when `subscribe` reports a change to one of them. Without it, Breadcrumb is not offered.',
      },
    ],
    saveDataShape: `interface BreadcrumbData {}`,
    saveDataExample: `{
  "id": "crumbs1",
  "type": "breadcrumb",
  "data": {}
}`,
    usageExample: `import { Blok, Breadcrumbs } from '@bloklabs/core';
import { Breadcrumb, Page } from '@bloklabs/core/tools';

const pages = {
  trail: () => myApi.trail(currentPageId),
  children: (pageId) => myApi.children(pageId),
  href: (pageId) => \`/pages/\${pageId}\`,
  open: (pageId) => router.push(\`/pages/\${pageId}\`),
  subscribe: (pageId, onChange) => myApi.subscribePage(pageId, onChange),
};

const editor = new Blok({
  holder: 'editor',
  tools: {
    page: { class: Page, config: pages },
    breadcrumb: { class: Breadcrumb, config: pages },
  },
});

// The same trail in your own top bar, with Notion's hover menus.
new Breadcrumbs({ holder: document.getElementById('topbar'), trail: pages.trail, pages, label: 'Workspace' });`,
  },
  {
    id: 'file',
    exportName: 'File',
    type: 'block',
    title: 'File',
    description:
      'An attachment card for any uploaded file. It shows a type icon, filename, a download action, and an optional caption. Its size shows only where the size is what defines the file: an archive, or a file of an unknown type.\n\nThe far side of the card holds an object made from the file itself. A PDF or Word file shows its first page, and a spreadsheet its first cells. A deck shows its first slide, code its first lines in an editor tab, a video a filmstrip of its frames, and a picture a photo print. Audio shows a record, an archive a folder, any other file a punch card.\n\nThe object lifts and leans toward the pointer, and the card\'s second line gains a count: pages, lines, sheets, slides, files or the duration. Blok reads the file to draw it; a file it cannot read keeps the plain card. `cardPreview: false` turns the object off.\n\nFiles are sent through an uploader that you supply. When there is none, the tool falls back to a local blob URL (uploadByFile) or to the pasted URL itself (uploadByUrl). An optional MIME allowlist and max size can gate what is accepted.\n\nThe fallback blob URL gets a safe type. Any type outside a short safe list becomes `text/plain`, such as HTML, SVG, XML, zip, Office or untyped files. The bytes stay the same. Read the file\'s type from `mimeType`, not from the blob.\n\nA click on the card of a file that can be previewed opens it in a window. The header names the file type and offers Download and, for an http(s) file, Open in new tab.\n\n- Word: pages, with a page counter and zoom.\n- Excel and CSV: a spreadsheet grid. Each sheet is a tab. Dragging over cells shows their sum, average and count.\n- PowerPoint: one slide at a time over a filmstrip. The arrow keys turn the slides.\n- Code: line numbers, indent guides, a minimap, Wrap lines and Copy.\n- Logs: coloured levels and a filter for errors and warnings.\n- Markdown: the rendered page with an outline of its headings, or its source.\n- PDF: pages drawn with pdf.js, with a page counter and zoom. Text can be selected, and links in the file open safely. A locked PDF asks for its password.\n\nA PDF that cannot be read shows an error card that offers a download.\n\nAn http(s) PDF needs its bytes. Blok tries these ways in order and uses the first that works:\n\n- `fetchPreview`, when you set it.\n- The url itself. This works only when the file\'s host answers CORS. No cookies are sent.\n- `previewEndpoint`, a Blok server\'s `GET /file-bytes` route.\n- When none works, an "Open in new tab" link.\n\nBytes that are not a PDF end on the error card, not on the link.\n\nOlder browsers keep the old behaviour. Without `Promise.withResolvers`, Web Workers or a 2D canvas, a `blob:` PDF shows in the browser\'s PDF viewer. An http(s) PDF then gets the link.\n\npdf.js runs in a worker loaded from a `blob:` URL. With a strict CSP, allow `blob:` in `worker-src`. When the CSP blocks that worker, the PDF shows the error card with its download. A `blob:` PDF is read with `fetch`, so it may also need `blob:` in `connect-src`.\n\nA CSP without `\'wasm-unsafe-eval\'` also works. Blok then decodes JBIG2, CCITT and JPEG 2000 images in JavaScript, and JPEG 2000 decodes several times slower.',
    importExample: `import { File } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'uploader',
        type: 'FileUploader',
        default: 'undefined',
        description:
          'An uploader you supply. It has two optional methods, `uploadByFile(file, ctx)` and `uploadByUrl(url, ctx)`, and each one resolves to `{ url, fileName?, size?, mimeType? }`. The `ctx.onProgress(percent)` callback reports upload progress.\n\nWhen you omit the uploader, files fall back to a blob URL or the pasted URL.',
      },
      {
        option: 'endpoints',
        type: 'string | { byFile?: string; byUrl?: string }',
        default: 'undefined',
        description:
          'Upload endpoint or endpoints. Blok POSTs the upload itself: multipart/form-data for files, JSON `{ url }` for embedded URLs. It expects a `{ url, fileName?, size?, mimeType? }` body back.\n\nA string is used for both. An object targets each separately. An explicit `uploader` always takes precedence.',
      },
      {
        option: 'field',
        type: 'string',
        default: '"file"',
        description: 'Form-data field name carrying the uploaded file.',
      },
      {
        option: 'additionalRequestHeaders',
        type: 'Record<string, string>',
        default: 'undefined',
        description: 'Extra headers merged into endpoint upload requests.',
      },
      {
        option: 'types',
        type: 'string[]',
        default: 'undefined',
        description: 'Optional MIME allowlist. When omitted, files of any type are accepted.',
      },
      {
        option: 'sources',
        type: "'upload' | 'url' | 'both'",
        default: "'both'",
        description: 'Restrict how a file may be added: file upload only, URL only, or both.',
      },
      {
        option: 'maxSize',
        type: 'MaxSizeConfig',
        default: '30 MiB',
        description:
          'Max upload size. A number caps every type, in bytes. An object caps each MIME type, and `\'*\'` is the fallback. Pass Infinity for unlimited.',
      },
      {
        option: 'onUploadError',
        type: 'UploadErrorHandler',
        default: 'undefined',
        description:
          'Called when an upload fails. It receives `{ code, tool, message, file?, url?, size?, maxSize?, cause }`.\n\n- Return nothing: the block shows its own message.\n- Return a string: the block shows it instead.\n- Return `false`: the block goes back to its empty state with no error, so you can show a toast.\n\nA rejection from your own uploader arrives as `UPLOAD_FAILED`. The original error is in `cause`.',
      },
      {
        option: 'captionPlaceholder',
        type: 'string',
        default: '"Write a caption…"',
        description:
          'Placeholder text shown in the caption field. Defaults to the localized `tools.file.captionPlaceholder` string.',
      },
      {
        option: 'fetchPreview',
        type: '(url: string, init: { signal: AbortSignal }) => Promise<Blob | ArrayBuffer | Response>',
        default: 'undefined',
        description:
          'Fetches a PDF\'s bytes for the preview when the browser cannot read the url itself. For example, the host sends no CORS headers or needs a cookie. Blok calls it first, with the http(s) url and a signal that aborts when the preview closes.\n\nResolve to a `Blob`, an `ArrayBuffer` or a `Response`. If it throws or answers with a `Response` that is not ok, Blok tries the url itself next.',
      },
      {
        option: 'previewEndpoint',
        type: '{ url: string; headers?: Record<string, string> | (() => Promise<Record<string, string>>) }',
        default: 'undefined',
        description:
          'A Blok server\'s `/file-bytes` route. Blok tries it for an http(s) PDF after `fetchPreview` and the url itself.\n\nBlok reads the file in ranges of at most 1 MiB. It sends `headers` with every range. A function is called again for each range, so a short-lived pass stays fresh.\n\nThe `server` shorthand fills this in when the file tool is registered. It uses the `ticket` pass as the headers, when you set one. The route is off on the server by default.',
      },
      {
        option: 'cardPreview',
        type: 'boolean',
        default: 'true',
        description:
          'Whether a file card shows an object made from the file itself. That is the first page of a PDF or Word file, the first cells of a spreadsheet or the first slide of a deck. Code shows its first lines in an editor tab, a video a filmstrip of its frames, and a picture a photo print. Audio shows a record, an archive a folder, any other file a punch card.\n\nTo draw it, Blok reads the file when the card comes near the screen. It reads the first 4 KB of a text or code file, and only the needed ranges of a PDF or a video. Word, Excel and PowerPoint files are read whole, up to 20 MiB. A PDF goes through `fetchPreview` and `previewEndpoint`, like the preview. A file that cannot be read keeps the plain card.\n\nSet `false` to keep the plain card for every file and make no such request.',
      },
      {
        option: 'pdfAssetsUrl',
        type: 'string',
        default: 'undefined',
        description:
          'Base URL of a folder that holds pdf.js\'s `cmaps/`, `wasm/`, `iccs/` and `standard_fonts/` folders. Copy them from the `pdfjs-dist` package, at the version in Blok\'s own `package.json`. A relative URL works.\n\nMost hosts do not need it. Blok ships the CJK cmaps, the JBIG2, CCITT and JPEG 2000 decoders and the Symbol and ZapfDingbats fonts. It loads each file only when a PDF needs it.\n\nSet it to show CMYK and ICC colours exactly. pdf.js reads that data only from a URL, so without it those colours look a little off.',
      },
    ],
    saveDataShape: `interface FileData {
  url: string;             // File source URL — http(s) or blob:
  fileName?: string;       // Original filename, when known
  size?: number;           // File size in bytes; shown only for an archive or an unknown file
  mimeType?: string;       // MIME type; used to pick the type icon
  caption?: string;        // Plain-text caption
  captionVisible?: boolean; // Whether the caption row is shown. Opt-in: when omitted it
                            // resolves to true only if \`caption\` already has text
                            // (unlike Image/Video, which default to true).
}`,
    saveDataExample: `{
  "id": "fil001",
  "type": "file",
  "data": {
    "url": "https://example.com/files/report.pdf",
    "fileName": "report.pdf",
    "size": 184320,
    "mimeType": "application/pdf"
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { File } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    file: {
      class: File,
      config: {
        uploader: {
          async uploadByFile(file) {
            const url = await myUpload(file);
            return { url, fileName: file.name, size: file.size, mimeType: file.type };
          },
        },
      },
    },
  },
});`,
  },

  {
    id: 'audio',
    exportName: 'Audio',
    type: 'block',
    title: 'Audio',
    description:
      'An audio block for any recording: music, a podcast, a voice message, a lecture. It renders an uploaded or linked audio file with a custom control bar. The bar has play/pause, a seek slider, time, volume, playback speed and loop.\n\nAbove the bar the player draws a ridgeline: the track as a landscape of ridges that rolls toward you while it plays. Click or drag on it to seek. The Compact item in the block settings menu turns the player into one row (`compact`). The ridgeline gives way to a wire: one seek line with a bead at the playhead, which hums with the track.\n\nThe block also takes optional cover art, a title and an author (saved as `artist`). The cover is a small thumbnail beside the title and author. Click it to set one: the picker holds the ink drop in a well, and a dropped, chosen or linked image opens out of the ink.\n\nWithout a cover the block shows an ink drop that moves with the music: hits dent it and throw off droplets. It listens to the track live where the browser allows it. For audio the browser will not let a page listen to, it reads the motion saved with the block (`motion`).\n\nAn optional caption is switched on from the block settings menu (`captionVisible`).\n\nPeaks, duration and the cover motion are worked out once and cached in the saved data, so the player renders instantly on reload.\n\nAudio is sent through a consumer-supplied uploader. When none is provided, the tool falls back to a local blob URL (uploadByFile) or the pasted URL (uploadByUrl).\n\nShare links from Dropbox, GitHub, GitLab, Hugging Face, Google Cloud Storage, and the Internet Archive are rewritten to their direct-content form automatically. Google Drive and OneDrive links also need an `uploadByUrl` backend, because those hosts block anonymous browser hotlinking.\n\nAn optional MIME allowlist and max size gate what is accepted.',
    importExample: `import { Audio } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'uploader',
        type: 'AudioUploader',
        default: 'undefined',
        description:
          'Consumer-supplied uploader with optional `uploadByFile(file, ctx)` (resolving to `{ url, fileName? }`) and `uploadByUrl(url, ctx)` (resolving to `{ url }`) methods. The `ctx.onProgress(percent)` callback reports upload progress. When omitted, audio falls back to a blob URL or the pasted URL.',
      },
      {
        option: 'types',
        type: 'string[]',
        default: "['audio/*']",
        description:
          'Accepted MIME allowlist. Entries may be exact (`audio/mpeg`) or family wildcards (`audio/*`). Defaults to any audio type.',
      },
      {
        option: 'maxSize',
        type: 'MaxSizeConfig',
        default: '30 MiB',
        description:
          'Max upload size. A number caps every type (bytes). An object caps each MIME type, with `\'*\'` as the fallback.',
      },
      {
        option: 'onUploadError',
        type: 'UploadErrorHandler',
        default: 'undefined',
        description:
          'Called when an upload fails. It receives `{ code, tool, message, file?, url?, size?, maxSize?, cause }`.\n\n- Return nothing: the block shows its own message.\n- Return a string: the block shows it instead.\n- Return `false`: the block goes back to its empty state with no error, so you can show a toast.\n\nA rejection from your own uploader arrives as `UPLOAD_FAILED`. The original error is in `cause`.',
      },
      {
        option: 'sources',
        type: "'upload' | 'url' | 'both'",
        default: "'both'",
        description: 'Restrict how the media may be added: file upload only, URL only, or both.',
      },
      {
        option: 'captionPlaceholder',
        type: 'string',
        default: '"Write a caption…"',
        description: 'Placeholder text shown in the caption field.',
      },
    ],
    saveDataShape: `interface AudioData {
  url: string;             // Audio source URL — http(s) or blob:
  caption?: string;        // Plain-text caption
  captionVisible?: boolean; // Caption is opt-in — switch it on in block settings
  title?: string;          // Title (from file metadata or edited)
  artist?: string;         // Author: artist, host or speaker
  coverUrl?: string;       // Cover art image URL
  loop?: boolean;          // Loop playback
  compact?: boolean;       // Compact player: one row, with a wire to seek on in place of the ridgeline. Off when absent
  width?: number;          // Pass-through width value; not currently surfaced in the audio UI
  alignment?: 'left' | 'center' | 'right';
  fileName?: string;       // Original filename, when known
  mimeType?: string;       // MIME type
  duration?: number;       // Decoded duration in seconds (cached)
  peaks?: number[];        // Cached peaks the ridgeline is drawn from
  motion?: string;         // Cached hits and loudness for the cover's ink drop, base64. Opaque
}`,
    saveDataExample: `{
  "id": "aud001",
  "type": "audio",
  "data": {
    "url": "https://example.com/media/episode-12.mp3",
    "fileName": "episode-12.mp3",
    "mimeType": "audio/mpeg",
    "title": "Episode 12: Shipping on Fridays",
    "artist": "The Release Notes Podcast",
    "alignment": "center"
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Audio } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    audio: {
      class: Audio,
      config: {
        uploader: {
          async uploadByFile(file) {
            const url = await myUpload(file);
            return { url, fileName: file.name };
          },
        },
      },
    },
  },
});`,
  },

  {
    id: 'video',
    exportName: 'Video',
    type: 'block',
    title: 'Video',
    description:
      'A video player block. It renders an uploaded or linked video with a custom control bar.\n\nThe bar has play/pause, a scrubber with buffered range and hover preview, volume, playback speed, loop, picture-in-picture, theater and fullscreen modes. It can also show a caption.\n\nVideos are sent through a consumer-supplied uploader. When none is provided, the tool falls back to a local blob URL (uploadByFile) or the pasted URL (uploadByUrl). An optional MIME allowlist and max size gate what is accepted.',
    importExample: `import { Video } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'uploader',
        type: 'VideoUploader',
        default: 'undefined',
        description:
          'Consumer-supplied uploader with optional `uploadByFile(file, ctx)` (resolving to `{ url, fileName? }`) and `uploadByUrl(url, ctx)` (resolving to `{ url }`) methods. The `ctx.onProgress(percent)` callback reports upload progress.\n\nWhen omitted, videos fall back to a blob URL or the entered URL. That URL then has to be a direct media file (`.mp4`, `.webm`, `.ogg`, `.mov`, `.m4v`), because it becomes the `<video src>` verbatim. Provide `uploadByUrl` to accept any URL and resolve it yourself.',
      },
      {
        option: 'types',
        type: 'string[]',
        default: "['video/*']",
        description:
          'Accepted MIME allowlist for uploads. Entries may be exact (`video/mp4`) or family wildcards (`video/*`). Defaults to any video type.',
      },
      {
        option: 'maxSize',
        type: 'MaxSizeConfig',
        default: '100 MiB',
        description:
          'Max upload size. A number caps every type, in bytes. An object caps each MIME type, with `\'*\'` as the fallback.',
      },
      {
        option: 'onUploadError',
        type: 'UploadErrorHandler',
        default: 'undefined',
        description:
          'Called when an upload fails. It receives `{ code, tool, message, file?, url?, size?, maxSize?, cause }`.\n\n- Return nothing: the block shows its own message.\n- Return a string: the block shows it instead.\n- Return `false`: the block goes back to its empty state with no error, so you can show a toast.\n\nA rejection from your own uploader arrives as `UPLOAD_FAILED`. The original error is in `cause`.',
      },
      {
        option: 'sources',
        type: "'upload' | 'url' | 'both'",
        default: "'both'",
        description: 'Restrict how the media may be added: file upload only, URL only, or both.',
      },
      {
        option: 'captionPlaceholder',
        type: 'string',
        default: '"Write a caption…"',
        description: 'Placeholder text shown in the caption field.',
      },
    ],
    saveDataShape: `interface VideoData {
  url: string;             // Video source URL — http(s) or blob:
  caption?: string;        // Plain-text caption
  captionVisible?: boolean; // Caption visible in the rendered state (default true)
  width?: number;          // Width as percent of the editor container, 10–100 (resize handle, default 100)
  alignment?: 'left' | 'center' | 'right';
  autoplay?: boolean;      // Autoplay on render
  loop?: boolean;          // Loop playback
  hideControls?: boolean;  // Render a control-free player
  fileName?: string;       // Original filename, when known
  mimeType?: string;       // MIME type
  aspectRatio?: string;    // e.g. "16 / 9", used to reserve layout space
  variants?: { url: string; mimeType: string }[]; // Other formats, best first
}`,
    saveDataExample: `{
  "id": "vid001",
  "type": "video",
  "data": {
    "url": "https://example.com/media/clip.mp4",
    "fileName": "clip.mp4",
    "mimeType": "video/mp4",
    "alignment": "center"
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Video } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    video: {
      class: Video,
      config: {
        uploader: {
          async uploadByFile(file) {
            const url = await myUpload(file);
            return { url, fileName: file.name };
          },
        },
      },
    },
  },
});`,
  },

  // ── Inline Tools ──────────────────────────────────────────────────────────
  {
    id: 'bold',
    exportName: 'Bold',
    type: 'inline',
    title: 'Bold',
    description:
      'Wraps selected text in `<strong>`. Activated with Cmd/Ctrl+B or by clicking the B button in the inline toolbar. Supports nested bold ranges and normalises overlapping markup on paste.',
    importExample: `import { Bold } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `// No separate data shape. Bold is a mark on a run of the block's text field:
// { "text": "world", "marks": { "bold": true } }`,
    saveDataExample: `// Inline tools affect the text field of the containing block.
// A paragraph with bold text:
{
  "type": "paragraph",
  "data": {
    "text": [{ "text": "Hello " }, { "text": "world", "marks": { "bold": true } }]
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Bold, Paragraph } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    // Paragraph is the default block and is not bundled with the core —
    // without it the editor starts with an "unsupported block" stub.
    paragraph: Paragraph,
    bold: Bold,
    // or with a shortcut override:
    // bold: { class: Bold, shortcut: 'CMD+SHIFT+B' },
  },
});`,
  },
  {
    id: 'italic',
    exportName: 'Italic',
    type: 'inline',
    title: 'Italic',
    description:
      'Wraps selected text in `<i>` (pasted `<em>` is also preserved). Activated with Cmd/Ctrl+I or by clicking the I button in the inline toolbar.',
    importExample: `import { Italic } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `// A mark on a run of the block's text field:
// { "text": "world", "marks": { "italic": true } }`,
    saveDataExample: `{
  "type": "paragraph",
  "data": {
    "text": [{ "text": "Hello " }, { "text": "world", "marks": { "italic": true } }]
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Italic, Paragraph } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    // Paragraph is the default block and is not bundled with the core —
    // without it the editor starts with an "unsupported block" stub.
    paragraph: Paragraph,
    italic: Italic,
  },
});`,
  },
  {
    id: 'link',
    exportName: 'Link',
    type: 'inline',
    title: 'Link',
    description:
      'Wraps selected text in `<a href="...">`. Activated with Cmd/Ctrl+K. Clicking the button on existing linked text opens the URL input, so the link can be edited or removed.\n\n`target` and `rel` are always written alongside `href` and come from `BlokConfig.link`. The defaults are `_blank` and `nofollow`.\n\nFor same-page hrefs, `target="_self"` is forced: that means a `#anchor`, or a URL resolving to the current origin and pathname. A `link.transform` can override any of href, target and rel.',
    importExample: `import { Link } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `// A link mark on a run of the block's text field.
// target and rel are always written. These are the defaults:
// { "text": "Example", "marks": { "link": { "href": "https://example.com", "target": "_blank", "rel": "nofollow" } } }`,
    saveDataExample: `{
  "type": "paragraph",
  "data": {
    "text": [
      { "text": "Visit " },
      {
        "text": "Example",
        "marks": { "link": { "href": "https://example.com", "target": "_blank", "rel": "nofollow" } }
      }
    ]
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Link, Paragraph } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    // Paragraph is the default block and is not bundled with the core —
    // without it the editor starts with an "unsupported block" stub.
    paragraph: Paragraph,
    link: Link,
  },
});`,
  },
  {
    id: 'marker',
    exportName: 'Marker',
    type: 'inline',
    title: 'Marker',
    description:
      'Applies text colour or background colour to selected text. It uses `<mark style="color:...">` or `<mark style="background-color:...">`.\n\nClick the toolbar button to open the colour panel. It lists up to eight recently used colours first, then two columns of named colours, Text color and Background color. Each column has a Default row and nine presets. The Default row removes that colour. A colour you pick joins the recently used row the next time the panel opens.\n\nEvery color is saved as a CSS custom property, so themes can restyle it. Text colors use `var(--blok-<name>-text-soft)`. Background colors use `var(--blok-<name>-fill-soft-overlay)`. Older documents may hold `var(--blok-color-<name>-<text|bg>)`. Those still load and are rewritten to the new names.\n\nThe picker offers only the nine presets. Any other CSS colour applied programmatically is snapped to the perceptually nearest preset. There is no distance threshold.\n\nThree kinds of value pass through untouched.\n\n- A value already written as `var(...)`.\n- A value the colour parser cannot read, such as the CSS named colour `rebeccapurple`.\n- The default page background colours.\n\nRaw colours can sit on `<mark>` elements, for example when pasted from another editor. On load they are rewritten to the nearest preset var. So arbitrary hex values are not preserved.\n\nCmd/Ctrl+Shift+H does not open the picker. It re-applies the last colour picked in this session straight to the selection. On first use that is a yellow highlight (`var(--blok-yellow-fill-soft-overlay)`). It does nothing when the selection is collapsed.',
    importExample: `import { Marker } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `// A colour mark on a run of the block's text field. A preset is saved by name.
// Text colour:       { "text": "red text", "marks": { "color": "red" } }
// Background colour: { "text": "highlighted text", "marks": { "background": "yellow" } }`,
    saveDataExample: `{
  "type": "paragraph",
  "data": {
    "text": [{ "text": "highlighted text", "marks": { "background": "yellow" } }]
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Marker, Paragraph } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    // Paragraph is the default block and is not bundled with the core —
    // without it the editor starts with an "unsupported block" stub.
    paragraph: Paragraph,
    marker: Marker,
  },
});`,
  },
  {
    id: 'underline',
    exportName: 'Underline',
    type: 'inline',
    title: 'Underline',
    description:
      'Wraps selected text in `<u>`. Activated with Cmd/Ctrl+U or by clicking the U button in the inline toolbar.',
    importExample: `import { Underline } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `// A mark on a run of the block's text field:
// { "text": "world", "marks": { "underline": true } }`,
    saveDataExample: `{
  "type": "paragraph",
  "data": {
    "text": [{ "text": "Hello " }, { "text": "world", "marks": { "underline": true } }]
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Underline, Paragraph } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    // Paragraph is the default block and is not bundled with the core —
    // without it the editor starts with an "unsupported block" stub.
    paragraph: Paragraph,
    underline: Underline,
  },
});`,
  },
  {
    id: 'strikethrough',
    exportName: 'Strikethrough',
    type: 'inline',
    title: 'Strikethrough',
    description:
      'Wraps selected text in `<s>`. Activated with Cmd/Ctrl+Shift+S or by clicking the S button in the inline toolbar.',
    importExample: `import { Strikethrough } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `// A mark on a run of the block's text field:
// { "text": "world", "marks": { "strikethrough": true } }`,
    saveDataExample: `{
  "type": "paragraph",
  "data": {
    "text": [{ "text": "Hello " }, { "text": "world", "marks": { "strikethrough": true } }]
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Strikethrough, Paragraph } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    // Paragraph is the default block and is not bundled with the core —
    // without it the editor starts with an "unsupported block" stub.
    paragraph: Paragraph,
    strikethrough: Strikethrough,
  },
});`,
  },
  {
    id: 'inlineCode',
    exportName: 'InlineCode',
    type: 'inline',
    title: 'Inline Code',
    description:
      'Wraps selected text in `<code>`. Activated with Cmd/Ctrl+E or by clicking the code button in the inline toolbar. Useful for marking up variable names, function calls, and short code snippets within text.',
    importExample: `import { InlineCode } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `// A mark on a run of the block's text field:
// { "text": "getData()", "marks": { "code": true } }`,
    saveDataExample: `{
  "type": "paragraph",
  "data": {
    "text": [
      { "text": "Call " },
      { "text": "getData()", "marks": { "code": true } },
      { "text": " to fetch results" }
    ]
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { InlineCode, Paragraph } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    // Paragraph is the default block and is not bundled with the core —
    // without it the editor starts with an "unsupported block" stub.
    paragraph: Paragraph,
    inlineCode: InlineCode,
  },
});`,
  },
  {
    id: 'equation',
    exportName: 'Equation',
    type: 'inline',
    title: 'Equation',
    description:
      'Renders inline math (LaTeX) with KaTeX. Press Cmd/Ctrl+Shift+E to activate it. It wraps the selected text, or a formula typed into the popover input, in a `<span data-latex="...">`.\n\nThe `data-latex` attribute is the formula. The KaTeX markup is derived from it, is stripped on save, and is regenerated whenever the block renders (load, paste, undo).\n\nRead-only surfaces that never mount an editor, `blocksToHtml` and `<BlokView>`, display the source instead. Pass an `inlineRenderers` entry to render the math there too.',
    importExample: `import { Equation } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `// An embed in the block's text field. It holds only the formula, so nothing
// derived from KaTeX's rendering is saved. Plain-text previews and search
// indexes read the formula.
// { "embed": { "equation": { "expression": "E = mc^2" } } }`,
    saveDataExample: `// Render the math on a DOM-free view surface by plugging KaTeX in:
//   blocksToHtml(data, {
//     inlineRenderers: {
//       span: ({ attrs }) => attrs['data-latex'] === undefined
//         ? undefined
//         : katex.renderToString(attrs['data-latex'], { throwOnError: false }),
//     },
//   })
{
  "type": "paragraph",
  "data": {
    "text": [{ "text": "Einstein wrote " }, { "embed": { "equation": { "expression": "E = mc^2" } } }]
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Equation, Paragraph } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    // Paragraph is the default block and is not bundled with the core —
    // without it the editor starts with an "unsupported block" stub.
    paragraph: Paragraph,
    equation: Equation,
  },
});`,
  },
  {
    id: 'annotation',
    exportName: 'Annotation',
    type: 'inline',
    title: 'Note',
    description:
      'Adds a note to a phrase. A reader sees a dotted underline, and a card with the note opens on hover.\n\nThe writer selects text and presses Note in the inline toolbar. A small card opens and they type the note. The note is plain text, and line breaks are allowed. Under the note there is an optional caption line, quieter than the note, for example who said a quote. There is no keyboard shortcut.\n\nFour things save the note.\n\n- The Done button.\n- Cmd/Ctrl+Enter.\n- Escape.\n- A click elsewhere.\n\nClearing the text removes the note, and so does the remove button. Clicking an existing note in an editable editor opens the card to edit it, and the phrase shows a hand cursor.\n\nThe reader card opens half a second after the pointer rests on the phrase. A click pins it. Escape or a click elsewhere closes it. In read-only mode the phrase is focusable, and Enter or Space toggles the card.\n\nThe reader card works in every editor, even one that did not register the tool. Only writing and editing need the tool.\n\nThe tool is opt-in. It is not in `defaultInlineTools` or `allTools`, so register it explicitly under the `annotation` key.\n\nCopying and pasting text between blocks keeps the note. Find in page and plain-text copy see only the phrase, not the note.\n\nMarkdown export writes each note as a footnote. The phrase gets a `[^1]` reference, and the text and caption go into a `[^1]:` line at the end. Markdown import does not turn footnotes back into notes.',
    importExample: `import { Annotation } from '@bloklabs/core/tools';`,
    configOptions: [
      {
        option: 'defaultSubtitle',
        type: 'string',
        default: 'undefined',
        description:
          'Pre-fills the caption line of a new note. The writer can change or clear it. The config type is `AnnotationConfig`.',
      },
    ],
    saveDataShape: `// A mark on a run of the block's text field. Both values are plain text,
// and subtitle is optional.
// { "text": "phrase", "marks": { "annotation": { "text": "Note", "subtitle": "Subtitle" } } }
//
// The same run as HTML:
// <span data-blok-annotation="Note" data-blok-annotation-subtitle="Subtitle">phrase</span>
//
// Markdown export writes a footnote:
// phrase[^1]
//
// [^1]: Note — Subtitle`,
    saveDataExample: `{
  "type": "paragraph",
  "data": {
    "text": [
      { "text": "The launch slipped because of " },
      {
        "text": "the audit",
        "marks": { "annotation": { "text": "The security review took two extra weeks.", "subtitle": "From the team interview" } }
      }
    ]
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Annotation, Paragraph } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    // Paragraph is the default block and is not bundled with the core —
    // without it the editor starts with an "unsupported block" stub.
    paragraph: Paragraph,
    // Note is opt-in: it is not in defaultInlineTools or allTools.
    annotation: {
      class: Annotation,
      config: { defaultSubtitle: 'From the team interview' },
    },
  },
});`,
  },
  {
    id: 'clearFormat',
    exportName: 'ClearFormat',
    type: 'inline',
    title: 'Clear Format',
    description:
      'Removes inline formatting (bold, italic, underline, strikethrough, inline code, highlight) from the selected text. Links stay intact. Apply it by clicking the Tx button in the inline toolbar.',
    importExample: `import { ClearFormat } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `// Removes marks from the runs of the block's text field.
// [{ "text": "Hello", "marks": { "bold": true } }, { "text": " world" }]
// becomes [{ "text": "Hello world" }]`,
    saveDataExample: `{
  "type": "paragraph",
  "data": { "text": [{ "text": "Hello world" }] }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { ClearFormat, Paragraph } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    // Paragraph is the default block and is not bundled with the core —
    // without it the editor starts with an "unsupported block" stub.
    paragraph: Paragraph,
    clearFormat: ClearFormat,
  },
});`,
  },
  {
    id: 'supSub',
    exportName: 'SupSub',
    type: 'inline',
    title: 'Superscript & Subscript',
    description:
      'One toolbar button with a two-option popover. It toggles superscript (`<sup>`) or subscript (`<sub>`) on the selection. The two modes are mutually exclusive, so applying one removes the other. Shortcuts: Cmd/Ctrl+Period for superscript, Cmd/Ctrl+Comma for subscript.',
    importExample: `import { SupSub } from '@bloklabs/core/tools';`,
    configOptions: [],
    saveDataShape: `// A mark on a run of the block's text field:
// { "text": "2", "marks": { "sup": true } } or { "text": "2", "marks": { "sub": true } }`,
    saveDataExample: `{
  "type": "paragraph",
  "data": {
    "text": [{ "text": "E = mc" }, { "text": "2", "marks": { "sup": true } }]
  }
}`,
    usageExample: `import { Blok } from '@bloklabs/core';
import { Paragraph, SupSub } from '@bloklabs/core/tools';

const editor = new Blok({
  holder: 'editor',
  tools: {
    // Paragraph is the default block and is not bundled with the core —
    // without it the editor starts with an "unsupported block" stub.
    paragraph: Paragraph,
    supSub: SupSub,
  },
});`,
  },
];

// Derived lookup sets used by the documentation coverage unit test.
// When a new tool is added to defaultBlockTools/defaultInlineTools in src/tools/index.ts
// without a docs entry here, the coverage test fails immediately.
export const DOCUMENTED_BLOCK_TOOL_KEYS = new Set(
  TOOL_SECTIONS.filter((s) => s.type === 'block').map((s) => s.id)
);

export const DOCUMENTED_INLINE_TOOL_KEYS = new Set(
  TOOL_SECTIONS.filter((s) => s.type === 'inline').map((s) => s.id)
);

// The URL each documented tool has to be reachable at. Being documented is not
// the same as being discoverable: test/unit/architecture/docs-seo-surface-law.test.ts
// requires every path here to have route metadata AND a sitemap URL, so a new
// tool cannot ship as a page nothing links to and no crawler is told about.
// (Deduplicated: TOOL_SECTIONS carries a repeated id, matching the sidebar.)
export const DOCUMENTED_TOOL_ROUTE_PATHS = [
  ...new Set(TOOL_SECTIONS.map((s) => `/docs/${s.id}`)),
];

// Sidebar section structure used by the Tools page
export interface ToolsSidebarSection {
  title: string;
  links: { id: string; label: string }[];
}

export const TOOLS_SIDEBAR_SECTIONS: ToolsSidebarSection[] = [
  {
    title: 'Block Tools',
    links: TOOL_SECTIONS.filter((s) => s.type === 'block').map((s) => ({
      id: s.id,
      label: s.title,
    })),
  },
  {
    title: 'Inline Tools',
    links: TOOL_SECTIONS.filter((s) => s.type === 'inline').map((s) => ({
      id: s.id,
      label: s.title,
    })),
  },
];
