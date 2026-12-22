import type { OutputData } from '@/types';
import { LEAF_FIXTURES } from './selection-paint-fixtures';

type Blocks = OutputData['blocks'];

/**
 * The selection-behaviour registry: one row per block tool, saying how the
 * block enters a selection and what a selection of it does. Read by
 * test/playwright/tests/ui/selection-entry-law.spec.ts (the click map) and by
 * the selection lanes (Enter, activate, the block menu). Coverage:
 * test/unit/architecture/selection-behaviour-coverage-law.test.ts.
 *
 * Rule ids (E2, K6, M7…) are the ids in the selection lab's RULES.md
 * (~/Packages/.blok-undo/selection-lab/RULES.md). Each row states the target
 * behaviour. A click case Blok fails today carries `pending`: the RULES id it
 * waits on. The entry law runs it as `test.fail()`, so the lane that fixes it
 * must delete the `pending`.
 */

/**
 * What a single left click leaves behind.
 * - `select`: the block is selected (with its children, if any), nothing else.
 * - `caret`: a caret in the block's own text, nothing selected.
 * - `own`: the part acts on its own; no block is selected.
 * - `nothing`: no block selected and no caret in the block.
 */
export type ClickOutcome = 'select' | 'caret' | 'own' | 'nothing';

/**
 * Points on the block box, computed by the spec:
 * - `text`: the middle of the first glyph of the block's own text;
 * - `top-space` / `bottom-space`: 2px inside the holder's top / bottom edge, off the text line;
 * - `left-band`: 3px left of the content box, inside the block box the selection plate covers.
 * No right band: the content box ends at the editor's right edge, and a click past it is the host page's (RULES E5).
 */
export type BoxPoint = 'text' | 'top-space' | 'bottom-space' | 'left-band';

export interface ClickProbe {
  /** A `BoxPoint`, or the name of a part when `selector` is set. */
  at: string;
  /** The part to click, inside the block's holder. */
  selector?: string;
  /** Where on the part: its centre (default) or 1px inside its left edge. */
  point?: 'center' | 'left-edge';
  /** A suffix of the block id when the part sits in another block of the row. */
  block?: string;
  expect: ClickOutcome;
  /** The RULES id this case waits on. The spec runs it as `test.fail()`. */
  pending?: string;
}

/**
 * Enter on one selected block (RULES K4–K7):
 * - `caret-end`: the caret goes to the end of the block's own text;
 * - `caret-start`: the caret goes to the start of the block's own text (code, K4b);
 * - `own-line`: the caret goes to the end of the container's own line, not into a child;
 * - `edit`: the block opens its editor (formula, link or upload input);
 * - `new-line`: an empty text block is added after it, with the caret;
 * - `none`: nothing changes.
 */
export type EnterAction = 'caret-end' | 'caret-start' | 'own-line' | 'edit' | 'new-line' | 'none';

/**
 * Cmd+Enter on a selection (RULES K9), through the tool's `activate()`:
 * - `toggle-checked`: every selected to-do flips;
 * - `toggle-open`: every selected toggle opens or closes;
 * - `open`: the page opens (the host's `open` is called);
 * - `full-screen` / `preview`: a full-screen viewer or a preview opens;
 * - `edit`: the block opens its editor;
 * - `none`: nothing changes.
 */
export type ActivateAction = 'none' | 'toggle-checked' | 'toggle-open' | 'open' | 'full-screen' | 'preview' | 'edit';

/** Key cases the keys law runs on each row. */
export type KeyCase = 'enter' | 'activate' | 'space' | 'type' | 'slash' | 'shift-enter';

/**
 * A block menu row: its `data-blok-item-name`. Core adds `convert-to` (Turn into),
 * a selection's `block-color` and `more-options`; the tool's own rows keep its names (RULES M5–M8).
 */
export type MenuRow = string;

