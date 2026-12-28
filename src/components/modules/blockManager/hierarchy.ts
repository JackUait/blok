/**
 * @class BlockHierarchy
 * @classdesc Manages parent/child relationships and block depth
 * @module BlockHierarchy
 */
import type { Block } from '../../block';
import { DATA_ATTR } from '../../constants/data-attributes';
import { logLabeled } from '../../utils';
import { CHILD_SLOT_SELECTOR, SELF_PLACING_PARENTS } from '../../../tools/nested-blocks';
import { indexIn, knownChildren, noteParentWrite, structureStamp } from '../../utils/block-structure';
import { expectJoins, joinAfter, listWithout } from '../../utils/child-list';
import { homeSlotElement, resolveHomeSlot } from '../../utils/home-slot';
import { moveElementBefore } from '../../utils/html';
import { findOwn, isInsideAny } from '../../utils/own-element';
import { childrenInTreeOrder, dfsOrder, flatIndexForPlacement, isRunInPlace, placementImpliedByFlat, subtreeEnd } from '../../utils/tree-order';
import type { TreePlacement } from '../../utils/tree-order';
import { setAttributeIfChanged, setStyleIfChanged } from '../../utils/write-if-changed';
import type { Blocks } from '../../blocks';

import { hideUnderCollapsedParent, isCollapsedContainer, isSelfPlacedParent, slotlessRun, visibilityBeside, visibilityForRun, type ParentVisibility } from './new-block-placement';
import type { BlockRepository } from './repository';
import { REPARENT_IN_PLACE } from '../../utils/index-move-neighbours';

/**
 * Inline channel for a block's indentation multiplier. main.css renders the
 * indent as `calc(var(--_blok-block-depth, 0) * var(--blok-block-indent-step, var(--_blok-indent-step-default)))`
 * on every `[data-blok-element]`, and every `[data-blok-nested-blocks]` slot
 * zeroes the (inherited) step.
 *
 * Writing the multiplier instead of `style.marginLeft` is what lets a container
 * tool decline the indent: an inline `margin-left` could only be beaten with
 * `!important`, and — because it is computed at insert time — it also survived
 * the holder later landing inside a slot that had not been created yet (a
 * framework adapter commits its child slot a render after core inserts the
 * child). Inheritance re-resolves at that moment; a DOM check cannot.
 *
 * Internal (`--_blok-` prefix): core owns it. The public knob is the step.
 */
const DEPTH_MULTIPLIER_PROPERTY = '--_blok-block-depth';

/**
 * Indent multiplier INSIDE a child slot, where the step above is zeroed: the
 * number of model ancestors between the block and the ancestor whose slot holds
 * it (toggle > p > p gives the last p a 1). main.css multiplies it by a step
 * captured on the editor root, outside every slot.
 */
const SLOT_DEPTH_PROPERTY = '--_blok-slot-depth';

/** Up to this many children are looked up one by one. */
const FEW_CHILDREN = 64;

/** -1 for an id named more than once. */
type IdPlaces = ReadonlyMap<string, number>;

const placesOf = (ids: readonly string[]): IdPlaces => {
  const places = new Map<string, number>();

  ids.forEach((id, at) => places.set(id, places.has(id) ? -1 : at));

  return places;
};

/** Long lists of children asked about since `stamp`. Opening a table asks about the same one for every cell. */
const longLists = new WeakMap<readonly string[], { stamp: number; length: number; places: IdPlaces | null }>();

/** The index of `id` in `ids` when it is there exactly once, else -1. */
const onlyPlaceOf = (ids: readonly string[], id: string, stamp: number | null): number => {
  const known = longLists.get(ids);

  // Made on the second question: for a single one a search costs less.
  if (known !== undefined && known.stamp === stamp && known.length === ids.length) {
    known.places ??= placesOf(ids);
    const at = known.places.get(id) ?? -1;

    if (at === -1 || ids[at] === id) {
      return at;
    }
  }
  if (stamp !== null && ids.length > FEW_CHILDREN) {
    longLists.set(ids, { stamp, length: ids.length, places: null });
  }

  const first = ids.indexOf(id);

  return ids.lastIndexOf(id) === first ? first : -1;
};

/** Whether `ids` names each of `run` once, in a row, right after `afterId` (null = first). */
const isListedAfter = (ids: readonly string[], run: readonly string[], afterId: string | null, stamp: number | null): boolean => {
  const at = onlyPlaceOf(ids, run[0], stamp);

  return at !== -1 && (at === 0 ? afterId === null : ids[at - 1] === afterId)
    && run.every((id, step) => ids[at + step] === id)
    && (run.length === 1 || new Set(ids).size === ids.length);
};

/**
 * BlockHierarchy manages hierarchical relationships between blocks
 */
export class BlockHierarchy {
  private readonly repository: BlockRepository;
  private readonly onParentChanged?: (parentId: string) => void;
  private readonly getIsSyncingFromYjs?: () => boolean;
  private readonly blocksStore?: Pick<Blocks, 'mount'>;
  private readonly isApplyingRemoteChange?: () => boolean;
  /** The subtree of the block setBlockParent is placing, while it places it. */
  private subtreeMemo: { block: Block; members: Block[] } | null = null;
  /** Where {@link setBlockParent} last left a block's holder. */
  private readonly lastPlaces = new WeakMap<Block, { parentId: string; slot: Element }>();

  /**
   * @param repository - BlockRepository for looking up blocks by id
   * @param onParentChanged - optional callback invoked after a block is assigned a non-null parent
   * @param getIsSyncingFromYjs - optional getter that reports whether the editor is
   *   currently applying a remote Yjs update. When true, the Layer 7 dangling
   *   parent id guard skips the throw and always coerces + logs — remote
   *   peers can legitimately deliver a transiently-dangling parent id during
   *   conflict resolution, batched undo replay, or initial sync ordering.
   * @param blocksStore - the store behind `repository`; {@link placeBlock} mounts holders through it
   * @param isApplyingRemoteChange - optional getter: true while a peer's change is materialised
   */
  constructor(
    repository: BlockRepository,
    onParentChanged?: (parentId: string) => void,
    getIsSyncingFromYjs?: () => boolean,
    blocksStore?: Pick<Blocks, 'mount'>,
    isApplyingRemoteChange?: () => boolean
  ) {
    this.repository = repository;
    this.onParentChanged = onParentChanged;
    this.getIsSyncingFromYjs = getIsSyncingFromYjs;
    this.blocksStore = blocksStore;
    this.isApplyingRemoteChange = isApplyingRemoteChange;
  }

  /**
   * Returns the depth (nesting level) of a block in the hierarchy.
   * Root-level blocks have depth 0.
   *
   * Fix 4: a `visited` set guards against malformed parent chains that form a
   * cycle (e.g. remote peers that concurrently reparent A→B and B→A converge
   * into A↔B). Without the guard, the recursion blows the stack and takes
   * down the tab.
   * @param block - the block to get depth for
   * @returns {number} - depth level (0 for root, 1 for first level children, etc.)
   */
  public getBlockDepth(block: Block): number {
    const visited = new Set<string>();

    if (block.id !== undefined) {
      visited.add(block.id);
    }

    const calculateDepth = (parentId: string | null, currentDepth: number): number => {
      if (parentId === null) {
        return currentDepth;
      }

      if (visited.has(parentId)) {
        // Cycle detected — bail to the current depth so we don't blow the stack.
        return currentDepth;
      }
      visited.add(parentId);

      const parentBlock = this.repository.getBlockById(parentId);

      if (parentBlock === undefined) {
        return currentDepth;
      }

      return calculateDepth(parentBlock.parentId, currentDepth + 1);
    };

    return calculateDepth(block.parentId, 0);
  }

