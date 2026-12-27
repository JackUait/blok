import {LooseOutputBlockData, LooseOutputData, OutputBlockData, OutputData} from '../data-formats/output-data';
import {BlockOrigin, BlockToolData, ToolConfig} from '../tools';
import {BlockAPI, BlockChildPosition} from './block';
import {BlockTuneData} from '../block-tunes/block-tune-data';
import {MarkdownImportConfig} from '../data-formats/markdown-import-config';

/**
 * Extra options for a child insert.
 *
 * The child-insert path used to generate the id itself and hard-code "no tunes,
 * no focus", so a container tool that needed any of them had to abandon it for a
 * flat-index `blocks.insert` and re-parent the result by hand. These mirror the
 * same-named fields of the framework adapters' rich `insert` spec, so the two
 * insert APIs mean the same thing by the same names.
 */
export interface InsertInsideParentOptions {
  /** Explicit id for the new child (generated when omitted). */
  id?: string;
  /** Block tune data to apply at creation, keyed by tune name. */
  tunes?: { [name: string]: BlockTuneData };
  /**
   * Make the new child the editor's current block. As with the adapters'
   * `insert({ focus })` this moves the current-block index only — to place the
   * caret itself use the caret API, or `BlockAPI.insertChild`'s `caret` option.
   */
  focus?: boolean;
}

/**
 * Where a block goes among its siblings: first, last, or next to a sibling.
 * `{ after: id }` means after that sibling's whole subtree.
 */
export type BlockPosition = BlockChildPosition;

/**
 * Thrown by {@link Blocks.insertAt} and {@link Blocks.moveTo} when the
 * requested place does not exist or does not accept the block. Nothing has
 * changed when it is thrown.
 */
export declare class BlockPlacementError extends Error {
  constructor(message: string);
  name: 'BlockPlacementError';
}

/**
 * Options for {@link Blocks.insertAt}.
 */
export interface InsertAtOptions {
  /**
   * The parent of the new block. `null` is the root.
   * When omitted: the parent of the `before`/`after` sibling, or the root for
   * `'start'`/`'end'`.
   */
  parentId?: string | null;
  /** Where among the parent's children. Defaults to `'end'`. */
  position?: BlockPosition;
  /** Explicit id for the new block (generated when omitted). */
  id?: string;
  /** Block tune data to apply at creation, keyed by tune name. */
  tunes?: { [name: string]: BlockTuneData };
  /** Make the new block the current block. Defaults to `false`. */
  focus?: boolean;
  /**
   * Select the new block, alone, as a block menu action that swaps one block
   * for another leaves it. Defaults to `false`.
   */
  select?: boolean;
  /**
   * Id of a block to replace. The new block takes its slot and parent; the
   * old block's children follow the turn-into rules. Cannot be combined with
   * `parentId` or `position`.
   */
  replace?: string;
  /**
   * Store the new block with no author: it gets no `createdBy`, even when
   * `user` is configured. Blocks the insert adds synchronously go the same
   * way. Defaults to `false`.
   */
  anonymous?: boolean;
}

/**
 * Options for {@link Blocks.create}.
 */
export interface CreateBlockOptions {
  /** Tool data. A tool's `prepareInsert` answer overrides the same keys. */
  data?: BlockToolData;
  /**
   * The parent of the new block. `null` is the root.
   * When omitted: the parent of the `before`/`after` sibling, or the root for
   * `'start'`/`'end'`.
   */
  parentId?: string | null;
  /** Where among the parent's children. Defaults to `'end'`. */
  position?: BlockPosition;
  /** Explicit id for the new block (generated when omitted). */
  id?: string;
  /** Block tune data to apply at creation, keyed by tune name. */
  tunes?: { [name: string]: BlockTuneData };
  /** Make the new block the current block. Defaults to `false`. */
  focus?: boolean;
}

/**
 * Target for {@link Blocks.moveTo}.
 */
export interface MoveToTarget {
  /**
   * The new parent. `null` is the root.
   * When omitted: the parent of the `before`/`after` sibling, or the root for
   * `'start'`/`'end'`.
   */
  parentId?: string | null;
  /** Where among the parent's children. */
  position: BlockPosition;
}

/**
 * Describes methods to manipulate with Blok`s blocks
 */
export interface Blocks {
  /**
   * Returns true when a Yjs sync operation (undo/redo) is in progress.
   * Tools can use this to skip cleanup that would interfere with Yjs state management.
   */
  readonly isSyncingFromYjs: boolean;

  /**
   * Returns true while a pointer drag interaction is active.
   * Framework adapters read this to defer a programmatic `dispatchChange`
   * mid-drag (such a change is silently dropped by core) and re-dispatch it
   * once the drag ends.
   */
  readonly isPointerDragActive: boolean;

