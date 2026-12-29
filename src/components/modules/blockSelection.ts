/**
 * @class BlockSelection
 * @classdesc Manages Block selection with shortcut CMD+A
 * @module BlockSelection
 * @version 1.0.0
 */
import type { SanitizerConfig } from '../../../types/configs';
import { Module } from '../__module';
import type { Block } from '../block';
import { DATA_ATTR } from '../constants';
import { KEYBOARD_OWNER_EDGE_EVENT, KEYBOARD_OWNER_SELECT_ALL } from '../constants/data-attributes';
import { Dom as $ } from '../dom';
import { blocksToMarkdown, type MarkdownPageOptions } from '../../markdown/blocks-to-markdown';
import { safeHref } from '../utils/sanitize-url';
import type { PageConfig } from '../../tools/page/types';
import { planTextSelection, shareHasText, type CrossBlockTextSelection } from '../selection/cross-block-range';
import { SelectionUtils } from '../selection/index';
import { clean, composeSanitizerConfig } from '../utils/sanitizer';
import { showNearest } from '../utils/reveal-block';
import { announce } from '../utils/announcer';
import { SelectionFakeCursor } from '../selection/fake-cursor';
import { pageSelection } from '../utils/page-selection';
import { byIdIn } from '../utils/block-structure';
import { selectOnly } from '../utils/selected-blocks';
import { Shortcuts } from '../utils/shortcuts';
import { translateToolName, translateToolTitle } from '../utils/tools';
import { ownClone } from '../utils/own-element';
import { linkToBlock, linkToHtml, rememberCut, type CopyLink } from '../utils/copy-as-link';
import { convertStringToBlockData } from '../utils/blocks';
import { TOOL_NAME as LIST_TOOL_NAME } from '../../tools/list/constants';
import { buildSemanticListHtml, type SemanticListItem } from '../../tools/list/dom-builder';
import { TOOL_NAME as CODE_TOOL_NAME, HIGHLIGHTABLE_LANGUAGES } from '../../tools/code/constants';
import { CODE_FILENAME_ATTR, CODE_LANGUAGE_ATTR } from './paste/constants';
import { TOOL_NAME as TOGGLE_TOOL_NAME } from '../../tools/toggle/constants';
import { TOOL_NAME as CALLOUT_TOOL_NAME } from '../../tools/callout/constants';
import { INLINE_TEXT_SANITIZE } from '../shared/inline-content-sanitize';
import { resolvePresetColors } from '../shared/resolve-preset-colors';
import { parseUntrustedHtml } from '../utils/inert-html';
import { PAGE_REFERENCE_ATTR, PAGE_REFERENCE_FALLBACK } from '../../shared/page-reference';
import { isPagePointer } from '../../shared/page-pointer';
import { BLOK_HOSTED_IMAGE_ATTR } from '../../shared/clipboard-html';
import { databaseRowTitle, titlePropertyIdOf } from '../../shared/database-rows';
import type { ListItemStyle } from '../../tools/list/types';
import { tableClipboardHtml } from '../../tools/table/table-cell-clipboard';
import type { ClipboardBlockData } from '../../tools/table/types';
import type { TableData } from '../../shared/table/types';
import { getElementDirection } from '../utils/direction';
import { isInAnnotation } from './blockManager/new-block-placement';
import { rangeCutter, sliceHtmlByText, type BlockCut } from '../utils/range-cut';
import { isInsideKeyboardOwner } from './blockEvents/utils/keyboard';
import { isModKey } from '../utils/mod-key';
import { smallest } from '../../shared/large-arrays';

/**
 * A run of consecutive selected blocks for clipboard serialization: either a
 * group of adjacent list blocks (emitted as a single semantic list) or a single
 * non-list block (emitted via the sanitize path).
 */
type ClipboardSegment =
  | { type: 'list'; items: Block[] }
  | { type: 'other'; block: Block };

/**
 * A block a text selection covers only in part: its data and html cut to the
 * selected text. `tool` is set when the block could not be cut in place and
 * goes out as a paragraph of the selected text.
 */
interface BlockPart {
  data: Record<string, unknown>;
  html: string;
  tool?: string;
}

/** The partly covered blocks of a copy. Absent when whole blocks are copied. */
type BlockParts = Map<Block, BlockPart>;

/** One block in the `application/x-blok` payload. */
interface ClipboardEntry {
  id: string;
  tool: string;
  data: Record<string, unknown>;
  tunes: Record<string, unknown>;
  parentId: string | null;
  contentIds?: string[];
  indent: number;
  /** A cut token lets the first paste recreate a singleton block. */
  cut?: string;
  link?: CopyLink;
  /** A row copied without its database: its title, which only the database's schema names. */
  title?: string;
  /** Whether this browser shows the block open. Personal state, so it is kept out of `data`. */
  open?: boolean;
}

/**
 * Throttle window (ms) for per-step navigation-mode position announcements.
 * Mirrors the drag announcer's throttle so a rapid run of arrow presses
 * collapses to a single "{tool}, {position} of {total}" announcement instead
 * of flooding assistive technology.
 */
const NAVIGATION_ANNOUNCE_THROTTLE_MS = 300;

const BLOCK_HOLDER_SELECTOR = `[${DATA_ATTR.element}]`;

const HEADER_TOOL_NAME = 'header';
const DIVIDER_TOOL_NAME = 'divider';
const QUOTE_TOOL_NAME = 'quote';
const TAB_TOOL_NAME = 'tab';

/** Top-level tags that already make their own block in the copied HTML. */
const CLIPBOARD_BLOCK_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'UL', 'OL', 'TABLE']);

/**
 * The text of a range with each `<br>` as a newline.
 * `Range.toString()` drops `<br>` entirely.
 * @param range - the range to read
 */
const rangeToPlainText = (range: Range): string => {
  const fragment = range.cloneContents();

  fragment.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));

  return fragment.textContent ?? '';
};
/**
 * Put a text selection's copy at depth 0: each block whose parent was left
 * out loses its parent's depth, and so does its subtree. A run of list items
 * keeps the depths of its items relative to its shallowest item.
 * @param entries - the copied blocks, parents first
 */
const rebaseToSelection = (entries: ClipboardEntry[]): ClipboardEntry[] => {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const rootOf = (entry: ClipboardEntry): ClipboardEntry => {
    const parent = entry.parentId === null ? undefined : byId.get(entry.parentId);

    return parent === undefined ? entry : rootOf(parent);
  };
  // A list item saved at depth 0 has no depth key.
  const depthOf = (entry: ClipboardEntry): number | undefined => {
    if (entry.tool !== LIST_TOOL_NAME) {
      return undefined;
    }

    return typeof entry.data.depth === 'number' ? entry.data.depth : 0;
  };
  const runs: ClipboardEntry[][] = [];

  for (const entry of entries.filter((candidate) => rootOf(candidate) === candidate)) {
    const run = runs[runs.length - 1];
    const last = run?.[run.length - 1];

    if (last !== undefined && depthOf(last) !== undefined && depthOf(entry) !== undefined && last.parentId === entry.parentId) {
      run.push(entry);
    } else {
      runs.push([entry]);
    }
  }

  const baseOf = new Map(runs.flatMap((run) => {
    const base = smallest(run.map((entry) => depthOf(entry) ?? 0));

    return run.map((entry) => [entry, base] as const);
  }));

  return entries.map((entry) => {
    const root = rootOf(entry);
    const depth = entry.data.depth;

    return {
      ...entry,
      indent: Math.max(entry.indent - root.indent, 0),
      ...(depthOf(entry) === undefined || typeof depth !== 'number' ? {} : { data: { ...entry.data, depth: Math.max(depth - (baseOf.get(root) ?? 0), 0) } }),
    };
  });
};

const TABLE_CELL_BLOCKS_SELECTOR = '[data-blok-table-cell-blocks]';
const TABLE_TOOL_NAME = 'table';

/**
 *
 */
export class BlockSelection extends Module {
  /**
   * Sometimes .anyBlockSelected can be called frequently,
   * for example at ui@selectionChange (to clear native browser selection in CBS)
   * We use cache to prevent multiple iterations through all the blocks
   * @private
   */
  private anyBlockSelectedCache: boolean | null = null;

  /**
   * Flag indicating whether navigation mode is active.
   * In navigation mode, user can navigate between blocks using arrow keys
   * and press Enter to start editing the focused block.
   */
  private _navigationModeEnabled = false;

  /**
   * The focused block in navigation mode. Stored as the block, not its index,
   * so a block inserted above it does not move focus.
   */
  private navigationFocus: Block | undefined;

  /**
   * Pending timeout for the throttled navigation-mode position announcement.
   */
  private navigationAnnounceTimeoutId: ReturnType<typeof setTimeout> | null = null;

  /**
   * The most recent block index awaiting a throttled position announcement.
   */
  private pendingNavigationAnnounceIndex: number | null = null;

  /**
   * The block index last announced, so an unchanged position is not re-announced.
   */
  private lastAnnouncedNavigationIndex: number | null = null;

  /**
   * Sanitizer Config
   * @returns {SanitizerConfig}
   */
  private get sanitizerConfig(): SanitizerConfig {
    const baseConfig: SanitizerConfig = {
      p: {},
      h1: {},
      h2: {},
      h3: {},
      h4: {},
      h5: {},
      h6: {},
      ol: {},
      ul: {},
      li: {},
      /**
       * Table tags on the COPY side. Without them the sanitizer unwrapped a copied
       * table into loose paragraphs, so pasting into Word / Google Docs lost the
       * grid. This is NOT a tool `pasteConfig` (that map doubles as the tag→tool
       * substitution registry — see the Paste attribute law); it is the clipboard
       * whitelist for the outbound direction only.
       */
      table: {},
      thead: {},
      tbody: {},
      tfoot: {},
      tr: {},
      th: {
        colspan: true,
        rowspan: true,
      },
      td: {
        colspan: true,
        rowspan: true,
      },
      img: {
        src: true,
        width: true,
        height: true,
        [BLOK_HOSTED_IMAGE_ATTR]: true,
      },
      blockquote: {},
      pre: {},
      ...INLINE_TEXT_SANITIZE,
      // After the spread: its `rel: true` would override a host's own `rel` rule.
      a: {
        href: true,
      },
    };

    return composeSanitizerConfig(this.config.sanitizer as SanitizerConfig, baseConfig);
  }