export interface SelectionBehaviourFixture {
  tool: string;
  /** The block under test first, with id `id`, plus any blocks it needs. */
  blocks: (id: string) => Blocks;
  /** RULES E2 / §1f: a click on the block box off the text line selects the block. */
  clickSelects: boolean;
  /** The click map the entry law runs. */
  clicks: ClickProbe[];
  enter: EnterAction;
  /** RULES K9: what Cmd+Enter does on a selection of this kind. */
  activate: ActivateAction;
  /** A suffix of the block id Cmd+Enter is pressed on, when it is another block of the row. */
  activateBlock?: string;
  /**
   * Key cases Blok fails today, with the RULES id each waits on. The keys law
   * runs them as `test.fail()`, so the lane that fixes one must delete its line.
   */
  keysPending?: Partial<Record<KeyCase, string>>;
  /** RULES K32: Cmd+Alt+digit and Turn into act on it. */
  turnable: boolean;
  /** RULES M11: the Color submenu is offered. */
  colorable: boolean;
  /** Mirrors the tool's static `acceptsChildren`; the coverage law checks it. */
  acceptsChildren: boolean;
  /** RULES K3: Space on one selected block opens full screen. */
  fullScreen: boolean;
  /** RULES M3: the line heading the block's menu. */
  menuTitle: string;
  /** RULES M7: the menu's first group, in order. Empty when the kind has nothing of its own. */
  menuFirstGroup: MenuRow[];
  /** Keys whose result on this kind differs from the generic rule, with the RULES id and what happens. */
  keyExceptions: Record<string, string>;
}

const fromLeaf = (tool: string): SelectionBehaviourFixture['blocks'] => {
  const leaf = LEAF_FIXTURES.find((fixture) => fixture.tool === tool);

  if (leaf === undefined) {
    throw new Error(`no selection-paint leaf fixture for ${tool}`);
  }

  return (id) => leaf.blocks(null, id);
};

const BOX_POINTS: BoxPoint[] = [ 'top-space', 'bottom-space', 'left-band' ];

/** The box points, all with one outcome. `pending` is one RULES id for all of them, or one per point. */
const box = (expect: ClickOutcome, pending?: string | Partial<Record<BoxPoint, string>>): ClickProbe[] => BOX_POINTS.map((at) => {
  const waits = typeof pending === 'string' ? pending : pending?.[at];

  return { at, expect, ...(waits === undefined ? {} : { pending: waits }) };
});

const TEXT: ClickProbe = { at: 'text', expect: 'caret' };

/** The defaults of a text block; a row overrides what differs. */
const textKind = (tool: string, rest: Partial<SelectionBehaviourFixture> = {}): SelectionBehaviourFixture => ({
  tool,
  // Lazy: a row that brings its own blocks needs no leaf fixture.
  blocks: (id) => fromLeaf(tool)(id),
  clickSelects: true,
  clicks: [ TEXT, ...box('select', 'E2') ],
  enter: 'caret-end',
  activate: 'none',
  turnable: true,
  colorable: true,
  acceptsChildren: true,
  fullScreen: false,
  menuTitle: tool,
  menuFirstGroup: [ 'convert-to', 'block-color' ],
  keyExceptions: {},
  ...rest,
});

/** The defaults of a block with no text line of its own; a row overrides what differs. */
const objectKind = (tool: string, rest: Partial<SelectionBehaviourFixture> = {}): SelectionBehaviourFixture => ({
  tool,
  blocks: (id) => fromLeaf(tool)(id),
  clickSelects: true,
  clicks: box('select', 'E2'),
  enter: 'new-line',
  activate: 'none',
  turnable: false,
  colorable: false,
  acceptsChildren: true,
  fullScreen: false,
  menuTitle: tool,
  menuFirstGroup: [],
  keyExceptions: {},
  ...rest,
});

/** Pages the page and page-link rows point at. The spec resolves them to these titles. */
export const SELECTION_PAGE_TITLES: Record<string, string> = { roadmap: 'Roadmap', notes: 'Meeting notes' };

const PAGE_ROW = '[data-blok-testid="page-link"]';

