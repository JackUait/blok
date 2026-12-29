import type { Block } from './block';
import { BlockToolAPI } from './block';
import { DATA_ATTR } from './constants/data-attributes';
import { BlockRendered } from './events';
import type { BlokEventMap } from './events';
import {
  blockOfHolder, blocksInside, indexIn, noteBlockAdded, noteBlockRemoved, noteBlocksCleared, noteBlocksMoved, noteStructureChange, orderStamp, registerBlockArray,
} from './utils/block-structure';
import type { EventsDispatcher } from './utils/events';
import { movedBetween } from './utils/moved-between';
import { moveElementBefore, moveElementToEnd } from './utils/html';
import { pageSelection } from './utils/page-selection';
import { isDeletedLocally } from './utils/local-delete';
import { SlotWatch } from './utils/slot-watch';
import { appendAll, insertAll, replaceAll, smallest } from '../shared/large-arrays';


/** How many following blocks to look at before asking the slot itself. */
const NEXT_BLOCKS = 8;

/** Taking out more separate runs than this costs more than writing the whole array once. */
const MOST_RUNS = 16;

/**
 * @class Blocks
 * @classdesc Class to work with Block instances array
 * @private
 * @property {HTMLElement} workingArea — blok`s working node
 */
export class Blocks {
  /**
   * Array of Block instances in order of addition. Call noteStructureChange()
   * after every write, and say which blocks came, left or moved: childrenIn()
   * keeps its lists from those reports.
   */
  public blocks: Block[];

  /**
   * Id → blocks with that id. Every write to `blocks` that adds or drops a
   * block must update it; `idIndexViolations` finds drift.
   * A list, not one block: the store can hold two blocks with one id, and
   * `getById` must then return the first in array order.
   */
  private byId = new Map<string, Block[]>();

  /**
   * Where the last {@link mount} went. An undo mounts thousands of blocks in one
   * slot, in array order, and asking all its children each time costs the square.
   */
  private lastMount: { slot: Element; index: number; order: number; holder: Element; next: HTMLElement | null } | null = null;
  private slotWatch: SlotWatch | null = null;

  /**
   * Blok`s area where to add Block`s HTML
   */
  public workingArea: HTMLElement;

  /**
   * Editor-wide event bus used to broadcast block lifecycle events
   * (e.g. `block:rendered`). Optional so the class can be used and
   * unit-tested standalone without an event bus.
   */
  private readonly eventsDispatcher?: EventsDispatcher<BlokEventMap>;

  /**
   * @class
   * @param {HTMLElement} workingArea — blok`s working node
   * @param [eventsDispatcher] - editor-wide event bus for lifecycle events
   */
  constructor(workingArea: HTMLElement, eventsDispatcher?: EventsDispatcher<BlokEventMap>) {
    this.blocks = [];
    registerBlockArray(this.blocks);
    this.workingArea = workingArea;
    this.eventsDispatcher = eventsDispatcher;
  }

  /**
   * Invokes the tool's `rendered()` lifecycle hook and broadcasts the
   * `block:rendered` event for the freshly rendered block.
   * @param block - block that has just been inserted into the DOM, or moved at the root
   */
  public callRenderedHook(block: Block): void {
    block.call(BlockToolAPI.RENDERED);
    this.eventsDispatcher?.emit(BlockRendered, { blockId: block.id });
  }

  /**
   * Get length of Block instances array
   * @returns {number}
   */
  public get length(): number {
    return this.blocks.length;
  }

  /**
   * Get Block instances array
   * @returns {Block[]}
   */
  public get array(): Block[] {
    return this.blocks;
  }

  /**
   * Get blocks html elements array
   * @returns {HTMLElement[]}
   */
  public get nodes(): HTMLElement[] {
    return Array.from(this.workingArea.children) as HTMLElement[];
  }

  /**
   * Proxy trap to implement array-like setter
   * @example
   * blocks[0] = new Block(...)
   * @param {Blocks} instance — Blocks instance
   * @param {PropertyKey} property — block index or any Blocks class property key to set
   * @param {Block} value — value to set
   * @returns {boolean}
   */
  public static set(instance: Blocks, property: PropertyKey, value: unknown): boolean {
    /**
     * If property name is not a number (method or other property, access it via reflect
     */
    if (isNaN(Number(property))) {
      Reflect.set(instance, property, value);

      return true;
    }

    /**
     * If property is number, call insert method to emulate array behaviour
     * @example
     * blocks[0] = new Block();
     */
    instance.insert(+(property as number), value as Block);

    return true;
  }