  /**
   * Flag that identifies all Blocks selection
   * @returns {boolean}
   */
  public get allBlocksSelected(): boolean {
    const { BlockManager } = this.Blok;

    return BlockManager.blocks.every((block) => block.selected);
  }

  /**
   * Set selected all blocks
   * @param {boolean} state - state to set
   */
  public set allBlocksSelected(state: boolean) {
    const { BlockManager } = this.Blok;

    const marked = state
      ? BlockManager.blocks.filter((block) => !isInAnnotation(block, (id) => BlockManager.getBlockById(id)))
      : [];

    selectOnly(BlockManager.blocks, new Set(marked));

    this.clearCache();
  }

  /**
   * Flag that identifies any Block selection
   * @returns {boolean}
   */
  public get anyBlockSelected(): boolean {
    const { BlockManager } = this.Blok;

    if (this.anyBlockSelectedCache === null) {
      this.anyBlockSelectedCache = BlockManager.blocks.some((block) => block.selected);
    }

    return this.anyBlockSelectedCache;
  }

  /**
   * Return selected Blocks array
   * @returns {Block[]}
   */
  public get selectedBlocks(): Block[] {
    return this.Blok.BlockManager.blocks.filter((block: Block) => block.selected);
  }

  /**
   * Returns true if navigation mode is currently active
   * @returns {boolean}
   */
  public get navigationModeEnabled(): boolean {
    return this._navigationModeEnabled;
  }

  /**
   * Returns the currently focused block in navigation mode
   * @returns {Block | undefined}
   */
  public get navigationFocusedBlock(): Block | undefined {
    if (!this._navigationModeEnabled || this.navigationFocus === undefined) {
      return undefined;
    }

    const { BlockManager } = this.Blok;

    if (!BlockManager.blocks.includes(this.navigationFocus)) {
      // A peer convert swaps in a new Block object with the same id; follow it.
      this.navigationFocus = BlockManager.getBlockById(this.navigationFocus.id);
    }

    return this.navigationFocus;
  }

  /**
   * Drop navigation focus from a block a remote peer deleted, matched by id,
   * so a later block with the same id is not taken for a convert of it.
   * @param block - the block being deleted
   */
  public forgetRemovedBlock(block: Block): void {
    if (this.navigationFocus?.id === block.id) {
      this.navigationFocus = undefined;
    }
  }

  /**
   * Flag used to define block selection
   * First CMD+A defines it as true and then second CMD+A selects all Blocks
   * @type {boolean}
   */
  private needToSelectAll = false;

  /**
   * Flag used to define native input selection
   * In this case we allow double CMD+A to select Block
   * @type {boolean}
   */
  private nativeInputSelected = false;

  /**
   * Flag identifies any input selection
   * That means we can select whole Block
   * @type {boolean}
   */
  private readyToBlockSelection = false;

  /**
   * Flag used to define the container-scoped intermediate stage.
   * When the working Block is nested inside a container (column/toggle/callout),
   * the first escalation selects the container's siblings; the next selects all
   * Blocks. This flag records that the container stage has already happened.
   * @type {boolean}
   */
  private containerBlocksSelected = false;

  /**
   * Flag used to define the subtree-scoped intermediate stage (Notion parity).
   * When the working Block owns nested descendants (its `contentIds` is
   * non-empty), the escalation after the single-Block stage selects the working
   * Block PLUS its entire subtree before climbing to the container/all-Blocks
   * stages. This flag records that the subtree stage has already happened so a
   * further Cmd+A keeps escalating.
   * @type {boolean}
   */
  private subtreeBlocksSelected = false;

  /**
   * SelectionUtils instance
   * @type {SelectionUtils}
   */
  private selection: SelectionUtils = new SelectionUtils();

  /**
   * Module Preparation
   * Registers Shortcuts CMD+A and CMD+C
   * to select all and copy them
   */
  public prepare(): void {
    /**
     * Re-create SelectionUtils instance to ensure fresh state.
     */
    this.selection = new SelectionUtils();

    /**
     * CMD/CTRL+A selection shortcut
     */
    Shortcuts.add({
      name: 'CMD+A',
      handler: (event: KeyboardEvent) => {
        const { BlockManager, ReadOnly } = this.Blok;

        /**
         * We use Blok's Block selection on CMD+A ShortCut instead of Browsers
         */
        if (ReadOnly.isEnabled) {
          event.preventDefault();
          this.selectAllBlocks();

          return;
        }

        /**
         * When one page consist of two or more Blok instances
         * Shortcut module tries to handle all events.
         * Thats why Blok's selection works inside the target Blok, but
         * for others error occurs because nothing to select.
         *
         * Prevent such actions if focus is not inside the Blok
         */
        if (!BlockManager.currentBlock) {
          return;
        }

        this.handleCommandA(event);
      },
      on: this.Blok.UI.nodes.redactor,
    });

    /**
     * Read-only text takes no focus, so after a click Cmd+A lands on <body>
     * and never reaches the redactor shortcut above.
     */
    this.listeners.on(document, 'keydown', (event: Event) => {
      this.handleReadOnlyCommandA(event as KeyboardEvent);
    });

    // Capture phase, so the selection's Cmd+A beats the shortcut above (RULES L1).
    this.listeners.on(document, 'keydown', (event: Event) => {
      this.handleReadOnlySelectionKey(event as KeyboardEvent);
    }, true);

    this.listeners.on(this.Blok.UI.nodes.redactor, KEYBOARD_OWNER_EDGE_EVENT, (event: Event) => {
      this.handleOwnerEdge(event);
    });
  }

  /**
   * A keyboard owner at its edge hands the arrow back: select the block next to
   * the owner's block. Cancelling the event tells the owner the move happened.
   * @param event - the owner's edge event
   */
  private handleOwnerEdge(event: Event): void {
    const { BlockManager } = this.Blok;
    const detail: unknown = event instanceof CustomEvent ? event.detail : undefined;
    const direction = typeof detail === 'object' && detail !== null && 'direction' in detail ? detail.direction : undefined;
    const block = event.target instanceof Node ? BlockManager.getBlockByChildNode(event.target) : undefined;

    if (block === undefined || (direction !== 'next' && direction !== 'previous')) {
      return;
    }
    const step = direction === 'next' ? 1 : -1;
    const index = this.navigableIndexFrom(BlockManager.blocks.indexOf(block) + step, step);

    if (index < 0 || index >= BlockManager.blocks.length) {
      return;
    }
    event.preventDefault();
    this._navigationModeEnabled = true;
    this.setNavigationFocus(index);
  }

  /**
   * A key on a block selection in read-only. The keyboard controller that
   * hands it to the action table is off there, and the table's own checks
   * keep every edit key from acting (RULES L1, L2). A keyboard owner keeps
   * its keys here too, as the controller would let it.
   * @param event - keydown on the document
   */
  private handleReadOnlySelectionKey(event: KeyboardEvent): void {
    if (this.Blok.ReadOnly.isEnabled && !isInsideKeyboardOwner(event.target)) {
      this.Blok.BlockEvents.handleSelectionKey(event);
    }
  }