  /**
   * Walks the target parent chain and returns true if `childId` already
   * appears in it — meaning assigning `child` as a descendant of the target
   * parent would form a cycle.
   *
   * Fix 4 companion guard for {@link setBlockParent}.
   * @param childId - block id being reparented
   * @param targetParentId - prospective new parent id
   * @returns true if the assignment would form a cycle
   */
  private wouldFormCycle(childId: string, targetParentId: string): boolean {
    const walk = (cursor: string | null, visited: Set<string>): boolean => {
      if (cursor === null) {
        return false;
      }
      if (cursor === childId) {
        return true;
      }
      if (visited.has(cursor)) {
        // Pre-existing cycle — still disqualifies the reparent.
        return true;
      }
      visited.add(cursor);

      const parent = this.repository.getBlockById(cursor);

      if (parent === undefined) {
        return false;
      }

      return walk(parent.parentId, visited);
    };

    return walk(targetParentId, new Set<string>());
  }

  /**
   * Whether `candidate` sits somewhere under `ancestorId` in the block tree.
   * @param candidate - the block to test
   * @param ancestorId - the prospective ancestor
   */
  private isUnder(candidate: Block, ancestorId: string): boolean {
    const walk = (cursor: string | null, visited: Set<string>): boolean => {
      if (cursor === null || visited.has(cursor)) {
        return false;
      }

      return cursor === ancestorId
        || walk(this.repository.getBlockById(cursor)?.parentId ?? null, visited.add(cursor));
    };

    return walk(candidate.parentId, new Set<string>());
  }

  /**
   * `block` and every block under it, in flat order. Found by parentId, not by
   * flat contiguity: callers run on arrays whose runs may be broken.
   * @param block - the subtree root
   */
  public subtreeOf(block: Block): Block[] {
    if (this.subtreeMemo?.block === block) {
      return this.subtreeMemo.members;
    }

    const blocks = this.repository.blocks;
    const known = this.knownSubtreeOf(block);

    if (known !== null) {
      return known;
    }

    // A new table cell has no children; mapping every block for it made each
    // added cell cost the whole document three times over.
    if (!blocks.some(candidate => candidate.parentId === block.id)) {
      return [block];
    }

    // One pass by parentId, then a walk down from `block`: a parent walk up
    // from every block cost the whole document per placement.
    const children = new Map<string, string[]>();

    blocks.forEach(candidate => {
      if (candidate.parentId === null) {
        return;
      }

      const siblings = children.get(candidate.parentId);

      if (siblings === undefined) {
        children.set(candidate.parentId, [candidate.id]);
      } else {
        siblings.push(candidate.id);
      }
    });

    const inside = new Set<string>();
    const visit = (id: string): void => {
      if (inside.has(id)) {
        return;
      }
      inside.add(id);
      (children.get(id) ?? []).forEach(visit);
    };

    (children.get(block.id) ?? []).forEach(visit);

    return blocks.filter(candidate => candidate === block || inside.has(candidate.id));
  }

  /**
   * {@link subtreeOf} without a walk over the document. Null when the store
   * cannot list a parent's children.
   * @param block - the subtree root
   */
  private knownSubtreeOf(block: Block): Block[] | null {
    const blocks = this.repository.blocks;

    if (knownChildren(blocks, block.id) === null) {
      return null;
    }

    const members = new Set([ block ]);

    // A set visits what is added to it while it is walked.
    for (const member of members) {
      knownChildren(blocks, member.id)?.forEach(child => members.add(child));
    }

    return members.size === 1
      ? [ block ]
      : [...members].sort((a, b) => indexIn(blocks, a) - indexIn(blocks, b));
  }

  /**
   * The last block in the array whose parent is `parentId`, leaving out `except`.
   * @param parentId - the parent
   * @param except - blocks to skip
   */
  private lastChildOf(parentId: string, except: ReadonlySet<Block>): Block | undefined {
    const blocks = this.repository.blocks;

    const children = knownChildren(blocks, parentId);

    // A few children far from the end: look at them, not at all that follows.
    if (children !== null && children.size <= FEW_CHILDREN) {
      return blocks[Math.max(-1, ...[...children].filter((child) => !except.has(child)).map((child) => indexIn(blocks, child)))];
    }

    const cursor = { index: blocks.length - 1 };

    while (cursor.index >= 0 && (blocks[cursor.index].parentId !== parentId || except.has(blocks[cursor.index]))) {
      cursor.index--;
    }

    return blocks[cursor.index];
  }

  /**
   * The table cell (or other slot of a table/database) that holds `block`'s
   * holder directly, when that slot belongs to the block's nearest
   * table/database ancestor. The cell is the home slot of a block already in
   * it, so a reorder inside the cell can mount there without ever changing
   * cells. Undefined when the holder is anywhere else.
   * @param block - a block under a table/database
   */
  private ownSelfPlacingSlot(block: Block): Element | undefined {
    const slot = block.holder.parentElement;

    if (slot === null || !slot.matches(CHILD_SLOT_SELECTOR)) {
      return undefined;
    }

    const walk = (cursor: string | null, visited: Set<string>): Block | undefined => {
      if (cursor === null || visited.has(cursor)) {
        return undefined;
      }

      const ancestor = this.repository.getBlockById(cursor);

      if (ancestor === undefined || SELF_PLACING_PARENTS.has(ancestor.name)) {
        return ancestor;
      }

      return walk(ancestor.parentId, visited.add(cursor));
    };
    const owner = walk(block.parentId, new Set<string>());

    return owner !== undefined && slot.closest(`[${DATA_ATTR.element}]`) === owner.holder ? slot : undefined;
  }

  /**
   * The table cell around `block`'s holder when the holder sits deeper, in
   * the slot of a container inside that cell: a line leaving a callout in a
   * cell for the table itself. Left there, its holder stays in the callout
   * while the table lists it in the cell.
   * @param block - a block whose parent is a table/database
   */
  private enclosingSelfPlacingSlot(block: Block): Element | undefined {
    const owner = block.parentId === null ? undefined : this.repository.getBlockById(block.parentId);

    if (owner === undefined || !SELF_PLACING_PARENTS.has(owner.name)) {
      return undefined;
    }

    const walk = (from: Element | null | undefined): Element | undefined => {
      const slot = from?.closest(CHILD_SLOT_SELECTOR);

      if (slot === null || slot === undefined || !owner.holder.contains(slot)) {
        return undefined;
      }

      return slot.closest(`[${DATA_ATTR.element}]`) === owner.holder ? slot : walk(slot.parentElement);
    };

    return walk(block.holder.parentElement);
  }

  /**
   * The table cell holding the nearest slotless ancestor of `block` below its
   * table/database. A slotless block's children sit flat after it, so a list
   * item's child goes in the item's cell. Undefined when `block`'s parent is
   * the table/database itself or no such ancestor is in a cell.
   * @param block - a block under a table/database
   */
  private cellOfSlotlessAncestor(block: Block): Element | undefined {
    const walk = (cursor: string | null, visited: Set<string>): Element | undefined => {
      const ancestor = cursor === null || visited.has(cursor) ? undefined : this.repository.getBlockById(cursor);

      if (ancestor === undefined || SELF_PLACING_PARENTS.has(ancestor.name)) {
        return undefined;
      }

      return this.ownSelfPlacingSlot(ancestor) ?? walk(ancestor.parentId, visited.add(ancestor.id));
    };

    return walk(block.parentId, new Set<string>());
  }

