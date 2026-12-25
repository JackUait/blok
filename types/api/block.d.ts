import {BlockToolData, ToolConfig, ToolboxConfigEntry} from '../tools';
import {BlockTuneData} from '../block-tunes/block-tune-data';
import {SavedData} from '../data-formats';

/**
 * Where to place a child among its siblings when inserting from a block.
 * Mirrors the editor-level insert vocabulary used by the framework adapters.
 */
export type BlockChildPosition = 'start' | 'end' | { before: string } | { after: string };

/**
 * Where to drop the caret inside a freshly-created child.
 */
export interface BlockChildCaretTarget {
  position?: 'start' | 'end' | 'default';
  offset?: number;
}

/**
 * Extra options for {@link BlockAPI.insertChild} — the same
 * `{ focus, caret, id, tunes, replace }` vocabulary the framework adapters'
 * rich `insert` spec uses, so a container tool inserting THROUGH its own block
 * is not weaker than one inserting at a flat index.
 */
export interface InsertChildOptions {
  /**
   * Make the new child the editor's current block. Moves the current-block index
   * only — pass `caret` when you want the caret itself placed inside it.
   */
  focus?: boolean;
  /**
   * Place the caret inside the new child (e.g. `{ offset: 3 }`). Applied only
   * when a child is actually created, so an insert-if-absent hit never moves the
   * caret. This is what removes the need to hand-roll caret placement after a
   * child insert.
   */
  caret?: BlockChildCaretTarget;
  /**
   * Explicit id for the new child (generated when omitted). Insert-if-absent: an
   * id that already exists returns that child and creates nothing, so a tool
   * that re-runs its seeding logic cannot duplicate children.
   */
  id?: string;
  /** Block tune data to apply at creation, keyed by tune name. */
  tunes?: { [name: string]: BlockTuneData };
  /**
   * Overwrite the child named by an object `position` instead of inserting
   * beside it — the child-level "turn into". Requires `{ before }`/`{ after }`
   * naming the child to replace; with 'start'/'end' there is nothing to
   * overwrite and the call throws rather than clobbering the resolved slot.
   * The replacement keeps this block as its parent and adopts the replaced
   * child's own children.
   */
  replace?: boolean;
}

/**
 * @interface BlockAPI Describes Block API methods and properties
 */
export interface BlockAPI {
  /**
   * Block unique identifier
   */
  readonly id: string;

  /**
   * Tool name
   */
  readonly name: string;

  /**
   * Tool config passed on Blok's initialization
   */
  readonly config: ToolConfig;

  /**
   * Wrapper of Tool's HTML element
   */
  readonly holder: HTMLElement;

  /**
   * Id of the parent block, or null if this block has no parent
   */
  readonly parentId: string | null;

  /**
   * True if Block content is empty
   */
  readonly isEmpty: boolean;

  /**
   * True if Block is selected with Cross-Block selection
   */
  readonly selected: boolean;

  /**
   * Last successfully extracted block tool data (synchronous).
   * Useful when async save() is not feasible, e.g. during clipboard operations.
   */
  readonly preservedData: BlockToolData;

  /**
   * Last successfully extracted tune data (synchronous).
   * Useful when async save() is not feasible, e.g. during clipboard operations.
   */
  readonly preservedTunes: { [name: string]: BlockTuneData };

  /** When the block was created (ms since epoch). Undefined for a block created before this was recorded. */
  readonly createdAt?: number;

  /** Id of the user, or agent, who created the block. */
  readonly createdBy?: string;

  /** Id of the agent that created the block with `createdBy`, when there was one. */
  readonly createdWith?: string;

  /** When the block was last edited (ms since epoch). Undefined until its first edit. */
  readonly lastEditedAt?: number;

  /** Id of the user, or agent, who last edited the block. */
  readonly lastEditedBy?: string;

  /** Id of the agent that made the last edit with `lastEditedBy`, when there was one. */
  readonly lastEditedWith?: string;

  /**
   * The url a copy of this block links to, from its tool's `copyAsLink`
   * (a page block gives its page url). Null for every other block.
   * Optional only so a hand-built BlockAPI double still type-checks; Blok
   * always sets it.
   */
  readonly copyLink?: string | null;

  /**
   * True if Block has inputs to be focused
   */
  readonly focusable: boolean;

  /**
   * Setter sets Block's stretch state
   *
   * Getter returns true if Block is stretched
   */
  stretched: boolean;

  /**
   * Call Tool method with errors handler under-the-hood
   *
   * @param {string} methodName - method to call
   * @param {object} param - object with parameters
   *
   * @return {void}
   */
  call(methodName: string, param?: object): void;