  /**
   * Proxy trap to implement array-like getter
   * @param {Blocks} instance — Blocks instance
   * @param {PropertyKey} property — Blocks class property key
   * @returns {Block|*}
   */
  public static get(instance: Blocks, property: PropertyKey): unknown {
    /**
     * If property is not a number, get it via Reflect object.
     * `in` first: turning a name into a number costs more than the lookup, and every lookup by id asks.
     */
    if (property in instance || isNaN(Number(property))) {
      return Reflect.get(instance, property);
    }

    /**
     * If property is a number (Block index) return Block by passed index
     */
    return instance.get(+(property as number));
  }

  /**
   * Push new Block to the blocks array and append it to working area
   * @param {Block} block - Block to add
   */
  public push(block: Block): void {
    const index = this.length;

    this.blocks.push(block);
    noteStructureChange();
    this.track(block, index);
    this.insertToDOM(block);
  }

  /**
   * Move a block from one to another index
   * @param {number} toIndex - new index of the block
   * @param {number} fromIndex - block to move
   * @param {boolean} skipDOM - if true, do not manipulate DOM (useful when SortableJS already did it)
   */
  public move(toIndex: number, fromIndex: number, skipDOM = false, skipMovedHook = false): void {
    /**
     * Invalid-index guard (regression: wrong-block-dropped).
     *
     * `Array.splice(-1, 1)` removes the LAST element, and `splice(N, 1)` where
     * N is past the end does nothing — both hide stale-reference bugs as silent
     * data corruption. Every caller in every surface (drag, yjs-sync, API,
     * tool conversion, undo) flows through here, so this is the lowest-level
     * point to reject nonsense indices and keep the "wrong block dropped"
     * class of bug from ever reappearing.
     */
    if (
      fromIndex < 0 ||
      fromIndex >= this.blocks.length ||
      toIndex < 0 ||
      toIndex >= this.blocks.length
    ) {
      return;
    }

    /**
     * cut out the block, move the DOM element and insert at the desired index
     * again (the shifting within the blocks array will happen automatically).
     * @see https://stackoverflow.com/a/44932690/1238150
     */
    const block = this.blocks.splice(fromIndex, 1)[0];
    noteStructureChange();

    // Blocks whose holders are nested inside another block's container (e.g., table cell
    // blocks inside the table's rendered container) must not have their DOM position
    // changed — they stay inside the parent container and follow it automatically when
    // the parent block is repositioned. Only direct workingArea children need DOM moves.
    const isNested = block.holder.parentElement !== null &&
      block.holder.parentElement !== this.workingArea;

    if (!skipDOM && !isNested) {
      this.moveHolderInDOM(block, toIndex);
    }

    // move in array
    this.blocks.splice(toIndex, 0, block);
    noteStructureChange();
    noteBlocksMoved(this.blocks, [ block ], true, toIndex);

    // Re-sort any nested blocks (whose holders live inside block.holder) so they
    // immediately follow the moved block in the flat array, matching DOM nesting.
    this.resortNestedBlocks(block, this.indexOf(block));

    // invoke hook (skipped during batch moves — caller re-triggers after all blocks land)
    if (!skipMovedHook) {
      block.call(BlockToolAPI.MOVED, {
        fromIndex,
        toIndex,
      });
    }
  }