  /**
   * The cell for a direct child of a table/database whose holder is still in
   * another block's slot inside that table (Shift+Tab out of a toggle in a
   * cell, convert of a callout in a cell): the cell of the sibling next to it.
   * Left there, the holder is dropped with the old container, or shown twice
   * by the read-only mount. Undefined for a holder outside the table: a block
   * from outside goes to the first cell (mountOutsidersInFirstSlot).
   * @param block - a block whose parent is a table/database
   */
  private cellOfLeftContainer(block: Block): Element | undefined {
    const parent = block.parentId === null ? undefined : this.repository.getBlockById(block.parentId);

    if (parent === undefined || !SELF_PLACING_PARENTS.has(parent.name) || !parent.holder.contains(block.holder)) {
      return undefined;
    }

    const index = parent.contentIds.indexOf(block.id);
    const cellOf = (id: string | undefined): Element | undefined => {
      const sibling = id === undefined ? undefined : this.repository.getBlockById(id);

      return sibling === undefined ? undefined : this.ownSelfPlacingSlot(sibling);
    };

    return cellOf(parent.contentIds[index - 1]) ?? cellOf(parent.contentIds[index + 1]);
  }

  /**
   * Where {@link setBlockParent} puts `block` under `parentId`:
   * - joining a parent from outside its subtree: last, after the parent's
   *   whole subtree;
   * - leaving for an ancestor (or the root) while blocks that stay behind
   *   follow it: right after the subtree it leaves;
   * - otherwise where the flat array already has it, so a caller that placed
   *   the block first (drag, Tab, Shift+Tab, insert-then-reparent) keeps it.
   *
   * A caller that sends several siblings out of one container must go last
   * to first, or the "right after" rule reverses them.
   * @param block - the block being reparented (parentId not yet updated)
   * @param parentId - its new parent (known to the repository), or null for the root
   */
  private placementForParent(block: Block, parentId: string | null): TreePlacement {
    const blocks = this.repository.blocks;
    const index = indexIn(blocks, block);
    const subtree = new Set(this.subtreeOf(block));

    if (parentId !== null && parentId !== block.parentId) {
      const predecessor = blocks[index - 1] as Block | undefined;
      const followsParentRun = predecessor !== undefined
        && (predecessor.id === parentId || this.isUnder(predecessor, parentId));

      if (!followsParentRun) {
        return { parentId, afterId: this.lastChildOf(parentId, subtree)?.id ?? null };
      }
    }

    const leftAncestor = parentId === block.parentId ? undefined : this.ancestorWithParent(block, parentId);
    const next = blocks[index + subtree.size] as Block | undefined;

    if (leftAncestor !== undefined && next !== undefined && this.isUnder(next, leftAncestor.id)) {
      return { parentId, afterId: leftAncestor.id };
    }

    return placementImpliedByFlat(
      { blocks, getById: id => this.repository.getBlockById(id) },
      block,
      parentId
    );
  }

  /**
   * The ancestor of `block` whose parent is `parentId`, if `parentId` is up
   * the chain (null = the root). Cycle-safe.
   * @param block - the block
   * @param parentId - the ancestor's parent
   */
  private ancestorWithParent(block: Block, parentId: string | null): Block | undefined {
    const walk = (cursor: Block | undefined, visited: Set<string>): Block | undefined => {
      if (cursor === undefined || visited.has(cursor.id)) {
        return undefined;
      }

      return cursor.parentId === parentId
        ? cursor
        : walk(
          cursor.parentId === null ? undefined : this.repository.getBlockById(cursor.parentId),
          visited.add(cursor.id)
        );
    };

    return block.parentId === null ? undefined : walk(this.repository.getBlockById(block.parentId), new Set<string>());
  }

  /**
   * The slot a child of `parentId` lives in: the child slot of the nearest
   * ancestor (from `parentId` up) that owns one. A slotless parent's children
   * sit as flat siblings after it, in that same slot.
   *
   * Null means "no slot": the root working area, or a self-placing ancestor
   * (table, database) that places its descendants itself. A DIRECT parent's own
   * slot is always returned — for a table that is its first cell, and the
   * anti-steal guard in {@link setBlockParent} is what keeps it honest.
   * @param parentId - the (prospective) parent id
   */
  private findHomeSlot(parentId: string | null): Element | null {
    return homeSlotElement(parentId, id => this.repository.getBlockById(id));
  }

  /**
   * Whether {@link setBlockParent} may move `block`'s holder into the home
   * slot of `newParent`. No when another container still claims the holder,
   * or when the home slot sits inside the holder.
   *
   * The home slot is a querySelector, so a parent with one slot per child
   * position (a table, whose every cell is a nested-blocks slot, or an adapter
   * block rendering two <BlockChildren>) always resolves to slot ONE. This veto
   * is what keeps the other slots' children where they are (a table's
   * children in their own cell are let through: placeBlock mounts them there).
   * @param block - the block being reparented
   * @param newParent - its new parent
   * @param oldHomeSlot - the slot the block is leaving (null when the parent is unchanged)
   */
  private mayMountUnder(block: Block, newParent: Block, oldHomeSlot: Element | null): boolean {
    const newContainer = this.findHomeSlot(newParent.id);
    const currentNestedContainer = block.holder.closest(CHILD_SLOT_SELECTOR);

    if (newContainer === null) {
      return true;
    }

    // Corrupted DOM: mounting would insert the new parent into its own child.
    const subtree = this.subtreeOf(block);

    if (subtree.some(member => member.holder.contains(newContainer))) {
      return false;
    }

    // placeBlock keeps a block in the table cell that already holds it.
    if (SELF_PLACING_PARENTS.has(newParent.name) && this.ownSelfPlacingSlot(block)?.closest(`[${DATA_ATTR.element}]`) === newParent.holder) {
      return true;
    }

    // A column→column move is a legitimate reparent driven by the drag system.
    // A column's child container is identifiable because its PARENT is the
    // [data-blok-column] wrapper (a toggle nested inside a column does not match).
    const isColumnContainer = (container: Element | null): boolean =>
      container?.parentElement?.matches('[data-blok-column]') === true;
    // The column_list's own child container is the columns row. A `column`
    // block always belongs to a columns row, so mounting one into a row is
    // never a steal (drag-beside "add a column": the new column's holder first
    // lands inside a SIBLING column's container).
    const isColumnsRow = (container: Element | null): boolean =>
      container?.matches('[data-blok-columns]') === true;
    // A container that ENCLOSES the destination never legitimately claims a
    // block bound for it. Blocks.insert anchors a new holder 'beforebegin' its
    // flat successor, so Enter at the end of a nested container's last child
    // drops the new holder one level OUT; setBlockParent must repair it.
    const strandedInAncestorContainer =
      currentNestedContainer !== null &&
      currentNestedContainer !== newContainer &&
      currentNestedContainer.contains(newContainer);
    // The mirror strand: appending at the end of a container whose last child
    // has children anchors the holder 'afterend' that grandchild, inside the
    // SIBLING's own slot. Only DISJOINT containers (sibling table cells,
    // sibling toggles) keep the veto.
    const strandedInDescendantContainer =
      currentNestedContainer !== null &&
      currentNestedContainer !== newContainer &&
      newContainer.contains(currentNestedContainer);
    // A DISCONNECTED container never claims a block: replace() swaps out a
    // container block and its children's holders leave with the removed
    // subtree. The exception is a container inside the new parent itself,
    // which must hold while an adapter boots the editor on a detached holder
    // (else every table cell's block is pulled into cell (0,0)). This relies
    // on container tools SWAPPING their child slot rather than appending a
    // new one beside the old.
    const claimedByOtherContainer =
      currentNestedContainer !== null &&
      (currentNestedContainer.isConnected || newParent.holder.contains(currentNestedContainer)) &&
      currentNestedContainer !== newContainer &&
      !(isColumnContainer(currentNestedContainer) && isColumnContainer(newContainer)) &&
      !isColumnsRow(newContainer) &&
      !strandedInAncestorContainer &&
      !strandedInDescendantContainer &&
      // The slot the block is leaving is not a claim on it.
      currentNestedContainer !== oldHomeSlot;

    return !claimedByOtherContainer;
  }

