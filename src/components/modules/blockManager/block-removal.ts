/**
 * @class BlockRemoval
 * @classdesc Block removal: deleting blocks and tearing down / promoting their
 * descendants depending on the container kind.
 * @module BlockRemoval
 */
import { BlockRemovedMutationType } from '../../../../types/events/block/BlockRemoved';
import { BlockToolAPI, type Block } from '../../block';
import { moveElementBefore } from '../../utils/html';
import { SELF_PLACING_PARENTS, withSlotlessDescendants } from '../../../tools/nested-blocks';
import { markDeletedLocally } from '../../utils/local-delete';
import { listWithout } from '../../utils/child-list';
import { deletesChildren } from '../../utils/child-tools';
import { subtreeEnd } from '../../utils/tree-order';
import type { BlockRepository } from './repository';
import type { BlockDidMutated, BlockOperationsDependencies, OperationsContext } from './operations-context';
import type { BlocksStore } from './types';
import { appendAll, insertAll } from '../../../shared/large-arrays';

/**
 * Every block beneath `block` (excluded), through the live `contentIds` links.
 * Cycle-safe.
 * @param block - root of the subtree
 * @param repository - where the child ids resolve
 */
export const collectDescendants = (block: Block, repository: Pick<BlockRepository, 'getBlockById'>): Block[] => {
  const result: Block[] = [];
  const visited = new Set<string>([block.id]);
  const stack = [...block.contentIds];

  while (stack.length > 0) {
    const childId = stack.pop();

    if (childId === undefined || visited.has(childId)) {
      continue;
    }

    visited.add(childId);

    const childBlock = repository.getBlockById(childId);

    if (childBlock === undefined) {
      continue;
    }

    result.push(childBlock);
    appendAll(stack, childBlock.contentIds);
  }

  return result;
};

/**
 * Handles block removal, including the columns-subtree teardown and the
 * promote-children-to-root behaviour for non-columns containers. Reads/writes
 * shared state via the OperationsContext.
 */
export class BlockRemoval {
  private readonly ctx: OperationsContext;

  /**
   * @param ctx - Shared operations context (state + cross-cutting helpers)
   */
  constructor(ctx: OperationsContext) {
    this.ctx = ctx;
  }

  private get dependencies(): BlockOperationsDependencies {
    return this.ctx.dependencies;
  }

  private get repository(): BlockRepository {
    return this.ctx.repository;
  }

  private get blockDidMutated(): BlockDidMutated {
    return this.ctx.blockDidMutated;
  }