  /**
   * Returns true while the editor applies a change another client made.
   * A peer's new block can arrive before the write that gives it a parent,
   * so a container can read this to tell such a block from one this client
   * is adding inside a sync window of its own.
   */
  readonly isApplyingRemoteChange: boolean;

  /**
   * Returns true while the editor draws a loaded document. `isSyncingFromYjs`
   * is true then too, so a tool's `rendered()` can read this to tell a load
   * from an undo, redo or peer replay.
   */
  readonly isRenderingDocument: boolean;

  /**
   * Remove all blocks from Blok zone
   */
  clear(): Promise<void>;

  /**
   * Render passed data
   *
   * @param {OutputData} data - saved Block data (the loose wire shape with
   * `null` data/ids is accepted and normalized at the boundary)
   *
   * @returns {Promise<void>}
   */
  render(data: OutputData | LooseOutputData): Promise<void>;

  /**
   * Render passed HTML string
   * @param {string} data
   * @return {Promise<void>}
   */
  renderFromHTML(data: string): Promise<void>;

  /**
   * Convert a Markdown string into blocks and render them, replacing the
   * current document. Lazy-loads the markdown converter on first call.
   * @param md - Markdown source string
   * @param options - Optional tool mapping, GFM toggle and title lifting
   * @returns The rendered OutputData
   */
  importMarkdown(md: string, options?: MarkdownImportConfig): Promise<OutputData>;

  /**
   * Serialize the current document to a Markdown string — the outbound twin of
   * `importMarkdown`. Headings become `#`, lists `-`/`1.`, tables GFM pipe
   * tables, and so on.
   *
   * Degradations (Markdown cannot express them): table `colspan`/`rowspan` and
   * heading columns are dropped; a table with no heading row gets an empty
   * header row, since GFM requires one.
   * @param options - `title: true` writes the page title first, as a `#`
   *   heading led by an emoji icon. An image icon is left out. Default off.
   * @returns The document as Markdown ('' when there is nothing to save)
   */
  exportMarkdown(options?: { title?: boolean }): Promise<string>;

  /**
   * Removes current Block
   * @param {number} index - index of a block to delete
   * @param {boolean} setCaret - whether to move the caret to the surviving current
   *   block after deletion. Defaults to `true` (interactive delete). Pass `false`
   *   for programmatic deletion so the user's caret is not moved.
   */
  delete(
    index?: number,
    setCaret?: boolean,
    /** @internal `together`: ids to delete in one go, this block included. */
    options?: { together?: readonly string[] },
  ): Promise<void>;

  /**
   * Moves a block to a new index
   *
   * A move the document does not allow (into another table cell, into a
   * table from outside, inside the block's own subtree) changes nothing and
   * only logs a warning. `moveTo` throws a `BlockPlacementError` for the same
   * moves.
   * @param {number} toIndex - index where the block is moved to
   * @param {number} fromIndex - block to move
   */
  move(toIndex: number, fromIndex?: number): void;

  /**
   * Returns Block API object by passed Block index
   * @param {number} index
   */
  getBlockByIndex(index: number): BlockAPI | undefined;

  /**
   * Returns Block API object by passed Block id
   * @param id - id of the block
   */
  getById(id: string): BlockAPI | null;

  /**
   * Returns current Block index
   * @returns {number}
   */
  getCurrentBlockIndex(): number;

  /**
   * Returns the index of Block by id;
   */
  getBlockIndex(blockId: string): number | undefined;

  /**
   * Get Block API object by html element
   *
   * @param element - html element to get Block by
   */
  getBlockByElement(element: HTMLElement): BlockAPI | undefined;

  /**
   * Returns all child blocks of a parent container block
   *
   * @param parentId - id of the parent block
   */
  getChildren(parentId: string): BlockAPI[];

  /**
   * Sets the parent of a block, updating both the block's parentId and the parent's contentIds.
   *
   * @param blockId - id of the block to reparent
   * @param parentId - id of the new parent block, or null for root level
   */
  setBlockParent(blockId: string, parentId: string | null): void;

  /**
   * Returns Blocks count
   * @return {number}
   */
  getBlocksCount(): number;