  /**
   * Insert new Block at passed index
   * @param {number} index — index to insert Block
   * @param {Block} block — Block to insert
   * @param {boolean} replace — it true, replace block on given index
   * @param {boolean} appendToWorkingArea — if true, append to workingArea end (ignores position)
   * @param {boolean} forceTopLevel — if true, place holder at workingArea root level even when
   *   the previous block in the flat array is nested inside another container. Used when the
   *   caller knows the new block is logically top-level (parentId === null). Prevents the
   *   Enter-after-callout regression family where insertAdjacentElement('afterend',
   *   previousBlock.holder) would otherwise drop the new holder inside a nested container.
   */
  public insert(
    index: number,
    block: Block,
    replace = false,
    appendToWorkingArea = false,
    forceTopLevel = false
  ): void {
    /**
     * Invalid-index guard (regression: wrong-block-dropped via alt+drag).
     *
     * `Array.splice(-1, 0, block)` inserts BEFORE the last element — a silent
     * divergence between the flat blocks array and the DOM that corrupts the
     * next move() operation and drops an unrelated block. Mirrors the guard
     * in Blocks.move so every caller (drag duplicate, yjs-sync, undo, API) is
     * protected at the lowest level.
     */
    if (index < 0) {
      return;
    }

    if (!this.length) {
      this.push(block);

      return;
    }

    const insertIndex = index > this.length ? this.length : index;

    if (replace) {
      const blockToReplace = this.blocks[insertIndex];

      /**
       * Call REMOVED lifecycle hook first, then destroy to unsubscribe from
       * mutation events. Use replaceWith() to swap DOM elements in-place,
       * preserving the replaced block's exact DOM position. This prevents
       * the new block from being misplaced when the previous block in the
       * array is nested inside another element (e.g., a table cell).
       */
      blockToReplace.call(BlockToolAPI.REMOVED, { deleted: isDeletedLocally(blockToReplace) });
      blockToReplace.destroy();
      blockToReplace.holder.replaceWith(block.holder);

      this.blocks.splice(insertIndex, 1, block);
      noteStructureChange();
      this.untrack(blockToReplace);
      this.track(block, insertIndex);
      this.callRenderedHook(block);

      return;
    }

    this.blocks.splice(insertIndex, 0, block);
    noteStructureChange();
    this.track(block, insertIndex);

    /**
     * When appendToWorkingArea is true, always append to the working area
     * as a direct child. This prevents blocks from being placed inside
     * nested containers (e.g., table cells) when the previous block in
     * the flat array happens to be nested.
     */
    if (appendToWorkingArea) {
      this.insertToDOM(block);

      return;
    }

    if (insertIndex > 0) {
      const previousBlock = this.blocks[insertIndex - 1];
      const nextBlock = this.blocks[insertIndex + 1] as Block | undefined;

      if (forceTopLevel) {
        this.insertAtRootLevel(block, insertIndex);

        return;
      }

      /**
       * Universal defense against the Enter-after-nested bug family, covering
       * every insertion path (paste, toolbox, slash menu, plus button, markdown
       * shortcut, conversion, split, public API, yjs-sync, drag, programmatic).
       *
       * The only configuration where flat-array adjacency disagrees with the
       * caller's intended DOM container is when the predecessor is DOM-nested
       * (inside a callout, toggle, header-toggleable, table cell, or any future
       * nesting tool's `[data-blok-nested-blocks]` container) AND the successor
       * lives in a DIFFERENT container than the predecessor. In that case,
       * anchoring `afterend previous` would leak the new holder into the
       * predecessor's container even though the caller's logical intent places
       * it at the container boundary. Route to the successor instead, which
       * correctly anchors in the successor's container. This covers:
       *   - successor at workingArea root (the original Enter-after-nested fix), and
       *   - successor in a SIBLING nested container — e.g. a new `column`
       *     inserted between the last child of the left column and the right
       *     column: its flat predecessor is that nested child, but it belongs
       *     in the column_list beside the right column, not inside the left one.
       *
       * Every OTHER configuration stays on the original `afterend previous`
       * rule, which preserves:
       *   - Plain top-level insertion: prev at root, any next → afterend prev.
       *   - Nested-sibling insertion (paste inside a toggle child, no top-level
       *     follower): prev nested, next undefined or same-container → afterend
       *     prev keeps the new block in the same nested container.
       *   - Insertion between two same-parent nested children: prev and next
       *     both in same nested container → afterend prev stays in container.
       *
       * The forceTopLevel flag is still honored above for callers that want to
       * skip past a trailing nested subtree. This rule is the defense for every
       * path that does NOT explicitly set forceTopLevel.
       */
      const prevIsAtRoot = previousBlock.holder.parentElement === this.workingArea;
      const nextContainer = nextBlock?.holder.parentElement ?? null;
      /**
       * Only reroute to the successor when its container ENCLOSES the
       * predecessor — i.e. the new block is exiting outward to a shallower
       * container shared with the predecessor. This covers:
       *   - successor at workingArea root (Enter-after-nested / toggle exit), and
       *   - successor in an ancestor container (a new `column` whose flat
       *     predecessor is the previous column's last nested child, but which
       *     belongs in the enclosing column_list beside it).
       *
       * It deliberately EXCLUDES sibling containers that merely differ from the
       * predecessor's — e.g. two adjacent table cells. There the predecessor's
       * flat successor is the next cell's first block, and rerouting would leak
       * the new block into that sibling cell instead of keeping it in the cell
       * the user pressed Enter in (regression: table-cell Enter cross-cell leak).
       */
      const nextEnclosesPrev = nextContainer !== null
        && nextContainer !== previousBlock.holder.parentElement
        && nextContainer.contains(previousBlock.holder);

      if (!prevIsAtRoot && nextEnclosesPrev && nextBlock !== undefined) {
        this.insertToDOM(block, 'beforebegin', nextBlock);

        return;
      }

      this.insertToDOM(block, 'afterend', previousBlock);

      return;
    }

    if (forceTopLevel) {
      this.insertAtRootLevel(block, insertIndex);

      return;
    }

    const nextBlock = this.blocks[insertIndex + 1] as Block | undefined;

    if (nextBlock) {
      this.insertToDOM(block, 'beforebegin', nextBlock);

      return;
    }

    this.insertToDOM(block);
  }