  /**
   * Remove passed Block
   * @param block - Block to remove
   * @param addLastBlock - If true, inserts a new default block when the last block is removed
   * @param skipYjsSync - If true, skip syncing to Yjs
   * @param blocksStore - The blocks store to modify
   */
  public removeBlock(block: Block, addLastBlock = true, skipYjsSync = false, blocksStore: BlocksStore): Promise<void> {
    return new Promise((resolve) => {
      const index = this.repository.getBlockIndex(block);

      /**
       * If index is not passed and there is no block selected, show a warning
       */
      if (!this.repository.validateIndex(index)) {
        throw new Error('Can\'t find a Block to remove');
      }

      const prevCurrentIndex = this.ctx.rawCurrentBlockIndex;

      // Clean up parent's contentIds before removing the block. Capture the
      // block's slot in the parent FIRST so promoted grandchildren can take its
      // exact place (preserving document order among the parent's children).
      const parentBlock = block.parentId !== null
        ? this.repository.getBlockById(block.parentId)
        : undefined;

      // Only children need the slot, and finding it reads the parent's whole list.
      const indexInParent = parentBlock !== undefined && block.contentIds.length > 0
        ? parentBlock.contentIds.indexOf(block.id)
        : -1;

      if (parentBlock !== undefined) {
        parentBlock.contentIds = listWithout(parentBlock.contentIds, block.id);
      }

      /**
       * A Tool that declares `deletesChildren` (column, column_list, tabs,
       * tab, database, database-row, callout, toggle) or whose
       * `deletesChildrenWhen` matches (a toggle heading) takes its whole
       * subtree with it. The flat array is the Saver's source of truth, so the
       * descendants are spliced out below, not just detached.
       *
       * So does any block in a column (USER 2026-12-14).
       *
       * Other blocks (a plain heading, a Tab-nested parent) promote their
       * children one level. A caller that must keep a container's children
       * moves them out first (the merge in block-mutation.ts does).
       */
      const deletesSubtree = deletesChildren(block, parentBlock);
      const descendants = deletesSubtree ? collectDescendants(block, this.repository) : [];
      const promotedIds: string[] = [];

      if (deletesSubtree) {
        // Detach every block in the subtree first so a nested column /
        // column_list descendant's removed() hook finds no children and its
        // auto-unwrap is a no-op while we tear the subtree down.
        for (const descendant of descendants) {
          descendant.parentId = null;
          descendant.contentIds = [];
          markDeletedLocally(descendant);
        }
      } else {
        // Promote children ONE level — to the removed block's own parent (the
        // grandparent), not unconditionally to root. When the removed block was
        // itself at root (no parent) this falls back to promoting to root.
        appendAll(promotedIds, this.promoteChildrenToParent(block, block.contentIds, parentBlock, indexInParent, blocksStore));
      }

      markDeletedLocally(block);
      blocksStore.remove(index);

      // A promoted child changed parent; a list item re-derives its depth here.
      for (const id of promotedIds) {
        const child = this.repository.getBlockById(id);
        const childIndex = child === undefined ? -1 : this.repository.getBlockIndex(child);

        child?.call(BlockToolAPI.MOVED, { fromIndex: childIndex, toIndex: childIndex, structural: true });
      }

      // Splice the deleted subtree's descendants out of the flat array + Yjs.
      // The wrapper's holder.remove() above already detached their DOM; this
      // removes their model entries so the Saver never re-emits them.
      // `skipYjsSync` covers only the block the caller named: a caller that
      // wrote Yjs itself does not know this cascade. The Yjs remove is a no-op
      // for an id it already dropped.
      for (const descendant of descendants) {
        const descendantIndex = this.repository.getBlockIndex(descendant);

        if (descendantIndex < 0) {
          continue;
        }

        blocksStore.remove(descendantIndex);
        this.dependencies.YjsManager.removeBlock(descendant.id);
      }

      /**
       * Force call of didMutated event on Block removal
       */
      this.blockDidMutated(BlockRemovedMutationType, block, {
        index,
      });

      /**
       * Sync to Yjs data layer (unless caller is handling sync separately)
       */
      if (!skipYjsSync) {
        // One transaction, so undo restores the parent and its children's
        // links together; without the writes the doc keeps naming the removed
        // parent and every later doc-index write lands off.
        this.dependencies.YjsManager.transact(() => {
          // A table's cells die with it (its teardown removes them):
          // re-homing them would pull them out of the dying cells.
          // A database declares deletesChildren, so it promotes nothing.
          const liftedIds = SELF_PLACING_PARENTS.has(block.name) ? [] : promotedIds;

          for (const id of liftedIds) {
            const child = this.repository.getBlockById(id);

            if (child !== undefined) {
              this.ctx.parentWriter(child, child.parentId);
            }
          }
          this.dependencies.YjsManager.removeBlock(block.id);
        });
      }

      const noBlocksLeft = this.repository.length === 0;

      // A removed current block hands over to the block before it.
      if (prevCurrentIndex >= index) {
        if (this.ctx.currentBlock === undefined) {
          this.ctx.setCurrentBlockRaw(index > 0 ? this.repository.getBlockByIndex(index - 1) : undefined);
        }
        this.ctx.endUndoStepIfCurrentIndexChanged(prevCurrentIndex);
      }

      /**
       * If all blocks were removed, insert a new default block
       */
      if (noBlocksLeft && addLastBlock) {
        this.ctx.insert({}, blocksStore);

        resolve();

        return;
      }

      // If all blocks removed and no default block was added, unset current block
      if (noBlocksLeft) {
        this.ctx.currentBlockIndexValue = -1;

        resolve();

        return;
      }

      // First block removed and caret was on it: move to new first block
      if (index === 0 && this.ctx.currentBlockIndexValue < 0) {
        this.ctx.currentBlockIndexValue = 0;
      }

      /**
       * A `column` is pure layout — it exists only to host child blocks. When
       * the block just removed was its LAST child, the now-empty column has
       * nothing to lay out, so remove it too. Deleting the column fires its
       * removed() hook, which unwraps the column_list when this drops the list
       * to a single column (see Column.removed -> unwrapColumnListIfCollapsed).
       *
       * `parentBlock.contentIds` was already pruned of the removed child above,
       * so an empty list means a childless column. Fire-and-forget, mirroring
       * the async unwrap it may trigger; the recursive remove re-resolves the
       * column's index, so a shifted flat array never targets the wrong block.
       */
      if (
        parentBlock !== undefined &&
        parentBlock.name === 'column' &&
        parentBlock.contentIds.length === 0 &&
        this.repository.getBlockIndex(parentBlock) >= 0
      ) {
        // Never inherit skipYjsSync: see the descendant splice above.
        void this.removeBlock(parentBlock, addLastBlock, false, blocksStore);
      }

      this.ctx.assertHierarchyInvariantInDev('removeBlock');

      resolve();
    });
  }