  /**
   * Whether moving `block` under `parentId` may mount its holder, by the
   * rules {@link setBlockParent} uses; when not, place it with `dom: false`.
   * @param block - the block being moved
   * @param parentId - its new parent (null = root)
   */
  public mayMountHolder(block: Block, parentId: string | null): boolean {
    const oldParent = block.parentId !== null ? this.repository.getBlockById(block.parentId) : undefined;
    const oldHomeSlot = oldParent !== undefined && parentId !== block.parentId
      ? this.ownSelfPlacingSlot(block) ?? this.findHomeSlot(block.parentId)
      : null;
    const newParent = parentId !== null ? this.repository.getBlockById(parentId) : undefined;

    return this.blocksStore !== undefined
      && (newParent === undefined || this.mayMountUnder(block, newParent, oldHomeSlot));
  }

  /**
   * Sets the parent of a block, updating both the block's parentId and the parent's contentIds.
   * @param block - the block to reparent
   * @param newParentId - the new parent block id, or null for root level
   */
  public setBlockParent(block: Block, newParentId: string | null): void {
    /**
     * Layer 19: stale-block guard (regression: wrong-block-dropped family).
     *
     * If `block` has been destroyed and is no longer in the repository,
     * `repository.blocks.indexOf(block)` below returns -1. The toggle-DOM
     * anchor logic then runs `allBlocks.slice(0, -1)` — the whole array
     * minus its last element — and silently anchors the stale block's
     * holder at a completely unrelated DOM position. The new-parent
     * branch repeats the same failure with `slice(0)` returning every
     * block. That's the DOM-manipulation analogue of the `splice(-1, …)`
     * root cause behind the original "wrong block dropped" bug.
     *
     * Additionally, without this guard `block.parentId` would be mutated
     * on a destroyed reference and `onParentChanged` would fire with a
     * ghost id, polluting Yjs with writes against a dead block.
     *
     * Bail out cleanly at entry so callers — DragController.handleDrop in
     * particular — get a no-op instead of silent DOM/data corruption.
     */
    if (this.repository.getBlockIndex(block) === -1) {
      return;
    }

    /**
     * Fix 4: cycle guard.
     *
     * Reject reparents that would form a cycle (e.g. make A a descendant of
     * one of its own descendants). Without this guard, a corrupted remote
     * update can land the editor in a state where getBlockDepth recurses
     * forever, plus any hierarchical save would produce a tree that can
     * never round-trip.
     */
    if (newParentId !== null && this.wouldFormCycle(block.id, newParentId)) {
      throw new Error(
        `BlockHierarchy.setBlockParent: refusing to form cycle — assigning ${block.id} to parent ${newParentId} would create a parent/child cycle.`
      );
    }

    /**
     * Layer 7: universal chokepoint guard against dangling parentId.
     *
     * Every reparent in the editor — paste, drag, split, duplicate, slash
     * menu, Cmd+D, markdown shortcut, public api — flows through this
     * method. Previously, if the caller passed a parent id that was no
     * longer in the repository, the write silently mutated block.parentId
     * to garbage: getBlockById returned undefined, the new-parent DOM and
     * contentIds branches no-opped, but `block.parentId = newParentId`
     * still ran. The ghost id then survived until Saver's dangling-parent
     * repair (layer 5), by which point the block has already been
     * ejected from any container it was supposed to belong to.
     *
     * Guarding at this chokepoint catches the regression at the point of
     * introduction instead of one save cycle later:
     *   - test/dev: throw loudly so the offending caller is fixed before
     *     the build ships.
     *   - prod: coerce to null + log `error`, matching the saver's graceful
     *     repair semantics so end users never see a wedged editor.
     *
     * This is the upstream-most defense in the callout paste ejection
     * bug family (operations.paste title-vs-child, insert transfer, blok
     * data handler contextParent, saver repair, validateHierarchy gate).
     */
    const parentExists =
      newParentId === null || this.repository.getBlockById(newParentId) !== undefined;

    if (!parentExists) {
      // The NODE_ENV test lets a production build fold this to undefined and drop the gate.
      const env = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production' ? process.env?.NODE_ENV : undefined;
      const isSyncingFromYjs = this.getIsSyncingFromYjs?.() === true;
      const message =
        `BlockHierarchy.setBlockParent: dangling parent id "${newParentId}" ` +
        `for block "${block.id}" — parent block is not in the repository.`;

      if (!isSyncingFromYjs && (env === 'test' || env === 'development')) {
        throw new Error(message);
      }

      logLabeled(message, 'error');
    }

    const sanitizedParentId = parentExists ? newParentId : null;

    const oldParentId = block.parentId;
    // The steps below each need the block's subtree, and none changes it: one
    // scan of the document instead of one per step, per new table cell.
    this.subtreeMemo = { block, members: this.subtreeOf(block) };

    try {
      this.placeUnderParent(block, sanitizedParentId);
    } finally {
      this.subtreeMemo = null;
    }

    this.syncVisibilityWithParent(block, oldParentId);

    if (sanitizedParentId !== null && block.holder.parentElement !== null) {
      this.lastPlaces.set(block, { parentId: sanitizedParentId, slot: block.holder.parentElement });
    }
    this.announceChildPlaced(sanitizedParentId);
  }

  /**
   * Whether {@link setBlockParent} already gave a childless block this parent
   * and its holder is still alone in the same slot, so a second call could
   * change only the order in the parent's list and in the flat array.
   * @param block - the block
   * @param parentId - the parent it should have
   */
  public isAlreadyPlaced(block: Block, parentId: string): boolean {
    const place = this.lastPlaces.get(block);

    return place !== undefined
      && place.parentId === parentId
      && block.parentId === parentId
      && block.contentIds.length === 0
      && place.slot === block.holder.parentElement
      && place.slot.childElementCount === 1;
  }

  /**
   * {@link setBlockParent} for many siblings at once, when they and their
   * subtrees keep their places in the flat array: the blocks below a heading
   * that becomes their parent, or the last children leaving theirs. One by
   * one, each of them reads the list and the slot the others already joined.
   * @param run - siblings next to each other, in flat order
   * @param newParentId - the parent they get, or null for the root
   * @returns false, with nothing changed, when the run must go one by one
   */
  public setParentOfRun(run: readonly Block[], newParentId: string | null): boolean {
    const plan = this.planRun(run, newParentId);

    if (plan === null) {
      return false;
    }

    const { mounts, placement, slot } = plan;
    const oldParentId = run[0].parentId;
    const newParent = newParentId === null ? undefined : this.repository.getBlockById(newParentId);
    const ids = new Set(run.map(block => block.id));
    const listed = this.listWithAnchor(newParent, placement.afterId).filter(id => !ids.has(id));
    const at = placement.afterId === null ? 0 : listed.lastIndexOf(placement.afterId) + 1;
    const oldParent = oldParentId === null || oldParentId === newParentId ? undefined : this.repository.getBlockById(oldParentId);

    if (oldParent !== undefined) {
      oldParent.contentIds = oldParent.contentIds.filter(id => !ids.has(id));
    }
    if (newParent !== undefined) {
      newParent.contentIds = [...listed.slice(0, at), ...ids, ...listed.slice(at)];
    }
    if (oldParentId !== newParentId) {
      run.forEach(block => {
        // eslint-disable-next-line no-param-reassign
        block.parentId = newParentId;
      });
      noteParentWrite();
    }

    this.mountInOrder(mounts, slot);
    run.forEach(block => this.reindentSubtree(block));
    // Asked once: takesRun left only the parent's own marker to decide, and each check reads all its children.
    if (newParent === undefined) {
      run.forEach(block => this.syncVisibilityWithParent(block, oldParentId));
    } else if (isCollapsedContainer(newParent)) {
      run.forEach(block => block.holder.classList.add('hidden'));
    } else if (oldParentId !== newParentId && run[0].holder.classList.contains('hidden')) {
      run.flatMap(block => slotlessRun(block, id => this.repository.getBlockById(id)))
        .forEach(shown => shown.holder.classList.remove('hidden'));
    }
    this.announceChildPlaced(newParentId);

    return true;
  }