export const SELECTION_BEHAVIOUR_FIXTURES: SelectionBehaviourFixture[] = [
  textKind('paragraph', { menuTitle: 'Text' }),
  textKind('header', {
    blocks: (id) => [
      ...fromLeaf('header')(id),
      { id: `${id}-toggle`, type: 'header', data: { text: 'A toggle heading', level: 2, isToggleable: true, isOpen: false } },
    ],
    clicks: [ TEXT, ...box('select', 'E2'), { at: 'toggle arrow', block: '-toggle', selector: '[data-blok-toggle-arrow]', expect: 'own' } ],
    keyExceptions: {
      'ControlOrMeta+Enter': 'K9: a toggle heading opens or closes',
      ArrowLeft: 'K16: an open toggle heading closes',
      ArrowRight: 'K16: a closed toggle heading opens',
    },
    activate: 'toggle-open',
    menuTitle: 'Heading 2',
    activateBlock: '-toggle',
  }),
  textKind('list', {
    blocks: (id) => [
      { id, type: 'list', data: { text: 'A bulleted item', style: 'unordered' } },
      // Two list items close up and their holders overlap, so a line keeps the bullet's edges its own.
      { id: `${id}-gap`, type: 'paragraph', data: { text: 'Between the items' } },
      { id: `${id}-todo`, type: 'list', data: { text: 'A to-do', style: 'checklist', checked: false } },
    ],
    clicks: [
      TEXT,
      ...box('select', 'E2'),
      { at: 'marker', selector: '[data-list-marker]', expect: 'select', pending: 'E10' },
      { at: 'checkbox', block: '-todo', selector: 'input[type="checkbox"]', expect: 'own' },
    ],
    activate: 'toggle-checked',
    menuTitle: 'Bulleted list',
    // List format: the USER removed the list style rows (Heading Level Lab, 2026-11-18).
    activateBlock: '-todo',
    keyExceptions: { 'ControlOrMeta+Enter': 'K9: a to-do toggles checked' },
  }),
  objectKind('table', {
    clickSelects: false,
    // A cell's line is a block of its own inside the table's holder.
    clicks: [ { at: 'text', selector: '[contenteditable="true"]', expect: 'caret' }, ...box('nothing', { 'top-space': 'E11' }) ],
    enter: 'own-line',
    acceptsChildren: true,
    menuTitle: 'Table',
    // No Turn into database: Blok has no table-to-database conversion.
    menuFirstGroup: [ 'table-fit-to-page-width', 'table-heading-row', 'table-heading-column', 'more-options' ],
    keyExceptions: {
      Enter: 'C7: the caret goes to the end of the first cell',
      Escape: 'C6: from a caret in a cell it climbs cell, row, table, then clears, as Notion',
    },
  }),
  textKind('toggle', {
    menuTitle: 'Toggle list',
    clicks: [ TEXT, ...box('select', 'E2'), { at: 'arrow', selector: '[data-blok-toggle-arrow]', expect: 'own' } ],
    enter: 'own-line',
    activate: 'toggle-open',
    keyExceptions: {
      'ControlOrMeta+Enter': 'K9: opens or closes',
      ArrowLeft: 'K16: an open toggle closes',
      ArrowRight: 'K16: a closed toggle opens; an open one selects its first child',
    },
  }),
  textKind('callout', {
    // Its text is its first child's, so the box points and the icon are its own.
    clicks: [ ...box('select', 'E2'), { at: 'icon', selector: '[data-blok-testid="callout-emoji-btn"]', expect: 'own' } ],
    // K5/K6: its text line is a child block, so Enter adds a line after it.
    enter: 'new-line',
    menuTitle: 'Callout',
    menuFirstGroup: [ 'convert-to', 'callout-color', 'callout-edit-icon' ],
    keyExceptions: { 'ControlOrMeta+Alt+0': 'K34: turning it into text unwraps it' },
  }),
  objectKind('database', {
    clickSelects: false,
    clicks: box('nothing', { 'top-space': 'E12' }),
    enter: 'none',
    menuTitle: 'Database',
    // `database-turn-into-page` leads once the host can make pages (databasePages).
    menuFirstGroup: [ 'database-edit-icon', 'database-lock', 'more-options' ],
    keyExceptions: {
      // Up from the block below picks the last row the same way; selection-database-rows.spec.ts presses both.
      ArrowDown: 'C8: a table or list view picks its first row, not the block below',
      Backspace: 'K10: asks before deleting',
      'ControlOrMeta+Shift+d': 'K30: duplicates without content',
      Enter: 'K7: nothing visible',
    },
    // Blok adds a line after it today.
    keysPending: { enter: 'K7' },
  }),
  objectKind('divider', {
    menuTitle: 'Divider',
    clicks: [ ...box('select', 'E2'), { at: 'line', selector: '[data-blok-divider]', expect: 'select', pending: 'E9' } ],
  }),
  objectKind('spacer', { menuTitle: 'Spacer' }),
  objectKind('breadcrumb', {
    menuTitle: 'Breadcrumb',
    clicks: [ ...box('select', { 'left-band': 'E2' }), { at: 'crumb', selector: '[data-blok-crumb]', expect: 'own' } ],
    acceptsChildren: false,
  }),
  objectKind('table_of_contents', {
    blocks: (id) => [
      { id, type: 'table_of_contents', data: {} },
      { id: `${id}-h`, type: 'header', data: { text: 'Outlined heading', level: 2 } },
    ],
    clicks: [ ...box('select', 'E2'), { at: 'contents row', selector: '[data-blok-toc-link]', expect: 'own' } ],
    colorable: true,
    acceptsChildren: false,
    menuTitle: 'Table of contents',
    menuFirstGroup: [ 'block-color' ],
  }),
  textKind('quote', {
    clicks: [ TEXT, ...box('select', 'E2'), { at: 'bar', selector: '[data-blok-tool="quote"]', point: 'left-edge', expect: 'select', pending: 'E10' } ],
    menuTitle: 'Quote',
    // No Color: the quote keeps no block colour yet (RULES M11).
    menuFirstGroup: [ 'convert-to', 'quote-size' ],
  }),
  textKind('code', {
    clicks: [ { at: 'text', selector: '[data-blok-testid="code-content"]', expect: 'caret' }, ...box('select', 'E2'), { at: 'copy', selector: '[data-blok-testid="code-copy-btn"]', expect: 'own' } ],
    colorable: false,
    enter: 'caret-start',
    menuTitle: 'Code',
    // No Caption or Wrap code: Blok's code block has neither.
    menuFirstGroup: [ 'convert-to', 'code-copy', 'code-language' ],
    keyExceptions: { Enter: 'K4b: the caret goes to the start' },
  }),
  objectKind('image', {
    // E8 (USER 2026-12-15): the picture opens the preview.
    clicks: [ ...box('select', { 'left-band': 'E2' }), { at: 'picture', selector: 'img', expect: 'own' } ],
    fullScreen: true,
    activate: 'full-screen',
    menuTitle: 'Image',
    // No Copy image. More options: Edit, View full screen, Copy URL.
    menuFirstGroup: [ 'image-replace', 'image-download', 'image-caption', 'image-alignment', 'more-options' ],
    keyExceptions: { Space: 'K3: opens full screen', 'ControlOrMeta+Enter': 'K9: opens full screen' },
  }),
  objectKind('file', {
    // A text file: Blok previews text, not pictures, so Cmd+Enter has a preview to open.
    blocks: (id) => [ { id, type: 'file', data: { url: 'data:text/plain;base64,SGVsbG8sIEJsb2sh', fileName: 'notes.txt', mimeType: 'text/plain', size: 12 } } ],
    clicks: [ ...box('select', 'E2'), { at: 'file row', selector: '[data-role="file-card"]', expect: 'own' } ],
    enter: 'edit',
    activate: 'preview',
    colorable: true,
    menuTitle: 'File',
    // No Color or Rename yet. `file-open-new-tab` (Notion's View original) follows Caption once the url is http(s).
    menuFirstGroup: [ 'file-replace', 'file-caption', 'more-options' ],
    keyExceptions: { Enter: 'K7: opens its upload input', 'ControlOrMeta+Enter': 'K9: opens the preview' },
    // Blok has no upload editor for a file that has one; Enter adds a line after it.
    keysPending: { enter: 'K7' },
  }),
  objectKind('audio', {
    clicks: [ ...box('select', 'E2'), { at: 'play', selector: '[data-role="audio-play"]', expect: 'own' } ],
    // Blok's own rows (loop, playback statistics…) fold under More options.
    menuTitle: 'Audio',
    menuFirstGroup: [ 'audio-replace', 'audio-caption', 'more-options' ],
  }),
  objectKind('video', {
    clicks: [ ...box('select', { 'left-band': 'E2' }), { at: 'poster', selector: '[data-role="video-media"]', expect: 'own' } ],
    menuTitle: 'Video',
    menuFirstGroup: [ 'video-replace', 'video-caption', 'more-options' ],
  }),
  objectKind('tabs', {
    menuTitle: 'Tabs',
    menuFirstGroup: [ 'tabs-layout-top', 'tabs-layout-side' ],
    keyExceptions: { Enter: 'C9: a new line after it, by analogy with K6 (Blok only)' },
  }),
  objectKind('embed', {
    clicks: [ ...box('select', 'E2'), { at: 'frame', selector: '[data-blok-testid="embed-frame"]', expect: 'own' } ],
    enter: 'edit',
    activate: 'preview',
    fullScreen: true,
    menuTitle: 'Embed',
    // No Caption or Full screen rows yet. `embed-open-original` (Notion's View original) follows Replace once the source is http(s).
    menuFirstGroup: [ 'embed-replace', 'more-options' ],
    keyExceptions: { Space: 'K3: opens full screen', Enter: 'K7: opens its link input', 'ControlOrMeta+Enter': 'K9: opens the preview' },
    // Blok has no link editor, full-screen view or preview for an embed with a source yet.
    keysPending: { enter: 'K7', activate: 'K9', space: 'K3' },
  }),
  objectKind('bookmark', {
    clicks: [ ...box('select', 'E2'), { at: 'card', selector: '[data-blok-testid="bookmark-card"]', expect: 'own' } ],
    enter: 'edit',
    colorable: true,
    menuTitle: 'Bookmark',
    // No Color or Caption yet; Blok's own rows stay.
    menuFirstGroup: [ 'bookmark-open-original', 'bookmark-copy-url' ],
    keyExceptions: { Enter: 'K7: opens its link input' },
    // Blok has no link editor for a bookmark with a source; Enter adds a line after it.
    keysPending: { enter: 'K7' },
  }),
  objectKind('math', {
    blocks: (id) => [ { id, type: 'math', data: { latex: 'E = mc^2' } } ],
    clicks: [ ...box('select', 'E2'), { at: 'card', selector: '[data-blok-math-card]', expect: 'own' } ],
    enter: 'edit',
    activate: 'edit',
    turnable: true,
    acceptsChildren: false,
    menuTitle: 'Block equation',
    menuFirstGroup: [ 'convert-to' ],
    keyExceptions: { Enter: 'K7: opens the TeX editor', 'ControlOrMeta+Enter': 'K9: opens the TeX editor' },
  }),
  objectKind('page', {
    blocks: (id) => [ { id, type: 'page', data: { pageId: 'roadmap' } } ],
    clickSelects: false,
    clicks: [ ...box('nothing'), { at: 'page row', selector: PAGE_ROW, expect: 'own' } ],
    activate: 'open',
    turnable: true,
    colorable: true,
    acceptsChildren: false,
    menuTitle: 'Page',
    menuFirstGroup: [ 'convert-to', 'block-color', 'page-edit-icon', 'page-rename' ],
    keyExceptions: { Backspace: 'K10: goes to Trash with a Restore toast', 'ControlOrMeta+Enter': 'K9: opens the page' },
  }),
  objectKind('page-link', {
    blocks: (id) => [ { id, type: 'page-link', data: { pageId: 'notes' } } ],
    clicks: [ ...box('select', 'E2'), { at: 'page row', selector: PAGE_ROW, expect: 'own' } ],
    activate: 'open',
    colorable: true,
    acceptsChildren: false,
    menuTitle: 'Link to page',
    // No Color yet (RULES M11).
    menuFirstGroup: [],
    keyExceptions: { Enter: 'not measured in Notion; K6 by analogy with a page', 'ControlOrMeta+Enter': 'K9: opens the page' },
  }),
  objectKind('column_list', {
    blocks: (id) => [
      { id, type: 'column_list', data: {}, content: [ `${id}-c1`, `${id}-c2` ] },
      { id: `${id}-c1`, type: 'column', data: {}, parent: id, content: [ `${id}-p1` ] },
      { id: `${id}-c2`, type: 'column', data: {}, parent: id, content: [ `${id}-p2` ] },
      { id: `${id}-p1`, type: 'paragraph', data: { text: 'Left column' }, parent: `${id}-c1` },
      { id: `${id}-p2`, type: 'paragraph', data: { text: 'Right column' }, parent: `${id}-c2` },
    ],
    // A column list is a selection unit (C5, Q1); a click on its box selects it in Notion (E2).
    clicks: [ ...box('select', 'E2'), { at: 'left column text', block: '-p1', selector: '[contenteditable="true"]', expect: 'caret' } ],
    menuTitle: 'Columns',
    // Notion offers Turn into ›; Blok has no conversion for a column list yet (M7).
    menuFirstGroup: [],
  }),
];

/** Tools with no row of their own, each with the reason. */
export const SELECTION_BEHAVIOUR_EXEMPTIONS: Record<string, string> = {
  column: 'Lives only inside a column_list; the column_list row renders two of them.',
  tab: 'Lives only inside tabs; the tabs row renders one.',
  'database-row': 'Lives only inside a database. Up and Down reach it as the view\'s row pick, never as a block selection (C8); the database row and selection-database-rows.spec.ts cover it.',
  'database-comment': 'An annotation drawn by its database, never page content.',
};