  /**
   * Replaces block under passed index with passed block
   * @param index - index of existed block
   * @param block - new block
   */
  public replace(index: number, block: Block): void {
    if (!(index in this.blocks)) {
      throw Error('Incorrect index');
    }

    const prevBlock = this.blocks[index];

    prevBlock.call(BlockToolAPI.REMOVED);
    // Destroy releases the drag-handle listener bound to the shared settings
    // toggler; skipping it leaves the orphan Block wired up and dragging it
    // on next mousedown instead of whatever the user intended.
    prevBlock.destroy();
    prevBlock.holder.replaceWith(block.holder);

    this.blocks[index] = block;
    noteStructureChange();
    this.untrack(prevBlock);
    this.track(block, index);

    this.callRenderedHook(block);
  }

  /**
   * Inserts several blocks at once
   * @param blocks - blocks to insert
   * @param index - index to insert blocks at
   */
  public insertMany(blocks: Block[], index: number ): void {
    /**
     * Invalid-index guard (regression: wrong-block-dropped family).
     * Mirrors Blocks.move and Blocks.insert — `splice(-1, 0, ...blocks)`
     * silently inserts BEFORE the last element, diverging array from DOM.
     * Yjs batch-add paths feed this method with computed indices; a stale
     * input would otherwise cause a later move() to drop an unrelated block.
     */
    if (index < 0) {
      return;
    }

    // Tools ask for the selection as they mount. With none, Chrome lays the page
    // out to answer, so ask now: the answer is kept for this task.
    pageSelection();

    const fragment = new DocumentFragment();

    for (const block of blocks) {
      fragment.appendChild(block.holder);
    }

    if (!this.length) {
      appendAll(this.blocks, blocks);
      noteStructureChange();
      blocks.forEach((block, at) => this.track(block, at));
      this.workingArea.appendChild(fragment);

      blocks.forEach((block) => this.callRenderedHook(block));

      return;
    }

    if (index > 0) {
      const previousBlockIndex = Math.min(index - 1, this.length - 1);
      const previousBlock = this.blocks[previousBlockIndex];
      const isDirectChild = previousBlock.holder.parentElement === this.workingArea;

      if (isDirectChild) {
        previousBlock.holder.after(fragment);
      } else {
        this.insertAfterNestedBlock(fragment, index);
      }
    }

    if (index === 0) {
      this.workingArea.prepend(fragment);
    }

    /**
     * Insert blocks to the array at the specified index
     */
    insertAll(this.blocks, index, blocks);
    noteStructureChange();
    blocks.forEach((block, at) => this.track(block, index + at));

    /**
     * Call Rendered event for each block
     */
    blocks.forEach((block) => this.callRenderedHook(block));
  }

