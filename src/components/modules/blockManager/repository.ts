/**
 * @class BlockRepository
 * @classdesc Query methods for accessing blocks - read-only operations
 * @module BlockRepository
 */
import type { Block } from '../../block';
import { DATA_ATTR, createSelector } from '../../constants';
import { Dom as $ } from '../../dom';

import { blockAtHolder, childrenIn, indexIn } from '../../utils/block-structure';

import type { BlocksStore } from './types';

/**
 * BlockRepository provides read access to blocks.
 * Every method except reorderBlocks and relocateBlocks is a query without side effects.
 */
export class BlockRepository {
  /**
   * The proxied Blocks storage
   */
  private _blocks: BlocksStore | null = null;

  /**
   * Initialize the repository with a blocks store
   * @param blocks - The blocks store to query
   */
  public initialize(blocks: BlocksStore): void {
    this._blocks = blocks;
  }

  /**
   * Returns the proxied Blocks storage ensuring it is initialized.
   * @throws {Error} if the storage is not initialized.
   */
  private get blocksStore(): BlocksStore {
    if (this._blocks === null) {
      throw new Error('BlockRepository: blocks store is not initialized. Call initialize() before accessing blocks.');
    }
    return this._blocks;
  }

  /**
   * Get array of Block instances
   * @returns {Block[]} Array of all blocks
   */
  public get blocks(): Block[] {
    return this.blocksStore.array;
  }

  /**
   * Returns first Block
   * @returns {Block | undefined}
   */
  public get firstBlock(): Block | undefined {
    return this.blocksStore[0];
  }

  /**
   * Blocks that live at the document root (no parent container).
   *
   * The flat store is NOT the document: nested-block tools (table, columns,
   * toggle, callout) keep their children in the same array, right after the
   * parent (depth-first). Anything that means "the document's blocks" must
   * read this, never the raw array.
   * @returns {Block[]} top-level blocks in document order
   */
  public get topLevelBlocks(): Block[] {
    return [...childrenIn(this.blocksStore.array, null)];
  }

  /**
   * Returns the last TOP-LEVEL Block, i.e. the last block of the document.
   *
   * Deliberately NOT the tail of the flat store: a document ending in a table
   * has that table's bottom-right cell paragraph as the flat tail, and every
   * consumer of `lastBlock` (bottom-zone click, Caret.setToTheLastBlock,
   * api.caret.setToLastBlock, the toolbar's trailing-paragraph guard) means the
   * end of the DOCUMENT, not the end of the store.
   * @returns {Block | undefined}
   */
  public get lastBlock(): Block | undefined {
    return childrenIn(this.blocksStore.array, null).at(-1);
  }

  /**
   * Get the length of the blocks array
   * @returns {number}
   */
  public get length(): number {
    return this.blocksStore.length;
  }

  /**
   * Returns Block by passed index
   * @param index - index to get. -1 to get last
   * @returns {Block | undefined}
   */
  public getBlockByIndex(index: number): Block | undefined {
    const targetIndex = index === -1
      ? this.blocksStore.length - 1
      : index;

    return this.blocksStore[targetIndex];
  }

  /**
   * Returns an index for passed Block
   * @param block - block to find index
   * @returns {number} index of the block, or -1 if not found
   */
  public getBlockIndex(block: Block): number {
    return this.blocksStore.indexOf(block);
  }

  /**
   * Returns the Block by passed id
   * @param id - id of block to get
   * @returns {Block | undefined}
   */
  public getBlockById(id: string): Block | undefined {
    return this.blocksStore.getById(id);
  }

  /**
   * Puts the same blocks in a new flat order, in place. Goes through the
   * store so its id index stays in sync.
   * @param order - every block of the store, in the new order
   */
  public reorderBlocks(order: Block[]): void {
    this.blocksStore.reorder(order);
  }

  /**
   * Moves blocks next to each other in the flat order, without a walk over the
   * document. Goes through the store, as {@link reorderBlocks} does.
   * @param moving - blocks of the store, in their new order
   * @param index - where the first one goes, counted without the moving blocks
   */
  public relocateBlocks(moving: readonly Block[], index: number): void {
    this.blocksStore.relocate(moving, index);
  }