  /**
   * Insert new Block and return inserted Block API
   *
   * @param {string} type — Tool name
   * @param {BlockToolData} data — Tool data to insert
   * @param {ToolConfig} config — Tool config
   * @param {number?} index — index where to insert new Block
   * @param {boolean?} needToFocus - flag to focus inserted Block
   * @param {boolean?} replace - should the existed Block on that index be replaced or not
   * @param {string} id — An optional id for the new block. If omitted then the new id will be generated
   * @param tunes — optional block tune data to apply at creation, keyed by tune name
   * @param origin — why the block is being created, handed to the Tool constructor
   *   as `origin`. Defaults to `'api'`. Pass `'user'` when the insert comes from
   *   your own insertion UI (a custom toolbar, slash menu or keyboard shortcut)
   *   so a container Tool can tell the gesture from a programmatic refetch and
   *   seed its default children only for the former.
   * @param parentId — optional parent of the new block. The block is created
   *   under it in one write, at `index` in the flat order (kept inside the
   *   parent's subtree; its end when `index` is omitted). Use it instead of
   *   `insert` followed by `setBlockParent`. A tool the parent does not allow is
   *   demoted. Cannot be combined with `replace`.
   */
  insert(
    type?: string,
    data?: BlockToolData,
    config?: ToolConfig,
    index?: number,
    needToFocus?: boolean,
    replace?: boolean,
    id?: string,
    tunes?: { [name: string]: BlockTuneData },
    origin?: BlockOrigin,
    parentId?: string | null,
  ): BlockAPI;

  /**
   * Insert a new block at a place in the tree, named by its parent and its
   * siblings instead of a flat index. One undo step.
   *
   * A tool the parent does not allow (`childTools`, table cells) is demoted,
   * as with `insertInsideParent`.
   *
   * @param type - tool name; defaults to `config.defaultBlock`
   * @param data - tool data
   * @param options - parent, position, id, tunes, focus, replace
   * @returns the new block
   * @throws {BlockPlacementError} when the parent, the sibling or the replaced
   *   block is not found, or the sibling is not a child of `parentId`
   */
  insertAt(type?: string, data?: BlockToolData, options?: InsertAtOptions): BlockAPI;

  /**
   * Add a block the way a toolbox pick does, for a host button such as
   * "New page". Goes to the end of the root unless `parentId`/`position` say
   * otherwise. Waits for the tool's `prepareInsert` (a page asks the host's
   * `create` for its id there), then inserts with origin `'user'`.
   *
   * @param type - tool name; defaults to `config.defaultBlock`
   * @param options - data, parent, position, id, tunes, focus
   * @returns the new block
   * @throws rejects with the `prepareInsert` error, inserting nothing; or with
   *   {@link BlockPlacementError} as `insertAt` does
   */
  create(type?: string, options?: CreateBlockOptions): Promise<BlockAPI>;

  /**
   * Move a block, with its whole subtree, to a place in the tree named by its
   * parent and its siblings. One undo step.
   *
   * @param id - id of the block to move
   * @param target - new parent and position
   * @throws {BlockPlacementError} when a block is not found, the sibling is
   *   not a child of `parentId`, the target is the block itself or inside its
   *   subtree, the move would leave, enter or cross a container that owns its
   *   children, a column or a table cell, the new parent refuses the tool
   *   (`childTools`), or a tool restricted in table cells would land next to
   *   a table cell block (for now this includes the slot right after a table)
   */
  moveTo(id: string, target: MoveToTarget): void;

  /**
   * Inserts several Blocks to specified index. A block whose id is already in
   * the document gets a new id, and the batch's own references follow it. Read
   * the real ids from the returned blocks.
   */
  insertMany(
    blocks: OutputBlockData[] | LooseOutputBlockData[],
    index?: number,
    /** @internal `announceEach`: one block-added event per block, not one per batch. */
    options?: { announceEach?: boolean },
  ): BlockAPI[];


  /**
   * Creates data of an empty block with a passed type.
   *
   * @param toolName - block tool name
   */
  composeBlockData(toolName: string): Promise<BlockToolData>

  /**
   * Updates block data by id
   *
   * @param id - id of the block to update
   * @param data - (optional) the new data. Can be partial.
   * @param tunes - (optional) tune data
   */
  update(id: string, data?: Partial<BlockToolData>, tunes?: {[name: string]: BlockTuneData}): Promise<BlockAPI>;

  /**
   * Converts block to another type. Both blocks should provide the conversionConfig.
   *
   * @param id - id of the existed block to convert. Should provide 'conversionConfig.export' method
   * @param newType - new block type. Should provide 'conversionConfig.import' method
   * @param dataOverrides - optional data overrides for the new block
   *
   * @throws Error if conversion is not possible
   */
  convert(id: string, newType: string, dataOverrides?: BlockToolData): Promise<BlockAPI>;

  /**
   * Stops mutation watching on a block at the specified index.
   * This is used to prevent spurious block-changed events during block replacement.
   *
   * @param index - index of the block to stop watching
   */
  stopBlockMutationWatching(index: number): void;

  /**
   * Re-arms mutation watching on a block previously silenced via
   * stopBlockMutationWatching. Identified by id (not index) because inserts
   * and replacements between the stop and the start shift indexes; ids of
   * removed blocks are silently skipped.
   *
   * @param blockId - id of the block to resume watching
   */
  startBlockMutationWatching(blockId: string): void;