  /**
   * Remove block
   * @param {number} index - index of Block to remove
   */
  public remove(index: number): void {
    const removeIndex = isNaN(index) ? this.length - 1 : index;

    /**
     * Layer 15: invalid-index guard (regression: wrong-block-dropped family).
     *
     * Before this guard, a stale caller passing a negative or out-of-bounds
     * index would crash on `blockToRemove.call(REMOVED)` (undefined.call),
     * aborting the surrounding batch (e.g. a Yjs undo transaction) partway
     * and leaving the flat array inconsistent with the DOM — exactly the
     * soil that grows the wrong-block-dropped bug class. Reject nonsense
     * indices at the lowest level instead of throwing.
     */
    if (removeIndex < 0 || removeIndex >= this.blocks.length) {
      return;
    }

    const blockToRemove = this.blocks[removeIndex];

    /**
     * Call REMOVED lifecycle hook first, then destroy to unsubscribe from
     * mutation events, then remove DOM element. This prevents spurious
     * 'block-changed' events from being fired when the DOM element is removed.
     */
    blockToRemove.call(BlockToolAPI.REMOVED, { deleted: isDeletedLocally(blockToRemove) });
    blockToRemove.destroy();
    blockToRemove.holder.remove();

    this.blocks.splice(removeIndex, 1);
    noteStructureChange();
    this.untrack(blockToRemove);
  }

  /**
   * Remove all blocks
   */
  public removeAll(): void {
    // Destroy each block so draggable listeners bound to shared DOM handles
    // (e.g. the settings toggler) are released. Skipping destroy leaves stale
    // mousedown handlers on the shared toggler, which later fire for whichever
    // block is hovered and drags the wrong block.
    this.blocks.forEach((block) => {
      block.call(BlockToolAPI.REMOVED, { deleted: false });
      block.destroy();
    });

    this.workingArea.innerHTML = '';
    noteBlocksCleared(this.blocks);
    this.blocks.length = 0;
    noteStructureChange();
    this.byId.clear();
  }

  /**
   * Get Block by index
   * @param {number} index — Block index
   * @returns {Block}
   */
  public get(index: number): Block | undefined {
    return this.blocks[index];
  }

  /**
   * Return index of passed Block
   * @param {Block} block - Block to find
   * @returns {number}
   */
  public indexOf(block: Block): number {
    return indexIn(this.blocks, block);
  }

  /**
   * Add a block to the internal array at the given index WITHOUT inserting
   * its holder into the DOM. Use {@link activateBlock} later to place it
   * into the DOM and fire the RENDERED lifecycle hook.
   *
   * This is used during batch-add (undo of hierarchical blocks) so that all
   * blocks exist in the array before any lifecycle hooks run.
   */
  public addToArray(index: number, block: Block): void {
    /**
     * Invalid-index guard (regression: wrong-block-dropped family).
     * Same splice(-1, 0) vulnerability as Blocks.move/insert/insertMany.
     * yjs-sync batch-add calls this during undo of hierarchical blocks;
     * negative input would silently corrupt the flat array.
     */
    if (index < 0) {
      return;
    }

    const insertIndex = index > this.length ? this.length : index;

    this.blocks.splice(insertIndex, 0, block);
    noteStructureChange();
    this.track(block, insertIndex);
  }

  /**
   * Returns the block with the passed id; with duplicate ids, the first one
   * in array order.
   * An arrow function: `this` is the store itself, not its proxy, which is much slower to read.
   * @param id - block id
   */
  public readonly getById = (id: string): Block | undefined => {
    const matches = this.byId.get(id);

    if (matches === undefined) {
      return undefined;
    }

    return matches.length === 1
      ? matches[0]
      : this.blocks.find((block) => block.id === id);
  };

  /**
   * Replaces the array's order with `order`, which must hold the same blocks.
   * Edits the array in place: callers keep a live reference to it.
   * DOM is not touched.
   * @param order - the same blocks in their new order
   */
  public reorder(order: Block[]): void {
    const moved = movedBetween(this.blocks, order);

    replaceAll(this.blocks, order);
    noteStructureChange();
    noteBlocksMoved(this.blocks, moved?.items ?? null, moved?.isRun);
  }

  /**
   * Takes `moving` out of the array and puts them back next to each other, in
   * the order given. Costs what moves, not what the document holds.
   * DOM is not touched.
   * @param moving - blocks of this store
   * @param index - where the first one goes, counted without the moving blocks
   */
  public relocate(moving: readonly Block[], index: number): void {
    const places = moving.map((block) => indexIn(this.blocks, block));
    const sorted = [ ...places ].sort((a, b) => a - b);
    const starts = sorted.filter((place, at) => at === 0 || place !== sorted[at - 1] + 1);

    if (starts.length > MOST_RUNS) {
      const leaving = new Set(moving);
      const rest = this.blocks.filter((block) => !leaving.has(block));

      insertAll(rest, index, moving);
      replaceAll(this.blocks, rest);
    } else {
      // Last run first: taking one out shifts what is after it.
      starts.reverse().reduce((end, start) => {
        const size = sorted.filter((place) => place >= start && place < end).length;

        this.blocks.splice(start, size);

        return start;
      }, Infinity);
      insertAll(this.blocks, index, moving);
    }

    noteStructureChange();
    noteBlocksMoved(this.blocks, moving, places.every((place, at) => place === sorted[at]), index);
  }