  /**
   * {@link setBlockParent} for siblings: together when they can go together
   * ({@link setParentOfRun}), else one by one. Memory and page only.
   * @param run - the siblings, in flat order
   * @param newParentId - the parent they get, or null for the root
   */
  public reparentSiblings(run: readonly Block[], newParentId: string | null): void {
    if (!this.setParentOfRun(run, newParentId)) {
      this.inLeavingOrder(run, newParentId).forEach(block => this.setBlockParent(block, newParentId));
    }
  }

  /**
   * The order for siblings that go one by one. One that leaves lands right
   * after the parent it leaves, so then the last goes first.
   * @param run - the siblings, in flat order
   * @param newParentId - the parent they get, or null for the root
   */
  public inLeavingOrder(run: readonly Block[], newParentId: string | null): readonly Block[] {
    const oldParentId = run[0]?.parentId ?? null;
    const leaves = oldParentId !== null && newParentId === (this.repository.getBlockById(oldParentId)?.parentId ?? null);

    return leaves ? [...run].reverse() : run;
  }

  /**
   * The parent's contentIds. A stale list that misses `afterId` is first
   * completed in tree order (see {@link placeBlock}).
   * @param parent - the parent, if any
   * @param afterId - the sibling the list must name (null = none)
   */
  private listWithAnchor(parent: Block | undefined, afterId: string | null): string[] {
    if (parent === undefined || afterId === null || parent.contentIds.includes(afterId)) {
      return parent?.contentIds ?? [];
    }

    const tree = { blocks: this.repository.blocks, getById: (id: string) => this.repository.getBlockById(id) };

    return childrenInTreeOrder(tree, parent).map(child => child.id);
  }

  /**
   * What {@link setParentOfRun} needs, or null when one of the rules of
   * {@link setBlockParent} could treat a block of the run on its own.
   * @param run - the siblings
   * @param parentId - the parent they get
   */
  private planRun(run: readonly Block[], parentId: string | null): {
    mounts: Block[];
    placement: TreePlacement;
    slot: Element | null;
  } | null {
    const blocks = this.repository.blocks;
    const getById = (id: string): Block | undefined => this.repository.getBlockById(id);
    const tree = { blocks, getById };
    const first = run.length > 1 && this.blocksStore !== undefined ? indexIn(blocks, run[0]) : -1;
    const parent = parentId === null ? undefined : getById(parentId);
    const oldParent = run[0]?.parentId === null || first === -1 ? undefined : getById(run[0].parentId);

    if (first === -1 || (parentId !== null && !this.takesRun(parent, run)) || (oldParent !== undefined && isSelfPlacedParent(oldParent, getById))) {
      return null;
    }

    const end = this.endOfRun(run, first);
    const mounts = end === -1 ? null : this.mountsOfRun(run, blocks.slice(first, end));
    const home = resolveHomeSlot(parentId, getById);

    if (mounts === null || (home.kind !== 'slot' && home.kind !== 'root') || run.some(block => this.wouldLoop(block, parentId))) {
      return null;
    }

    const placement = this.placementForParent(run[0], parentId);
    const slot = home.kind === 'slot' ? home.slot : null;
    const next = blocks[end] as Block | undefined;
    const left = parentId === run[0].parentId ? undefined : this.ancestorWithParent(run[0], parentId);
    const staysPut = isRunInPlace(tree, first, end - first, placement)
      && (left === undefined || next === undefined || !this.isUnder(next, left.id));

    return staysPut && run.every(block => this.mayMountHolder(block, parentId))
      ? { mounts, placement, slot }
      : null;
  }

  /**
   * Whether a run may join `parent`, which is not a table or database, nor in
   * one, with only the parent's own closed marker to hide it: its hidden
   * children come back to it, or none of its children is hidden and the run is
   * all hidden or all in view.
   * @param parent - the parent
   * @param run - the siblings
   */
  private takesRun(parent: Block | undefined, run: readonly Block[]): boolean {
    const getById = (id: string): Block | undefined => this.repository.getBlockById(id);

    if (parent === undefined || isSelfPlacedParent(parent, getById)) {
      return false;
    }

    const isHidden = (block: Block | undefined): boolean => block?.holder.classList.contains('hidden') === true;

    const isAllHidden = run.every(isHidden);

    return (isAllHidden && run[0].parentId === parent.id)
      || ((isAllHidden ? !isHidden(parent) : !run.some(isHidden)) && !parent.contentIds.some(id => isHidden(getById(id))));
  }

  private wouldLoop(block: Block, parentId: string | null): boolean {
    return parentId !== null && this.wouldFormCycle(block.id, parentId);
  }

  /**
   * The index after the run's last subtree, or -1 when the run is not a row
   * of siblings that hold all their descendants.
   * @param run - the siblings, in flat order
   * @param first - the index of the first one
   */
  private endOfRun(run: readonly Block[], first: number): number {
    const blocks = this.repository.blocks;
    const tree = { blocks, getById: (id: string) => this.repository.getBlockById(id) };
    const cursor = { index: first };
    const isRow = run.every(block => {
      if (blocks[cursor.index] !== block || block.parentId !== run[0].parentId) {
        return false;
      }
      cursor.index = subtreeEnd(tree, cursor.index);

      return true;
    });
    // A descendant out of place would stay behind.
    const holdsAll = (block: Block): boolean => {
      const children = knownChildren(blocks, block.id);

      return children !== null && [...children].every(child => {
        const at = indexIn(blocks, child);

        return at > first && at < cursor.index;
      });
    };

    return isRow && blocks.slice(first, cursor.index).every(holdsAll) ? cursor.index : -1;
  }

  /**
   * The blocks of the run whose holders must move themselves: a holder inside
   * another one of them rides along. Null when a holder is missing from the
   * slot its own parent has.
   * @param run - the siblings
   * @param members - the siblings and all their descendants, in flat order
   */
  private mountsOfRun(run: readonly Block[], members: readonly Block[]): Block[] | null {
    const moving = new Set(members);
    const holders = new Set<Element>(members.map(member => member.holder));
    const mounts = members.filter(member => !isInsideAny(member.holder, holders));
    const siblings = new Set(run);
    // A block with no slot has its children beside it, in the slot it is in.
    const isBesideParent = (block: Block): boolean => {
      const parent = block.parentId === null ? undefined : this.repository.getBlockById(block.parentId);

      return parent !== undefined && moving.has(parent)
        && !parent.holder.contains(homeSlotElement(parent.id, id => this.repository.getBlockById(id)));
    };

    return mounts.every(block => siblings.has(block) || isBesideParent(block)) ? mounts : null;
  }

  /**
   * Moves holders into one slot, in order. Only the last one looks for its place.
   * @param mounts - the blocks, in flat order
   * @param slot - the slot, or null for the working area
   */
  private mountInOrder(mounts: readonly Block[], slot: Element | null): void {
    const last = mounts.at(-1);

    if (last === undefined) {
      return;
    }

    this.blocksStore?.mount(last, this.repository.getBlockIndex(last), slot);
    mounts.slice(0, -1).reduceRight((after, block) => {
      // Moving a holder to where it is still makes the browser style all of it again.
      if (block.holder.nextSibling !== after.holder) {
        moveElementBefore(block.holder, after.holder);
      }

      return block;
    }, last);
  }

