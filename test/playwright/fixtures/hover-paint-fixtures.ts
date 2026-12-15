import type { OutputData } from '@/types';
import { LEAF_FIXTURES } from './selection-paint-fixtures';

type Blocks = OutputData['blocks'];

/**
 * How a part paints under the pointer.
 * - `fill`: the shared row hover fill, `--blok-fill-hover-overlay`.
 * - `mention`: Notion's mention plate, `rgba(148,148,148,0.15)` plus a 3px spread of it.
 * - `none`: no fill and no shadow change.
 */
export type HoverPaint = 'fill' | 'mention' | 'none';

/**
 * A part of a block. `hover` is where the pointer goes; `painted` is the element read, when it is not the same one.
 * `block` is a suffix of the fixture id when the part sits in one of the fixture's other blocks.
 */
export interface HoverPart { name: string; hover: string; painted?: string; block?: string; paint: HoverPaint; }

/** One block under test. `blocks(id)` returns it first, with id `id`, plus any blocks it needs. */
export interface HoverFixture { tool: string; blocks: (id: string) => Blocks; parts: HoverPart[]; }

const fromLeaf = (tool: string): HoverFixture['blocks'] => {
  const leaf = LEAF_FIXTURES.find((fixture) => fixture.tool === tool);

  if (leaf === undefined) {
    throw new Error(`no selection-paint leaf fixture for ${tool}`);
  }

  return (id) => leaf.blocks(null, id);
};

const plain = (tool: string, parts: HoverPart[] = []): HoverFixture => ({ tool, blocks: fromLeaf(tool), parts });

const ROW = '[data-blok-testid="page-link"]';

/** Pages the page and page-link fixtures point at. The spec resolves them to these titles. */
export const HOVER_PAGE_TITLES: Record<string, string> = { roadmap: 'Roadmap', notes: 'Meeting notes' };

export const HOVER_FIXTURES: HoverFixture[] = [
  {
    tool: 'paragraph',
    blocks: (id) => [{
      id,
      type: 'paragraph',
      data: {
        text: 'See <a data-blok-page-id="roadmap">Roadmap</a> on <time data-blok-date="2026-12-12">December 12, 2026</time> with <span data-blok-person="u-ada">@Ada</span>, <span data-latex="x^2">x^2</span>, <code>code</code> and <a href="https://example.com/">a link</a> end',
      },
    }],
    parts: [
      { name: 'page mention', hover: 'a[data-blok-page-id]', paint: 'mention' },
      { name: 'date mention', hover: 'time[data-blok-date]', paint: 'none' },
      { name: 'person mention', hover: 'span[data-blok-person]', paint: 'none' },
      { name: 'inline equation', hover: 'span[data-latex]', paint: 'none' },
      { name: 'inline code', hover: 'code', paint: 'none' },
      { name: 'plain link', hover: 'a[href^="https"]', paint: 'none' },
    ],
  },
  plain('header'),
  {
    tool: 'list',
    blocks: (id) => [
      { id, type: 'list', data: { text: 'A to-do', style: 'checklist', checked: false } },
      { id: `${id}-done`, type: 'list', data: { text: 'A done to-do', style: 'checklist', checked: true } },
      { id: `${id}-bullet`, type: 'list', data: { text: 'A bulleted item', style: 'unordered' } },
      { id: `${id}-due`, type: 'list', data: { text: 'A dated to-do', style: 'checklist', due: '2026-12-24' } },
    ],
    parts: [
      { name: 'unchecked box', hover: 'input[type="checkbox"]', paint: 'fill' },
      // The to-do's assignee and due date box: a set value is a button, the box itself takes no paint.
      { name: 'due date', block: '-due', hover: '[data-blok-todo-due]', paint: 'fill' },
      { name: 'assignee and due date box', hover: '[data-blok-todo-box]', paint: 'none' },
      // Blue stays for links and focus rings (CLAUDE.md), so a checked box shows no hover ring.
      { name: 'checked box', block: '-done', hover: 'input[type="checkbox"]', paint: 'none' },
    ],
  },
  plain('table'),
  { ...plain('toggle'), parts: [ { name: 'arrow', hover: '[data-blok-toggle-arrow]', paint: 'fill' } ] },
  plain('callout'),
  {
    ...plain('database'),
    parts: [ { name: 'table row', hover: '[data-blok-database-table-row]', paint: 'none' } ],
  },
  plain('divider'),
  plain('spacer'),
  plain('breadcrumb', [ { name: 'crumb', hover: '[data-blok-crumb]', paint: 'fill' } ]),
  plain('table_of_contents', [ { name: 'contents row', hover: '[data-blok-toc-link]', paint: 'fill' } ]),
  plain('quote'),
  plain('code'),
  plain('math'),
  plain('image'),
  plain('file', [ { name: 'file row', hover: '[data-role="file-card"]', painted: 'div:has(> [data-role="file-card"])', paint: 'fill' } ]),
  plain('audio'),
  plain('video'),
  plain('tabs'),
  plain('embed'),
  plain('bookmark'),
  {
    tool: 'page',
    blocks: (id) => [{ id, type: 'page', data: { pageId: 'roadmap' } }],
    parts: [ { name: 'page row', hover: ROW, paint: 'fill' } ],
  },
  {
    tool: 'page-link',
    blocks: (id) => [{ id, type: 'page-link', data: { pageId: 'notes' } }],
    parts: [ { name: 'page row', hover: ROW, paint: 'fill' } ],
  },
  {
    tool: 'column_list',
    blocks: (id) => [
      { id, type: 'column_list', data: {}, content: [ `${id}-c1`, `${id}-c2` ] },
      { id: `${id}-c1`, type: 'column', data: {}, parent: id, content: [ `${id}-p1` ] },
      { id: `${id}-c2`, type: 'column', data: {}, parent: id, content: [ `${id}-p2` ] },
      { id: `${id}-p1`, type: 'paragraph', data: { text: 'Left column' }, parent: `${id}-c1` },
      { id: `${id}-p2`, type: 'paragraph', data: { text: 'Right column' }, parent: `${id}-c2` },
    ],
    parts: [],
  },
];

/** Opt-in tools a host registers itself; the law covers them too. */
export const OPT_IN_HOVER_TOOLS = [ 'page', 'page-link', 'breadcrumb' ] as const;

/** Tools not hovered on their own, each with the reason. */
export const HOVER_EXEMPTIONS: Record<string, string> = {
  column: 'Lives only inside a column_list; the column_list fixture hovers both of its columns.',
  tab: 'Lives only inside tabs; the tabs fixture renders and hovers one.',
  'database-row': 'Lives only inside a database; the database fixture hovers its table rows.',
  'database-comment': 'An annotation drawn by its database, never page content.',
};

/**
 * Block-level hover paints Blok keeps on purpose. The law skips these exact
 * elements for these tools only. Each needs the user's word to go.
 */
export const BLOCK_PAINT_EXEMPTIONS: Record<string, string> = {
  spacer: 'Edit-only dashed outline shows the empty space a spacer takes; Notion has no spacer block.',
};