  /**
   * Moves `block`'s holder into `slot` (null = the working area): before the
   * first holder in that slot whose block comes later in the array, else at
   * the slot's end. Later holders must already be in place, so a caller
   * moving a subtree mounts it last block first.
   * DOM only: the array is untouched and no lifecycle hook runs.
   * @param block - the block, already at `index` in the array
   * @param index - its index in the array
   * @param slot - the element its holder belongs in, or null for the working area
   */
  public mount(block: Block, index: number, slot: Element | null): void {
    if (this.blocks[index] !== block) {
      throw new Error(`Blocks.mount: block "${block.id}" is not at index ${index}`);
    }

    const target = slot ?? this.workingArea;
    const next = this.nextHolderIn(target, index, block.holder);

    if (next !== undefined) {
      moveElementBefore(block.holder, next);
    } else {
      moveElementToEnd(target, block.holder);
    }
    this.lastMount = { slot: target, index, order: orderStamp(), holder: block.holder, next: next ?? null };
    this.slotWatch ??= new SlotWatch();
    this.slotWatch.start(target);
  }

  /**
   * The answer of {@link nextHolderIn} when the last mount already gives it: it
   * put an earlier block (or this one) in the same slot, before `next`, and the
   * slot has not changed since. A `holder` that joined it since does not count.
   * @returns the next holder, null when there is none, undefined when not known
   */
  private nextAfterLastMount(target: Element, index: number, holder: Element): HTMLElement | null | undefined {
    const last = this.lastMount;

    if (last === null || last.slot !== target || last.index > index || last.order !== orderStamp()) {
      return undefined;
    }

    const joined = holder !== last.holder && holder.parentElement === target;
    const sibling = last.holder.nextElementSibling;
    const following = joined && sibling === holder ? holder.nextElementSibling : sibling;
    const isUnchanged = last.holder.parentElement === target && following === last.next
      && this.slotWatch?.changedOnlyBy(holder) === true;

    if (!isUnchanged || last.next === null) {
      return isUnchanged ? null : undefined;
    }

    const next = blockOfHolder(last.next);

    return next !== undefined && this.indexOf(next) > index ? last.next : undefined;
  }

  /**
   * The holder in `target` of the first block after `index` that has one there.
   * Looks at the next blocks first, then at the slot: a table cell holds one
   * block of thousands, and the root holds thousands of which the next is near.
   */
  private nextHolderIn(target: Element, index: number, holder: Element): HTMLElement | undefined {
    // The slot's size is asked last: counting children walks them all.
    const reach = Math.min(index + 1 + NEXT_BLOCKS, this.blocks.length);
    const near = this.firstHolderIn(target, index + 1, reach);

    if (near !== undefined || reach === this.blocks.length) {
      return near;
    }

    const known = this.nextAfterLastMount(target, index, holder);

    if (known !== undefined) {
      return known ?? undefined;
    }

    const children = Array.from(target.children);
    const places = children.map((child) => {
      const block = blockOfHolder(child);

      return block === undefined ? -1 : this.indexOf(block);
    });

    // A holder whose block is unknown here: only the array can tell.
    if (children.some((child, at) => places[at] === -1 && child.hasAttribute(DATA_ATTR.element))) {
      return this.firstHolderIn(target, reach, this.blocks.length);
    }

    const later = places.filter((place) => place > index);

    return later.length === 0 ? undefined : this.blocks[smallest(later)].holder;
  }