  /**
   * The placement half of setBlockParent: model, flat array and DOM.
   * @param block - the block to place
   * @param sanitizedParentId - its new parent, already checked to exist
   */
  private placeUnderParent(block: Block, sanitizedParentId: string | null): void {
    const placement = this.placementForParent(block, sanitizedParentId);

    const withDom = this.mayMountHolder(block, sanitizedParentId);

    // Tables and databases too: they order children by their own model, but
    // the flat array must still list those children inside their run.
    // placeBlock leaves their holders where they are.
    this.placeBlock(block, placement, { dom: withDom });

    if (!withDom) {
      this.reindentSubtree(block);
    }

    if (withDom) {
      this.mountOutsidersInFirstSlot(block);
    }
  }

  /**
   * Public API contract: a block given a table or database from outside its
   * cells goes into the first cell, where the tool adopts it into its grid.
   * Left at root, save() rejects it as a child no cell references.
   * @param block - a block just placed under its parent
   */
  public mountOutsidersInFirstSlot(block: Block): void {
    const parent = block.parentId === null ? undefined : this.repository.getBlockById(block.parentId);
    const firstSlot = parent !== undefined && SELF_PLACING_PARENTS.has(parent.name) && !parent.holder.contains(block.holder)
      ? this.findHomeSlot(parent.id)
      : null;

    if (firstSlot === null || this.blocksStore === undefined) {
      return;
    }

    const store = this.blocksStore;
    // A slotless block's children sit flat after it, so they come along.
    const subtree = this.subtreeOf(block);
    const carried = subtree.filter(member =>
      !subtree.some(other => other !== member && other.holder.contains(member.holder)));

    // A peer's child: the cell it belongs to comes with the table's own
    // data write, and the table mounts it then. Shown in the first cell
    // meanwhile, it would take typing that no cell reference keeps.
    if (this.isApplyingRemoteChange?.() === true) {
      carried.forEach(member => member.holder.remove());

      return;
    }

    // Last first: each mount anchors on the holders after it.
    [...carried].reverse().forEach(member => {
      store.mount(member, this.repository.getBlockIndex(member), firstSlot);
    });
    carried.forEach(member => this.updateBlockIndentation(member));
  }

  /**
   * Puts a run of new childless blocks under a table or database in one
   * write, when the flat array already holds them where `placement` puts
   * them: right after `placement.afterId`'s subtree, each after the one
   * before. Otherwise changes nothing and returns false.
   * @param run - the blocks, in flat order
   * @param placement - the parent and the sibling the first block follows
   * @returns whether the run was placed
   */
  public placeRunInPlace(run: Block[], placement: TreePlacement): boolean {
    const { parentId, afterId } = placement;
    const parent = parentId === null ? undefined : this.repository.getBlockById(parentId);
    const blocks = this.repository.blocks;
    const start = run.length > 0 ? indexIn(blocks, run[0]) : -1;

    if (parent === undefined || !SELF_PLACING_PARENTS.has(parent.name) || start === -1) {
      return false;
    }

    const contiguousLeaves = run.every((block, i) =>
      blocks[start + i] === block && block.contentIds.length === 0 && block.parentId === parentId);
    const runIds = new Set(run.map(block => block.id));
    const getById = (id: string): Block | undefined => runIds.has(id) ? undefined : this.repository.getBlockById(id);
    const tree = { blocks, getById };

    if (!contiguousLeaves || (afterId !== null && runIds.has(afterId)) || flatIndexForPlacement(tree, placement, new Set(run)) !== start) {
      return false;
    }

    // A stale list that misses afterId is first completed in tree order (see placeBlock).
    const listed = afterId === null || parent.contentIds.includes(afterId)
      ? parent.contentIds
      : childrenInTreeOrder(tree, parent).map(child => child.id);
    // Adding a column places one block per row, and new blocks are not listed yet.
    const siblings = run.some(block => listed.includes(block.id)) ? listed.filter(id => !runIds.has(id)) : listed;
    const slot = afterId === null ? 0 : siblings.indexOf(afterId) + 1;

    parent.contentIds = [...siblings.slice(0, slot), ...run.map(block => block.id), ...siblings.slice(slot)];
    this.mountRunInFirstSlot(parent, run);

    return true;
  }

  /**
   * {@link mountOutsidersInFirstSlot} for a run of childless blocks that sit
   * next to each other in the flat array: one anchor lookup for the run.
   * @param parent - the table or database
   * @param run - its new children, in flat order
   */
  private mountRunInFirstSlot(parent: Block, run: Block[]): void {
    const outside = run.filter(block => !parent.holder.contains(block.holder));

    if (outside.length !== run.length) {
      outside.forEach(block => this.mountOutsidersInFirstSlot(block));

      return;
    }

    const slot = this.findHomeSlot(parent.id);
    const last = run.at(-1);

    if (slot === null || last === undefined || this.blocksStore === undefined) {
      return;
    }

    // See mountOutsidersInFirstSlot.
    if (this.isApplyingRemoteChange?.() === true) {
      run.forEach(block => block.holder.remove());

      return;
    }

    const before = document.createDocumentFragment();

    this.blocksStore.mount(last, this.repository.getBlockIndex(last), slot);
    run.slice(0, -1).forEach(block => before.appendChild(block.holder));
    last.holder.before(before);
    run.forEach(block => this.updateBlockIndentation(block));
  }

  /**
   * Hides a block that joined a collapsed parent, and shows one that left a
   * collapsed parent for a parent that does not hide it. Call after the block
   * has its new parent.
   * @param block - the block, already placed
   * @param oldParentId - its parent before the move
   * @param visibility - what the new parent shows, when the caller has read it
   */
  public syncVisibilityWithParent(block: Block, oldParentId: string | null, visibility?: ParentVisibility): void {
    const newParentId = block.parentId;
    const newParent = newParentId !== null ? this.repository.getBlockById(newParentId) : undefined;

    const getBlock = (id: string): Block | undefined => this.repository.getBlockById(id);

    hideUnderCollapsedParent(block, getBlock, visibility);

    // Only a block with the flag has anything to drop, so only it pays for
    // the sibling walk: a table row adds a visible child per cell.
    if (oldParentId === newParentId || !block.holder.classList.contains('hidden')) {
      return;
    }

    // A block leaving a collapsed toggle keeps its `hidden` flag only if the
    // new parent hides it too. A hidden parent whose holder holds the block
    // (an inactive tab) already conceals it; a flag of its own would outlive
    // the parent being shown. A slotless child sits outside its parent's
    // holder, so it still needs the flag.
    const hiddenByNewParent = newParent !== undefined && (
      (newParent.holder.classList.contains('hidden') && !newParent.holder.contains(block.holder))
      || findOwn(newParent.holder, '[data-blok-toggle-open="false"]') !== null
      || (visibility ?? visibilityBeside(block, newParent, getBlock)).hidOne()
    );

    if (!hiddenByNewParent) {
      slotlessRun(block, getBlock).forEach(shown => shown.holder.classList.remove('hidden'));
    }
  }

  /**
   * {@link syncVisibilityWithParent} for blocks that joined one parent, called
   * for each in order. Reads the parent once, not once per block.
   * @param run - the blocks that join
   * @param parentId - their new parent, or null for the root
   */
  public visibilitySyncFor(run: readonly Block[], parentId: string | null): (block: Block, oldParentId: string | null) => void {
    const read: { visibility: ReturnType<typeof visibilityForRun> | null } = { visibility: null };

    return (block, oldParentId) => {
      const parent = parentId === null ? undefined : this.repository.getBlockById(parentId);

      if (run.length > 1 && parent !== undefined) {
        read.visibility ??= visibilityForRun(run, parent, id => this.repository.getBlockById(id));
      }
      this.syncVisibilityWithParent(block, oldParentId, read.visibility ?? undefined);
      read.visibility?.joined(block);
    };
  }