  /**
   * Atomically splits a block by updating the current block's data and inserting a new block.
   * Both operations are grouped into a single undo entry.
   *
   * @param currentBlockId - id of the block to update
   * @param currentBlockData - new data for the current block (typically truncated content)
   * @param newBlockType - tool type for the new block
   * @param newBlockData - data for the new block (typically extracted content)
   * @param insertIndex - index where to insert the new block
   * @returns the newly created block
   */
  splitBlock(
    currentBlockId: string,
    currentBlockData: Partial<BlockToolData>,
    newBlockType: string,
    newBlockData: BlockToolData,
    insertIndex: number,
  ): BlockAPI;

  /**
   * Insert a new block as a child of the given parent block, atomically.
   * The block creation and parent assignment are grouped into a single undo entry,
   * so a single CMD+Z removes the new block completely.
   *
   * @param parentId - id of the parent block
   * @param insertIndex - flat block index where the new block should appear
   * @param childData - optional data override for the child block. Defaults to
   *   `{ text: '' }` for the default block tool, and to `{}` (so the tool applies
   *   its own defaults) when `toolName` names a different tool.
   * @param toolName - optional block tool to create. Defaults to
   *   `config.defaultBlock`. A tool restricted inside table cells is demoted to
   *   the default block when the new child would land inside one; an
   *   unregistered tool name throws before anything is written.
   * @param options - optional id / tunes / focus for the new child, mirroring the
   *   framework adapters' rich `insert` spec.
   * @returns BlockAPI for the newly created child block
   */
  insertInsideParent(
    parentId: string,
    insertIndex: number,
    childData?: BlockToolData,
    toolName?: string,
    options?: InsertInsideParentOptions
  ): BlockAPI;

  /**
   * Execute a function within a transaction.
   * All block operations (insert, delete, move) within fn are grouped
   * into a single undo entry. Prevents undo-group splitting that would
   * make structural operations partially undoable.
   *
   * @param fn - The function containing block operations to group
   */
  transact?(
    fn: () => void,
    /** @internal `sameStep`: one document write inside the open undo step, not a step of its own. */
    options?: { sameStep?: boolean },
  ): void;

  /**
   * Execute a function without recording any block operations in the undo history.
   * Use this for auto-repair operations (e.g. ensuring empty cells always have a block)
   * that should never appear as undoable entries in the history.
   *
   * With `derivedFrom`, the operations are data worked out from the values of
   * the `from` keys of that block (a finished upload, for example). They still
   * add no undo entry and keep redo, but they join the entry that wrote those
   * values: undoing it takes them back and redo brings them back. An `update()`
   * started inside `fn` counts too, although it finishes later. While a save of
   * that block is still in flight, `fn` runs once it lands, after this returns.
   *
   * @param fn - The function containing block operations to execute without undo capture
   * @param options - (optional) `derivedFrom`: id of the block the operations are worked out from;
   *   `from`: the keys of its data they are worked out from
   */
  transactWithoutCapture?(fn: () => void, options?: { derivedFrom?: string; from?: readonly string[] }): void;

  /**
   * Open an undo group that stays open across async boundaries.
   * Block operations performed until endTransaction() is called are grouped
   * into a single undo entry. Use for pointer gestures that mutate the
   * document continuously (e.g. dragging a table's corner to add rows), where
   * transact() cannot help because it only wraps a synchronous function.
   *
   * Every call must be paired with endTransaction().
   */
  beginTransaction?(): void;

  /**
   * Close the undo group opened by beginTransaction().
   */
  endTransaction?(): void;

  /**
   * Notify BlockManager that a pointer drag interaction has started or ended.
   * While active, DOM-mutation-triggered Yjs syncs are suppressed to prevent
   * cross-cell browser DOM mutations from corrupting Yjs state.
   *
   * @param active - true when a drag starts, false when it ends
   */
  setPointerDragActive?(active: boolean): void;

  /**
   * Scroll the block with the given id into view, select it, highlight its
   * arrival and announce the navigation to assistive tech. No-op when no block
   * element with that id is present in the document.
   *
   * Public counterpart of the boot-time URL-hash scroll. Adapters that mount
   * into a detached holder (React/Vue/Svelte/Solid/Angular) render seeded content before the
   * holder joins the document, so the boot hash scroll defers; they can drain it
   * by calling this once the holder connects.
   *
   * @param id - target block id
   * @param options - pass `select: false` to jump without selecting the block
   */
  scrollToBlock?(id: string, options?: { select?: boolean }): void;

  /**
   * Write blocks to a `copy` event's clipboard the way copying selected blocks
   * does: Blok's own format with their child blocks, plus HTML and Markdown text.
   * Call it from the `copy` event handler. Ids that name no block are skipped.
   *
   * @param event - the copy event
   * @param ids - block ids, in the order to copy them
   */
  copy?(event: ClipboardEvent, ids: string[]): void;
}