  /**
   * Mismatches between the store's array and its id index. Empty when they
   * agree.
   * @returns {string[]} one message per mismatch
   */
  public idIndexViolations(): string[] {
    return this.blocksStore.idIndexViolations();
  }

  /**
   * Get Block instance by html element
   * @param element - html element to get Block by
   * @returns {Block | undefined}
   */
  public getBlock(element: HTMLElement | null | undefined): Block | undefined {
    if (!element) {
      return undefined;
    }

    const normalizedElement = ($.isElement(element) ? element : (element as Node).parentNode) as HTMLElement | null;

    if (!normalizedElement) {
      return undefined;
    }

    const firstLevelBlock = normalizedElement.closest(createSelector(DATA_ATTR.element));

    if (!firstLevelBlock) {
      return undefined;
    }

    return blockAtHolder(this.blocks, firstLevelBlock);
  }

  /**
   * Return block which contents passed node
   * @param childNode - node to get Block by
   * @returns {Block | undefined}
   */
  public getBlockByChildNode(childNode: Node): Block | undefined {
    if (!(childNode instanceof Node)) {
      return undefined;
    }

    /**
     * If node is Text TextNode
     */
    const normalizedChildNode = ($.isElement(childNode) ? childNode : childNode.parentNode) as HTMLElement | null;

    if (!normalizedChildNode) {
      return undefined;
    }

    const firstLevelBlock = normalizedChildNode.closest(createSelector(DATA_ATTR.element));

    if (!firstLevelBlock) {
      return undefined;
    }

    return blockAtHolder(this.blocks, firstLevelBlock);
  }

  /**
   * Check if the given index is valid
   * @param index - index of blocks array to validate
   * @returns {boolean}
   */
  public validateIndex(index: number): boolean {
    return !(index < 0 || index >= this.blocksStore.length);
  }

  /**
   * Check if each Block is empty
   * @returns {boolean}
   */
  public isBlokEmpty(): boolean {
    return this.blocks.every((block) => block.isEmpty);
  }

  /**
   * Return first Block with inputs after current Block
   * @param currentBlockIndex - current block index
   * @returns {Block | undefined}
   */
  public getNextContentfulBlock(currentBlockIndex: number): Block | undefined {
    const nextBlocks = this.blocks.slice(currentBlockIndex + 1);

    return nextBlocks.find((block) => !!block.inputs.length);
  }

  /**
   * Return first Block with inputs before current Block
   * @param currentBlockIndex - current block index
   * @returns {Block | undefined}
   */
  public getPreviousContentfulBlock(currentBlockIndex: number): Block | undefined {
    const previousBlocks = this.blocks.slice(0, currentBlockIndex).reverse();

    return previousBlocks.find((block) => !!block.inputs.length);
  }

  /**
   * Walks up the parentId chain and returns the top-level (root) block.
   * If the block has no parent, returns it as-is.
   * Used by selection modules to treat hierarchical blocks (e.g. table cells)
   * as a single unit rather than selecting child blocks individually.
   * @param block - the block to resolve
   * @returns {Block} the root ancestor block
   */
  public resolveToRootBlock(block: Block): Block {
    if (block.parentId === null) {
      return block;
    }

    const parent = this.getBlockById(block.parentId);

    if (parent === undefined) {
      return block;
    }

    return this.resolveToRootBlock(parent);
  }