  /**
   * @param id - block id
   * @returns the block's live children, in model order
   */
  private childBlocksOf(id: string): Block[] {
    return (this.repository.getBlockById(id)?.contentIds ?? [])
      .map(childId => this.repository.getBlockById(childId))
      .filter((child): child is Block => child !== undefined);
  }

  /**
   * Promote the given child blocks ONE level — to the removed container's own
   * parent (the grandparent) — and unhide their holders. Used when a block that
   * does not declare `deletesChildren` (a header, a Tab-nested parent) is removed so its body survives, reparented
   * exactly one step up (Notion parity). When the container was at root
   * (`parentBlock` undefined) the children become root blocks (`parentId = null`),
   * which is the correct fallback.
   *
   * Surviving children take the container's former slot in the grandparent's
   * `contentIds` (at `indexInParent`), preserving document order among the
   * grandparent's children. Only DIRECT children move — deeper descendants keep
   * their existing parent/nesting, so a two- or three-generation chain
   * (A > B > C, or A > B > C > D) promotes exactly one level per deletion.
   *
   * Lift each surviving child's holder out of the container's
   * `[data-blok-toggle-children]` container to immediately before the
   * container's own holder, BEFORE the caller's `blocksStore.remove()` runs
   * `container.holder.remove()` — which destroys EVERY descendant holder. Left
   * nested, a promoted child's holder would be wiped, leaving the model saying
   * "promoted" while the live holder no longer exists. Moving the holder to just
   * before the container's holder keeps it a sibling of the container — i.e. at
   * the grandparent's DOM level — which matches the reparent above at every depth.
   *
   * The lift is SCOPED to children whose IMMEDIATE container is a
   * toggle-children container, the slot a toggle-style tool mounts its
   * direct children in.
   * A table keeps its cells in its own containers and tears that subtree down
   * itself, so their holders must stay nested and are deliberately not lifted.
   * (A database declares `deletesChildren`, so it never gets here.) The match must be on the
   * IMMEDIATE container, not any ancestor: a table cell block sitting inside a
   * toggle has an ANCESTOR toggle-children container, but its immediate
   * container is the cell — lifting it would leak the table's cells to root.
   * @param container - the block being removed
   * @param childIds - ids of the removed container's direct children
   * @param parentBlock - the removed container's parent (grandparent of the children), or undefined if it was at root
   * @param indexInParent - the container's former index within the grandparent's contentIds, or -1 if it was at root
   * @param blocksStore - the blocks store, to mount holders that leave a column
   */
  private promoteChildrenToParent(
    container: Block,
    childIds: string[],
    parentBlock: Block | undefined,
    indexInParent: number,
    blocksStore: BlocksStore
  ): string[] {
    const containerInDom = container.holder.parentElement !== null;
    // A pure-layout `column`/`column_list` grandparent is treated like "no
    // parent": promote children to root instead of reparenting them INTO the
    // column. Reparenting would keep the column non-empty, so its
    // collapse-when-childless check never fires and the column_list never
    // unwraps. Real containers (toggle-in-toggle etc.) still promote one level.
    // Name-based on purpose: it pairs with the column-only collapse in
    // removeBlock. `isLayout` / `deletesChildren` would also catch a `tab`,
    // which never collapses and must keep the promoted body.
    const grandIsColumn = parentBlock?.name === 'column' || parentBlock?.name === 'column_list';
    const grandParentId = (parentBlock !== undefined && !grandIsColumn) ? parentBlock.id : null;
    const promotedChildIds: string[] = [];
    const children: Block[] = [];

    for (const childId of childIds) {
      const childBlock = this.repository.getBlockById(childId);

      if (childBlock === undefined) {
        continue;
      }

      childBlock.parentId = grandParentId;
      childBlock.holder.classList.remove('hidden');
      promotedChildIds.push(childId);
      children.push(childBlock);
    }

    // A slotless child's descendants share its slot, so they leave with it.
    const lifted = withSlotlessDescendants(children, id => this.childBlocksOf(id));

    for (const liftedBlock of lifted) {
      if (containerInDom && liftedBlock.holder.parentElement?.matches('[data-blok-toggle-children]') === true) {
        moveElementBefore(liftedBlock.holder, container.holder);
      }
    }

    // A table deletes its cells by reading them from its grid on destroy, so they must stay there.
    if (grandIsColumn && parentBlock !== undefined && children.length > 0 && !SELF_PLACING_PARENTS.has(container.name)) {
      this.moveAfterColumnList(parentBlock, children, containerInDom ? lifted : [], blocksStore);
    }

    // Slot the promoted children into the grandparent's contentIds where the
    // removed container used to sit, keeping sibling document order intact.
    if (parentBlock !== undefined && !grandIsColumn && indexInParent >= 0 && promotedChildIds.length > 0) {
      insertAll(parentBlock.contentIds, indexInParent, promotedChildIds);
    }

    return promotedChildIds;
  }