  /**
   * Cmd+A in read-only when the keydown missed the redactor. Acts only when the
   * page selection sits in this editor, so other editors and fields keep theirs.
   * @param event - keydown on the document
   */
  private handleReadOnlyCommandA(event: KeyboardEvent): void {
    const isCommandA = isModKey(event) && !event.shiftKey && !event.altKey && event.code === 'KeyA';

    if (!isCommandA || !this.Blok.ReadOnly.isEnabled) {
      return;
    }

    const redactor = this.Blok.UI.nodes.redactor;
    const target = event.target;
    const targetIsField = target instanceof HTMLElement
      && (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

    if (target instanceof Node && redactor.contains(target)) {
      return;
    }

    const anchor = SelectionUtils.get()?.anchorNode ?? null;

    if (targetIsField || anchor === null || !redactor.contains(anchor)) {
      return;
    }

    event.preventDefault();
    this.selectAllBlocks();
  }

  /**
   * Toggle read-only state
   *
   *  - Remove the text selection, if it is in this editor
   *  - Unselect all Blocks
   */
  public toggleReadOnly(): void {
    const selection = SelectionUtils.get();

    // The document has one selection. The first sync also calls this while a person selects words elsewhere on the page.
    if (this.isOwnNode(selection?.anchorNode) || this.isOwnNode(selection?.focusNode)) {
      selection?.removeAllRanges();
    }

    this.allBlocksSelected = false;
  }

  /**
   * True for a node of this editor, not of an editor nested in it.
   * @param node - an end of the text selection
   */
  private isOwnNode(node: Node | null | undefined): boolean {
    // Optional chain: boot applies read-only before UI builds its nodes.
    const wrapper = this.Blok.UI?.nodes.wrapper;
    const element = node instanceof Element ? node : node?.parentElement;
    const editor = element?.closest(`[${DATA_ATTR.editor}]`);

    return editor !== null && editor !== undefined && editor === wrapper;
  }

  /**
   * Remove selection of Block
   * @param {number?} index - Block index according to the BlockManager's indexes
   */
  public unSelectBlockByIndex(index?: number): void {
    const { BlockManager } = this.Blok;

    const block = typeof index === 'number'
      ? BlockManager.getBlockByIndex(index)
      : BlockManager.currentBlock;

    if (!block) {
      return;
    }

    block.selected = false;

    this.clearCache();
  }

  /**
   * Clear selection from Blocks
   * @param {Event} reason - event caused clear of selection
   * @param {boolean} restoreSelection - if true, restore saved selection
   */
  public clearSelection(reason?: Event, restoreSelection = false): void {
    this.endSelectionState(reason, restoreSelection);

    if (!this.anyBlockSelected) {
      return;
    }

    /** Now all blocks cleared */
    this.allBlocksSelected = false;
  }

  /**
   * As clearSelection, but blocks in `kept` stay as they are: clearing a block
   * and selecting it again styles the page twice.
   * @param kept - the blocks the next selection holds too
   */
  public clearSelectionExcept(kept: ReadonlySet<Block>): void {
    // A fake cursor is removed only by deselecting its block.
    if (SelectionFakeCursor.isPlaced()) {
      this.clearSelection();

      return;
    }
    this.endSelectionState();
    selectOnly(this.selectedBlocks.filter((block) => !kept.has(block)), new Set());
    this.clearCache();
  }

  /**
   * Everything clearSelection does besides deselecting the blocks.
   * @param reason - event caused clear of selection
   * @param restoreSelection - if true, restore saved selection
   */
  private endSelectionState(reason?: Event, restoreSelection = false): void {
    const { RectangleSelection } = this.Blok;

    this.needToSelectAll = false;
    this.nativeInputSelected = false;
    this.readyToBlockSelection = false;
    this.containerBlocksSelected = false;
    this.subtreeBlocksSelected = false;

    /**
     * Disable navigation mode when selection is cleared
     */
    if (this._navigationModeEnabled) {
      this.disableNavigationMode();
    }

    this.Blok.CrossBlockSelection.clear(reason);

    /**
     * Restore selection when Block is already selected
     * but someone tries to write something.
     */
    if (restoreSelection) {
      this.selection.restore();
    }

    /**
     * Always clear rectangle selection state
     */
    if (RectangleSelection.isRectActivated()) {
      this.Blok.RectangleSelection.clearSelection();
    }
  }

  /**
   * Reduce each Block and copy its content
   * @param {ClipboardEvent} e - copy/cut event
   * @param options - `cut` when the blocks are about to be deleted
   * @param options.cut - a `copyAsLink` block may then come back once anywhere
   * @param options.blocks - blocks to copy instead of the selected ones
   * @param options.range - a text selection: blocks it covers in part keep only the selected text
   * @returns {Promise<void>}
   */
  public async copySelectedBlocks(e: ClipboardEvent, options: { cut?: boolean; blocks?: Block[]; range?: Range } = {}): Promise<void> {
    /**
     * Prevent default copy
     */
    e.preventDefault();

    const clipboardData = e.clipboardData;

    if (!clipboardData) {
      return;
    }

    const fakeClipboard = $.make('div');

    /**
     * Build custom Blok MIME_TYPE data synchronously using preserved data.
     * This ensures clipboardData.setData() is called synchronously during the event handler,
     * which is required for clipboard operations to work reliably across all browsers.
     *
     * Using preservedData (cached from last save) instead of calling async block.save()
     * because setData() must be called synchronously in the clipboard event handler.
     *
     * Child blocks of selected blocks are included even when not explicitly selected
     * (e.g. when a collapsed toggle is copied — its hidden children must travel with it
     * so paste can restore the full toggle with its children).
     */
    const collected = this.collectBlocksForClipboard(options.blocks ?? this.selectedBlocks);
    const { blocks: allBlocks, parts } = options.range === undefined
      ? { blocks: collected, parts: undefined }
      : this.cutToRange(collected, options.range);
    const links = this.copyLinksOf(allBlocks);
    // A linked block stands alone: its descendants are not part of the link.
    const copiedBlocks = this.withoutLinkedDescendants(allBlocks, links);
    const linkedData = this.serializeBlocksForClipboard(copiedBlocks, links, undefined, parts);
    const hasStandIns = links.size > 0 || allBlocks.some((block) => isPagePointer(block.name, block.preservedData));
    const cutToken = options.cut === true ? rememberCut(this.Blok.YjsManager.currentHistory) : null;
    // Blok's own flavor carries linked blocks as themselves; paste decides
    // whether each one may stay a block or must become its link.
    // With no link and no page the two lists differ only by the token of the cut.
    const plainData = cutToken === null ? linkedData : linkedData.map((entry) => ({ ...entry, cut: cutToken }));
    const savedData = hasStandIns ? this.serializeBlocksForClipboard(allBlocks, links, cutToken, parts) : plainData;

    /**
     * List blocks render as non-semantic `<div role="listitem">` with a marker
     * `<span>`, so sanitizing their rendered `holder.innerHTML` would strip them to
     * bare text and wrap each in a `<p>` — collapsing the list into paragraphs (and
     * leaking the bullet glyph) in Word / Google-Docs / other HTML editors. Emit
     * SEMANTIC `<ul>`/`<ol>` instead, grouping consecutive selected list blocks into
     * a single nested list per depth. Non-list blocks keep the sanitize path.
     */
    const htmlBlocks = this.withoutTableCellBlocks(copiedBlocks);
    // Each copied toggle, toggle heading, callout and quote writes its children inside its own element.
    const containerOf = this.clipboardContainerResolver(htmlBlocks.filter((block) => !links.has(block)));
    const segments = this.groupBlocksForClipboard(htmlBlocks, (a, b) => containerOf(a) === containerOf(b));
    const bodies = new Map<string, HTMLElement>();
    const targetOf = (block: Block): HTMLElement => bodies.get(containerOf(block) ?? '') ?? fakeClipboard;
    // A row's holder renders nothing; its title stands for it, with or without its database.
    const rowTitles = new Map(copiedBlocks.flatMap((block) => (block.name === 'database-row' ? [[block.id, this.rowTitle(block)] as const] : [])));

    segments.forEach((segment) => {
      const target = targetOf(segment.type === 'list' ? segment.items[0] : segment.block);
      const link = segment.type === 'other' ? links.get(segment.block) : undefined;

      if (link !== undefined) {
        const paragraph = $.make('p');

        paragraph.innerHTML = linkToHtml(link);
        target.appendChild(paragraph);
      } else if (segment.type === 'other' && parts?.get(segment.block)?.tool !== undefined) {
        this.appendNonListBlock(segment.block, target, parts);
      } else if (segment.type === 'other' && isPagePointer(segment.block.name, segment.block.preservedData)) {
        const paragraph = $.make('p');

        paragraph.appendChild(this.pageReferenceAnchor(segment.block));
        target.appendChild(paragraph);
      } else if (segment.type === 'list') {
        this.appendSemanticList(segment.items, target, parts);
      } else if (rowTitles.has(segment.block.id)) {
        const paragraph = $.make('p');

        paragraph.textContent = rowTitles.get(segment.block.id) ?? '';
        if (paragraph.textContent !== '') {
          target.appendChild(paragraph);
        }
      } else if (this.isClipboardContainer(segment.block)) {
        bodies.set(segment.block.id, this.appendClipboardContainer(segment.block, target, parts));
      } else if (segment.block.name === TAB_TOOL_NAME) {
        this.appendTabTitle(segment.block, target);
      } else {
        this.appendNonListBlock(segment.block, target, parts);
      }
    });

    /**
     * The text/plain flavor carries Markdown — headings as `#`, bold as `**`,
     * lists as `- `/`1. `, and to-dos as `- [x]`/`- [ ]` with structural
     * indentation — matching Notion's default Cmd+C, which puts marker-bearing
     * Markdown (not stripped text) into text/plain so structure survives in
     * plain-text-only targets. The explicit "Copy as Markdown" command
     * ({@link copySelectedBlocksAsMarkdown}, bound to Cmd/Ctrl+Shift+C) emits the
     * same Markdown but writes it via navigator.clipboard.writeText.
     */
    const textPlain = blocksToMarkdown(
      linkedData.map((entry) => (entry.title === undefined ? entry : { ...entry, data: { ...entry.data, title: entry.title } })),
      this.shownPages(copiedBlocks)
    );

    resolvePresetColors(fakeClipboard);

    const textHTML = fakeClipboard.innerHTML;

    /**
     * Set all clipboard data types synchronously.
     * This MUST happen synchronously within the event handler for clipboard operations
     * to work reliably across all browsers (especially Firefox).
     */
    clipboardData.setData('text/plain', textPlain);
    clipboardData.setData('text/html', textHTML);

    try {
      clipboardData.setData(this.Blok.Paste.MIME_TYPE, JSON.stringify(savedData));
    } catch (error) {
      /**
       * Some browsers may throw when setting custom MIME types.
       * The text/plain and text/html fallback should still work.
       */
      if (error instanceof Error) {
        // Log the error but don't fail the entire copy operation
        console.warn('Failed to set custom clipboard data:', error.message);
      }
    }
  }

  /**
   * Write a cross-block TEXT selection to the clipboard: exactly the selected
   * characters, not the blocks they live in.
   *
   * The engines cannot be left to do this themselves — `Selection.toString()`
   * clamps to the anchor's editing host in Chromium and WebKit, so a native copy
   * silently drops every block after the first. The per-host sub-ranges carry the
   * real content.
   * @param event - the copy/cut clipboard event
   * @param selection - the cross-block text selection to serialize
   */
  public copyCrossBlockTextSelection(event: ClipboardEvent, selection: CrossBlockTextSelection): void {
    // A host the range only touches contributes no characters to copy.
    const withText = selection.subRanges
      .filter(shareHasText)
      .map((sub) => sub.block);
    // A cut removes every block between the ends, even one with no text of its
    // own (a table, tabs), so the copy must carry it. Parents first, for collect.
    const { blocks: all } = this.Blok.BlockManager;
    const { first, last, mode, removed } = planTextSelection(all, selection);
    const cut = new Set([first.block, last.block, ...removed]);
    // A cut copies only what it deletes: not the text of the table cells it keeps.
    const taken = mode === 'none' || event.type !== 'cut' ? withText : withText.filter((block) => cut.has(block));
    const copied = new Set([...taken, ...removed]);
    const blocks = all.filter((block) => copied.has(block));

    // Each block keeps its type, cut to the selected text. handleCut deletes
    // right after this call, so the copy must stay synchronous up to setData.
    void this.copySelectedBlocks(event, { blocks, range: selection.range });
  }

  /**
   * Copy a selection inside one editing host as its inline markup and text.
   * The browser's own copy wraps it in the host element and adds computed
   * styles: on paste the host becomes a new block and the styles become marks.
   * @param event - the copy or cut event
   * @param range - the selection, inside `host`
   * @param host - the editing host that holds the whole range
   */
  public copyHostTextSelection(event: ClipboardEvent, range: Range, host: HTMLElement): void {
    event.preventDefault();

    const clipboardData = event.clipboardData;

    if (!clipboardData) {
      return;
    }

    const plainText = rangeToPlainText(range);
    const markup = $.make('div');

    /**
     * A plain-text host (code) has no markup: its spans are syntax highlight.
     * Its newlines become `<br>`, since a bare newline in html is a space.
     */
    if (host.getAttribute('contenteditable') === 'plaintext-only') {
      markup.textContent = plainText;
      markup.innerHTML = markup.innerHTML.replace(/\n/g, '<br>');
    } else {
      markup.appendChild(range.cloneContents());
      markup.innerHTML = clean(markup.innerHTML, this.sanitizerConfig);
      resolvePresetColors(markup);
    }

    clipboardData.setData('text/plain', plainText);
    clipboardData.setData('text/html', markup.innerHTML);
  }

  /**
   * Copy the selected Blocks (or, if none are selected, the current Block) to the
   * clipboard as Markdown. Mirrors Notion's "Copy as Markdown" (Cmd/Ctrl+Shift+C),
   * which is the only Notion copy path that emits Markdown — the default Cmd+C
   * copies stripped plain text (see {@link copySelectedBlocks}).
   * @returns {Promise<void>}
   */
  public async copySelectedBlocksAsMarkdown(): Promise<void> {
    const blocks = this.anyBlockSelected ? this.selectedBlocks : [this.Blok.BlockManager.currentBlock].filter((block): block is Block => block != null);

    if (blocks.length === 0) {
      return;
    }

    const collected = this.collectBlocksForClipboard(blocks);
    const links = this.copyLinksOf(collected);
    const copied = this.withoutLinkedDescendants(collected, links);
    const markdown = blocksToMarkdown(this.serializeBlocksForClipboard(copied, links), this.shownPages(copied));

    const { clipboard } = navigator;

    if (clipboard !== undefined && typeof clipboard.writeText === 'function') {
      await clipboard.writeText(markdown);
    }
  }

  /**
   * Partition selected blocks into runs of consecutive list blocks (grouped into
   * a single semantic list) and standalone non-list blocks.
   * @param blocks - the selected blocks in document order
   * @param sameRun - whether two list blocks may share one list
   * @returns the ordered clipboard segments
   */
  private groupBlocksForClipboard(blocks: Block[], sameRun: (a: Block, b: Block) => boolean = () => true): ClipboardSegment[] {
    return blocks.reduce<ClipboardSegment[]>((segments, block) => {
      const last = segments[segments.length - 1];
      const isList = block.name === LIST_TOOL_NAME;

      if (isList && last?.type === 'list' && sameRun(last.items[0], block)) {
        last.items.push(block);
      } else if (isList) {
        segments.push({ type: 'list', items: [block] });
      } else {
        segments.push({ type: 'other', block });
      }

      return segments;
    }, []);
  }

  /**
   * Append a group of consecutive list blocks to the fake clipboard as a single
   * semantic `<ul>`/`<ol>` structure.
   * @param items - the consecutive list blocks
   * @param fakeClipboard - the container receiving the semantic list
   * @param parts - blocks a text selection covers in part
   */
  private appendSemanticList(items: Block[], fakeClipboard: HTMLElement, parts?: BlockParts): void {
    const group: SemanticListItem[] = items.map((block) => this.toSemanticListItem(this.clipboardDataForBlock(block, parts)));
    const listContainer = buildSemanticListHtml(group);

    while (listContainer.firstChild) {
      fakeClipboard.appendChild(listContainer.firstChild);
    }
  }

  /**
   * Append a single non-list block to the fake clipboard via the sanitize path.
   * Every loose run of text and inline marks becomes its own `<p>`, so blocks
   * never run together in the pasted document.
   * @param block - the non-list block
   * @param fakeClipboard - the container receiving the sanitized content
   * @param parts - blocks a text selection covers in part
   */
  private appendNonListBlock(block: Block, fakeClipboard: HTMLElement, parts?: BlockParts): void {
    const part = parts?.get(block);

    if (block.name === CODE_TOOL_NAME && part?.tool === undefined) {
      this.appendCodeBlock(block, fakeClipboard, parts);

      return;
    }

    // The sanitizer keeps no <hr>, and a run with no text is dropped.
    if (block.name === DIVIDER_TOOL_NAME && part === undefined) {
      fakeClipboard.appendChild($.make('hr'));

      return;
    }

    // The table's own cell copy writes this html raw too. The copy sanitizer
    // would drop its payload, cell colors and the block boundaries in a cell.
    if (block.name === TABLE_TOOL_NAME && part === undefined) {
      fakeClipboard.insertAdjacentHTML('beforeend', tableClipboardHtml(
        block.preservedData as TableData,
        (ids) => ids.flatMap((id) => {
          const cellBlock = this.Blok.BlockManager.getBlockById(id);

          // A block nested under another cell block travels in its children.
          return cellBlock?.parentId === block.id ? [this.cellClipboardBlock(cellBlock)] : [];
        }),
        getElementDirection(block.holder)
      ));

      return;
    }

    const wrapper = $.make('div');
    const own = part?.html ?? (block.tool as Block['tool'] | undefined)?.clipboardHtml(block.preservedData);

    wrapper.innerHTML = clean(typeof own === 'string' ? own : ownClone(block.holder).innerHTML, this.sanitizerConfig);

    const flushRun = (run: Node[]): void => {
      if (run.every((node) => (node.textContent ?? '').trim().length === 0 && !(node instanceof HTMLImageElement))) {
        return;
      }

      const paragraph = $.make('p');

      paragraph.append(...run);
      fakeClipboard.appendChild(paragraph);
    };

    const run = Array.from(wrapper.childNodes).reduce<Node[]>((pending, node) => {
      if (node instanceof Element && CLIPBOARD_BLOCK_TAGS.has(node.tagName)) {
        flushRun(pending);
        fakeClipboard.appendChild(node);

        return [];
      }

      return [...pending, node];
    }, []);

    flushRun(run);
  }

  /**
   * A table cell block with its children, as the table's clipboard carries it.
   * @param block - a block in a table cell
   */
  private cellClipboardBlock(block: Block): ClipboardBlockData {
    const children = block.contentIds.flatMap((id) => {
      const child = this.Blok.BlockManager.getBlockById(id);

      return child === undefined ? [] : [this.cellClipboardBlock(child)];
    });

    return {
      tool: block.name,
      data: block.preservedData,
      ...(Object.keys(block.preservedTunes).length > 0 ? { tunes: block.preservedTunes } : {}),
      ...(children.length > 0 ? { children } : {}),
    };
  }

  /**
   * Whether a block writes its children inside an element of its own in the copied html.
   * @param block - a copied block
   */
  private isClipboardContainer(block: Block): boolean {
    return block.name === TOGGLE_TOOL_NAME
      || block.name === CALLOUT_TOOL_NAME
      || (block.name === QUOTE_TOOL_NAME && block.contentIds.length > 0)
      || (block.name === HEADER_TOOL_NAME && block.preservedData.isToggleable === true);
  }

  /**
   * Map each copied block to the copied container that holds it in the html,
   * or to `undefined` when it sits at the top. A copied block that is no
   * container (a column, a list item) passes its children to its own container.
   * @param blocks - the blocks written to the html, in document order
   */
  private clipboardContainerResolver(blocks: Block[]): (block: Block) => string | undefined {
    const byId = new Map(blocks.map((block) => [block.id, block]));
    const resolve = (block: Block): string | undefined => {
      const parent = block.parentId === null ? undefined : byId.get(block.parentId);

      if (parent === undefined) {
        return undefined;
      }

      return this.isClipboardContainer(parent) ? parent.id : resolve(parent);
    };

    return resolve;
  }

  /**
   * Write a toggle or toggle heading as `<details>`, a callout as `<aside>`,
   * and a quote with children as `<blockquote>` with its text first.
   * The callout's emoji is left out: the html has no place for it.
   * @param block - the container block
   * @param target - the element receiving it
   * @param parts - blocks a text selection covers in part
   * @returns the element its children go into
   */
  private appendClipboardContainer(block: Block, target: HTMLElement, parts?: BlockParts): HTMLElement {
    if (block.name === CALLOUT_TOOL_NAME) {
      return target.appendChild($.make('aside'));
    }

    const data = parts?.get(block)?.data ?? block.preservedData;

    // Paste reads the text before the first child block as the quote's own text.
    if (block.name === QUOTE_TOOL_NAME) {
      const quote = $.make('blockquote');

      quote.innerHTML = clean(typeof data.text === 'string' ? data.text : '', this.sanitizerConfig);

      return target.appendChild(quote);
    }
    const details = $.make('details');
    const summary = $.make('summary');
    const text = clean(typeof data.text === 'string' ? data.text : '', this.sanitizerConfig);
    const level = typeof data.level === 'number' && data.level >= 1 && data.level <= 6 ? data.level : 2;
    const title = block.name === HEADER_TOOL_NAME ? $.make(`h${level}`) : summary;

    if (this.Blok.ViewStateAPI.methods.get(block.id, 'open') === true) {
      details.setAttribute('open', '');
    }

    title.innerHTML = text;
    if (title !== summary) {
      summary.appendChild(title);
    }
    details.appendChild(summary);

    return target.appendChild(details);
  }

  /**
   * A tab's title is drawn by its tabs block, outside the tab, so it is
   * written from the tab's data. Same text as the Markdown flavour.
   * @param block - the tab block
   * @param target - the element receiving the title
   */
  private appendTabTitle(block: Block, target: HTMLElement): void {
    const { icon, title } = block.preservedData;
    const label = [icon, title].filter((part): part is string => typeof part === 'string' && part !== '').join(' ');

    if (label === '') {
      return;
    }

    const paragraph = $.make('p');
    const strong = $.make('strong');

    strong.textContent = label;
    paragraph.appendChild(strong);
    target.appendChild(paragraph);
  }

  /**
   * A code block keeps its line breaks and indentation only inside `<pre>`.
   * @param block - the code block
   * @param fakeClipboard - the container receiving the code
   * @param parts - blocks a text selection covers in part
   */
  private appendCodeBlock(block: Block, fakeClipboard: HTMLElement, parts?: BlockParts): void {
    const { code, language, filename } = parts?.get(block)?.data ?? block.preservedData;
    const pre = $.make('pre');
    const codeElement = $.make('code');

    // Blok's paste reads the language and filename from these attributes.
    if (typeof language === 'string' && HIGHLIGHTABLE_LANGUAGES.has(language)) {
      pre.setAttribute(CODE_LANGUAGE_ATTR, language);
      codeElement.className = `language-${language}`;
    }
    if (typeof filename === 'string' && filename !== '') {
      pre.setAttribute(CODE_FILENAME_ATTR, filename);
    }
    codeElement.textContent = typeof code === 'string' ? code : '';
    pre.appendChild(codeElement);
    fakeClipboard.appendChild(pre);
  }

  /**
   * Narrow a list block's preserved data into the minimal shape the semantic HTML
   * builder needs, defaulting unknown/missing fields safely.
   * @param data - the list block's preserved data
   * @returns the semantic list item descriptor
   */
  private toSemanticListItem(data: Record<string, unknown>): SemanticListItem {
    const rawStyle = data.style;
    const style: ListItemStyle = rawStyle === 'ordered' || rawStyle === 'checklist' ? rawStyle : 'unordered';

    return {
      text: typeof data.text === 'string' ? data.text : '',
      style,
      checked: Boolean(data.checked),
      depth: typeof data.depth === 'number' ? data.depth : 0,
      ...(typeof data.start === 'number' && data.start !== 1 ? { start: data.start } : {}),
    };
  }

  private clipboardDataForBlock(block: Block, parts?: BlockParts): Record<string, unknown> {
    const data = parts?.get(block)?.data ?? block.preservedData;
    const text = data.text;

    if (typeof text !== 'string' || !text.includes(PAGE_REFERENCE_ATTR)) {
      return data;
    }

    const wrapper = parseUntrustedHtml(text);
    const changed = Array.from(wrapper.querySelectorAll<HTMLAnchorElement>(`a[${PAGE_REFERENCE_ATTR}]`))
      .reduce((hasChanged, anchor) => {
        const pageId = anchor.getAttribute(PAGE_REFERENCE_ATTR);

        if (pageId === null || pageId === '') {
          return hasChanged;
        }

        const neutral = wrapper.ownerDocument.createElement('a');

        neutral.setAttribute(PAGE_REFERENCE_ATTR, pageId);
        neutral.textContent = PAGE_REFERENCE_FALLBACK;
        anchor.replaceWith(neutral);

        return true;
      }, false);

    return changed ? { ...data, text: wrapper.innerHTML } : data;
  }

  /**
   * The page titles and links the copied blocks show now. Only what the host
   * resolved and allows: saved data may hold a stale or restricted title.
   * @param blocks - the copied blocks
   */
  private shownPages(blocks: Block[]): MarkdownPageOptions {
    const shown = (pageId: string): { title?: string; href: string | null } | undefined => {
      const titles: string[] = [];

      // Answers only while the block shows a resolved, allowed title.
      blocks.find((block) => block.name === 'page-link' && block.preservedData.pageId === pageId)
        ?.call('readPageTitle', { pageId, receive: (title: string) => titles.push(title) });

      if (titles.length === 0) {
        return this.Blok.PageReferences.shownLink(pageId);
      }

      const href = (this.Blok.Tools.blockTools.get('page-link')?.settings as PageConfig | undefined)?.href;

      return { title: titles[0], href: this.safePageHref(href, pageId) };
    };

    return {
      pageInfo: (pageId) => {
        const page = shown(pageId);

        return page === undefined ? undefined : { title: page.title };
      },
      pageHref: (pageId) => {
        const href = shown(pageId)?.href;

        return href === null || href === undefined ? '' : new URL(href, document.baseURI).href;
      },
    };
  }

  private safePageHref(href: PageConfig['href'], pageId: string): string | null {
    try {
      return href === undefined ? null : safeHref(href(pageId));
    } catch {
      return null;
    }
  }

  private pageReferenceAnchor(block: Block): HTMLAnchorElement {
    const anchor = document.createElement('a');
    const pageId = block.preservedData.pageId;

    if (typeof pageId === 'string' && pageId !== '') {
      anchor.setAttribute(PAGE_REFERENCE_ATTR, pageId);
    }
    anchor.textContent = PAGE_REFERENCE_FALLBACK;

    return anchor;
  }

  /**
   * Serialize Blocks into the plain shape used for clipboard payloads.
   * Without `cut` a linked block becomes its link (the Markdown flavor).
   * With it, linked blocks stay blocks and carry their link for the paste.
   * @param blocks - the blocks from {@link collectBlocksForClipboard}
   * @param links - the links from {@link copyLinksOf}
   * @param cut - a cut token, or null for a copy or a cut with no linked blocks
   * @param parts - blocks a text selection covers in part; with it, children left out of the copy are left out of `contentIds`
   * @returns serialized block data in document order
   */
  private serializeBlocksForClipboard(blocks: Block[], links: Map<Block, CopyLink>, cut?: string | null, parts?: BlockParts): ClipboardEntry[] {
    const copiedIds = new Set(blocks.map((block) => block.id));

    const entries = blocks.map((block): ClipboardEntry | null => {
      const link = links.get(block);
      const isPage = isPagePointer(block.name, block.preservedData);
      const shape = {
        id: block.id,
        parentId: block.parentId,
        indent: this.Blok.BlockManager.getBlockDepth(block),
      };

      if (link !== undefined && cut === undefined) {
        return { ...shape, ...linkToBlock(link, this.Blok.Tools.defaultTool), tunes: {} };
      }

      if (isPage && cut === undefined) {
        const pageId = block.preservedData.pageId;
        const { blockTools, defaultTool } = this.Blok.Tools;
        const pageLink = blockTools.get('page-link');

        if (pageLink !== undefined && typeof pageId === 'string') {
          return { ...shape, tool: pageLink.name, data: { pageId }, tunes: {} };
        }

        const paragraph = blockTools.get('paragraph');
        const importRule = paragraph?.conversionConfig?.import;

        if (paragraph !== undefined && (typeof importRule === 'string' || typeof importRule === 'function')) {
          return {
            ...shape,
            tool: paragraph.name,
            data: convertStringToBlockData(this.pageReferenceAnchor(block).outerHTML, paragraph.conversionConfig, paragraph.settings),
            tunes: {},
          };
        }

        const exportKey = defaultTool.conversionConfig?.export;

        return typeof exportKey === 'string'
          ? { ...shape, tool: defaultTool.name, data: { [exportKey]: PAGE_REFERENCE_FALLBACK }, tunes: {} }
          : null;
      }

      return {
        ...shape,
        tool: parts?.get(block)?.tool ?? block.name,
        data: this.clipboardDataForBlock(block, parts),
        tunes: block.preservedTunes,
        contentIds: parts === undefined ? block.contentIds : block.contentIds.filter((id) => copiedIds.has(id)),
        open: this.Blok.ViewStateAPI.methods.get(block.id, 'open') === true,
        ...(cut !== undefined && cut !== null && { cut }),
        ...(link !== undefined && { link }),
        ...this.loneRowTitle(block, copiedIds),
      };
    }).filter((entry): entry is ClipboardEntry => entry !== null);

    return parts === undefined ? entries : rebaseToSelection(entries);
  }

  /**
   * The title of a database row copied without its database. Paste needs it
   * where no database takes the row, and so do the text formats.
   * @param block - a copied block
   * @param copiedIds - ids of every copied block
   */
  private loneRowTitle(block: Block, copiedIds: Set<string>): { title?: string } {
    if (block.name !== 'database-row' || (block.parentId !== null && copiedIds.has(block.parentId))) {
      return {};
    }

    return { title: this.rowTitle(block) };
  }

  /**
   * A database row's title, read with its database's title property.
   * @param block - a database row
   */
  private rowTitle(block: Block): string {
    const database = block.parentId === null ? undefined : this.Blok.BlockManager.getBlockById(block.parentId);
    const titleId = database === undefined ? undefined : titlePropertyIdOf(database.preservedData);

    return databaseRowTitle({ data: block.preservedData }, titleId);
  }

  /**
   * The links of the blocks whose tool declares `copyAsLink` and has one.
   * @param blocks - the copied blocks
   */
  private copyLinksOf(blocks: Block[]): Map<Block, CopyLink> {
    const links = new Map<Block, CopyLink>();

    for (const block of blocks) {
      // Test doubles and half-built blocks may have no tool.
      const link = (block.tool as Block['tool'] | undefined)?.copyAsLink(block.preservedData);

      if (link !== undefined && link !== null) {
        links.set(block, link);
      }
    }

    return links;
  }

  /**
   * Drop the descendants of linked blocks.
   * @param blocks - the copied blocks, parents first
   * @param links - the links from {@link copyLinksOf}
   */
  private withoutLinkedDescendants(blocks: Block[], links: Map<Block, CopyLink>): Block[] {
    if (links.size === 0 && !blocks.some((block) => isPagePointer(block.name, block.preservedData))) {
      return blocks;
    }

    const dropped = new Set<string>();
    const byId = byIdIn(blocks);

    return blocks.filter((block) => {
      const parent = block.parentId === null ? undefined : byId.get(block.parentId);
      const isDropped = parent !== undefined && (dropped.has(parent.id) || links.has(parent) || isPagePointer(parent.name, parent.preservedData));

      if (isDropped) {
        dropped.add(block.id);
      }

      return !isDropped;
    });
  }

  /**
   * The blocks a copy carries: the given blocks and all their descendants, once
   * each, parents first. A collapsed toggle's hidden children must travel with
   * it so paste can restore the whole subtree. Every clipboard flavor is built
   * from this one list. Annotations (comment threads) are not content and stay.
   * @param blocks - the blocks to copy, in document order
   */
  private collectBlocksForClipboard(blocks: Block[]): Block[] {
    const collected: Block[] = [];
    const seen = new Set<string>();

    const collect = (block: Block): void => {
      if (seen.has(block.id) || block.isAnnotation) {
        return;
      }
      seen.add(block.id);
      collected.push(block);

      for (const childId of block.contentIds) {
        const child = this.Blok.BlockManager.getBlockById(childId);

        if (child !== undefined && !seen.has(child.id)) {
          collect(child);
        }
      }
    };

    for (const block of this.Blok.BlockManager.withCoveredLayouts(blocks)) {
      collect(block);
    }

    return collected;
  }

  /**
   * Keep only what a text selection covers: a block it does not reach, or
   * reaches only in its children, is left out, and a block it covers in part
   * keeps only the selected text with its type.
   * @param blocks - the blocks from {@link collectBlocksForClipboard}
   * @param range - the page selection
   */
  private cutToRange(blocks: Block[], range: Range): { blocks: Block[]; parts: BlockParts } {
    const parts: BlockParts = new Map();
    const dropped = new Set<string>();
    const cutOf = rangeCutter(range);
    const kept = blocks.filter((block) => {
      const cut = cutOf(block);

      if (cut.kind === 'none') {
        return false;
      }
      if (cut.kind === 'part') {
        const part = this.blockPart(block, cut);

        parts.set(block, part);
        // A block that became a paragraph carries its children's selected text already.
        if (part.tool !== undefined) {
          dropped.add(block.id);
        }
      }

      return true;
    });

    return { blocks: kept.filter((block) => !this.hasAncestorIn(block, dropped)), parts };
  }

  /**
   * Whether one of the block's ancestors is in `ids`.
   * @param block - a block
   * @param ids - block ids
   */
  private hasAncestorIn(block: Block, ids: Set<string>): boolean {
    if (block.parentId === null) {
      return false;
    }

    const parent = this.Blok.BlockManager.getBlockById(block.parentId);

    return ids.has(block.parentId) || (parent !== undefined && this.hasAncestorIn(parent, ids));
  }

  /**
   * A partly covered block cut to the selected text. Its text field is the
   * one its conversion exports. When the saved text does not match what the
   * block shows, it cannot be cut safely and becomes a paragraph of the
   * selected text, so no unselected text is copied.
   * @param block - a block the selection covers in part
   * @param cut - what the selection covers of it
   */
  private blockPart(block: Block, cut: Extract<BlockCut, { kind: 'part' }>): BlockPart {
    const data = block.preservedData;
    const exportRule = (block.tool as Block['tool'] | undefined)?.conversionConfig?.export;
    const key = typeof exportRule === 'string' ? exportRule : 'text';
    const value = data[key];
    const html = clean(cut.html, this.sanitizerConfig);

    // Code is plain text: parsing it as html would read `<` and `&` as markup.
    if (typeof value === 'string' && block.name === CODE_TOOL_NAME && value === cut.text) {
      return { data: { ...data, [key]: value.slice(cut.from, cut.to) }, html };
    }
    if (typeof value === 'string' && block.name !== CODE_TOOL_NAME && parseUntrustedHtml(value).textContent === cut.text) {
      return { data: { ...data, [key]: sliceHtmlByText(value, cut.from, cut.to) }, html };
    }

    const { defaultTool } = this.Blok.Tools;
    const inline = clean(cut.html, { ...INLINE_TEXT_SANITIZE });

    return {
      tool: defaultTool.name,
      data: convertStringToBlockData(inline, defaultTool.conversionConfig, defaultTool.settings),
      html: `<p>${inline}</p>`,
    };
  }

  /**
   * Drop blocks that sit in a table cell of another copied block: the table's
   * own grid markup already carries them.
   * @param blocks - the copied blocks
   */
  private withoutTableCellBlocks(blocks: Block[]): Block[] {
    const holders = new Set<Element>(blocks.map((block) => block.holder));
    const tables = new Set(blocks.filter((block) => block.name === TABLE_TOOL_NAME).map((block) => block.id));

    return blocks.filter((block) => {
      const table = block.holder.closest(TABLE_CELL_BLOCKS_SELECTOR)?.closest(BLOCK_HOLDER_SELECTOR);

      // A line off the page is in no cell element: its parents tell.
      return table == null ? !this.hasAncestorIn(block, tables) : !holders.has(table);
    });
  }

  /**
   * Select Block by its index
   * @param {number?} index - Block index according to the BlockManager's indexes
   */
  public selectBlockByIndex(index: number): void {
    const { BlockManager } = this.Blok;

    const block = BlockManager.getBlockByIndex(index);

    if (block === undefined) {
      return;
    }

    this.selectBlock(block);
  }

  /**
   * Select passed Block
   * @param {Block} block - Block to select
   */
  public selectBlock(block: Block): void {
    /** Save selection */
    this.selection.save();
    pageSelection()?.removeAllRanges();

    const blockToSelect = block;

    blockToSelect.selected = true;

    this.clearCache();

    /**
     * Prime the Cmd+A escalation state so a block selected via any path
     * (caret, rectangle selection, public API, or the Cmd+A handler itself)
     * escalates on the next Cmd+A — to the container's siblings when nested,
     * otherwise to all Blocks — instead of dropping back to the text stage.
     */
    this.readyToBlockSelection = true;
    this.needToSelectAll = true;

    /** close InlineToolbar when we selected any Block */
    this.Blok.InlineToolbar.close();
  }

  /**
   * Remove selection from passed Block
   * @param {Block} block - Block to unselect
   */
  public unselectBlock(block: Block): void {
    const blockToUnselect = block;

    blockToUnselect.selected = false;

    this.clearCache();
  }

  /**
   * {@link selectBlock} for several blocks, next to the ones already selected.
   * @param blocks - the blocks to select
   */
  public selectBlocks(blocks: readonly Block[]): void {
    if (blocks.length === 0) {
      return;
    }

    this.selectBlock(blocks[0]);
    selectOnly(blocks.filter(block => !block.selected), new Set(blocks));

    if (blocks.length > 1) {
      // The caret is gone by now, and there is none to come back to.
      this.selection.save();
    }
  }

  /**
   * {@link unselectBlock} for several blocks. The others stay as they are.
   * @param blocks - the blocks to unselect
   */
  public unselectBlocks(blocks: readonly Block[]): void {
    selectOnly(blocks.filter(block => block.selected), new Set());
    this.clearCache();
  }

  /**
   * Clear anyBlockSelected cache
   */
  public clearCache(): void {
    this.anyBlockSelectedCache = null;
  }

  /**
   * Enables navigation mode starting from the current block.
   * In this mode, user can navigate between blocks using arrow keys.
   */
  public enableNavigationMode(): void {
    const { BlockManager } = this.Blok;

    if (this._navigationModeEnabled) {
      return;
    }

    this._navigationModeEnabled = true;

    /**
     * Announce the mode change and how to use it. Assertive because entering
     * navigation mode changes what every keypress does, so it should interrupt.
     */
    announce(this.Blok.I18n.t('a11y.navigationModeEntered'), { politeness: 'assertive' });

    /**
     * Start navigation from current block or first block
     */
    const startIndex = BlockManager.currentBlockIndex >= 0
      ? BlockManager.currentBlockIndex
      : 0;

    this.setNavigationFocus(startIndex);
  }

  /**
   * Adopt an existing single-block selection into navigation mode so plain
   * Up/Down moves it to the adjacent block, exactly like an Escape-initiated
   * navigation. A single-block selection can be entered by several paths that do
   * NOT set navigation mode — Cmd+A stage 2, Shift+Click, or the public select
   * API — and without this a plain arrow would collapse the selection to a caret
   * instead of moving it (Notion parity).
   *
   * Only a selection of EXACTLY one FOCUSABLE block is adopted; a multi-block
   * selection is left untouched so its arrow behaviour is unchanged. A single
   * NON-focusable block selection (e.g. the transient caret-navigation highlight
   * placed on a contentless/image/embed block while arrowing past it) is also
   * left untouched, so the arrow falls through to caret navigation and lands a
   * real caret in the adjacent focusable block instead of dragging the highlight.
   * @returns true when navigation mode is now active on a single-block selection
   */
  public adoptSelectionIntoNavigationMode(): boolean {
    if (this._navigationModeEnabled) {
      return true;
    }

    const selected = this.selectedBlocks;

    if (selected.length !== 1 || !selected[0].focusable) {
      return false;
    }

    const index = this.Blok.BlockManager.blocks.indexOf(selected[0]);

    if (index < 0) {
      return false;
    }

    this._navigationModeEnabled = true;
    this.setNavigationFocus(index);

    return true;
  }

  /**
   * Select one block in navigation mode, as Escape does from its text: arrows
   * move from it and Enter reaches its tool's `onNavigationEnter`.
   * @param block - the block to select
   */
  public selectInNavigationMode(block: Block): void {
    const index = this.Blok.BlockManager.blocks.indexOf(block);

    if (index < 0) {
      return;
    }
    this.clearSelection();
    this._navigationModeEnabled = true;
    this.setNavigationFocus(index);
  }

  /**
   * Disables navigation mode and optionally focuses the block for editing
   * @param {boolean} focusForEditing - if true, set caret to the focused block
   * @param announceExit - false when the caller enters navigation mode again at once
   */
  public disableNavigationMode(focusForEditing = false, announceExit = true): void {
    if (!this._navigationModeEnabled) {
      return;
    }

    /**
     * Cancel any pending position announcement and clear the throttle memory so
     * a future navigation session starts fresh, then announce the mode exit.
     */
    this.resetNavigationAnnounce();
    if (announceExit) {
      announce(this.Blok.I18n.t('a11y.navigationModeExited'), { politeness: 'polite' });
    }

    const focusedBlock = this.navigationFocusedBlock;

    /**
     * Remove navigation marker from current block
     */
    if (focusedBlock) {
      focusedBlock.holder.removeAttribute('data-blok-navigation-focused');
      focusedBlock.holder.removeAttribute('aria-current');
    }

    this._navigationModeEnabled = false;

    /**
     * Clear the REAL block selection that backed navigation mode (the focused
     * block plus any Shift+Arrow extension). Done before setting the caret so
     * editing resumes on a clean, unselected block.
     */
    for (const selected of this.selectedBlocks) {
      selected.selected = false;
    }
    this.clearCache();

    /**
     * If requested, focus the block for editing
     */
    if (focusForEditing && focusedBlock) {
      const { Caret, BlockManager } = this.Blok;

      BlockManager.currentBlock = focusedBlock;
      Caret.setToBlock(focusedBlock, Caret.positions.END);
    }

    this.navigationFocus = undefined;
  }

  /**
   * Navigate to the next block in navigation mode
   * @returns {boolean} - true if navigation was successful
   */
  public navigateNext(): boolean {
    if (!this._navigationModeEnabled) {
      return false;
    }

    const { BlockManager } = this.Blok;
    const nextIndex = this.navigableIndexFrom(this.navigationFocusIndexNow() + 1, 1);

    if (nextIndex >= BlockManager.blocks.length) {
      return false;
    }

    this.setNavigationFocus(nextIndex);

    return true;
  }

  /**
   * Navigate to the previous block in navigation mode
   * @returns {boolean} - true if navigation was successful
   */
  public navigatePrevious(): boolean {
    if (!this._navigationModeEnabled) {
      return false;
    }

    const prevIndex = this.navigableIndexFrom(this.navigationFocusIndexNow() - 1, -1);

    if (prevIndex < 0) {
      return false;
    }

    this.setNavigationFocus(prevIndex);

    return true;
  }

  /**
   * Moves the one-block selection to `block`, as an arrow does (RULES K12).
   * In navigation mode only the position is said, not a new mode.
   * @param block - the block to select
   */
  public navigateTo(block: Block): void {
    const index = this.Blok.BlockManager.blocks.indexOf(block);

    if (!this._navigationModeEnabled || index < 0) {
      this.selectInNavigationMode(block);

      return;
    }
    this.Blok.CrossBlockSelection.clear();
    this.setNavigationFocus(index);
  }

  /**
   * The first index from `index` in `step` direction whose block is not in a
   * container's `hidden` slot (a database keeps its rows there). Out of range when none.
   */
  private navigableIndexFrom(index: number, step: 1 | -1): number {
    const { blocks } = this.Blok.BlockManager;
    const ahead = step > 0 ? blocks.slice(Math.max(index, 0)) : blocks.slice(0, Math.max(index + 1, 0)).reverse();
    const found = ahead.find((block) => block.holder.parentElement?.closest('[hidden]') == null);

    if (found !== undefined) {
      return blocks.indexOf(found);
    }

    return step > 0 ? blocks.length : -1;
  }

  /**
   * Current flat index of the navigation focus, or -1 when there is none.
   */
  private navigationFocusIndexNow(): number {
    const focused = this.navigationFocusedBlock;

    return focused === undefined ? -1 : this.Blok.BlockManager.blocks.indexOf(focused);
  }

  /**
   * Sets navigation focus to a specific block index
   * @param {number} index - block index to focus
   */
  private setNavigationFocus(index: number): void {
    const { BlockManager } = this.Blok;
    const block = BlockManager.getBlockByIndex(index);

    if (!block) {
      return;
    }

    /**
     * Remove the navigation marker from the previously focused block
     */
    const previousBlock = this.navigationFocusedBlock;

    if (previousBlock) {
      previousBlock.holder.removeAttribute('data-blok-navigation-focused');
      previousBlock.holder.removeAttribute('aria-current');
    }

    /**
     * Navigation mode is a REAL single-block selection that moves with the arrow
     * keys (Notion parity). Collapse any existing selection — the previously
     * focused block plus any blocks a Shift+Arrow extension added — down to the
     * newly focused block so plain Arrow navigation stays single-selection while
     * Backspace/Delete, Cmd+C and Shift+Arrow keep operating on the selection.
     */
    for (const selected of this.selectedBlocks) {
      if (selected !== block) {
        selected.selected = false;
      }
    }

    /**
     * Remove the native text selection and blur the caret BEFORE selecting the
     * block for real, mirroring {@link selectBlock} — so the selection setter's
     * fake-cursor logic doesn't drop a stray cursor into the now-selected block.
     */
    const selection = SelectionUtils.get();

    selection?.removeAllRanges();

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    /**
     * Update focus index, mark the new block, and select it for real so
     * anyBlockSelected becomes true (gates deletion/copy/extension).
     */
    this.navigationFocus = block;
    BlockManager.currentBlockIndex = index;
    block.holder.setAttribute('data-blok-navigation-focused', 'true');
    /**
     * The only assistive-tech-visible marker of which block navigation mode is
     * on. `aria-current` is a global state, so it needs no role on the holder —
     * unlike `aria-selected`, whose every permitted role (option/tab/row/…)
     * would force a composite container role onto the editable region.
     */
    block.holder.setAttribute('aria-current', 'true');
    block.selected = true;
    this.clearCache();

    /**
     * Prime the Cmd+A escalation state, mirroring {@link selectBlock}, so a Cmd+A
     * after Escape escalates to all Blocks instead of dropping back to the text
     * stage.
     */
    this.readyToBlockSelection = true;
    this.needToSelectAll = true;

    /**
     * Announce the newly focused block's tool and position (throttled).
     */
    this.announceNavigationPosition(index);

    /**
     * Scroll block into view if needed
     */
    showNearest(block.holder);
  }

  /**
   * Announce the focused block's tool and its position in the document while in
   * navigation mode. Throttled (and de-duplicated) like the drag announcer so a
   * rapid run of arrow presses collapses to a single announcement of the final
   * resting position.
   * @param index - the block index that just received navigation focus
   */
  private announceNavigationPosition(index: number): void {
    /**
     * Always record the CURRENT index first: an already-scheduled timeout reads
     * this at fire time, so returning to the last-announced index within the
     * throttle window overwrites (and thereby cancels, via the fire-time
     * dedupe check) a stale pending index instead of letting it fire.
     */
    this.pendingNavigationAnnounceIndex = index;

    /**
     * A timeout is already scheduled — let it announce whatever the latest
     * pending index is when it fires.
     */
    if (this.navigationAnnounceTimeoutId !== null) {
      return;
    }

    /**
     * Nothing new to announce and no timeout in flight — don't schedule one.
     */
    if (this.lastAnnouncedNavigationIndex === index) {
      this.pendingNavigationAnnounceIndex = null;

      return;
    }

    this.navigationAnnounceTimeoutId = setTimeout(() => {
      const pendingIndex = this.pendingNavigationAnnounceIndex;

      this.navigationAnnounceTimeoutId = null;
      this.pendingNavigationAnnounceIndex = null;

      if (pendingIndex === null || this.lastAnnouncedNavigationIndex === pendingIndex) {
        return;
      }

      const block = this.Blok.BlockManager.getBlockByIndex(pendingIndex);

      if (!block) {
        return;
      }

      void this.resolveNavigationToolName(block).then((tool) => {
        /**
         * Resolving a variant toolbox entry can await block data. If focus,
         * navigation mode, or the block at this index changed meanwhile, this
         * announcement is stale and must not reach assistive technology.
         */
        if (
          this.isDestroyed
          || !this._navigationModeEnabled
          || this.navigationFocusIndexNow() !== pendingIndex
          || this.lastAnnouncedNavigationIndex === pendingIndex
          || this.Blok.BlockManager.getBlockByIndex(pendingIndex) !== block
        ) {
          return;
        }

        this.lastAnnouncedNavigationIndex = pendingIndex;

        announce(
          this.Blok.I18n.t('a11y.navigationPosition', {
            tool,
            position: pendingIndex + 1,
            total: this.Blok.BlockManager.blocks.length,
          }),
          { politeness: 'polite' }
        );
      });
    }, NAVIGATION_ANNOUNCE_THROTTLE_MS);
  }

  /**
   * Resolve the active toolbox label for a block through the current locale.
   * Multi-entry tools (for example heading levels) can select their active
   * entry from block data, so this must use the same resolver as block settings.
   *
   * @param block - block whose user-facing tool name should be announced
   */
  private async resolveNavigationToolName(block: Block): Promise<string> {
    try {
      const activeEntry = await block.getActiveToolboxEntry();

      if (activeEntry) {
        return translateToolTitle(this.Blok.I18n, activeEntry, block.name);
      }
    } catch {
      /**
       * A custom tool can fail while exposing active-entry data. Preserve the
       * navigation announcement with its best registered-name translation.
       */
    }

    return translateToolName(this.Blok.I18n, undefined, block.name);
  }

  /**
   * Cancel any pending navigation position announcement and forget the last
   * announced index. Called when navigation mode ends.
   */
  private resetNavigationAnnounce(): void {
    if (this.navigationAnnounceTimeoutId !== null) {
      clearTimeout(this.navigationAnnounceTimeoutId);
      this.navigationAnnounceTimeoutId = null;
    }

    this.pendingNavigationAnnounceIndex = null;
    this.lastAnnouncedNavigationIndex = null;
  }

  /**
   * Module destruction
   * De-registers Shortcut CMD+A
   */
  public destroy(): void {
    /** Selection shortcut */
    Shortcuts.remove(this.Blok.UI.nodes.redactor, 'CMD+A');

    // announce() after UI.destroy released the last reference re-creates the
    // shared live regions with no owner, so they stay on the page forever.
    this.resetNavigationAnnounce();
  }

  /**
   * First CMD+A selects all input content by native behaviour,
   * next CMD+A keypress selects all blocks
   * @param {KeyboardEvent} event - keyboard event
   */
  private handleCommandA(event: KeyboardEvent): void {
    this.Blok.RectangleSelection.clearSelection();

    if (this.ownerWantsAllBlocks(event.target)) {
      event.preventDefault();
      if (this.allBlocksSelected) {
        return;
      }
      this.selectAllBlocks();
      this.needToSelectAll = false;
      this.readyToBlockSelection = false;
      this.containerBlocksSelected = false;
      this.subtreeBlocksSelected = false;

      return;
    }

    /** allow default selection on native inputs */
    if ($.isNativeInput(event.target) && !this.readyToBlockSelection) {
      this.readyToBlockSelection = true;

      return;
    }

    const workingBlock = this.Blok.BlockManager.getBlock(event.target as HTMLElement);

    if (!workingBlock) {
      return;
    }

    /**
     * Once every Block is selected, further Cmd+A is a terminal no-op — Notion
     * stays at "all selected" until the selection is cleared (typing, click,
     * arrows, Escape) rather than looping back to text selection.
     */
    if (this.allBlocksSelected) {
      event.preventDefault();

      return;
    }

    /**
     * First Cmd+A: allow the native selection of the Block's content (text).
     * The next press escalates to block-level selection. This mirrors Notion's
     * three-stage Cmd+A — text → this block → all blocks — for both single-input
     * and multi-input tools (single-input tools previously skipped the per-block
     * stage and jumped straight to all-blocks).
     */
    if (!this.readyToBlockSelection) {
      /**
       * An empty block has no text to select natively, and a block whose text is
       * already fully selected has nothing left to escalate at the text stage —
       * both jump straight to block-level selection so the press count matches
       * Notion (two presses to all-blocks instead of three).
       */
      if (workingBlock.isEmpty || this.isBlockFullySelected(workingBlock)) {
        event.preventDefault();
        this.selectBlock(workingBlock);
        this.needToSelectAll = true;
        this.readyToBlockSelection = true;

        return;
      }

      this.readyToBlockSelection = true;

      return;
    }

    if (this.needToSelectAll) {
      event.preventDefault();
      this.escalate(workingBlock);

      return;
    }

    if (!this.readyToBlockSelection) {
      return;
    }

    /**
     * prevent default selection when we use custom selection
     */
    event.preventDefault();

    /**
     * select working Block
     */
    this.selectBlock(workingBlock);

    /**
     * Enable all Blocks selection if current Block is selected
     */
    this.needToSelectAll = true;
  }

  /**
   * Cmd+A on a block selection, whatever made it: the next stage after the
   * selected block (RULES E32). The three stages from a caret stay (E31).
   * @param block - the first selected block
   */
  public selectNextStage(block: Block): void {
    this.Blok.RectangleSelection.clearSelection();

    if (this.allBlocksSelected) {
      return;
    }
    this.escalate(block);
  }

  /**
   * The stages after one selected block: its subtree, then its container's
   * blocks, then every block.
   * @param workingBlock - the block the stages start from
   */
  private escalate(workingBlock: Block): void {
    /**
     * Subtree-scoped intermediate stage (Notion parity): when the working
     * Block owns nested descendants (Tab-nested children, etc.), the first
     * escalation selects the working Block PLUS its entire subtree before
     * climbing to the container/all-Blocks stages. This is the only stage that
     * fires for a root-level parent (parentId === null) whose children were
     * nested via Tab.
     */
    if (workingBlock.contentIds.length > 0 && !this.subtreeBlocksSelected) {
      this.selectSubtree(workingBlock);
      this.subtreeBlocksSelected = true;
      this.needToSelectAll = true;

      return;
    }

    /**
     * Container-scoped intermediate stage (Notion parity): when the working
     * Block is nested inside a container, the next escalation selects the
     * container's sibling Blocks; only the press after that selects every
     * Block in the document.
     */
    if (workingBlock.parentId !== null && !this.containerBlocksSelected) {
      this.selectContainerBlocks(workingBlock);
      this.containerBlocksSelected = true;
      this.needToSelectAll = true;

      return;
    }

    this.selectAllBlocks();

    /**
     * Disable any selection after all Blocks selected
     */
    this.needToSelectAll = false;
    this.readyToBlockSelection = false;
    this.containerBlocksSelected = false;
    this.subtreeBlocksSelected = false;
  }

  /**
   * Select All Blocks
   * Each Block has selected setter that makes Block copyable
   */
  /**
   * Whether the current native selection already spans the whole of the given
   * block's text. Used so the first Cmd+A promotes straight to block selection
   * when there is nothing left to select at the text stage (Notion parity).
   * @param block - the block whose content to compare against the selection
   */
  private isBlockFullySelected(block: Block): boolean {
    const selection = SelectionUtils.get();

    if (selection === null || selection.isCollapsed || selection.rangeCount === 0) {
      return false;
    }

    const normalize = (value: string): string => value.replace(/\s+/g, ' ').trim();
    const selectedText = normalize(selection.toString());
    const blockText = normalize(ownClone(block.pluginsContent).textContent ?? '');

    return blockText.length > 0 && selectedText === blockText;
  }

  /**
   * Select the working Block plus its entire nested subtree (a DFS over
   * `contentIds`). Used by the Cmd+A escalation as the stage that selects an
   * item together with the descendants it owns — including a root-level parent
   * whose children were nested via Tab.
   * @param block - the Block whose subtree to select
   */
  private selectSubtree(block: Block): void {
    const { BlockManager } = this.Blok;

    /**
     * Save selection — will be restored when closeSelection fires
     */
    this.selection.save();

    const selection = SelectionUtils.get();

    selection?.removeAllRanges();

    const select = (current: Block): void => {
      const target = current;

      target.selected = true;

      for (const childId of current.contentIds) {
        const child = BlockManager.getBlockById(childId);

        if (child !== undefined) {
          select(child);
        }
      }
    };

    select(block);

    this.clearCache();

    /** close InlineToolbar when we selected the subtree */
    this.Blok.InlineToolbar.close();

    /**
     * Show toolbar for multi-block selection
     */
    this.Blok.Toolbar.moveAndOpenForMultipleBlocks();

    this.announceSelectedCount();
  }

  /**
   * Select the sibling Blocks that share the working Block's container.
   * Used by the Cmd+A escalation as the intermediate stage between selecting
   * the single Block and selecting every Block in the document.
   * @param block - a Block nested inside the container whose siblings to select
   */
  private selectContainerBlocks(block: Block): void {
    const { BlockManager } = this.Blok;
    const { parentId } = block;

    if (parentId === null) {
      return;
    }

    const parent = BlockManager.getBlockById(parentId);

    if (parent === undefined) {
      return;
    }

    /**
     * Save selection — will be restored when closeSelection fires
     */
    this.selection.save();

    const selection = SelectionUtils.get();

    selection?.removeAllRanges();

    for (const childId of parent.contentIds) {
      const child = BlockManager.getBlockById(childId);

      // A comment thread is not a line: deleting the selection must keep it.
      if (child !== undefined && !child.isAnnotation) {
        child.selected = true;
      }
    }

    this.clearCache();

    /** close InlineToolbar when we selected the container's Blocks */
    this.Blok.InlineToolbar.close();

    /**
     * Show toolbar for multi-block selection
     */
    this.Blok.Toolbar.moveAndOpenForMultipleBlocks();

    this.announceSelectedCount();
  }

  /**
   * Announce how many Blocks the Cmd+A escalation just selected, so a
   * screen-reader user gets feedback as each stage widens the selection.
   */
  private announceSelectedCount(): void {
    const count = this.selectedBlocks.length;

    if (count <= 1) {
      return;
    }

    announce(this.Blok.I18n.t('a11y.blocksSelected', { count }), { politeness: 'polite' });
  }

  /**
   * A keyboard owner marked KEYBOARD_OWNER_SELECT_ALL (a database table with a
   * cell picked) has no text for the first press to select.
   * @param target - the keydown target
   */
  private ownerWantsAllBlocks(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement) || target.isContentEditable || $.isNativeInput(target)) {
      return false;
    }

    return target.closest(`[${DATA_ATTR.keyboardOwner}="${KEYBOARD_OWNER_SELECT_ALL}"]`) !== null;
  }

  private selectAllBlocks(): void {
    /**
     * Save selection
     * Will be restored when closeSelection fired
     */
    this.selection.save();

    /**
     * Remove Ranges from Selection
     */
    const selection = SelectionUtils.get();

    selection?.removeAllRanges();

    this.allBlocksSelected = true;

    /** close InlineToolbar if we selected all Blocks */
    this.Blok.InlineToolbar.close();

    /**
     * Show toolbar for multi-block selection
     */
    this.Blok.Toolbar.moveAndOpenForMultipleBlocks();

    /**
     * Announce the terminal escalation stage distinctly from the count-based
     * stages so a screen-reader user knows the WHOLE document is now selected.
     */
    announce(
      this.Blok.I18n.t('a11y.allBlocksSelected', { count: this.Blok.BlockManager.blocks.length }),
      { politeness: 'polite' }
    );
  }
}