  /**
   * The top-level holder that follows the block before `index`. Asks the page
   * first: a table's end can be thousands of cells away in the array.
   * @param index - the place in the array
   * @param from - the first block that may count as following
   */
  private nextAtRoot(index: number, from: number): Element | undefined {
    const root = this.workingArea;
    const step = { element: this.blocks[Math.min(index, this.blocks.length) - 1]?.holder as Element | null | undefined };

    while (step.element && step.element.parentElement !== root) {
      step.element = step.element.parentElement;
    }

    if (step.element) {
      const next = step.element.nextElementSibling;
      const block = next === null ? undefined : blockOfHolder(next);

      if (next === null || (block !== undefined && this.indexOf(block) >= from)) {
        return next ?? undefined;
      }
    }

    return this.firstHolderIn(root, from, this.blocks.length);
  }

  /** The first holder directly in `target` among the blocks from `from` up to `end`. */
  private firstHolderIn(target: Element, from: number, end: number): HTMLElement | undefined {
    return this.firstWhere(from, end, (parent) => parent === target)?.holder;
  }

  /** The first block from `from` up to `end` whose holder's parent passes `accepts`. */
  private firstWhere(from: number, end: number, accepts: (parent: Element | null) => boolean): Block | undefined {
    // Read once: `this` is a proxy, and it would run for every block passed.
    const { blocks } = this;
    const cursor = { index: from };

    while (cursor.index < end && !accepts(blocks[cursor.index].holder.parentElement)) {
      cursor.index++;
    }

    return cursor.index < end ? blocks[cursor.index] : undefined;
  }

  /**
   * Lists every mismatch between the array and the id index. Empty when they
   * agree.
   */
  public idIndexViolations(): string[] {
    const violations: string[] = [];
    const indexed = new Map<Block, number>();

    this.byId.forEach((matches, id) => {
      matches.forEach((block) => {
        if (block.id !== id) {
          violations.push(`block ${block.id} is indexed under id ${id}`);
        }
        indexed.set(block, (indexed.get(block) ?? 0) + 1);
      });
    });

    const inArray = new Map<Block, number>();

    this.blocks.forEach((block) => inArray.set(block, (inArray.get(block) ?? 0) + 1));

    inArray.forEach((count, block) => {
      if (indexed.get(block) !== count) {
        violations.push(`block ${block.id} is in the array ${count} time(s) but indexed ${indexed.get(block) ?? 0} time(s)`);
      }
    });

    indexed.forEach((count, block) => {
      if (!inArray.has(block)) {
        violations.push(`block ${block.id} is indexed ${count} time(s) but not in the array`);
      }
    });

    return violations;
  }

  private track(block: Block, index: number): void {
    noteBlockAdded(this.blocks, block, index);
    const matches = this.byId.get(block.id);

    if (matches === undefined) {
      this.byId.set(block.id, [ block ]);
    } else {
      matches.push(block);
    }
  }

  private untrack(block: Block): void {
    noteBlockRemoved(this.blocks, block);
    const matches = this.byId.get(block.id);
    const at = matches?.indexOf(block) ?? -1;

    if (matches === undefined || at === -1) {
      return;
    }

    matches.splice(at, 1);

    if (matches.length === 0) {
      this.byId.delete(block.id);
    }
  }

  /**
   * Activate a block that was previously added via {@link addToArray}.
   *
   * If the block's holder already has a parent element (e.g. a parent tool's
   * `rendered()` moved it into a cell container), only the RENDERED
   * lifecycle hook is called. Otherwise the holder is positioned in the
   * working area relative to the adjacent block in the array.
   */
  public activateBlock(block: Block): void {
    if (block.holder.parentElement !== null) {
      this.callRenderedHook(block);

      return;
    }

    const index = this.indexOf(block);

    /**
     * Both anchors below can be DOM-nested (inside a callout, toggle or table
     * cell): the flat-array predecessor at `index > 0`, and the first mounted
     * follower at index 0 — which is nested whenever a container's holder is
     * unmounted while its child's is not. Anchoring on either would swallow a
     * root block into that container, so resolve a root block's slot against
     * the working area instead. Mirrors the `forceTopLevel` correction in
     * Blocks.insert.
     */
    if (block.parentId === null) {
      this.insertAtRootLevel(block, index);

      return;
    }

    if (index > 0) {
      const previousBlock = this.blocks[index - 1];

      this.insertToDOM(block, 'afterend', previousBlock);

      return;
    }

    // At index 0: find the first subsequent block whose holder is already
    // in the DOM and insert before it, matching the insert() method logic.
    const nextMounted = this.firstWhere(index + 1, this.blocks.length, (parent) => parent !== null);

    if (nextMounted) {
      this.insertToDOM(block, 'beforebegin', nextMounted);

      return;
    }

    this.insertToDOM(block);
  }