  /**
   * Children that leave a column become root blocks. The flat array must list
   * them after the column list's whole run, or it stops matching the tree walk
   * and save() fails. Later root-placement steps keep the flat position.
   * @param column - the column (or column list) they leave
   * @param children - the promoted children, already at root
   * @param lifted - holders to mount at root, in flat order
   * @param blocksStore - the blocks store
   */
  private moveAfterColumnList(column: Block, children: Block[], lifted: Block[], blocksStore: BlocksStore): void {
    const getById = (id: string): Block | undefined => this.repository.getBlockById(id);
    const top = rootAncestorOf(column, getById);
    const blocks = this.repository.blocks;
    const moving = new Set(children.flatMap(child => [child, ...collectDescendants(child, this.repository)]));
    const rest = blocks.filter(candidate => !moving.has(candidate));
    const topIndex = rest.indexOf(top);

    if (topIndex === -1) {
      return;
    }

    insertAll(rest, subtreeEnd({ blocks: rest, getById }, topIndex), blocks.filter(candidate => moving.has(candidate)));
    this.repository.reorderBlocks(rest);

    // Last first: each mount anchors on the holders after it.
    [...lifted].reverse().forEach(member => {
      blocksStore.mount(member, this.repository.getBlockIndex(member), null);
    });
  }
}

/**
 * The root block above `block` (itself when it is at the root). Cycle-safe.
 * @param block - the block
 * @param getById - id lookup
 */
const rootAncestorOf = (block: Block, getById: (id: string) => Block | undefined): Block => {
  const seen = new Set<string>([block.id]);
  const climb = (cursor: Block): Block => {
    const parent = cursor.parentId === null ? undefined : getById(cursor.parentId);

    if (parent === undefined || seen.has(parent.id)) {
      return cursor;
    }
    seen.add(parent.id);

    return climb(parent);
  };

  return climb(block);
};