  /**
   * The block a selection gesture aimed at `block` actually targets.
   *
   * The model twin of the toolbar's pointer→block resolution
   * (`resolveHoveredBlockWrapper`, src/components/modules/uiControllers/
   * hovered-block-resolution.ts): the DEEPEST block owns the row, except that a
   * block living inside a tool-owned container is represented by that container.
   * `tool.ownsChildren` names exactly those containers — a table's `contentIds`
   * ARE its cell blocks — while a toggle's, callout's or column's children are
   * plain user content and stay first-class.
   *
   * This is NOT {@link resolveToRootBlock}: a table nested in a toggle heading
   * resolves to the TABLE, not to the heading. Resolving to the top-level
   * ancestor is what made a lasso beside a table select the whole toggle
   * section, while the ⠿ handle on the same row pointed at the table.
   *
   * Layout is the exception: `column_list` owns its columns, but a column's
   * children are the selectable units, so the walk stops at any `isLayout`
   * parent. {@link isSelectionUnit} rejects a column; the list itself is a unit.
   * @param block - the block a gesture landed on
   * @returns {Block} the block that owns the gesture
   */
  public resolveToSelectableBlock(block: Block): Block {
    if (block.parentId === null) {
      return block;
    }

    const parent = this.getBlockById(block.parentId);

    if (parent === undefined || !parent.tool.ownsChildren || BlockRepository.isLayoutBlock(parent)) {
      return block;
    }

    return this.resolveToSelectableBlock(parent);
  }

  /**
   * Whether the block is a unit a selection gesture may target on its own.
   * @param block - the block to test
   * @returns {boolean}
   */
  public isSelectionUnit(block: Block): boolean {
    return this.resolveToSelectableBlock(block) === block && (!BlockRepository.isLayoutBlock(block) || this.isLayoutGroup(block));
  }

  /**
   * A layout that owns its pieces and is not itself a piece of its parent:
   * the column list (RULES C5). It is selected as one block; its columns never are.
   * @param block - the block to test
   */
  private isLayoutGroup(block: Block): boolean {
    const parent = block.parentId === null ? undefined : this.getBlockById(block.parentId);

    return BlockRepository.isLayoutBlock(block) && block.tool.ownsChildren && parent?.tool.ownsChildren !== true;
  }

  /**
   * The blocks a range gesture (Shift+Click, cross-block drag, Shift+Arrow)
   * spanning `anchor`→`target` selects.
   *
   * Both endpoints are resolved to selection units and then lifted to SIBLINGS
   * under their lowest common ancestor, and the run between those siblings is
   * returned. Walking the flat array between two indices instead selects every
   * block stored in between — which, for a range that crosses a container,
   * means the container AND its children, so Duplicate duplicates the subtree
   * twice and Delete removes blocks the user never highlighted.
   *
   * When one endpoint contains the other, the container alone is returned: it
   * already represents its whole subtree.
   * @param anchor - the block the gesture started on
   * @param target - the block the gesture currently reaches
   * @returns {Block[]} the blocks to select, in document order
   */
  public getSelectionSiblingRange(anchor: Block, target: Block): Block[] {
    const from = this.resolveToSelectableBlock(anchor);
    const to = this.resolveToSelectableBlock(target);

    if (from === to) {
      return this.expandToSelectionUnits(from);
    }

    const fromChain = this.ancestorChain(from);
    const toChain = this.ancestorChain(to);

    if (toChain.includes(from)) {
      return this.expandToSelectionUnits(from);
    }

    if (fromChain.includes(to)) {
      return this.expandToSelectionUnits(to);
    }

    const toIds = new Set(toChain.map((block) => block.id));
    const commonAncestor = fromChain.find((block) => toIds.has(block.id)) ?? null;

    const fromSibling = BlockRepository.siblingUnder(fromChain, commonAncestor);
    const toSibling = BlockRepository.siblingUnder(toChain, commonAncestor);
    const isSibling = (block: Block): boolean => block.parentId === (commonAncestor?.id ?? null);
    const fromIndex = indexIn(this.blocks, fromSibling);
    const toIndex = indexIn(this.blocks, toSibling);

    if (fromIndex === -1 || toIndex === -1 || !isSibling(fromSibling) || !isSibling(toSibling)) {
      return [...this.expandToSelectionUnits(from), ...this.expandToSelectionUnits(to)];
    }

    return this.blocks
      .slice(Math.min(fromIndex, toIndex), Math.max(fromIndex, toIndex) + 1)
      .filter(isSibling)
      .flatMap((block) => this.expandToSelectionUnits(block));
  }