  /**
   * Save Block content
   *
   * @return {Promise<void|SavedData>}
   */
  save(): Promise<void|SavedData>;

  /**
   * Validate Block data
   *
   * @param {BlockToolData} data
   *
   * @return {Promise<boolean>}
   */
  validate(data: BlockToolData): Promise<boolean>;

  /**
   * Allows to say Blok that an element was changed. Used to manually trigger Blok's 'onChange' callback
   * Can be useful for block changes invisible for blok core.
   *
   * Pass `{ derived: true }` when the change is data the tool worked out by
   * itself (a measured image size, a decoded waveform, a fetched preview),
   * not something the user did. It is saved, but it is not an undo step and
   * it does not clear redo.
   *
   * Add `from` with the data keys it was worked out from (`['url']` for a
   * size measured from the image at `url`). The change then joins the undo
   * step that wrote those values: undoing that step takes it back and redo
   * brings it back. Without `from` it stays out of the history entirely.
   *
   * Pass `{ edit: false }` when the change is an undo step but not an edit of
   * the block's content, such as a new place in a manual order. It is saved
   * and undoable, but it leaves `lastEditedAt` and `lastEditedBy` as they
   * were. A buffered edit of the same block still stamps them. `derived`
   * already implies it.
   *
   * Pass `{ typing: true }` for a key the user typed into the tool's own
   * field. Keys typed close together then undo as one step, as in a text
   * block.
   *
   * Pass `{ textUnchanged: true }` when no text in the block changed, only its
   * data. Blok then does not read the block's inputs again, which is slow in a
   * block that holds many.
   */
  dispatchChange(options?: { derived?: boolean; from?: readonly string[]; edit?: boolean; typing?: boolean; textUnchanged?: boolean }): void;

  /**
   * Select this block alone, as Escape does from its text: the arrow keys move
   * on from it and Enter calls the tool's `onNavigationEnter`. A tool calls it
   * when its own editor closes and the block should keep the focus.
   */
  select?(): void;

  /**
   * Tool could specify several entries to be displayed at the Toolbox (for example, "Heading 1", "Heading 2", "Heading 3")
   * This method returns the entry that is related to the Block (depended on the Block data)
   */
  getActiveToolboxEntry(): Promise<ToolboxConfigEntry | undefined>

  /**
   * Ids of this block's direct children, in order (read-only copy).
   * The block-level counterpart to the flat-with-references hierarchy model —
   * lets a container tool read its children without reaching the editor API.
   */
  readonly contentIds: readonly string[];

  /**
   * This block's direct children as BlockAPI objects, in order.
   */
  getChildren(): BlockAPI[];

  /**
   * Reparent this block under `parentId`, or to the root level with `null`.
   * Routes through core's universal `setBlockParent` chokepoint (cycle/dangling
   * guards + Yjs sync preserved).
   *
   * @param parentId - id of the new parent block, or null for root level
   */
  setParent(parentId: string | null): void;

  /**
   * Insert a child block under THIS block atomically (a single undo entry),
   * delegating to core's `insertInsideParent`. `position` places it among the
   * existing children (default 'end' = appended past the whole subtree).
   *
   * @param childData - data for the new child. Defaults to `{ text: '' }` for
   *   the default block tool, and to `{}` (letting the tool apply its own
   *   defaults) when `toolName` names a different tool.
   * @param position - where among the children to insert (default 'end')
   * @param toolName - block tool to create (defaults to `config.defaultBlock`).
   *   A tool restricted inside table cells is demoted to the default block when
   *   the new child would land inside one.
   * @param options - focus / caret / id / tunes / replace, the same vocabulary
   *   the framework adapters' rich `insert` spec uses. Without these a container
   *   tool had to fall back to `blocks.insert` at a hand-computed flat index and
   *   place the caret itself.
   * @return the created child — or, for an `id` that already exists, that
   *   existing child (nothing is inserted)
   */
  insertChild(
    childData?: BlockToolData,
    position?: BlockChildPosition,
    toolName?: string,
    options?: InsertChildOptions
  ): BlockAPI;

  /**
   * Move a direct child by `delta` positions among its siblings (clamped to the
   * valid range), delegating to core's `move`. A child carrying its own subtree
   * lands past the target sibling's descendants, not inside them.
   *
   * @param childId - id of the child block to move
   * @param delta - signed step (negative = toward start, positive = toward end)
   */
  moveChild(childId: string, delta: number): void;
}