  /**
   * Insert new Block into DOM
   * @param {Block} block - Block to insert
   * @param {InsertPosition} position — insert position (if set, will use insertAdjacentElement)
   * @param {Block} target — Block related to position
   */
  private insertToDOM(block: Block, position?: InsertPosition, target?: Block): void {
    if (!position || target === undefined) {
      this.workingArea.appendChild(block.holder);
      this.callRenderedHook(block);

      return;
    }

    target.holder.insertAdjacentElement(position, block.holder);
    this.callRenderedHook(block);
  }

  /**
   * Place a single block's holder at workingArea root level. Finds the next
   * top-level block at or after `insertIndex` in the flat array and inserts
   * before it; falls back to appending to workingArea when no top-level
   * sibling follows. Keeps DOM parent aligned with `parentId === null`.
   */
  private insertAtRootLevel(block: Block, insertIndex: number): void {
    const nextTopLevel = this.nextAtRoot(insertIndex, insertIndex + 1);

    if (nextTopLevel !== undefined) {
      nextTopLevel.insertAdjacentElement('beforebegin', block.holder);
    } else {
      this.workingArea.appendChild(block.holder);
    }

    /**
     * Invariant: forceTopLevel insertion must land at workingArea root. If it
     * does not, a future change broke the resolution logic above and the
     * Enter-after-callout bug is one wrong neighbor away from reappearing.
     * Fail loud and early so the regression cannot sneak in silently.
     */
    if (block.holder.parentElement !== this.workingArea) {
      throw new Error(
        '[Blocks.insertAtRootLevel] invariant violated: block holder did not land at workingArea root. ' +
        'This indicates the Enter-after-callout regression guard is broken.'
      );
    }

    this.callRenderedHook(block);
  }

  /**
   * When the previous block in the flat array is nested (e.g., a table cell
   * paragraph), inserting after its top-level ancestor would place content
   * mid-article. Instead, find the next top-level block at or after the
   * insertion index and insert before it, or append to workingArea if none.
   */
  private insertAfterNestedBlock(fragment: DocumentFragment, index: number): void {
    const nextTopLevel = this.nextAtRoot(index, index);

    if (nextTopLevel !== undefined) {
      nextTopLevel.before(fragment);

      return;
    }

    this.workingArea.appendChild(fragment);
  }

  /**
   * Move a block's holder in the DOM to the position indicated by toIndex in the
   * post-splice flat array. Inserts directly before the next block's holder
   * (without walking up to the workingArea root), so nested blocks are handled
   * correctly — the moved block lands at the exact DOM position, not after the
   * root-level ancestor of a nested reference block.
   *
   * @param block - Block whose holder to move
   * @param toIndex - Target index in the post-splice blocks array
   */
  private moveHolderInDOM(block: Block, toIndex: number): void {
    const nextBlock = this.blocks[toIndex];

    if (nextBlock === undefined) {
      moveElementToEnd(this.workingArea, block.holder);
    } else if (block.holder.contains(nextBlock.holder)) {
      // Self-reference: next block is nested inside the block being moved
      // (e.g. moving a toggle forward; blocks[toIndex] is one of its children).
      // Use the next workingArea sibling to avoid undefined DOM behavior.
      const nextSibling = block.holder.nextElementSibling;

      if (nextSibling !== null) {
        moveElementBefore(block.holder, nextSibling);
      }
    } else {
      moveElementBefore(block.holder, nextBlock.holder);
    }

    this.callRenderedHook(block);
  }

  /**
   * After moving a block in the flat array, ensure that any blocks whose holders
   * are physically nested inside the moved block's holder immediately follow it
   * in the flat array. This keeps the array order consistent with DOM nesting.
   *
   * @param block - The block that was just moved
   * @param blockIndex - Current index of the block in this.blocks
   */
  private resortNestedBlocks(block: Block, blockIndex: number): void {
    const nested = blocksInside(this.blocks, block.holder);

    if (nested.length === 0 || nested.every((inner, at) => this.blocks[blockIndex + 1 + at] === inner)) {
      return;
    }

    const before = nested.filter((inner) => indexIn(this.blocks, inner) < blockIndex).length;

    this.relocate(nested, blockIndex - before + 1);
  }

}