  /**
   * Runs the parent-change callback (the doc sync of the parent's data) for a
   * parent that {@link placeBlock} gave a child.
   * @param parentId - the parent, or null for the root (nothing to do)
   */
  public announceChildPlaced(parentId: string | null): void {
    if (parentId !== null && this.onParentChanged !== undefined) {
      this.onParentChanged(parentId);
    }
  }

  /**
   * Moves `block` and its whole subtree to `placement`: under `parentId`,
   * right after sibling `afterId` (null = first child). Updates both parents'
   * contentIds, the block's parentId, the flat array and the holders.
   *
   * Throws, changing nothing, on a cycle, an unknown parent or sibling, a
   * sibling of another parent, a block the store does not hold, or a home slot
   * inside the moved subtree's own holders.
   *
   * Left to the caller:
   * - childTools / ownsChildren: not checked here.
   * - Under a table/database a holder already in one of its cells is only
   *   reordered inside that cell, and a holder in a container inside a cell
   *   moves into that cell; any other holder stays where it is, and the
   *   tool picks the cell or view (setBlockParent mounts a holder from outside
   *   the table into its first cell, except a peer's, which waits unmounted
   *   for the table).
   * - Hiding a block that joins a collapsed toggle.
   * - Yjs writes and the parent-change callback.
   *
   * A holder inside another moved holder rides along and is not mounted: a
   * parent with several slots (a table, an adapter block) keeps each child in
   * its own slot.
   *
   * `dom: false` writes the model only: no mount, no re-indent, no store
   * needed. setBlockParent uses it when another container claims the holder
   * or it has no store. `reindent: false` mounts without re-indenting, for a
   * caller that keeps the parent and runs {@link reindentSubtree} itself.
   * @param block - the block to move
   * @param placement - where it goes
   * @param options - what to write besides the model
   * @param options.dom - whether to mount holders and re-indent (default true)
   * @param options.reindent - whether to re-indent after mounting (default true)
   */
  public placeBlock(block: Block, placement: TreePlacement, options: { dom?: boolean; reindent?: boolean } = {}): void {
    this.placeBlocks([ block ], placement, options);
  }

  /**
   * {@link placeBlock} for blocks that go one after another: the first after
   * `placement.afterId`, each next one after the one before it. One write per
   * child list, one to the flat array, and each holder moves once.
   * @param run - the blocks in their new order, none inside another
   * @param placement - where the first one goes
   * @param options - see {@link placeBlock}
   */
  public placeBlocks(run: readonly Block[], placement: TreePlacement, options: { dom?: boolean; reindent?: boolean } = {}): void {
    const withDom = options.dom !== false;
    const store = this.blocksStore;

    if (withDom && store === undefined) {
      throw new Error('BlockHierarchy.placeBlock: no blocks store to mount holders into');
    }

    const blocks = this.repository.blocks;
    const { parentId, afterId } = placement;
    const ids = new Set(run.map(block => block.id));

    run.forEach(block => {
      if (indexIn(blocks, block) === -1) {
        throw new Error(`BlockHierarchy.placeBlock: block "${block.id}" is not in the store`);
      }
      if (parentId !== null && this.wouldFormCycle(block.id, parentId)) {
        throw new Error(`BlockHierarchy.placeBlock: placing ${block.id} under ${parentId} would form a cycle`);
      }
    });

    if (afterId !== null && ids.has(afterId)) {
      throw new Error(`BlockHierarchy.placeBlock: block "${afterId}" cannot follow itself`);
    }

    const getBlock = (id: string): Block | undefined => this.repository.getBlockById(id);
    // Tree order, not flat order: a caller may have moved the block alone past
    // its own children (a drag of a selected list item), and splicing the run
    // in flat order would put a child before its parent.
    const moving = run.flatMap(block => dfsOrder({ blocks: this.subtreeOf(block), getById: getBlock }));
    const index = run.length === 0 ? -1 : indexIn(blocks, run[0]);

    if (index === -1) {
      return;
    }

    const isRun = moving.every((member, at) => blocks[index + at] === member);
    const tree = { blocks, getById: getBlock };
    // Tab, a new table cell, a copied child: the array already has it there.
    const inPlace = isRun && isRunInPlace(tree, index, moving.length, placement);
    const target = inPlace ? index : flatIndexForPlacement(tree, placement, new Set(moving));
    const newHome = resolveHomeSlot(parentId, getBlock);

    // Corrupted DOM: mounting would throw mid-move, after the model writes.
    if (withDom && newHome.kind === 'slot' && moving.some(member => member.holder.contains(newHome.slot))) {
      throw new Error(`BlockHierarchy.placeBlock: placing ${run[0].id} under ${String(parentId)} would mount it inside its own holder`);
    }

    this.listRun(run, ids, placement);

    if (run.some(block => block.parentId !== parentId)) {
      run.forEach(block => {
        // eslint-disable-next-line no-param-reassign
        block.parentId = parentId;
      });
      noteParentWrite();
    }

    if (!inPlace) {
      this.repository.relocateBlocks(moving, target);
    }

    if (!withDom || store === undefined) {
      return;
    }

    this.mountMoved(moving);

    if (options.reindent !== false) {
      run.forEach(block => this.reindentSubtree(block));
    }
  }

  /**
   * The child lists of {@link placeBlocks}: takes the run out of the lists it
   * leaves and puts it in the new parent's.
   * @param run - the blocks, their parentId not yet changed
   * @param ids - their ids
   * @param placement - where the first one goes
   */
  private listRun(run: readonly Block[], ids: ReadonlySet<string>, placement: TreePlacement): void {
    const { parentId, afterId } = placement;
    const parentOf = (id: string | null): Block | undefined => id === null ? undefined : this.repository.getBlockById(id);
    const newParent = parentOf(parentId);
    const oldParents = new Set([...new Set(run.map(block => block.parentId))].map(parentOf));

    const staysInParent = newParent !== undefined && oldParents.size === 1 && oldParents.has(newParent);
    const joined = staysInParent && run.length === 1 ? joinAfter(newParent.contentIds, run[0].id, afterId) : null;

    if (joined !== null && newParent !== undefined) {
      newParent.contentIds = joined;

      return;
    }

    if (staysInParent && isListedAfter(newParent.contentIds, [...ids], afterId, structureStamp(this.repository.blocks))) {
      return;
    }

    const leave = (list: readonly string[]): string[] => run.length === 1 ? listWithout(list, run[0].id) : list.filter(id => !ids.has(id));

    oldParents.forEach(oldParent => {
      if (oldParent !== undefined) {
        // eslint-disable-next-line no-param-reassign
        oldParent.contentIds = leave(oldParent.contentIds);
      }
    });

    if (newParent === undefined) {
      return;
    }

    // A stale list may still hold the run.
    const siblings = leave(this.listWithAnchor(newParent, afterId));
    const slot = afterId === null ? 0 : siblings.lastIndexOf(afterId) + 1;

    newParent.contentIds = [...siblings.slice(0, slot), ...ids, ...siblings.slice(slot)];
    expectJoins(newParent.contentIds, slot + ids.size - 1);
  }

  /**
   * Puts the holders of moved blocks in their homes. A holder inside another
   * moved one rides along.
   * @param moving - the blocks, next to each other in the flat array
   */
  private mountMoved(moving: readonly Block[]): void {
    const getBlock = (id: string): Block | undefined => this.repository.getBlockById(id);
    const holders = new Set<Element>(moving.map(member => member.holder));
    const homes = new Map<string | null, ReturnType<typeof resolveHomeSlot>>();
    const bySlot = new Map<Element | null, Block[]>();
    const join = (member: Block, slot: Element | null): void => {
      const together = bySlot.get(slot);

      if (together === undefined) {
        bySlot.set(slot, [ member ]);
      } else {
        together.push(member);
      }
    };

    moving.filter(member => !isInsideAny(member.holder, holders)).forEach(member => {
      const home = homes.get(member.parentId) ?? resolveHomeSlot(member.parentId, getBlock);

      homes.set(member.parentId, home);

      if (home.kind === 'slot' || home.kind === 'root') {
        join(member, home.kind === 'slot' ? home.slot : null);

        return;
      }

      const cell = home.kind === 'self-placing'
        ? this.cellOfSlotlessAncestor(member) ?? this.ownSelfPlacingSlot(member)
          ?? this.enclosingSelfPlacingSlot(member) ?? this.cellOfLeftContainer(member)
        : undefined;

      if (cell !== undefined) {
        join(member, cell);
      }
    });

    // The last slot first: a mount looks for its place next to holders after it.
    [...bySlot].reverse().forEach(([slot, together]) => this.mountInOrder(together, slot));
  }