  /**
   * The blocks with every layout block (column_list, column) whose selection
   * units are all among them standing in for those units, at its own place.
   * A selection never holds a layout block, so copy and delete use this to act
   * on the layout instead of leaving it behind, empty or missing. A layout
   * whose parent owns its children (a column, a tab) is a part of that parent
   * and never stands in alone. Nor does a layout whose children are user
   * content (a database row and its page body): deleting the body would
   * delete the row.
   * @param blocks - selected blocks, in document order
   */
  public withCoveredLayouts(blocks: Block[]): Block[] {
    const selected = new Set(blocks);
    const parentOf = (block: Block): Block | undefined => block.parentId === null ? undefined : this.getBlockById(block.parentId);

    const unitsOf = (block: Block): Block[] => block.contentIds
      .map((id) => this.getBlockById(id))
      .filter((child): child is Block => child !== undefined)
      .flatMap((child) => this.isSelectionUnit(child) ? [child] : unitsOf(child));

    const known = new Map<Block, boolean>();

    // Asked once per layout, not once per selected block in it.
    const isCovered = (layout: Block): boolean => {
      const units = known.has(layout) ? [] : unitsOf(layout);
      const covered = known.get(layout) ?? (layout.tool.ownsChildren
        && parentOf(layout)?.tool.ownsChildren !== true
        && units.length > 0
        && units.every((unit) => selected.has(unit)));

      known.set(layout, covered);

      return covered;
    };

    const coveredLayout = (block: Block): Block | undefined => {
      const ancestors = this.ancestorChain(block).slice(1);
      const firstNonLayout = ancestors.findIndex((ancestor) => !BlockRepository.isLayoutBlock(ancestor));
      const layouts = firstNonLayout === -1 ? ancestors : ancestors.slice(0, firstNonLayout);

      return layouts.reverse().find(isCovered);
    };

    return [...new Set(blocks.map((block) => coveredLayout(block) ?? block))];
  }

  /**
   * The selection units inside a block, not the block itself: for a column
   * list, the blocks of its columns.
   * @param block - the block to look inside
   */
  public unitsInside(block: Block): Block[] {
    return this.blocks
      .filter((candidate) => candidate.parentId === block.id)
      .flatMap((candidate) => this.expandToSelectionUnits(candidate));
  }

  /**
   * The block on `chain` that is a direct child of `commonAncestor` (or the
   * chain's outermost block when the two endpoints share no ancestor).
   * @param chain - a block's ancestor chain, innermost first
   * @param commonAncestor - the lowest ancestor both endpoints share, or null for the document root
   */
  private static siblingUnder(chain: Block[], commonAncestor: Block | null): Block {
    if (commonAncestor === null) {
      return chain[chain.length - 1];
    }

    return chain[chain.indexOf(commonAncestor) - 1];
  }

  /**
   * The block itself when it is a selection unit, otherwise the units it holds
   * — a column layout container is never selected, its blocks are.
   * @param block - the block to expand
   */
  private expandToSelectionUnits(block: Block): Block[] {
    if (this.isSelectionUnit(block)) {
      return [block];
    }

    return childrenIn(this.blocks, block.id)
      .flatMap((candidate) => this.expandToSelectionUnits(candidate));
  }

  /**
   * A block and its ancestors, innermost first. Guards against a corrupted
   * parentId cycle by never visiting a block twice.
   * @param block - the block to walk up from
   */
  private ancestorChain(block: Block, seen: Set<string> = new Set<string>()): Block[] {
    if (seen.has(block.id)) {
      return [];
    }

    seen.add(block.id);

    const parent = block.parentId === null ? undefined : this.getBlockById(block.parentId);

    return parent === undefined ? [block] : [block, ...this.ancestorChain(parent, seen)];
  }

  /**
   * Layout pieces (`isLayout`: column, column_list, tab), which never own a
   * toolbar, a drag handle or a selection — only the blocks inside them do.
   * Mirrors `BlockHoverController.isLayoutBlock`.
   * @param block - the block to test
   */
  private static isLayoutBlock(block: Block): boolean {
    return block.tool.isLayout;
  }

  /**
   * Get block at a specific index from the blocks store nodes array
   * @param index - the index
   * @returns {Block | undefined}
   */
  public getBlockAtNodeIndex(index: number): Block | undefined {
    return this.blocksStore[index];
  }
}