  /**
   * Re-applies visual indentation to a block and every descendant (via the
   * contentIds tree). Needed after a reparent, since structural depth — and thus
   * the depth-based margin — changes for the entire subtree, not just the block
   * that moved. Cycle-safe via a visited set.
   * @param block - the subtree root to re-indent
   */
  public reindentSubtree(block: Block, visited: Set<string> = new Set<string>(), isRoot = true): void {
    if (visited.has(block.id)) {
      return;
    }
    visited.add(block.id);

    this.updateBlockIndentation(block);

    // A list item renders its nesting indent + bullet/number glyph from its
    // STRUCTURAL depth, on its inner [role="listitem"] element — not via the
    // generic holder margin that updateBlockIndentation applies. Reparenting the
    // subtree root shifts every DESCENDANT's structural depth too, but only the
    // root's tool MOVED hook fires (blockManager fires it for keyboard nesting,
    // the drag pipeline for drag). Without re-running each descendant list tool's
    // MOVED hook here, nested items keep a stale visual indent + glyph. Fire it
    // for descendant list blocks so they recompute their depth-derived UI. The
    // root is skipped to avoid double-firing with the caller that owns it.
    if (!isRoot && block.name === 'list') {
      block.call('moved', {
        fromIndex: this.repository.getBlockIndex(block),
        toIndex: this.repository.getBlockIndex(block),
        [REPARENT_IN_PLACE]: true,
      });
    }

    for (const childId of block.contentIds) {
      const child = this.repository.getBlockById(childId);

      if (child !== undefined) {
        this.reindentSubtree(child, visited, false);
      }
    }
  }

  /**
   * Walks the block's parentId chain and returns true if any ancestor's Tool
   * declares `isLayout` (column, column_list, tab) — read from the block tree,
   * so it holds before the holder is mounted into the layout DOM. Cycle-safe.
   * @param block - the block to test
   * @returns true if a layout ancestor exists
   */
  private hasLayoutAncestor(block: Block): boolean {
    const walk = (parentId: string | null, visited: Set<string>): boolean => {
      if (parentId === null || visited.has(parentId)) {
        return false;
      }
      visited.add(parentId);

      const parent = this.repository.getBlockById(parentId);

      if (parent === undefined) {
        return false;
      }

      if (parent.tool.isLayout) {
        return true;
      }

      return walk(parent.parentId, visited);
    };

    return walk(block.parentId, new Set<string>());
  }

  /**
   * Model ancestors between `block` and the nearest ancestor whose holder
   * encloses it — 0 for a slot's direct child, and 0 when no ancestor encloses
   * it (root-level nesting uses the depth multiplier instead).
   * @param block - the block to measure
   */
  private getSlotDepth(block: Block): number {
    const visited = new Set<string>([block.id]);

    const walk = (parentId: string | null, between: number): number => {
      if (parentId === null || visited.has(parentId)) {
        return 0;
      }
      visited.add(parentId);

      const ancestor = this.repository.getBlockById(parentId);

      if (ancestor === undefined) {
        return 0;
      }

      // A table or database pools its children in its own holder, but may do it
      // after this runs (a moved row is adopted in a microtask).
      const encloses = ancestor.holder.contains(block.holder) || SELF_PLACING_PARENTS.has(ancestor.name);

      return encloses ? between : walk(ancestor.parentId, between + 1);
    };

    return walk(block.parentId, 0);
  }

  /**
   * Updates the visual indentation of a block based on its depth in the hierarchy.
   *
   * Only the multiplier is written ({@link DEPTH_MULTIPLIER_PROPERTY}); main.css
   * turns it into the actual margin. The exemptions below stay because they are
   * NOT container cases the stylesheet can spot on its own — a list holder is
   * flush while its inner [role="listitem"] carries the indent, and a
   * column-tree block must be flush from the first frame, before its holder is
   * mounted into the columns DOM at all.
   * @param block - the block to update indentation for
   */
  public updateBlockIndentation(block: Block): void {
    const { holder } = block;

    // Table cells, lists and column trees never take the slot indent.
    setStyleIfChanged(holder, SLOT_DEPTH_PROPERTY, '0');

    // Blocks inside table cells should not receive visual indentation.
    // The parent-child relationship is semantic (data tracking), not visual.
    if (holder.closest('[data-blok-table-cell-blocks]')) {
      setStyleIfChanged(holder, DEPTH_MULTIPLIER_PROPERTY, '0');
      setAttributeIfChanged(holder, 'data-blok-depth', '0');

      return;
    }

    // List items render their own nesting indentation on their inner
    // [role="listitem"] element (so the marker glyph aligns with the indent),
    // derived from their STRUCTURAL depth. Applying the generic parentId-depth
    // margin to the holder too would double the indent. Keep the holder flush
    // and still expose the structural depth via data-blok-depth.
    if (block.name === 'list') {
      setStyleIfChanged(holder, DEPTH_MULTIPLIER_PROPERTY, '0');
      setAttributeIfChanged(holder, 'data-blok-depth', String(this.getBlockDepth(block)));

      return;
    }

    // Blocks inside toggle child containers should not receive parentId-depth
    // margin (the container indents them).
    if (holder.closest('[data-blok-toggle-children]')) {
      setStyleIfChanged(holder, DEPTH_MULTIPLIER_PROPERTY, '0');
      setStyleIfChanged(holder, SLOT_DEPTH_PROPERTY, String(this.getSlotDepth(block)));
      setAttributeIfChanged(holder, 'data-blok-depth', String(this.getBlockDepth(block)));

      return;
    }

    // Layout pieces (columns, tabs) position their content themselves: the
    // layout block and every block below it are flush, not depth-indented.
    // Depth-based margin would push the column holders off their even split and
    // indent the column content. Keep them flush.
    // A column list itself is a flow block: under a paragraph it nests like any
    // other child. Tabs and database rows sit in their parent's slot, so they stay 0.
    //
    // The DOM check (`closest`) misses blocks reparented BEFORE their holder is
    // mounted into the columns container — e.g. a toolbox-seeded paragraph,
    // whose indentation runs during insertInsideParent, before the Column tool
    // appends it. The column ancestry is always in the block tree, so consult
    // that too rather than relying on DOM placement timing.
    if (
      (block.tool.isLayout && block.name !== 'column_list') ||
      holder.closest('[data-blok-columns]') ||
      this.hasLayoutAncestor(block)
    ) {
      setStyleIfChanged(holder, DEPTH_MULTIPLIER_PROPERTY, '0');
      setAttributeIfChanged(holder, 'data-blok-depth', '0');

      return;
    }

    const depth = this.getBlockDepth(block);
    const slotDepth = this.getSlotDepth(block);

    // Inside a plain slot the indent is split between the two terms, so a slot
    // that opts the step back in still gets depth x step, not more.
    setStyleIfChanged(holder, SLOT_DEPTH_PROPERTY, String(slotDepth));
    setStyleIfChanged(holder, DEPTH_MULTIPLIER_PROPERTY, String(depth - slotDepth));
    setAttributeIfChanged(holder, 'data-blok-depth', depth.toString());
  }
}
