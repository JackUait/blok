/**
 * DropTargetDetector - Finds and validates drop targets during drag operations
 */

import type { Block } from '../../../block';
import { DATA_ATTR, createSelector } from '../../../constants';
import { MOBILE_SCREEN_BREAKPOINT } from '../../../utils/constants';
import { getElementDirection, inlineStartOffset, logicalSide, type TextDirection } from '../../../utils/direction';
import { DRAG_CONFIG } from '../utils/drag.constants';
import { raisesChildSlot } from '../utils/raisedChildSlot';
import { NEST_END_STEP } from '../utils/nestLevel';
import { closesUpOnLastRow, toggleChain } from '../utils/toggleChain';
import { DEFAULT_BLOCK_INDENT_STEP, getBlockNestingDepth, getListItemDepth } from '../utils/depthUtils';
import { deepestLegalStructuralDepth, type StructuralParentCandidate } from '../utils/structuralParent';
import { blockHasContent } from '../utils/blockHasContent';
import { tableGridRect } from '../utils/tableGrid';
import { blockAtHolder, childrenIn, nearestChildBefore, structureStamp } from '../../../utils/block-structure';
import { blocksBetween, outsideCells } from '../../../utils/blocks-between';
import { SizeWatch } from '../../../utils/size-watch';
import { largest, smallest } from '../../../../shared/large-arrays';
import { isChildToolAllowed } from '../../../utils/child-tools';
import { isBlockReadOnly } from '../../../utils/read-only-blocks';
import {
  findNamedDropIntoZone,
  firstShownNestedChild,
  hasOwnDropIntoZone,
  isCollapsedToggleBlock,
  isOpenToggleBlock,
  isToggleBlock,
  takesDropAsFirstChild,
} from '../utils/toggleState';
import { findOwn } from '../../../utils/own-element';
import { resolveTargetDepth, selectPointerDepth } from '../../../../tools/list/depth-validator';
import { INDENT_PER_LEVEL } from '../../../../tools/list/constants';

/** Notion's seam walk: the last 3px of a childless quote drop after it, not into it. */
const QUOTE_FOOT = 3;
/** Notion's child slot line sits 1px above the root line: the line above and it tie this much before the middle. */
const NESTED_LINE_LEAD = 0.5;

/** A line nested under a block: its x extent, and its top where the split needs it (the into-quote line). */
interface NestedLine {
  left: number;
  right: number;
  top?: number;
}
/** Tools that declare `isLayout`: their children's depths count from the page, not from them. */
const LAYOUT_TOOLS = new Set(['column', 'column_list', 'tab', 'database-row']);
/** Notion keeps a drop inside the outermost toggle from 2px into its box: its halo's inset. */
const HALO_INSET_X = 2;

export interface DropTarget {
  block: Block;
  edge: 'top' | 'bottom' | 'left' | 'right';
  depth: number;
  parentId: string | null;
  /** Set when a named drop-into zone (a tab pill) took the drop: the dragged
   *  blocks go to the END of `block`'s children, and the zone shows the indicator. */
  zone?: HTMLElement;
  /** Set when the drop goes INTO `block` (an empty toggle): it is appended to
   *  `block`'s children and the block shows the drop-into fill, no line. */
  into?: boolean;
  /** Notion's "onto" drop (a closed toggle): the blocks go to the END of
   *  `block`'s children, and the whole block fills. */
  onto?: true;
  /** A bottom drop that goes AFTER the container `block` as its sibling, not
   *  into its first-child slot. */
  after?: true;
  /** A drop into another page: the blocks leave this document for `pageId`.
   *  `part` is the crumb that shows the plate; null fills `block` itself. */
  page?: { pageId: string; part: HTMLElement | null };
}

/** The page a page block opens, read from its tool root. Null for any other block. */
export const ownPageId = (block: Block): string | null =>
  block.holder.querySelector(`:scope > [${DATA_ATTR.elementContent}] > [${DATA_ATTR.dropPage}]`)?.getAttribute(DATA_ATTR.dropPage) ?? null;

export interface ContentRect {
  left: number;
  right: number;
}

export interface UIAdapter {
  contentRect: ContentRect;
}

export interface BlockManagerAdapter {
  getBlockByIndex(index: number): Block | undefined;
  getBlockIndex(block: Block): number;
  getBlockById(id: string): Block | undefined;
  blocks: Block[];
}

export interface DropTargetDetectorOptions {
  /**
   * Whether the columns tool is registered in the editor. Side (left/right)
   * drops exist solely to create or extend a column layout, so without the
   * tool they can never be honoured — the drop would either be dropped on the
   * floor or fall back to a plain reorder that contradicts the vertical
   * indicator the user was shown. Read live (not captured) so a runtime
   * `tools.update` takes effect on the next drag.
   */
  isColumnsEnabled?: () => boolean;
}

/** A block paired with its measured holder rect. */
interface MeasuredBlock {
  block: Block;
  rect: DOMRect;
}

/**
 * Resolves a point that fell in the margin BETWEEN two stacked holders to the
 * nearer of them.
 *
 * Block holders do not touch — a vertical margin separates them — while the drop
 * line is painted ON that seam (pinned to a holder edge and pulled half its
 * thickness across it). So the seam is exactly where a user aiming at the line
 * puts the cursor, yet it belongs to no block's rect. Left unresolved it is a
 * dead band: the indicator blinks off as the cursor jitters across it, and a
 * mouseup there drops nothing at all.
 *
 * Only an INTERIOR seam qualifies: a candidate must exist both above and below
 * the point. That sandwich requirement is what keeps the empty page above the
 * first block and below the last one a non-target, with no tolerance constant
 * guessing how wide a margin is allowed to be.
 *
 * @param candidates - Blocks eligible at this X position, with their rects
 * @param clientY - Cursor Y position
 * @returns The nearer adjacent block, or null when the point is not on a seam
 */
const resolveSeamBlock = (candidates: MeasuredBlock[], clientY: number): Block | null => {
  const above = candidates.reduce<MeasuredBlock | null>(
    (nearest, candidate) =>
      candidate.rect.bottom <= clientY && (nearest === null || candidate.rect.bottom > nearest.rect.bottom)
        ? candidate
        : nearest,
    null
  );
  const below = candidates.reduce<MeasuredBlock | null>(
    (nearest, candidate) =>
      candidate.rect.top >= clientY && (nearest === null || candidate.rect.top < nearest.rect.top)
        ? candidate
        : nearest,
    null
  );

  if (above === null || below === null) {
    return null;
  }

  return clientY - above.rect.bottom <= below.rect.top - clientY ? above.block : below.block;
};

/**
 * Notion's side zone for a block box: the pointer is level with the block and
 * more than `sideLineReach` px out on the inline-start side (where the handle
 * sits) or past the inline-end edge, within `sideReach` px of that edge.
 */
const outsideSideEdge = (
  rect: DOMRect,
  clientX: number,
  clientY: number,
  direction: 'ltr' | 'rtl' = 'ltr',
  lineReach: number = DRAG_CONFIG.sideLineReach
): 'left' | 'right' | null => {
  if (clientY < rect.top || clientY > rect.bottom) {
    return null;
  }

  // From Notion's block box, which is wider than the content box `rect`.
  const fromLeft = rect.left - DRAG_CONFIG.blockBoxOutset - clientX;
  const fromRight = clientX - rect.right - DRAG_CONFIG.blockBoxOutset;
  const leftBand = direction === 'rtl' ? 0 : lineReach;
  const rightBand = direction === 'rtl' ? lineReach : 0;

  if (fromLeft > leftBand && fromLeft <= DRAG_CONFIG.sideReach) {
    return 'left';
  }

  if (fromRight > rightBand && fromRight <= DRAG_CONFIG.sideReach) {
    return 'right';
  }

  return null;
};

/** Where a touch drag's list row flips to its child slot, as a share of its height (Notion's phone: 14 of 35px). */
const TOUCH_ROW_SPLIT = 0.4;

/** Up to this many dragged blocks are measured without asking which are near. */
const FEW_BLOCKS = 8;

export class DropTargetDetector {
  private ui: UIAdapter;
  private blockManager: BlockManagerAdapter;
  private sourceBlocks: Block[] = [];
  private dragged: ReadonlySet<Block> = new Set();
  /** Flat-list indexes read by the gutter, checked against the list on each read. */
  private indexCache = new WeakMap<Block, number>();
  /** The gutter's tree walks, per drag; each entry is checked against the list on read. */
  private beforeCache = new WeakMap<Block, { at: number; index: number; block: Block }>();
  private endCache = new WeakMap<Block, { at: number; end: number; last: Block; after: Block | undefined }>();
  /** How far the blocks reach sideways, from the first block's left edge, and the layout that is for. */
  private span: { layout: string; left: number; right: number } | null = null;
  private readonly measured = new SizeWatch(() => this.forgetSpan());
  private dragOriginX: number | null = null;
  private touchDrag = false;
  private blockIndentStep = DEFAULT_BLOCK_INDENT_STEP;
  private isColumnsEnabled: () => boolean;
  private pageDropCheck: ((owner: Block, pageId: string) => boolean) | null = null;

  constructor(ui: UIAdapter, blockManager: BlockManagerAdapter, options: DropTargetDetectorOptions = {}) {
    this.ui = ui;
    this.blockManager = blockManager;
    this.isColumnsEnabled = options.isColumnsEnabled ?? ((): boolean => true);
  }

  /**
   * Set the source blocks to exclude them from being valid targets
   */
  setSourceBlocks(blocks: Block[]): void {
    this.sourceBlocks = blocks;
    this.dragged = new Set(blocks);
    this.indexCache = new WeakMap();
    this.beforeCache = new WeakMap();
    this.endCache = new WeakMap();
    this.forgetSpan();
  }

  private forgetSpan(): void {
    this.span = null;
    this.measured.clear();
    document.removeEventListener('scroll', this.onScroll, { capture: true });
  }

  /** A scroll inside a block (a wide table) moves the blocks in it sideways. The page's scroll moves all alike. */
  private readonly onScroll = ({ target }: Event): void => {
    if (target instanceof Element && target.closest(createSelector(DATA_ATTR.element)) !== null) {
      this.forgetSpan();
    }
  };

  /**
   * Whether the host can move blocks into `pageId`. Without it every page and
   * crumb keeps its line.
   */
  setPageDropCheck(check: ((owner: Block, pageId: string) => boolean) | null): void {
    this.pageDropCheck = check;
  }

  /**
   * A touch drag. Notion's phone picks the depth from y alone: a drop under a
   * list row nests as its child, any other drop stays a sibling, and the
   * finger's x never changes it. A phone has no side (column) drops.
   * @param on - true while a touch drag runs
   */
  setTouchDrag(on: boolean): void {
    this.touchDrag = on;
  }

  /**
   * Set the pointer X where the drag started (null when no drag is active).
   * Side-drops need real sideways travel from this point.
   */
  setDragOriginX(x: number | null): void {
    this.dragOriginX = x;
  }

  /**
   * Set the px a non-list block indents per level. Read once per drag: a
   * computed-style read on every pointer move would force a style recalc.
   */
  setBlockIndentStep(step: number): void {
    this.blockIndentStep = step;
  }

  /**
   * Finds the drop target block from an element or by checking the gutter drop zone
   * @param elementUnderCursor - Element directly under the cursor
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   * @returns Object with block and holder, or nulls if no valid target found
   */
  findDropTargetBlock(
    elementUnderCursor: Element,
    clientX: number,
    clientY: number
  ): { block: Block | undefined; holder: HTMLElement | null } {
    // Check if cursor is on a toggle body placeholder — route to the toggle block
    const bodyPlaceholder = elementUnderCursor.closest('[data-blok-toggle-body-placeholder]');

    if (bodyPlaceholder) {
      const toggleHolder = bodyPlaceholder.closest(createSelector(DATA_ATTR.element));

      if (!(toggleHolder instanceof HTMLElement)) {
        return { block: undefined, holder: null };
      }

      const block = blockAtHolder(this.blockManager.blocks, toggleHolder);

      if (block) {
        return { block, holder: toggleHolder };
      }
    }

    // First try: find block holder directly under cursor
    const directHolder = elementUnderCursor.closest(createSelector(DATA_ATTR.element));

    if (directHolder instanceof HTMLElement) {
      const block = blockAtHolder(this.blockManager.blocks, directHolder);

      return { block, holder: directHolder };
    }

    // Fallback: check if cursor is in the gutter drop zone
    const gutterZoneBlock = this.findBlockInGutterDropZone(clientX, clientY);

    if (gutterZoneBlock) {
      return { block: gutterZoneBlock, holder: gutterZoneBlock.holder };
    }

    // Fallback: the cursor is in the vertical margin BETWEEN two holders, which
    // belongs to no block's rect. That seam is exactly where the drop line is
    // painted, so it is where a user aiming at the line puts the cursor — left
    // unresolved it is a dead band that blinks the indicator off and drops
    // nothing on mouseup. Resolve it to the block it sits nearest.
    const seamBlock = this.findBlockAcrossSeam(clientX, clientY);

    if (seamBlock) {
      return { block: seamBlock, holder: seamBlock.holder };
    }

    const endBlock = this.findBlockBeyondEnds(clientX, clientY);

    if (endBlock) {
      return { block: endBlock, holder: endBlock.holder };
    }

    return { block: undefined, holder: null };
  }

  /**
   * Notion has no dead zone past the ends: anywhere below the last block drops
   * after it, and up to 125px above the first block drops before it. Only
   * within the side reach of the content, so host UI far to the side is not a target.
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   * @returns The first or last block, or null when the point is not past an end
   */
  private findBlockBeyondEnds(clientX: number, clientY: number): Block | null {
    const { left, right } = this.ui.contentRect;
    const reach = DRAG_CONFIG.blockBoxOutset + DRAG_CONFIG.sideReach;

    if (clientX < left - reach || clientX > right + reach) {
      return null;
    }

    const measured = [...this.measureAt(-Infinity), ...this.measureAt(Infinity)]
      .filter(({ rect }) => rect.height > 0);

    if (measured.length === 0) {
      return null;
    }

    // Ties go to the first in document order: a container before its children.
    const last = measured.reduce((best, entry) => (entry.rect.bottom > best.rect.bottom ? entry : best));
    const first = measured.reduce((best, entry) => (entry.rect.top < best.rect.top ? entry : best));

    // On the bottom edge itself the point is outside the holder too.
    if (clientY >= last.rect.bottom) {
      return last.block;
    }

    if (clientY < first.rect.top && first.rect.top - clientY <= DRAG_CONFIG.aboveFirstReach) {
      return first.block;
    }

    return null;
  }

  /**
   * The blocks around a height, without the dragged ones. A table stands for
   * the blocks in its cells: it holds them, so it always wins from them here.
   * @param clientY - the height; infinite for the first or last blocks
   */
  private measureAt(clientY: number): MeasuredBlock[] {
    const { blocks } = this.blockManager;
    const isTarget = (block: Block): boolean => !this.dragged.has(block);

    // With every block dragged, blocksBetween would measure all of them to find one that counts.
    if (!blocks.some(isTarget)) {
      return [];
    }

    const { from, to } = blocksBetween(blocks, clientY, clientY, isTarget);

    return outsideCells(blocks.slice(from, to).filter(isTarget))
      .map(block => ({ block, rect: block.holder.getBoundingClientRect() }));
  }

  /**
   * Resolves a cursor sitting on the seam between two stacked holders, limited
   * to the blocks whose holder spans the cursor horizontally — so a point off to
   * the side of the content never picks one up. See {@link resolveSeamBlock}.
   *
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   * @returns The nearer adjacent block, or null when the point is not on a seam
   */
  private findBlockAcrossSeam(clientX: number, clientY: number): Block | null {
    const spans = (rect: DOMRect): boolean => clientX >= rect.left && clientX <= rect.right;
    const { blocks } = this.blockManager;

    if (this.isBesideEveryBlock(clientX)) {
      return null;
    }

    const { from, to } = blocksBetween(blocks, clientY, clientY, (_, rect) => spans(rect));
    const near = blocks.slice(from, to);
    const candidates = (this.isLevelWithHiddenCells(near, clientX) ? near : outsideCells(near))
      .map(block => ({ block, rect: block.holder.getBoundingClientRect() }))
      .filter(({ rect }) => spans(rect));

    return resolveSeamBlock(candidates, clientY);
  }

  /**
   * Whether no block, at any height, reaches a horizontal position. Beside the
   * content, the search for one above and one below would measure every block on
   * every move, so how far they reach is kept until the list, a block's size or
   * a scroll inside a block changes.
   */
  private isBesideEveryBlock(clientX: number): boolean {
    const { blocks } = this.blockManager;
    const stamp = structureStamp(blocks);

    if (stamp === null || blocks.length === 0) {
      return false;
    }

    const first = blocks[0].holder.getBoundingClientRect();

    if (clientX >= first.left && clientX <= first.right) {
      return false;
    }

    const layout = `${stamp},${first.width}`;

    if (this.span?.layout !== layout) {
      // A hidden block has no place.
      const outside = outsideCells(blocks);
      // A table's row can grow past the table, so it is watched for the cells in it.
      const rows = outside
        .filter(({ name }) => name === 'table')
        .flatMap(({ holder }) => holder.querySelector('[data-blok-table-row]') ?? []);
      const boxes = [...outside.map(({ holder }) => holder), ...rows]
        .map(element => ({ element, rect: element.getBoundingClientRect() }));
      const rects = boxes.map(({ rect }) => rect).filter(rect => rect.width > 0);

      this.forgetSpan();
      boxes.forEach(({ element, rect }) => this.measured.watch(element, rect));
      document.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
      this.span = {
        layout,
        left: smallest(rects.map(rect => rect.left)) - first.left,
        right: largest(rects.map(rect => rect.right)) - first.left,
      };
    }

    return clientX < first.left + this.span.left || clientX > first.left + this.span.right;
  }

  /**
   * Finds a block by vertical position when the cursor is in the gutter drop
   * zone — the gutter the block controls sit in.
   * Used as a fallback when elementFromPoint doesn't find a block directly
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   * @returns Block at the vertical position, or null if not in the zone or no block found
   */
  findBlockInGutterDropZone(clientX: number, clientY: number): Block | null {
    const { left, right } = this.ui.contentRect;
    const distanceFromEdge = Math.max(left - clientX, clientX - right);

    // Notion keeps targets over the whole gutter and margin, up to 200px past its block box.
    if (distanceFromEdge < 0 || distanceFromEdge > DRAG_CONFIG.blockBoxOutset + DRAG_CONFIG.sideReach) {
      return null;
    }

    // Find block by Y position
    const candidates = this.measureAt(clientY);

    // Notion's side zones belong to root blocks and to a toggle's children, so
    // the innermost such block level with the pointer takes the margin.
    const containing = candidates.filter(({ rect }) => clientY >= rect.top && clientY <= rect.bottom);
    const takesSide = (block: Block, seen: Set<string> = new Set()): boolean => {
      const parentId = block.parentId ?? null;
      const parent = parentId === null || seen.has(block.id) ? undefined : this.blockManager.getBlockById(parentId);

      return parentId === null || (parent !== undefined && isToggleBlock(parent) && takesSide(parent, seen.add(block.id)));
    };
    const innermost = containing
      .filter(({ block }) => takesSide(block))
      .reduce<MeasuredBlock | null>((best, entry) => (best === null || entry.rect.height < best.rect.height ? entry : best), null);

    if (innermost !== null || containing.length > 0) {
      return (innermost ?? containing[0]).block;
    }

    // Same seam problem as the content column: the margin between two holders is
    // where the drop line is painted, so a point that lands in it resolves to the
    // nearer neighbour instead of nothing.
    return resolveSeamBlock(candidates, clientY);
  }

  /**
   * Determines the drop target and edge based on cursor position
   * @param elementUnderCursor - Element under cursor
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   * @param sourceBlock - The primary block being dragged
   * @returns Drop target info or null if no valid target
   */
  determineDropTarget(
    elementUnderCursor: Element,
    clientX: number,
    clientY: number,
    sourceBlock: Block
  ): DropTarget | null {
    // A drop on the inter-column gutter (a resize separator) inserts a NEW column
    // between the two columns it divides — the natural "drop on the divider"
    // gesture. Without this, the separator resolves to the column_list holder and
    // the side-drop is rejected, leaving the gutter a dead zone. Runs first, before
    // findDropTargetBlock climbs to the column_list.
    const gapTarget = this.determineColumnGapTarget(elementUnderCursor, clientX, clientY);

    if (gapTarget && gapTarget.block !== sourceBlock) {
      return gapTarget;
    }

    // A named zone (a closed tab's pill) takes the drop for the block it names.
    // A refusal must not fall through, or the drop lands beside the host block.
    const named = findNamedDropIntoZone(elementUnderCursor);
    const namedOwner = named === null ? undefined : this.blockManager.getBlockById(named.blockId);

    if (named !== null && namedOwner !== undefined) {
      const target = this.dropIntoTarget(namedOwner, sourceBlock);

      return target === null ? null : { ...target, zone: named.zone };
    }

    // A crumb above the current page takes the drop into its page (r9-notion item 8).
    const crumb = this.pagePartTarget(elementUnderCursor, sourceBlock);

    if (crumb !== null) {
      return crumb;
    }

    const resolved = this.onOverlappedBlock(
      this.besideDraggedRow(this.findDropTargetBlock(elementUnderCursor, clientX, clientY), sourceBlock, clientX, clientY),
      clientY
    );

    if (!resolved.holder || !resolved.block || resolved.block === sourceBlock || this.isOnDraggedBlock(clientX, clientY)) {
      return null;
    }

    // An empty container showing a drop-into zone (an empty tab) takes the
    // drop as its first child from anywhere on it. Without this, a top-half
    // hover normalizes to the previous sibling — a hidden tab.
    if (hasOwnDropIntoZone(resolved.block)) {
      return this.dropIntoTarget(resolved.block, sourceBlock);
    }

    // An empty toggle takes the drop into itself, as Notion's "Onto" drop does,
    // before the side zones get a chance to make a column.
    const emptyToggleTarget = this.emptyToggleIntoTarget(resolved.block, clientY, sourceBlock);

    if (emptyToggleTarget !== null) {
      return emptyToggleTarget;
    }

    // The empty open toggle's "drop blocks inside" line takes the drop as its
    // first child from anywhere on it.
    if (elementUnderCursor.closest('[data-blok-toggle-body-placeholder]') !== null) {
      return this.resolveToggleNesting({ block: resolved.block, edge: 'bottom', depth: 0, parentId: null }, elementUnderCursor);
    }

    // A vertical drop in the EMPTY space below a column's content — the dead
    // zone at the bottom of a shorter column beside a taller sibling, or the
    // strip along the row's bottom edge — reads as "below the columns", not
    // "into this column". Resolve it to a root-level drop below the enclosing
    // column_list so the block lands AFTER the columns. Without this, the drop
    // is silently adopted into the first column (matching the container's
    // parentId), where it then looks permanently stuck: every subsequent drop
    // near the columns re-adopts it the same way, so the user can never drag it
    // back out. Runs before the container→last-child redirect below, which is
    // reserved for genuine into-column drops over real content.
    const belowColumns = this.belowColumnsRootTarget(resolved.block, clientY);

    if (belowColumns && belowColumns.block !== sourceBlock) {
      return belowColumns;
    }

    // Empty space below a column's blocks resolves (via closest) to the column
    // CONTAINER block, whose holder is itself a [data-blok-element]. Left as-is,
    // a top/bottom drop on the container shows an indicator at the column's
    // bottom edge AND reparents at the column_list level — spawning a NEW column
    // beside the one the cursor is over (resolveParentForDrop reads the
    // container's parentId). Redirect into the column instead: target its LAST
    // child with a bottom edge, so the single indicator and the drop both land at
    // the end of the column (stack INTO it), matching a drop over a real block.
    const redirected = this.redirectColumnContainerTarget(resolved.block, resolved.holder);
    // The top of a callout's title row still drops before the callout (Notion).
    const titleOwner = this.calloutOverTitleTop(redirected.block, clientY);
    const targetBlock = titleOwner ?? redirected.block;
    const blockHolder = titleOwner?.holder ?? redirected.holder;

    // Prevent dropping into the middle of a multi-block selection
    if (this.sourceBlocks.length > 1 && this.dragged.has(targetBlock)) {
      return null;
    }

    // Anywhere on a table's grid, a cell or not, Notion offers only its side bars.
    const gridTarget = targetBlock.name === 'table' ? this.tableGridTarget(targetBlock, clientX, clientY) : null;

    if (gridTarget !== null) {
      return gridTarget;
    }

    /**
     * If the target block is inside a table cell and the source block is NOT
     * in the same cell, redirect the drop target to the table block itself.
     * This prevents blocks from being dropped into table cells via drag & drop.
     */
    const targetCellContainer = targetBlock.holder.closest('[data-blok-table-cell-blocks]');
    const sourceCellContainer = sourceBlock.holder.closest('[data-blok-table-cell-blocks]');
    const isTargetInCell = targetCellContainer !== null;
    const isCrossCellDrop = sourceCellContainer !== targetCellContainer;

    if (isTargetInCell && isCrossCellDrop) {
      return this.redirectToTableBlock(targetCellContainer, clientX, clientY);
    }

    // Horizontal (side) drop detection: when the cursor hovers near the left/right
    // edge of a target within its central vertical band, route the drop sideways so
    // the integrator can create / extend a column layout. Columns stack below 651px,
    // so disable side-drops entirely on narrow viewports.
    // On a container, level with its children but not on one (left of an
    // indented child, or in its padding): the slot belongs to the child above,
    // before the container's own side zones are considered.
    const gutter = this.containerGutterTarget(targetBlock, clientX, clientY, sourceBlock, elementUnderCursor);

    if (gutter !== undefined) {
      return gutter;
    }

    const areaTarget = this.childrenAreaTarget(targetBlock, blockHolder, clientX, clientY, sourceBlock, elementUnderCursor);

    if (areaTarget !== null) {
      return areaTarget;
    }

    const horizontalTarget = this.determineHorizontalTarget(targetBlock, blockHolder, clientX, clientY);

    if (horizontalTarget) {
      return horizontalTarget;
    }

    // Level with a column row but on the row itself (beside it, or on a
    // separator): Notion's line is the one in the column whose band holds the
    // pointer, never a line above or below the whole row.
    const columnChild = targetBlock.name === 'column_list' ? this.columnRowChildAt(targetBlock, clientX, clientY) : null;

    if (columnChild !== null && columnChild !== sourceBlock && !this.dragged.has(columnChild)) {
      return this.determineDropTarget(columnChild.holder, clientX, clientY, sourceBlock);
    }

    const holderRect = blockHolder.getBoundingClientRect();
    const tallBand = this.tallBlockBandTarget(targetBlock, blockHolder, holderRect, clientX, clientY, elementUnderCursor);

    if (tallBand !== undefined) {
      return tallBand;
    }

    // A page block takes the drop into its page from the same band (Notion's walk: 10px in, 5px out).
    const ownPage = ownPageId(targetBlock);
    const pageDrop = ownPage === null || !this.inOntoBand(blockHolder, holderRect, clientY, DRAG_CONFIG.pageOntoTopBand)
      ? null
      : this.pageTarget(targetBlock, ownPage, null, sourceBlock);

    if (pageDrop !== null) {
      return pageDrop;
    }

    // A closed toggle takes Notion's onto drop from the middle of its block box.
    // The box is the holder less the selection plate's pulls: by a list sibling
    // it stops at the seam (main.css "Block selection").
    // An empty toggle is the empty-toggle rule's (USER): its title's top still drops above it.
    if (this.isClosedToggleWithChildren(targetBlock) && this.inOntoBand(blockHolder, holderRect, clientY)) {
      const onto = this.dropIntoTarget(targetBlock, sourceBlock);

      if (onto !== null) {
        return { ...onto, onto: true };
      }
    }

    // Split at the middle of the block's own part: a container that shows its
    // children inside its holder owns only the part above the first child.
    const firstChild = firstShownNestedChild(targetBlock);
    const ownBottom = firstChild === null
      ? holderRect.bottom
      : Math.min(holderRect.bottom, Math.max(holderRect.top, firstChild.getBoundingClientRect().top));
    const ownHeight = ownBottom - holderRect.top;
    // Notion (r12 fit): the line below shows once the pointer is past the
    // middle AND within 25px of the bottom, whichever comes later. The two meet
    // at 50px. An open toggle heading's own part flips past its middle alone
    // (Notion r11, H1-H3).
    const split = ownBottom - DRAG_CONFIG.tallBlockEdgeBand;
    // A callout's card pads its title: Notion keeps the slot above the callout
    // down to the title's text.
    const isFramedTop = firstChild !== null && clientY < this.childrenTop(targetBlock, firstChild) && findOwn(blockHolder, `[${DATA_ATTR.frameSpans}]`) !== null;
    // A list row and a childless quote flip halfway down their box: Notion's
    // lines there sit on both edges and it takes the nearer one. On the middle
    // they tie and the upper one wins. In the band of the line nested under
    // the block (a child row, the into-quote line) that line is nearer, so it
    // takes over just before the middle.
    const halfway = ownHeight <= DRAG_CONFIG.tallBlock && (targetBlock.name === 'list' || (targetBlock.name === 'quote' && firstChild === null));
    const box = this.blockBoxY(blockHolder, holderRect);
    const middle = (box.top + box.bottom) / 2;
    // Notion's phone: a list row's child slot starts 40% down; above it is the line over the row.
    const touchRow = this.touchDrag && targetBlock.name === 'list' && ownHeight <= DRAG_CONFIG.tallBlock;
    const mouseAboveSplit = (): boolean => {
      if (halfway) {
        const nested = this.nestedLineInBand(targetBlock, blockHolder, sourceBlock, clientX);

        return clientY <= (nested === null ? middle : this.nestedLineSplit(targetBlock, blockHolder, box, middle, nested));
      }

      if (clientY <= holderRect.top + ownHeight / 2) {
        return true;
      }

      // The heading check runs only where the two tests disagree.
      return clientY < split && !(firstChild !== null && this.isOpenToggleHeading(blockHolder));
    };
    const aboveSplit = touchRow ? clientY < holderRect.top + ownHeight * TOUCH_ROW_SPLIT : mouseAboveSplit();
    const isTopHalf = (aboveSplit || isFramedTop) && !this.isFramedTitle(targetBlock);

    // Below the whole block (past its holder) of a container that would take a
    // bottom drop as its first child: after it, as its sibling.
    // A childless quote's last 3px are Notion's root line after it.
    const quoteFoot = targetBlock.name === 'quote' && firstChild === null && clientY >= holderRect.bottom - QUOTE_FOOT;

    if ((clientY > holderRect.bottom || quoteFoot) && takesDropAsFirstChild(targetBlock)) {
      return { block: targetBlock, edge: 'bottom', depth: this.calculateTargetDepth(targetBlock, 'bottom', sourceBlock, clientX, clientY), parentId: targetBlock.parentId, after: true };
    }

    // Under the last child, left of its start: Notion leaves the container.
    const exit = this.containerExitTarget(targetBlock, blockHolder, clientX, clientY, isTopHalf, sourceBlock, elementUnderCursor);

    if (exit !== null) {
      return exit;
    }
    const targetIndex = this.blockManager.getBlockIndex(targetBlock);
    const previousBlock = targetIndex > 0
      ? this.blockManager.getBlockByIndex(targetIndex - 1)
      : null;
    const slotAbove = isTopHalf ? this.slotUnderBlockAbove(targetBlock, sourceBlock, clientX, clientY, elementUnderCursor) : null;

    if (slotAbove !== null) {
      return slotAbove;
    }

    // A list item's bottom and its first flat child's top are one slot: Notion
    // draws it on the child's top.
    const flatFirstChild = this.blockManager.getBlockByIndex(targetIndex + 1);

    if (
      !isTopHalf
      && targetBlock.name === 'list'
      && flatFirstChild !== undefined
      && flatFirstChild.parentId === targetBlock.id
      && !this.dragged.has(flatFirstChild)
      && !targetBlock.holder.contains(flatFirstChild.holder)
    ) {
      return { block: flatFirstChild, edge: 'top', depth: this.calculateTargetDepth(flatFirstChild, 'top', sourceBlock, clientX, clientY), parentId: null };
    }

    // First block top half, or any block bottom half. Right after the dragged
    // blocks the slot changes nothing: Notion offers the block's own bottom instead.
    // On a quote or callout that slot is its first-child slot; an empty toggle
    // keeps the line above it (USER empty-toggle rule).
    const afterDragged = targetIndex > 0 && previousBlock !== null && previousBlock !== undefined
      && this.dragged.has(previousBlock) && !isToggleBlock(targetBlock);
    const edge: 'top' | 'bottom' = isTopHalf && !afterDragged ? 'top' : 'bottom';
    const targetDepth = this.calculateTargetDepth(targetBlock, edge, sourceBlock, clientX, clientY);

    return this.resolveToggleNesting({ block: targetBlock, edge, depth: targetDepth, parentId: null }, elementUnderCursor);
  }

  /**
   * The slot right above `targetBlock`, drawn as the line under the block above
   * it, so one drop position shows one indicator. Null for the first block, and
   * where the line belongs on `targetBlock`'s own top.
   */
  private slotUnderBlockAbove(
    targetBlock: Block,
    sourceBlock: Block,
    clientX: number,
    clientY: number,
    elementUnderCursor: Element
  ): DropTarget | null {
    const targetIndex = this.blockManager.getBlockIndex(targetBlock);
    const previousBlock = targetIndex > 0
      ? this.blockManager.getBlockByIndex(targetIndex - 1)
      : undefined;

    if (previousBlock === undefined) {
      return null;
    }
    // Only normalize within the same toggle context — don't cross toggle boundaries.
    // If previousBlock is inside a toggle and targetBlock is not (or vice versa),
    // normalization would trap the block inside the toggle.
    const canUsePreviousBlock = !this.dragged.has(previousBlock) && previousBlock.parentId === targetBlock.parentId;

    // The block above is the last line inside the container before this one:
    // Notion's slot there is the container's own bottom, drawn under it.
    const containerAbove = canUsePreviousBlock ? null : this.siblingContainerAbove(targetBlock, previousBlock);

    if (containerAbove !== null) {
      return { block: containerAbove, edge: 'bottom', depth: 0, parentId: containerAbove.parentId, after: true };
    }

    // A touch drop over a block's top half is the line at that block's top, never a slot of the one above.
    if (!canUsePreviousBlock || this.touchDrag) {
      return null;
    }
    const targetDepth = this.calculateTargetDepth(previousBlock, 'bottom', sourceBlock, clientX, clientY);

    // The slot between two blocks is AFTER the upper one, even when the upper
    // one would take a bottom drop as its first child (an empty toggle, a quote).
    if (takesDropAsFirstChild(previousBlock)) {
      return { block: previousBlock, edge: 'bottom', depth: targetDepth, parentId: previousBlock.parentId, after: true };
    }

    return this.resolveToggleNesting({ block: previousBlock, edge: 'bottom', depth: targetDepth, parentId: null }, elementUnderCursor);
  }

  /**
   * Notion's root line above a whole container, taken from the gutter beside a
   * child that is not its last. `container` is a top-level block (or in a column).
   */
  private lineAboveContainer(
    container: Block,
    sourceBlock: Block,
    clientX: number,
    clientY: number,
    elementUnderCursor: Element
  ): DropTarget {
    return this.slotUnderBlockAbove(container, sourceBlock, clientX, clientY, elementUnderCursor)
      ?? this.resolveToggleNesting({ block: container, edge: 'top', depth: 0, parentId: null }, elementUnderCursor);
  }

  /**
   * Notion's gutter beside a top-level callout, quote or open toggle (r10, r10b,
   * r10c walks). Short of the children's line band on the inline start (up to
   * 30px out of the block box), or past the children's end inside the box:
   * the zones of gutterZones. Past the box: the side bar.
   * Level with a child on the inline end, past its block box, the child's own bar.
   * @returns a target, or undefined where this rule does not apply
   */
  private containerGutterTarget(
    block: Block,
    clientX: number,
    clientY: number,
    sourceBlock: Block,
    elementUnderCursor: Element
  ): DropTarget | undefined {
    const container = this.outermostContainerOf(block);
    const parent = container.parentId === null ? undefined : this.blockManager.getBlockById(container.parentId);
    const isToggle = isOpenToggleBlock(container);

    if (this.touchDrag || (parent !== undefined && parent.name !== 'column') || (!isToggle && container.name !== 'callout' && container.name !== 'quote') || this.dragged.has(container)) {
      return undefined;
    }
    // Over a child's content the pointer is inside the children's band: no rect reads needed.
    const overContent = elementUnderCursor.closest(`[${DATA_ATTR.elementContent}]`)?.closest(`[${DATA_ATTR.id}]`);

    if (overContent instanceof HTMLElement && overContent !== container.holder && container.holder.contains(overContent)) {
      return undefined;
    }
    const holder = container.holder.getBoundingClientRect();

    if (clientY < holder.top || clientY > holder.bottom) {
      return undefined;
    }
    const firstChild = firstShownNestedChild(container);
    const isRtl = getElementDirection(container.holder) === 'rtl';
    const contentOf = (element: HTMLElement): DOMRect => {
      const content = element.querySelector('[data-blok-element-content]');

      return (content instanceof HTMLElement ? content : element).getBoundingClientRect();
    };
    // Logical x: grows toward the inline end in either direction.
    const span = (rect: DOMRect): { start: number; end: number } => (isRtl ? { start: -rect.right, end: -rect.left } : { start: rect.left, end: rect.right });
    const x = isRtl ? -clientX : clientX;
    const box = span(contentOf(container.holder));
    const fromBox = box.start - DRAG_CONFIG.blockBoxOutset - x;

    // A quote with no children (an open toggle with none is the empty-toggle
    // rule's): only left of its block box, as r10c's quote0 walk.
    if (firstChild === null) {
      return !isToggle && fromBox > 0 && fromBox <= DRAG_CONFIG.containerSideReach
        ? this.gutterZones(container, holder, isRtl ? 'right' : 'left', clientX, clientY, sourceBlock, elementUnderCursor)
        : undefined;
    }
    const child = span(contentOf(firstChild));
    const endEdge = isRtl ? 'left' : 'right';

    if (x <= child.end) {
      // A toggle's child line: Notion's code reach (r10: 28 out is a child's; r7: 2px into the box under the last row).
      // A callout's or quote's: r9's walk beside a callout (25-28 out).
      // Beside a short toggle's earlier rows, r9's 27 (Notion's 3px walk: root line at 377, child line at 380).
      // From its last row down, r7's 30: the outermost level holds from 2px into the box.
      const childReach = isToggle && (holder.height >= DRAG_CONFIG.gutterTallHolder || this.fromLastChildRow(container, clientY))
        ? DRAG_CONFIG.lineBandReach
        : DRAG_CONFIG.sideLineReach;
      const fromChild = child.start - DRAG_CONFIG.blockBoxOutset - x;

      return fromBox <= DRAG_CONFIG.containerSideReach && fromChild > childReach
        ? this.gutterZones(container, holder, isRtl ? 'right' : 'left', clientX, clientY, sourceBlock, elementUnderCursor)
        : undefined;
    }
    // A short callout's or quote's inline end keeps the older zones: the container
    // bar there flips with each child's own bar, which waits on the user's answer.
    if (!isToggle && holder.height < DRAG_CONFIG.gutterTallHolder) {
      return undefined;
    }
    const pastBox = x > box.end + DRAG_CONFIG.blockBoxOutset;

    if (pastBox && x - box.end - DRAG_CONFIG.blockBoxOutset > DRAG_CONFIG.sideReach) {
      return undefined;
    }
    // A callout's or quote's child keeps its own bar past its block box: Blok's
    // columns in a container (USER 12-10). Notion shows the container's zones there.
    const childBar = isToggle || (!pastBox && x > child.end + DRAG_CONFIG.blockBoxOutset);

    if (childBar && this.besideChildRow(container, clientY)) {
      return undefined;
    }

    return pastBox ? this.gutterBar(container, endEdge) : this.gutterZones(container, holder, endEdge, clientX, clientY, sourceBlock, elementUnderCursor);
  }

  /** Whether the pointer is at or below the top of the container's last child. */
  private fromLastChildRow(container: Block, clientY: number): boolean {
    const last = this.lastChildWhere(container, () => true);

    return last !== undefined && clientY >= last.holder.getBoundingClientRect().top;
  }

  /** Whether the pointer is level with one of the container's shown children (its bottom pixel included). */
  private besideChildRow(container: Block, clientY: number): boolean {
    return childrenIn(this.blockManager.blocks, container.id).some(row => {
      const rect = row.holder.getBoundingClientRect();

      return rect.height > 0 && clientY >= rect.top && clientY <= rect.bottom;
    });
  }

  /**
   * The gutter zones by the pointer's height on the holder, a fit to Notion's
   * r10c walks (holders 40-242px) and r10b's (202-466px). With t the holder's
   * top, h its height and b its bottom:
   * - from max(b - 25, t + h/2 + 1): the line after the container;
   * - from t + 126: the side bar (none under about 152px);
   * - from the middle between t and the next block's bottom: the line under
   *   that next block, while it is short;
   * - above all that: the line above the container.
   * With the source right above, the line above is a no-op, so the bar runs from t.
   */
  private gutterZones(
    container: Block,
    holder: DOMRect,
    edge: 'left' | 'right',
    clientX: number,
    clientY: number,
    sourceBlock: Block,
    elementUnderCursor: Element
  ): DropTarget | undefined {
    const top = holder.top;
    const bottom = holder.bottom;
    const afterFrom = Math.max(bottom - DRAG_CONFIG.gutterAfterBand, top + Math.floor(holder.height / 2) + 1);

    if (clientY >= afterFrom) {
      return { block: container, edge: 'bottom', depth: 0, parentId: container.parentId, after: true };
    }

    if (this.dragged.has(this.siblingBefore(container) ?? container)) {
      return this.gutterBar(container, edge);
    }

    if (clientY >= top + DRAG_CONFIG.gutterAboveReach) {
      return this.gutterBar(container, edge);
    }
    // The next block's line starts past the holder's middle: read its rect only there.
    const next = clientY > top + holder.height / 2 ? this.siblingAfter(container) : null;

    if (next !== null && !this.dragged.has(next)) {
      const nextRect = next.holder.getBoundingClientRect();
      // The whole subtree counts: a list item's children are flat holders after it.
      const last = nextRect.height > DRAG_CONFIG.gutterNextMaxHeight ? null : this.lastDescendant(next);
      const lastRect = last === null ? null : last.holder.getBoundingClientRect();
      const nextBottom = lastRect === null || lastRect.height === 0 ? nextRect.bottom : Math.max(nextRect.bottom, lastRect.bottom);

      if (nextBottom - nextRect.top <= DRAG_CONFIG.gutterNextMaxHeight && clientY >= top + Math.floor((nextBottom - top) / 2) + 1) {
        return takesDropAsFirstChild(next)
          ? { block: next, edge: 'bottom', depth: 0, parentId: next.parentId, after: true }
          : this.resolveToggleNesting({ block: next, edge: 'bottom', depth: 0, parentId: null }, elementUnderCursor);
      }
    }

    return this.lineAboveContainer(container, sourceBlock, clientX, clientY, elementUnderCursor);
  }

  /** The block's index in the flat list. Cached: the gutter asks on every move, and order rarely changes. */
  private indexOf(block: Block): number {
    const cached = this.indexCache.get(block);

    if (cached !== undefined && this.blockManager.blocks[cached] === block) {
      return cached;
    }
    const index = this.blockManager.getBlockIndex(block);

    this.indexCache.set(block, index);

    return index;
  }

  /** The block before `block` with the same parent, or null when it is the first. */
  private siblingBefore(block: Block): Block | null {
    const blocks = this.blockManager.blocks;
    const at = this.indexOf(block);
    const cached = this.beforeCache.get(block);

    // Valid while both blocks still sit where the walk found them; a block moved in between shifts `at`.
    if (cached !== undefined && cached.at === at && blocks[cached.index] === cached.block) {
      return cached.block;
    }
    // Walking up, the parent comes before any earlier sibling of its own.
    // eslint-disable-next-line no-restricted-syntax -- a loop: a subtree can hold thousands of blocks
    for (let index = at - 1; index >= 0; index--) {
      const candidate = blocks[index];

      if (candidate.id === block.parentId) {
        return null;
      }
      if (candidate.parentId === block.parentId) {
        this.beforeCache.set(block, { at, index, block: candidate });

        return candidate;
      }
    }

    return null;
  }

  /** The block after `block` and its subtree with the same parent, or null when it is the last. */
  private siblingAfter(block: Block): Block | null {
    const end = this.subtreeEnd(block);
    const candidate = end === null ? undefined : this.blockManager.blocks[end];

    return candidate !== undefined && candidate.parentId === block.parentId ? candidate : null;
  }

  /** The last block of `block`'s subtree in the flat list, or null when it has none. */
  private lastDescendant(block: Block): Block | null {
    const end = this.subtreeEnd(block);

    return end === null || end - 1 <= this.indexOf(block) ? null : this.blockManager.blocks[end - 1];
  }

  /**
   * The index just past `block`'s subtree in the flat list, or null when the
   * block is not in it. Cached per drag; an entry holds while the block, the
   * subtree's last block and the block after it all sit where the walk found
   * them, so any move, insert or delete at that edge walks again.
   */
  private subtreeEnd(block: Block): number | null {
    const blocks = this.blockManager.blocks;
    const at = this.indexOf(block);

    if (at < 0) {
      return null;
    }
    const cached = this.endCache.get(block);

    if (cached !== undefined && cached.at === at && blocks[cached.end - 1] === cached.last && blocks[cached.end] === cached.after && (cached.after !== undefined || blocks.length === cached.end)) {
      return cached.end;
    }
    // eslint-disable-next-line no-restricted-syntax -- a loop: a subtree can hold thousands of blocks
    let end = at + 1;

    while (end < blocks.length && this.isDescendantOf(blocks[end], block)) {
      end++;
    }
    this.endCache.set(block, { at, end, last: blocks[end - 1], after: blocks[end] });

    return end;
  }

  private isDescendantOf(candidate: Block, ancestor: Block): boolean {
    if (ancestor.holder.contains(candidate.holder)) {
      return true;
    }
    // eslint-disable-next-line no-restricted-syntax -- a loop: a nesting chain can be thousands deep
    for (let parentId = candidate.parentId; parentId !== null; ) {
      if (parentId === ancestor.id) {
        return true;
      }
      parentId = this.blockManager.getBlockById(parentId)?.parentId ?? null;
    }

    return false;
  }

  /**
   * The container's side bar in its gutter. Not held back by the sideways-travel
   * gate: Notion r10 shows it 4px from the press, beside a tall container.
   */
  private gutterBar(container: Block, edge: 'left' | 'right'): DropTarget | undefined {
    return this.containerSideTarget(container, edge) ?? undefined;
  }

  /** A row (no shown children of its own) right inside a top-level toggle. */
  private isToggleChildRow(block: Block, outermost: Block): boolean {
    return outermost !== block && block.parentId === outermost.id && isToggleBlock(outermost) && firstShownNestedChild(block) === null;
  }

  /**
   * Under a list row with a raised child slot (raisedChildSlot.ts), the two
   * lines never stack, so x does not pick between them: the nearer line wins.
   * The child line takes a pointer from 30px left of its start to its end.
   * Null where the row takes no child or its slot is not raised.
   */
  private raisedSlotDepth(block: Block, sourceBlock: Block | undefined, clientX: number, clientY: number): number | null {
    const content = block.holder.querySelector(`:scope > [${DATA_ATTR.elementContent}]`);

    if (block.name !== 'list' || !raisesChildSlot(block.holder) || !(content instanceof HTMLElement)) {
      return null;
    }

    const holderRect = block.holder.getBoundingClientRect();

    const own = getListItemDepth(block) ?? 0;
    const isRtl = getElementDirection(content) === 'rtl';
    const child = Math.min(own + 1, this.calculateTargetDepth(block, 'bottom', sourceBlock, isRtl ? -Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER));

    if (child <= own) {
      return null;
    }

    const byX = Math.min(own, this.calculateTargetDepth(block, 'bottom', sourceBlock, clientX));

    // Halfway between the two lines they tie, and the upper one wins.
    if (clientY > holderRect.bottom - DRAG_CONFIG.childSlotRise / 2) {
      return byX;
    }

    const step = sourceBlock !== undefined && getListItemDepth(sourceBlock) !== null ? INDENT_PER_LEVEL : this.blockIndentStep;
    const box = content.getBoundingClientRect();
    const lineStart = isRtl
      ? box.right + DRAG_CONFIG.blockBoxOutset - child * step
      : box.left - DRAG_CONFIG.blockBoxOutset + child * step;
    // Left to right, past the child line's end the pointer is out of its band
    // (Notion r6 item 12). The line ends 6px in from the row's box per level:
    // on the content's edge on the page, 6px inside it in a callout.
    const [left, right] = isRtl ? [box.left, lineStart] : [lineStart, box.right - this.wrappingLevels(block) * NEST_END_STEP];
    const inBand = clientX >= left - DRAG_CONFIG.lineBandReach && clientX <= right;

    return inBand ? child : byX;
  }

  /**
   * The line nested under a list row (its child slot) or a childless quote
   * (the into-quote line), when x is in its band: from 30px before the line's
   * inline start to its end. Null when there is no such line or x is outside.
   */
  private nestedLineInBand(block: Block, holder: HTMLElement, sourceBlock: Block, clientX: number): NestedLine | null {
    const content = holder.querySelector(`:scope > [${DATA_ATTR.elementContent}]`);

    if (!(content instanceof HTMLElement)) {
      return null;
    }

    const isRtl = getElementDirection(content) === 'rtl';
    const line = block.name === 'quote' ? this.intoQuoteLine(holder, isRtl) : this.childSlotLine(block, content, sourceBlock, isRtl);

    if (line === null) {
      return null;
    }

    const inBand = isRtl
      ? clientX >= line.left && clientX <= line.right + DRAG_CONFIG.lineBandReach
      : clientX >= line.left - DRAG_CONFIG.lineBandReach && clientX <= line.right;

    return inBand ? line : null;
  }

  /**
   * Where the line nested under a list row or quote takes over from the line
   * above: halfway between the two. A raised child line sits 6px over the
   * holder's bottom; any other child line sits 1px over the root line, as
   * Notion's. The into-quote line sits on the empty children slot's top
   * (Notion r12: it shows from +17 of a 40px quote, its line at +32).
   */
  private nestedLineSplit(block: Block, holder: HTMLElement, box: { top: number; bottom: number }, middle: number, line: NestedLine): number {
    if (block.name === 'list' && raisesChildSlot(holder)) {
      return (box.top + holder.getBoundingClientRect().bottom - DRAG_CONFIG.childSlotRise) / 2;
    }

    if (line.top !== undefined) {
      return (box.top + line.top) / 2;
    }

    return middle - NESTED_LINE_LEAD;
  }

  /** A childless quote's into-quote line: from 6px out of its children slot's start to the slot's end (one nested step in). */
  private intoQuoteLine(holder: HTMLElement, isRtl: boolean): NestedLine | null {
    const slot = findOwn(holder, `[${DATA_ATTR.nestedBlocks}]`);
    const rect = slot instanceof HTMLElement ? slot.getBoundingClientRect() : null;

    if (rect === null || rect.width === 0) {
      return null;
    }

    return isRtl
      ? { left: rect.left, right: rect.right + DRAG_CONFIG.blockBoxOutset, top: rect.top }
      : { left: rect.left - DRAG_CONFIG.blockBoxOutset, right: rect.right, top: rect.top };
  }

  /** A list row's child slot line, or null where nothing may nest under it. */
  private childSlotLine(block: Block, content: HTMLElement, sourceBlock: Block, isRtl: boolean): NestedLine | null {
    const own = getListItemDepth(block);

    if (block.name !== 'list' || own === null) {
      return null;
    }

    const child = Math.min(own + 1, this.calculateTargetDepth(block, 'bottom', sourceBlock, isRtl ? -Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER));

    if (child <= own) {
      return null;
    }

    const step = getListItemDepth(sourceBlock) !== null ? INDENT_PER_LEVEL : this.blockIndentStep;
    const box = content.getBoundingClientRect();
    const outset = DRAG_CONFIG.blockBoxOutset;

    return isRtl
      ? { left: box.left, right: box.right + outset - child * step }
      : { left: box.left - outset + child * step, right: box.right };
  }

  /**
   * The container right above `block` in its own list (a callout, quote or
   * toggle) when `previous`, the block just before it, is inside that container.
   */
  private siblingContainerAbove(block: Block, previous: Block): Block | null {
    const sibling = nearestChildBefore(this.blockManager.blocks, block.parentId, this.blockManager.getBlockIndex(block));

    if (sibling === undefined || sibling === previous || this.dragged.has(sibling) || !sibling.holder.contains(previous.holder)) {
      return null;
    }

    return sibling;
  }

  /**
   * Notion's copy drag (Alt held) takes the dragged block's own area as the slot
   * right above it: "copy above me". Without Alt that area is dead.
   * @param clientX - pointer x
   * @param clientY - pointer y
   * @returns the slot above the top dragged block, or null off the dragged blocks
   */
  public ownSlotTarget(clientX: number, clientY: number): DropTarget | null {
    if (!this.isOnDraggedBlock(clientX, clientY)) {
      return null;
    }

    const top = this.sourceBlocks.reduce<Block | undefined>((first, block) => (
      first === undefined || this.blockManager.getBlockIndex(block) < this.blockManager.getBlockIndex(first) ? block : first
    ), undefined);

    return top === undefined ? null : { block: top, edge: 'top', depth: getBlockNestingDepth(top) ?? 0, parentId: top.parentId };
  }

  /**
   * Whether the pointer is on a dragged block's holder. Notion offers no slot
   * there, also where a neighbour's holder overlaps it (list rows do).
   */
  private isOnDraggedBlock(clientX: number, clientY: number): boolean {
    return this.draggedNear(clientX, clientY).some((block) => {
      const rect = block.holder.getBoundingClientRect();

      if (rect.height === 0 || clientX < rect.left || clientX > rect.right) {
        return false;
      }

      const { top, bottom } = this.blockBoxY(block.holder, rect);

      // Notion counts the bottom edge as on the block.
      return clientY >= top && clientY <= bottom;
    });
  }

  /** The dragged blocks a height can be on: all of them when they are few. */
  private draggedNear(clientX: number, clientY: number): Block[] {
    if (this.sourceBlocks.length <= FEW_BLOCKS) {
      return this.sourceBlocks;
    }

    const { blocks } = this.blockManager;
    const { from, to } = blocksBetween(blocks, clientY, clientY);

    const near = blocks.slice(from, to).filter(block => this.dragged.has(block));

    if (this.isLevelWithHiddenCells(near, clientX)) {
      return near;
    }

    const outside = new Set(outsideCells(near));

    // A dragged table stands for the blocks in its cells.
    return near.filter(block => outside.has(block) || !this.isInDraggedParent(block));
  }

  private isInDraggedParent(block: Block): boolean {
    const parent = block.parentId === null ? undefined : this.blockManager.getBlockById(block.parentId);

    return parent !== undefined && this.dragged.has(parent) && parent.holder.contains(block.holder);
  }

  /**
   * Whether a position is beside a table but on the part of its grid that is
   * scrolled out of sight. Only there can a cell reach what its table does not.
   */
  private isLevelWithHiddenCells(near: readonly Block[], clientX: number): boolean {
    return outsideCells(near.filter(block => block.name === 'table')).some(({ holder }) => {
      const box = holder.getBoundingClientRect();

      if (clientX >= box.left && clientX <= box.right) {
        return false;
      }

      const grid = tableGridRect(holder);

      return grid !== null && clientX >= grid.left && clientX <= grid.right;
    });
  }

  /** The blocks in table cells at a point, also under a dragged row that lies over them. */
  private cellBlocksAt(near: readonly Block[], clientX: number, clientY: number): Block[] {
    const outside = new Set(outsideCells(near));

    if (outside.size === near.length) {
      return [];
    }

    if (this.isLevelWithHiddenCells(near, clientX)) {
      return near.filter(block => !outside.has(block));
    }

    const holders = new Set(document.elementsFromPoint(clientX, clientY)
      .map(element => element.closest(createSelector(DATA_ATTR.element))));

    return near.filter(block => !outside.has(block) && holders.has(block.holder));
  }

  /**
   * A touch drop splits a block by its own height, so where the next holder
   * overlaps the block above (list rows, toggles), the pointer is still on the
   * block above. A mouse drop keeps the hit: its halves already agree there.
   */
  private onOverlappedBlock(
    resolved: { block: Block | undefined; holder: HTMLElement | null },
    clientY: number
  ): { block: Block | undefined; holder: HTMLElement | null } {
    const hit = resolved.block;

    if (!this.touchDrag || hit === undefined) {
      return resolved;
    }

    const index = this.blockManager.getBlockIndex(hit);
    const above = index > 0 ? this.blockManager.getBlockByIndex(index - 1) : undefined;

    if (above === undefined || this.dragged.has(above) || above.parentId !== hit.parentId || clientY >= above.holder.getBoundingClientRect().bottom) {
      return resolved;
    }

    return { block: above, holder: above.holder };
  }

  /**
   * A dragged list row's holder overlaps the row above it. Where the hit lands
   * on the dragged holder but outside its row, the pointer is on the row above.
   */
  private besideDraggedRow(
    resolved: { block: Block | undefined; holder: HTMLElement | null },
    sourceBlock: Block,
    clientX: number,
    clientY: number
  ): { block: Block | undefined; holder: HTMLElement | null } {
    const hit = resolved.block;

    if (hit === undefined || (hit !== sourceBlock && !this.dragged.has(hit)) || this.isOnDraggedBlock(clientX, clientY)) {
      return resolved;
    }

    const { blocks } = this.blockManager;
    const { from, to } = blocksBetween(blocks, clientY, clientY);
    const near = blocks.slice(from, to);
    const under = [...outsideCells(near), ...this.cellBlocksAt(near, clientX, clientY)]
      .filter(block => block !== sourceBlock && !this.dragged.has(block))
      .map(block => ({ block, rect: block.holder.getBoundingClientRect() }))
      .filter(({ rect }) => rect.height > 0 && clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY < rect.bottom)
      .reduce<MeasuredBlock | null>((best, entry) => (best === null || entry.rect.height < best.rect.height ? entry : best), null);

    return under === null ? resolved : { block: under.block, holder: under.block.holder };
  }

  /**
   * A block box's top and bottom: the holder less the selection plate's pulls.
   * By a list sibling it stops at the seam, so overlapping list rows do not
   * share it (main.css "Block selection").
   */
  private blockBoxY(holder: HTMLElement, holderRect: DOMRect): { top: number; bottom: number } {
    const style = getComputedStyle(holder);
    const pull = (name: string): number => parseFloat(style.getPropertyValue(name)) || 0;

    return { top: holderRect.top + pull('--_blok-plate-pull-top'), bottom: holderRect.bottom - pull('--_blok-plate-pull-bottom') };
  }

  /** Whether the holder is an open toggle heading, of any level. */
  private isOpenToggleHeading(holder: HTMLElement): boolean {
    return findOwn(holder, `[data-blok-toggle-open="true"][${DATA_ATTR.headingLevel}]`) !== null;
  }

  /**
   * Whether the block is a callout's first child. Notion's callout owns its
   * first line, so a drop never lands above it inside the card: the slot
   * there is after it.
   */
  private isFramedTitle(block: Block): boolean {
    const parent = block.parentId === null ? undefined : this.blockManager.getBlockById(block.parentId);

    if (parent === undefined || !parent.holder.contains(block.holder) || findOwn(parent.holder, `[${DATA_ATTR.frameSpans}]`) === null) {
      return false;
    }

    return firstShownNestedChild(parent) === block.holder;
  }

  /**
   * Where a container's children take the pointer. A callout's title row keeps
   * its top DRAG_CONFIG.calloutTitleTopBand px for the slot before the callout:
   * Notion's first child block starts that far into the row.
   */
  private childrenTop(container: Block, firstChild: HTMLElement): number {
    const top = firstChild.getBoundingClientRect().top;

    return container.name === 'callout' ? top + DRAG_CONFIG.calloutTitleTopBand : top;
  }

  /** The callout whose title row's top band holds the pointer over its first child, or null. */
  private calloutOverTitleTop(block: Block, clientY: number): Block | null {
    const parent = block.parentId === null ? undefined : this.blockManager.getBlockById(block.parentId);

    if (parent === undefined || parent.name !== 'callout' || !this.isFramedTitle(block)) {
      return null;
    }

    return clientY < this.childrenTop(parent, block.holder) ? parent : null;
  }

  /** Whether the pointer is in a closed toggle's onto band (see determineDropTarget). */
  private inOntoBand(holder: HTMLElement, holderRect: DOMRect, clientY: number, topBand: number = DRAG_CONFIG.ontoTopBand): boolean {
    const { top, bottom } = this.blockBoxY(holder, holderRect);

    return clientY > top + topBand && clientY < bottom - DRAG_CONFIG.ontoBottomBand;
  }

  /**
   * A pointer on a container's holder, level with its shown children: the
   * child above the pointer takes it (its side zone, the way out, or the slot
   * under it). Null when the pointer is on the container's own line.
   */
  private childrenAreaTarget(
    targetBlock: Block,
    blockHolder: HTMLElement,
    clientX: number,
    clientY: number,
    sourceBlock: Block,
    elementUnderCursor: Element
  ): DropTarget | null {
    const firstChild = firstShownNestedChild(targetBlock);
    const holderRect = blockHolder.getBoundingClientRect();

    if (firstChild === null || clientY < this.childrenTop(targetBlock, firstChild) || clientY > holderRect.bottom) {
      return null;
    }

    // A callout's card pads its children: Notion's own bottom slot holds its last
    // 10px, below its last child.
    if (clientY > holderRect.bottom - DRAG_CONFIG.framedAfterBand && findOwn(blockHolder, `[${DATA_ATTR.frameSpans}]`) !== null) {
      const lastChild = this.lastShownChild(targetBlock, blockHolder);

      if (lastChild === undefined || clientY > lastChild.holder.getBoundingClientRect().bottom) {
        return { block: targetBlock, edge: 'bottom', depth: 0, parentId: targetBlock.parentId, after: true };
      }
    }

    // Notion: an open toggle heading's last px, under its last child, drop after it.
    if (clientY > holderRect.bottom - DRAG_CONFIG.toggleHeadingAfterBand && this.isOpenToggleHeading(blockHolder)) {
      return { block: targetBlock, edge: 'bottom', depth: 0, parentId: targetBlock.parentId, after: true };
    }

    const content = blockHolder.querySelector('[data-blok-element-content]');
    const box = (content instanceof HTMLElement ? content : blockHolder).getBoundingClientRect();
    const above = this.lastShownChild(targetBlock, blockHolder, rect => rect.top <= clientY);

    // Past a callout's or quote's own box the pointer is beside the whole
    // container (Notion). A toggle's children keep the margin beside them.
    if (!isToggleBlock(targetBlock)) {
      if (clientX > box.right + DRAG_CONFIG.blockBoxOutset) {
        return null;
      }

      const beside = above === undefined ? null : this.besideChildrenTarget(targetBlock, box, above, clientX, clientY);

      if (beside !== undefined) {
        return beside;
      }
    }

    if (above === undefined || this.dragged.has(above)) {
      return null;
    }

    // Under a last child that is an open toggle heading, the zone after it
    // holds down to this heading's own band, so it never flips back inside it.
    if (this.isOpenToggleHeading(blockHolder) && this.isOpenToggleHeading(above.holder) && clientY > above.holder.getBoundingClientRect().bottom) {
      return { block: above, edge: 'bottom', depth: 0, parentId: above.parentId, after: true };
    }

    return this.determineHorizontalTarget(above, above.holder, clientX, clientY)
      ?? (holderRect.height >= DRAG_CONFIG.gutterTallHolder ? this.upperRowSlot(above, clientX, clientY, sourceBlock, elementUnderCursor) : null)
      ?? this.containerExitTarget(above, above.holder, clientX, clientY, false, sourceBlock, elementUnderCursor)
      ?? this.resolveToggleNesting({ block: above, edge: 'bottom', depth: this.calculateTargetDepth(above, 'bottom', sourceBlock, clientX, clientY), parentId: null }, elementUnderCursor);
  }

  /**
   * Beside a one-line row, in its upper part: the slot above it, split as over
   * the row itself, at its middle (Notion r10, x 260: 25% and 50% above, 75%
   * below; r12: a short block flips one px past its middle).
   * Null below the split, on a tall row, and on a callout's first line.
   */
  private upperRowSlot(row: Block, clientX: number, clientY: number, sourceBlock: Block, elementUnderCursor: Element): DropTarget | null {
    const rect = row.holder.getBoundingClientRect();
    const upper = clientY <= rect.top + rect.height / 2;

    if (rect.height > DRAG_CONFIG.tallBlock || !upper || this.isFramedTitle(row)) {
      return null;
    }

    return this.slotUnderBlockAbove(row, sourceBlock, clientX, clientY, elementUnderCursor)
      ?? this.resolveToggleNesting({ block: row, edge: 'top', depth: this.calculateTargetDepth(row, 'top', sourceBlock, clientX, clientY), parentId: null }, elementUnderCursor);
  }

  /**
   * Left of a callout's or quote's children. Notion takes the line nearest the
   * pointer, then keeps it only if the pointer is in its x band (from 30px left
   * of its block box). Under a quote's last child that line and the quote's own
   * bottom line coincide, so the quote's band (after the quote) still holds; a
   * callout's card pads its children, so its bottom line is not there. With no
   * line left, the side zone beside the container takes the pointer.
   * @returns a target, null for none, or undefined to go on as for any child
   */
  private besideChildrenTarget(
    container: Block,
    box: DOMRect,
    above: Block,
    clientX: number,
    clientY: number
  ): DropTarget | null | undefined {
    const isRtl = getElementDirection(container.holder) === 'rtl';
    const childContent = above.holder.querySelector('[data-blok-element-content]');
    const childRect = (childContent instanceof HTMLElement ? childContent : above.holder).getBoundingClientRect();
    const fromChild = isRtl ? clientX - childRect.right - DRAG_CONFIG.blockBoxOutset : childRect.left - DRAG_CONFIG.blockBoxOutset - clientX;
    const fromBox = isRtl ? clientX - box.right - DRAG_CONFIG.blockBoxOutset : box.left - DRAG_CONFIG.blockBoxOutset - clientX;

    if (fromChild <= DRAG_CONFIG.sideLineReach) {
      return undefined;
    }

    const aboveRect = above.holder.getBoundingClientRect();
    const underLast = this.lastShownChild(container) === above && clientY > aboveRect.top + aboveRect.height / 2;
    const framed = findOwn(container.holder, `[${DATA_ATTR.frameSpans}]`) !== null;
    if (underLast && !framed && fromBox <= DRAG_CONFIG.sideLineReach) {
      return { block: container, edge: 'bottom', depth: 0, parentId: container.parentId, after: true };
    }

    return this.containerSideTarget(container, isRtl ? 'right' : 'left');
  }

  /** A side drop beside a whole container, where Notion offers one. */
  private containerSideTarget(container: Block, edge: 'left' | 'right'): DropTarget | null {
    const parent = container.parentId === null ? undefined : this.blockManager.getBlockById(container.parentId);
    const takesSide = parent === undefined || parent.name === 'column' || isToggleBlock(parent);

    if (!takesSide || this.touchDrag || !this.isColumnsEnabled() || window.innerWidth <= MOBILE_SCREEN_BREAKPOINT || !blockHasContent(container, this.blockManager.blocks)) {
      return null;
    }

    return { block: container, edge, depth: 0, parentId: this.findEnclosingColumnId(container) };
  }

  /**
   * The outermost ancestor whose holder wraps this block's holder, or the
   * block itself. Columns are layout, so the walk stops below them.
   * @param block - the block to start from
   */
  private outermostContainerOf(block: Block): Block {
    const parent = block.parentId === null ? undefined : this.blockManager.getBlockById(block.parentId);

    if (parent === undefined || parent.name === 'column' || !parent.holder.contains(block.holder)) {
      return block;
    }

    return this.outermostContainerOf(parent);
  }

  /**
   * Notion's way out of a container: at the bottom of its last shown child,
   * a pointer left of that child's start drops after the container instead.
   * Under the last child of open toggles, see toggleChainTarget.
   * @param targetBlock - the hovered block
   * @param blockHolder - its holder
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   * @param isTopHalf - whether the pointer is in the block's top half
   * @param sourceBlock - the dragged block
   * @param elementUnderCursor - the element under the pointer
   * @returns an "after the container" target, or null
   */
  private containerExitTarget(
    targetBlock: Block,
    blockHolder: HTMLElement,
    clientX: number,
    clientY: number,
    isTopHalf: boolean,
    sourceBlock: Block,
    elementUnderCursor: Element
  ): DropTarget | null {
    const parent = targetBlock.parentId === null ? undefined : this.blockManager.getBlockById(targetBlock.parentId);

    // A callout's card pads its children: its bottom line is not beside them (Notion).
    if (isTopHalf || parent === undefined || !parent.holder.contains(blockHolder) || findOwn(parent.holder, `[${DATA_ATTR.frameSpans}]`) !== null) {
      return null;
    }

    if (this.lastShownChild(parent) !== targetBlock) {
      return null;
    }

    const chain = this.toggleChainTarget(targetBlock, clientX, clientY, sourceBlock, elementUnderCursor);

    if (chain !== undefined) {
      return chain;
    }

    const content = blockHolder.querySelector('[data-blok-element-content]');
    const childStart = (content instanceof HTMLElement ? content : blockHolder).getBoundingClientRect().left;

    if (clientX >= childStart) {
      return null;
    }

    return { block: parent, edge: 'bottom', depth: 0, parentId: parent.parentId, after: true };
  }

  /** The last child of a container that shows inside its holder and passes `test`, if any. */
  private lastShownChild(container: Block, holder: HTMLElement = container.holder, test: (rect: DOMRect) => boolean = () => true): Block | undefined {
    return this.lastChildWhere(container, (child) => {
      const rect = holder.contains(child.holder) ? child.holder.getBoundingClientRect() : null;

      return rect !== null && rect.height > 0 && test(rect);
    });
  }

  /** The last child, in document order, that passes `test`. Looks from the end, so it measures few children. */
  private lastChildWhere(container: Block, test: (child: Block) => boolean): Block | undefined {
    const children = childrenIn(this.blockManager.blocks, container.id);
    const cursor = { index: children.length - 1 };

    while (cursor.index >= 0 && !test(children[cursor.index])) {
      cursor.index--;
    }

    return cursor.index < 0 ? undefined : children[cursor.index];
  }

  /**
   * Under the last child of open toggles, Notion (r6 items 11, 12) offers one
   * level per line, picked by x:
   * - each level holds x from its line's start to its line's end; a deeper
   *   line starts 32px further in and ends 6px further in;
   * - the outermost toggle's own level holds from 2px into its box, so only
   *   the gutter leaves it (after the outermost toggle);
   * - past the outermost level's end: the child's side bar.
   * Columns keep the single step out.
   * @returns a target, null for the child's own bottom slot, or undefined when not under such a chain
   */
  private toggleChainTarget(
    hovered: Block,
    clientX: number,
    clientY: number,
    sourceBlock: Block,
    elementUnderCursor: Element
  ): DropTarget | null | undefined {
    // Below the last row, in the space that closes the toggles, the row is still that last row.
    const row = this.deepestLastRow(this.rowAt(hovered, clientY));
    const chain = toggleChain(row, id => this.blockManager.getBlockById(id), block => this.lastShownChild(block));
    const outermost = chain[chain.length - 1];

    // Only level with the last row or below it: a toggle's own title keeps its slots.
    if (outermost === undefined || clientY < row.holder.getBoundingClientRect().top || outermost.holder.closest('[data-blok-columns]') !== null) {
      return undefined;
    }

    const isRtl = getElementDirection(row.holder) === 'rtl';
    const box = (block: Block): { start: number; end: number } => {
      const content = block.holder.querySelector('[data-blok-element-content]');
      const rect = (content instanceof HTMLElement ? content : block.holder).getBoundingClientRect();

      return isRtl
        ? { start: -rect.right - DRAG_CONFIG.blockBoxOutset, end: -rect.left + DRAG_CONFIG.blockBoxOutset }
        : { start: rect.left - DRAG_CONFIG.blockBoxOutset, end: rect.right + DRAG_CONFIG.blockBoxOutset };
    };
    const x = isRtl ? -clientX : clientX;
    const outer = box(outermost);
    // Level i: 0 stays after the row, i > 0 drops after chain[i - 1].
    const levels = [row, ...chain];
    const k = chain.length;

    // Below the last row Notion takes the nearer line: the last row's, or the one
    // after the outermost toggle, at any x. On the middle, the outer one.
    const rowBottom = row.holder.getBoundingClientRect().bottom;
    // A toggle heading keeps its rows down to its bottom, as on main and in Notion's walk.
    const plainToggle = outermost.name === 'toggle';

    if (plainToggle && clientY >= (rowBottom + outermost.holder.getBoundingClientRect().bottom) / 2 && clientY > rowBottom) {
      return this.chainLevelTarget(levels, k, clientX, clientY, sourceBlock, elementUnderCursor, hovered);
    }
    const reaches = (i: number): boolean => x >= box(levels[i]).start && x <= outer.end - (k - i) * NEST_END_STEP;
    const deepest = levels.slice(0, k).findIndex((_, i) => reaches(i));
    const at = (level: number): DropTarget | null => this.chainLevelTarget(levels, level, clientX, clientY, sourceBlock, elementUnderCursor, hovered);

    if (deepest !== -1) {
      return at(deepest);
    }

    // A toggle that closes up on its last row keeps its level only from that level's line.
    const levelStart = closesUpOnLastRow(outermost, row) ? box(levels[k - 1]).start : outer.start + HALO_INSET_X;

    if (x < levelStart) {
      return at(k);
    }

    // Past a toggle heading's inside: the line after it, up to its box's end (Notion r7, D and E).
    if (!plainToggle && x > outer.end - NEST_END_STEP) {
      return x < outer.end ? at(k) : undefined;
    }

    // Past the outermost level's end: the row's side bar, where a column may go.
    const besideRow = x > outer.end - NEST_END_STEP && this.sideDropsAllowed(clientX) && blockHasContent(row, this.blockManager.blocks);

    return besideRow
      ? { block: row, edge: isRtl ? 'left' : 'right', depth: 0, parentId: this.findEnclosingColumnId(row) }
      : at(k - 1);
  }

  /** The row under the pointer: down through open toggles to the last shown child level with it. */
  private rowAt(block: Block, clientY: number): Block {
    const last = isOpenToggleBlock(block) ? this.lastShownChild(block) : undefined;
    const rect = last?.holder.getBoundingClientRect();

    return last === undefined || rect === undefined || clientY < rect.top || clientY > rect.bottom ? block : this.rowAt(last, clientY);
  }

  /** A block's deepest last shown row, through open toggles. */
  private deepestLastRow(block: Block): Block {
    const last = isOpenToggleBlock(block) ? this.lastShownChild(block) : undefined;

    return last === undefined ? block : this.deepestLastRow(last);
  }

  private chainLevelTarget(
    levels: Block[],
    level: number,
    clientX: number,
    clientY: number,
    sourceBlock: Block,
    elementUnderCursor: Element,
    hovered: Block
  ): DropTarget | null {
    const row = levels[0];

    if (level > 0) {
      const container = levels[level];

      return { block: container, edge: 'bottom', depth: 0, parentId: container.parentId, after: true };
    }

    // The hovered row's own bottom slot is the caller's to build.
    return row === hovered
      ? null
      : this.resolveToggleNesting({ block: row, edge: 'bottom', depth: this.calculateTargetDepth(row, 'bottom', sourceBlock, clientX, clientY), parentId: null }, elementUnderCursor);
  }

  /**
   * Detects a horizontal (side) drop near the left/right edge of the target.
   *
   * Returns a DropTarget with edge 'left' or 'right' when the cursor is level
   * with the block and outside its content box: more than 30px left of it or
   * past its right edge, up to 200px out (Notion's zones, see outsideSideEdge).
   * Inside the box it falls through to top/bottom.
   * Side-drops are disabled below 651px (columns stack) and for container blocks
   * (column / column_list), which are never drop targets.
   *
   * @param targetBlock - The resolved target block
   * @param blockHolder - The target block's holder element
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   * @returns A horizontal DropTarget, or null to fall through to top/bottom logic
   */
  private determineHorizontalTarget(
    targetBlock: Block,
    blockHolder: HTMLElement,
    clientX: number,
    clientY: number
  ): DropTarget | null {
    // Notion never offers a side bar beside a database.
    if (!this.sideDropsAllowed(clientX) || targetBlock.name === 'database') {
      return null;
    }

    // A drop in the OUTER editor margin beside a whole column_list resolves (via
    // elementFromPoint hitting the full-width container holder, not a narrow
    // column child, which only lives inside the content row) to the column_list
    // block itself. Treat the entire left/right margin as a new-column dropzone —
    // identical to a standalone block in an empty editor — so existing columns
    // get the SAME outer dropzone: far-left prepends a column at the row's start,
    // far-right appends one at its end.
    if (targetBlock.name === 'column_list') {
      return this.outerColumnListTarget(targetBlock, blockHolder, clientX, clientY);
    }

    // The column container itself is never a drop target.
    if (targetBlock.name === 'column') {
      return null;
    }

    // Measure side zones against the visible content box, not the holder. The
    // holder spans the full editor width (gutters included) while content is
    // centered/narrower, so holder-edge zones never sit where the user actually
    // drops. Fall back to the holder when no content element exists (test stubs,
    // tools without the standard wrapper).
    const contentEl = blockHolder.querySelector('[data-blok-element-content]');
    const rect = contentEl instanceof HTMLElement
      ? contentEl.getBoundingClientRect()
      : blockHolder.getBoundingClientRect();

    // A block INSIDE a column_list gives a SINGLE, unambiguous indicator over a
    // column body: it always falls through to a top/bottom reorder, which
    // reparents the dropped block INTO that column (resolveParentForDrop). The
    // ONLY side-drop (new column) that fires over a body is at the OUTER edge of
    // the whole row — the left edge of the first column or the right edge of the
    // last — which appends a column at the start/end. Between-column insertion is
    // the gutter separator's job (determineColumnGapTarget, runs first). Inner
    // body edges deliberately do NOT side-drop: they used to, which made the
    // indicator flip between a horizontal "stack in" line and a vertical "new
    // column" line as the cursor crossed a column boundary — read by users as
    // "two drop lines". This removes that flip.
    const columnsContainer = blockHolder.closest('[data-blok-columns]');

    if (columnsContainer instanceof HTMLElement) {
      const side = outsideSideEdge(rect, clientX, clientY, getElementDirection(blockHolder));

      // The inline-start edge fires only on the FIRST column, the inline-end
      // edge only on the LAST — the row's outer edges. A gap between columns
      // is the separator's job (determineColumnGapTarget).
      const direction = getElementDirection(columnsContainer);
      const isOuterEdge = (edge: 'left' | 'right'): boolean => logicalSide(edge, direction) === 'start'
        ? this.isFirstColumnChild(targetBlock)
        : this.isLastColumnChild(targetBlock);

      if (side !== null && isOuterEdge(side)) {
        return { block: targetBlock, edge: side, depth: 0, parentId: this.findEnclosingColumnId(targetBlock) };
      }

      return null;
    }

    // A new column needs something to sit beside: no columns next to an empty block.
    if (!blockHasContent(targetBlock, this.blockManager.blocks)) {
      return null;
    }

    // Standalone block (not in a column): Notion's side zones lie only outside
    // the block, over its full height. The line band runs from 30px left of the
    // block to its right edge; past that, up to 200px out, a side bar.
    // Across from the content box, but over the holder's whole height: a
    // heading's space above its text is in Notion's block box too.
    const direction = getElementDirection(blockHolder);
    const holderRect = blockHolder.getBoundingClientRect();
    const outermost = this.outermostContainerOf(targetBlock);
    const outerContent = outermost.holder.querySelector('[data-blok-element-content]');
    const outerRect = (outerContent instanceof HTMLElement ? outerContent : outermost.holder).getBoundingClientRect();
    // A toggle's child row ends one nest step in from the toggle's box (Notion: bar from 1090).
    const inToggle = this.isToggleChildRow(targetBlock, outermost);
    const left = inToggle && direction === 'rtl' ? Math.max(rect.left, outerRect.left + NEST_END_STEP) : rect.left;
    const right = inToggle && direction !== 'rtl' ? Math.min(rect.right, outerRect.right - NEST_END_STEP) : rect.right;
    const edge = outsideSideEdge(new DOMRect(left, holderRect.top, right - left, holderRect.height), clientX, clientY, direction);

    if (edge === null) {
      return null;
    }

    // The inline-start side of a block inside a container is the container's
    // way out (see containerExitTarget) and, further out, the outermost
    // container's side.
    if (logicalSide(edge, direction) === 'start' && outermost !== targetBlock) {
      return outsideSideEdge(outerRect, clientX, clientY, direction, DRAG_CONFIG.containerSideReach) === edge && blockHasContent(outermost, this.blockManager.blocks)
        ? { block: outermost, edge, depth: 0, parentId: this.findEnclosingColumnId(outermost) }
        : null;
    }

    // Notion's side of a flat nested child (a list item's child, an indented
    // paragraph) is its root parent's: the column takes the whole subtree.
    const root = this.flatRootOf(targetBlock);

    return {
      block: root,
      edge,
      depth: 0,
      parentId: this.findEnclosingColumnId(root),
    };
  }

  /** The block a flat child hangs from: up through parents whose holder does not wrap it. */
  private flatRootOf(block: Block, seen: Set<string> = new Set()): Block {
    const parent = block.parentId === null ? undefined : this.blockManager.getBlockById(block.parentId);

    if (parent === undefined || seen.has(parent.id) || LAYOUT_TOOLS.has(parent.name) || parent.holder.contains(block.holder)) {
      return block;
    }

    return this.flatRootOf(parent, seen.add(block.id));
  }

  /**
   * Whether a side (new column) drop can show at all: the columns tool is on,
   * the layout is wide enough, and the pointer moved sideways from the press.
   */
  private sideDropsAllowed(clientX: number): boolean {
    // Without the columns tool there is no layout to create — a side-drop would
    // show a vertical "new column" indicator the editor cannot honour.
    // Columns stack below 651px — no side-by-side layout.
    // The drag handle sits inside the left side zone, so without the sideways
    // travel a plain vertical drag from the handle would always make a column.
    return !this.touchDrag
      && this.isColumnsEnabled()
      && window.innerWidth > MOBILE_SCREEN_BREAKPOINT
      && (this.dragOriginX === null || Math.abs(clientX - this.dragOriginX) >= DRAG_CONFIG.sideDropMinDisplacement);
  }

  /**
   * Notion's band on a tall block (r12): from its middle + 20 (a picture: 125px
   * down) to its bottom line. Within 200px of an edge the side bar shows; in
   * between, the line under the next block, and the drop lands after it. On a
   * picture mid-width shows nothing until `pictureNextLineReach` from its bottom.
   * Undefined off the band, so the top/bottom split decides.
   */
  private tallBlockBandTarget(
    block: Block,
    holder: HTMLElement,
    holderRect: DOMRect,
    clientX: number,
    clientY: number,
    elementUnderCursor: Element
  ): DropTarget | null | undefined {
    const parent = block.parentId === null ? undefined : this.blockManager.getBlockById(block.parentId);
    const takesSide = parent === undefined || isToggleBlock(parent);

    if (!takesSide || this.touchDrag || block.name === 'table' || block.name === 'column_list' || block.name === 'database' || firstShownNestedChild(block) !== null) {
      return undefined;
    }

    const isPicture = block.name === 'image';
    // A picture's band is counted from the holder's top: Notion's image bar starts 125.8 down it.
    const top = holderRect.top + (isPicture ? DRAG_CONFIG.aboveFirstReach : holderRect.height / 2 + DRAG_CONFIG.tallBandPastMiddle);
    const end = holderRect.bottom - DRAG_CONFIG.tallBlockEdgeBand;

    if (holderRect.height <= DRAG_CONFIG.tallBlock || clientY <= top || clientY >= end) {
      return undefined;
    }

    if (this.sideDropsAllowed(clientX)) {
      const content = holder.querySelector('[data-blok-element-content]');
      const box = (content instanceof HTMLElement ? content : holder).getBoundingClientRect();
      const fromLeft = Math.abs(clientX - (box.left - DRAG_CONFIG.blockBoxOutset));
      const fromRight = Math.abs(clientX - (box.right + DRAG_CONFIG.blockBoxOutset));

      // USER rule: columns only beside content.
      if (Math.min(fromLeft, fromRight) <= DRAG_CONFIG.sideReach && blockHasContent(block, this.blockManager.blocks)) {
        return { block, edge: fromLeft <= fromRight ? 'left' : 'right', depth: 0, parentId: this.findEnclosingColumnId(block) };
      }
    }

    // A block that takes an onto drop keeps it mid-width (Notion not measured on a tall one).
    if (this.takesOntoDrop(block)) {
      return undefined;
    }

    const underNext = this.lineUnderNextBlock(block, elementUnderCursor);

    // Without a line under the next block the whole band falls back to the split.
    if (underNext !== undefined && isPicture && clientY < holderRect.bottom - DRAG_CONFIG.pictureNextLineReach) {
      return null;
    }

    return underNext;
  }

  /** Whether the block takes an onto drop: a closed toggle with children, or a page block. */
  private takesOntoDrop(block: Block): boolean {
    return ownPageId(block) !== null || this.isClosedToggleWithChildren(block);
  }

  private isClosedToggleWithChildren(block: Block): boolean {
    return isCollapsedToggleBlock(block)
      && (block.contentIds.length > 0 || childrenIn(this.blockManager.blocks, block.id).length > 0);
  }

  /**
   * The slot after the block after `block`, drawn as the line under it.
   * Undefined where Notion was not measured or the drop would change nothing:
   * no next sibling, the next one is dragged, or it has flat children.
   */
  private lineUnderNextBlock(block: Block, elementUnderCursor: Element): DropTarget | undefined {
    const next = this.siblingAfter(block);

    if (next === null || this.dragged.has(next) || this.lastDescendant(next) !== null) {
      return undefined;
    }

    return takesDropAsFirstChild(next)
      ? { block: next, edge: 'bottom', depth: 0, parentId: next.parentId, after: true }
      : this.resolveToggleNesting({ block: next, edge: 'bottom', depth: 0, parentId: null }, elementUnderCursor);
  }

  /**
   * A table's side bar from anywhere on its grid, and below it down to its
   * bottom band: left of the grid's middle on the left, else on the right.
   * Null off the grid, or when side drops cannot show.
   */
  private tableGridTarget(tableBlock: Block, clientX: number, clientY: number): DropTarget | null {
    const grid = tableGridRect(tableBlock.holder);
    // Below the grid the bar holds down to the table's bottom band, as on any tall block.
    const barBottom = grid === null ? 0 : Math.max(grid.bottom, tableBlock.holder.getBoundingClientRect().bottom - DRAG_CONFIG.tallBlockEdgeBand);

    if (grid === null || clientY < grid.top || clientY >= barBottom || clientX < grid.left || clientX > grid.right) {
      return null;
    }

    if (!this.isColumnsEnabled() || window.innerWidth <= MOBILE_SCREEN_BREAKPOINT) {
      return null;
    }

    const edge: 'left' | 'right' = clientX < grid.left + grid.width / 2 ? 'left' : 'right';

    return { block: tableBlock, edge, depth: 0, parentId: this.findEnclosingColumnId(tableBlock) };
  }

  /**
   * Side-drop detection for a drop that resolved to a whole column_list block —
   * i.e. the cursor is in the outer editor margin beside the row, where the
   * full-width container holder (not a narrow column child) sits under the
   * pointer. Uses the standalone-block outer zones (outsideSideEdge) on the
   * row's box, so the dropzone is the same whether or not columns already exist.
   *
   * An inline-start margin drop prepends a new column at the start of the row,
   * an inline-end margin drop appends one at the end. It does so by targeting
   * the first/last column's first child block with a 'left'/'right' edge and
   * that column's id as parentId — exactly the shape the row's inner outer-edge side-drop produces,
   * so handleColumnDrop routes both through addColumnToList. Returns null when
   * the row has no resolvable column child, or the cursor is not in a side
   * zone (→ top/bottom reorders the list).
   */
  private outerColumnListTarget(
    columnListBlock: Block,
    blockHolder: HTMLElement,
    clientX: number,
    clientY: number
  ): DropTarget | null {
    const contentEl = blockHolder.querySelector('[data-blok-element-content]');
    const rect = contentEl instanceof HTMLElement
      ? contentEl.getBoundingClientRect()
      : blockHolder.getBoundingClientRect();

    const edge = outsideSideEdge(rect, clientX, clientY, getElementDirection(blockHolder));

    if (edge === null) {
      return null;
    }

    const columns = childrenIn(this.blockManager.blocks, columnListBlock.id);
    const row = blockHolder.querySelector('[data-blok-columns]') ?? blockHolder;
    const column = logicalSide(edge, getElementDirection(row)) === 'start' ? columns[0] : columns[columns.length - 1];

    if (column === undefined) {
      return null;
    }

    const children = childrenIn(this.blockManager.blocks, column.id);

    if (children.length === 0) {
      return null;
    }

    return { block: children[0], edge, depth: 0, parentId: column.id };
  }

  /**
   * The column holder element that owns a block, or null if the block is not a
   * direct child of a column. Walks block holder → [data-blok-column] wrapper →
   * enclosing [data-blok-element] (the column's holder).
   */
  private columnHolderOf(targetBlock: Block): HTMLElement | null {
    const columnWrapper = targetBlock.holder.closest('[data-blok-column]');

    if (!(columnWrapper instanceof HTMLElement)) {
      return null;
    }

    const columnHolder = columnWrapper.closest(createSelector(DATA_ATTR.element));

    return columnHolder instanceof HTMLElement ? columnHolder : null;
  }

  /**
   * Whether a block sits in the FIRST column of its row — i.e. there is no
   * preceding sibling column holder (only separators / nothing before it). Used
   * to gate the left outer-edge side-drop so only the row's far-left edge spawns
   * a column at the start. False when the block is not in a column.
   */
  private isFirstColumnChild(targetBlock: Block): boolean {
    const columnHolder = this.columnHolderOf(targetBlock);

    return columnHolder !== null && this.previousColumnHolder(columnHolder) === null;
  }

  /**
   * Whether a block sits in the LAST column of its row — no following sibling
   * column holder. Gates the right outer-edge side-drop. False when not in a
   * column.
   */
  private isLastColumnChild(targetBlock: Block): boolean {
    const columnHolder = this.columnHolderOf(targetBlock);

    return columnHolder !== null && this.nextColumnHolder(columnHolder) === null;
  }

  /**
   * The next sibling column holder after `columnHolder` within a column_list,
   * skipping the resize separator that sits between columns. Null if none.
   */
  private nextColumnHolder(element: Element): HTMLElement | null {
    const sibling = element.nextElementSibling;

    if (sibling === null) {
      return null;
    }

    if (sibling instanceof HTMLElement && sibling.matches(createSelector(DATA_ATTR.element))) {
      return sibling;
    }

    return this.nextColumnHolder(sibling);
  }

  /**
   * The previous sibling column holder before `columnHolder` within a
   * column_list, skipping the resize separator. Null if none (the block is in
   * the first column).
   */
  private previousColumnHolder(element: Element): HTMLElement | null {
    const sibling = element.previousElementSibling;

    if (sibling === null) {
      return null;
    }

    if (sibling instanceof HTMLElement && sibling.matches(createSelector(DATA_ATTR.element))) {
      return sibling;
    }

    return this.previousColumnHolder(sibling);
  }

  /**
   * The first content block inside a column's holder element, or undefined when
   * the column has no resolvable child block.
   */
  private firstBlockInColumnHolder(columnHolder: HTMLElement): Block | undefined {
    const childHolder = columnHolder.querySelector(createSelector(DATA_ATTR.element));

    return childHolder instanceof HTMLElement
      ? blockAtHolder(this.blockManager.blocks, childHolder)
      : undefined;
  }

  /**
   * The LAST child block of a column, in document order, or undefined when the
   * column has no children. Uses the flat block list filtered by parentId rather
   * than the DOM — a column's children are contiguous and ordered there, and this
   * avoids the column's multi-level wrapper nesting (and nested grandchild blocks,
   * e.g. list items) confusing a DOM walk.
   */
  private lastChildOfColumn(columnBlock: Block): Block | undefined {
    return this.lastChildWhere(columnBlock, () => true);
  }

  /**
   * When a drop resolves to a column CONTAINER (the pointer is in the column's
   * body but not over any child block — i.e. the dead space below its content)
   * AND that space lies below the column's last child content, returns a
   * root-level drop below the enclosing column_list (bottom edge, no parent).
   *
   * This is the "below the columns" affordance: dropping in the empty lower area
   * of a column must place the block AFTER the whole column_list at page root,
   * never nest it inside the column. Returns null for a non-column target, a hit
   * that still sits over the column's content (a legitimate into-column reorder,
   * handled by {@link redirectColumnContainerTarget}), a column with no resolvable
   * column_list parent, or when the column_list is itself being dragged.
   */
  /**
   * A root-level drop below the column_list that owns `columnBlock` — bottom
   * edge, no parent — so `resolveParentForDrop` lands the block AFTER the whole
   * layout (page root, or the enclosing column when the list is itself nested).
   * Null when the column has no resolvable column_list parent or that list is
   * being dragged.
   */
  private columnListRootTarget(columnBlock: Block): DropTarget | null {
    const columnListId = columnBlock.parentId;
    const columnList = columnListId !== null
      ? this.blockManager.getBlockById(columnListId)
      : undefined;

    if (columnList === undefined || this.dragged.has(columnList)) {
      return null;
    }

    return { block: columnList, edge: 'bottom', depth: 0, parentId: null };
  }

  private belowColumnsRootTarget(block: Block, clientY: number): DropTarget | null {
    if (block.name !== 'column') {
      return null;
    }

    // Notion: the empty space under a short column extends that column, so a
    // column with blocks keeps the drop while the pointer is level with it. The
    // row's last 12px (and an empty column) are "after the columns".
    const row = block.holder.closest('[data-blok-columns]');
    const rowRect = row instanceof HTMLElement ? row.getBoundingClientRect() : null;
    const rowBottom = rowRect !== null && rowRect.height > 0 ? rowRect.bottom : block.holder.getBoundingClientRect().bottom;

    if (this.columnContentBottom(block) !== null && clientY <= rowBottom - DRAG_CONFIG.columnRowBottomBand) {
      return null;
    }

    return this.columnListRootTarget(block);
  }

  /**
   * Redirects a drop that resolved to a column CONTAINER block into the column
   * itself. The empty space below a column's blocks resolves (via closest) to the
   * column block, whose holder is a [data-blok-element]; a top/bottom drop there
   * shows a container-edge indicator and spawns a new column. Instead, anchor on
   * the column's LAST child with the caller's later top/bottom logic so the drop
   * appends INTO the column. Non-column targets, and columns with no usable child
   * (or whose last child is itself being dragged), pass through unchanged.
   */
  private redirectColumnContainerTarget(
    block: Block,
    holder: HTMLElement
  ): { block: Block; holder: HTMLElement } {
    if (block.name !== 'column') {
      return { block, holder };
    }

    const lastChild = this.lastChildOfColumn(block);

    if (lastChild === undefined || this.dragged.has(lastChild)) {
      return { block, holder };
    }

    return { block: lastChild, holder: lastChild.holder };
  }

  /**
   * Detects a drop on the inter-column gutter — a resize separator that divides
   * two columns — and routes it to a "between columns" side-drop.
   *
   * The separator's next sibling is the following column's holder. We target
   * that column's FIRST inner block with its inline-start edge so the integrator
   * inserts a new column BEFORE it (addColumnToList), i.e. between the two
   * columns the separator divides. Reusing a real child block keeps the indicator
   * and drop path identical to an inner-edge side-drop.
   *
   * Returns null (fall through to normal detection) when not on a separator, on a
   * stacked layout (< 651px, separators hidden), or the right column has no
   * resolvable child block.
   *
   * The separator spans the FULL row height, so its lower strip overlaps the
   * empty gap below whichever column is shorter. A drop there reads visually as
   * "the bottom of that column", not "between the columns" — so when clientY lies
   * in one column's dead gap (past its content but still beside the other's),
   * stack INTO that column instead of inserting a new one. Only when both columns
   * have content beside the cursor is it a true between-columns insertion.
   *
   * @param elementUnderCursor - Element directly under the cursor
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   * @returns A DropTarget (between-columns side-drop, or into-column stack), or null
   */
  private determineColumnGapTarget(elementUnderCursor: Element, clientX: number, clientY: number): DropTarget | null {
    // Columns stack below this breakpoint — separators are hidden, no gutter.
    if (window.innerWidth <= MOBILE_SCREEN_BREAKPOINT) {
      return null;
    }

    const resizer = elementUnderCursor.closest('[data-blok-column-resizer]');

    if (!(resizer instanceof HTMLElement)) {
      return null;
    }

    // The separator divides a left and a right column. If the cursor is in the
    // dead gap below the shorter one, redirect into it (stack at its end) rather
    // than between the two.
    const gapRoot = this.belowColumnGapRootTarget(resizer, clientY);

    if (gapRoot !== null) {
      return gapRoot;
    }

    // The separator sits between two column holders; the next one in reading
    // order is the side-drop target, via its first child block.
    const followingHolder = this.nextColumnHolder(resizer);
    const childBlock = followingHolder !== null
      ? this.firstBlockInColumnHolder(followingHolder)
      : undefined;

    if (childBlock === undefined || this.inColumnLineBand(resizer, childBlock, clientX)) {
      return null;
    }

    // Insert before that column: its inline-start side faces the separator.
    return {
      block: childBlock,
      edge: getElementDirection(resizer) === 'rtl' ? 'right' : 'left',
      depth: 0,
      parentId: this.findEnclosingColumnId(childBlock),
    };
  }

  /**
   * Whether a pointer over a separator is in a neighbour column's line band
   * (Notion): up to the left column's edge, or from 30px before the right one.
   * Only the strip between them is the new-column bar.
   */
  private inColumnLineBand(resizer: HTMLElement, rightChild: Block, clientX: number): boolean {
    const leftHolder = this.previousColumnHolder(resizer);
    const leftChild = leftHolder === null ? undefined : this.firstBlockInColumnHolder(leftHolder);
    const isRtl = getElementDirection(resizer) === 'rtl';
    // An unmeasured (zero-width) box has no band.
    const boxOf = (block: Block | undefined): DOMRect | null => {
      const content = block?.holder.querySelector('[data-blok-element-content]');
      const rect = block === undefined ? null : (content instanceof HTMLElement ? content : block.holder).getBoundingClientRect();

      return rect !== null && rect.width > 0 ? rect : null;
    };
    const right = boxOf(rightChild);
    const left = boxOf(leftChild);

    if (isRtl) {
      return clientX >= (left?.left ?? Infinity) || clientX <= (right === null ? -Infinity : right.right + DRAG_CONFIG.sideLineReach);
    }

    return clientX <= (left?.right ?? -Infinity) || clientX >= (right === null ? Infinity : right.left - DRAG_CONFIG.sideLineReach);
  }

  /**
   * The block in a column row that a pointer level with the row belongs to:
   * the child at the pointer's height in the column whose line band (its box,
   * from 30px before its inline start) holds the pointer, else the nearest
   * column. Null above the row, in its last 12px, or with no column children.
   */
  private columnRowChildAt(columnList: Block, clientX: number, clientY: number): Block | null {
    const row = columnList.holder.querySelector('[data-blok-columns]');
    const measuredRow = row instanceof HTMLElement ? row.getBoundingClientRect() : null;
    const rowRect = measuredRow !== null && measuredRow.height > 0 ? measuredRow : columnList.holder.getBoundingClientRect();

    if (clientY < rowRect.top || clientY > rowRect.bottom - DRAG_CONFIG.columnRowBottomBand) {
      return null;
    }

    const columns = childrenIn(this.blockManager.blocks, columnList.id)
      .filter(block => block.name === 'column')
      .map(column => ({ column, rect: column.holder.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width > 0);
    const isRtl = getElementDirection(columnList.holder) === 'rtl';
    const distance = ({ rect }: { rect: DOMRect }): number => {
      const start = isRtl ? rect.right + DRAG_CONFIG.sideLineReach : rect.left - DRAG_CONFIG.sideLineReach;
      const inBand = isRtl ? clientX <= start && clientX >= rect.left : clientX >= start && clientX <= rect.right;

      return inBand ? 0 : Math.min(Math.abs(clientX - rect.left), Math.abs(clientX - rect.right));
    };
    const nearest = columns.reduce<{ column: Block; rect: DOMRect } | null>(
      (best, entry) => (best === null || distance(entry) < distance(best) ? entry : best),
      null
    );

    if (nearest === null) {
      return null;
    }

    const children = childrenIn(this.blockManager.blocks, nearest.column.id)
      .filter(block => block.holder.getBoundingClientRect().height > 0);

    return children.find(child => clientY <= child.holder.getBoundingClientRect().bottom) ?? children[children.length - 1] ?? null;
  }

  /**
   * When the cursor sits on a separator but in the empty gap BELOW the shorter of
   * the two columns it divides (or below both), returns a root-level drop below
   * the enclosing column_list — the same "below the columns" affordance as the
   * column-body path ({@link belowColumnsRootTarget}), so a drop in this dead
   * strip lands after the whole layout instead of nesting into a column.
   *
   * The separator spans the FULL row height, so its lower strip overlaps the
   * empty area past whichever column is shorter. Only its UPPER portion — where
   * the cursor is beside BOTH columns' content — is a genuine between-columns
   * insertion; that case returns null so the caller falls back to the
   * between-columns side-drop. Returns null when either column is unresolvable.
   */
  private belowColumnGapRootTarget(resizer: HTMLElement, clientY: number): DropTarget | null {
    const leftHolder = this.previousColumnHolder(resizer);
    const rightHolder = this.nextColumnHolder(resizer);

    if (leftHolder === null || rightHolder === null) {
      return null;
    }

    const leftColumn = blockAtHolder(this.blockManager.blocks, leftHolder);
    const rightColumn = blockAtHolder(this.blockManager.blocks, rightHolder);

    if (leftColumn === undefined || rightColumn === undefined) {
      return null;
    }

    const leftBottom = this.columnContentBottom(leftColumn);
    const rightBottom = this.columnContentBottom(rightColumn);

    if (leftBottom === null || rightBottom === null) {
      return null;
    }

    // Below the shorter column's content (or below both) → the "below the
    // columns" dead strip → root. Beside both columns' content (clientY at or
    // above both bottoms) stays a between-columns insertion (null).
    if (clientY <= Math.min(leftBottom, rightBottom)) {
      return null;
    }

    return this.columnListRootTarget(leftColumn);
  }

  /**
   * The bottom of a column's content — the bottom of its last child's content box
   * (falling back to the child's holder). Null when the column has no last child.
   */
  private columnContentBottom(columnBlock: Block): number | null {
    const lastChild = this.lastChildOfColumn(columnBlock);

    if (lastChild === undefined) {
      return null;
    }

    const content = lastChild.holder.querySelector('[data-blok-element-content]');
    const rect = content instanceof HTMLElement
      ? content.getBoundingClientRect()
      : lastChild.holder.getBoundingClientRect();

    return rect.bottom;
  }

  /**
   * Walks up the parentId chain from a target block to find the nearest
   * ancestor block whose name is 'column'. Returns that column's id, or null
   * if the target is not inside a column.
   */
  private findEnclosingColumnId(targetBlock: Block): string | null {
    const walk = (parentId: string | null): string | null => {
      if (parentId === null) {
        return null;
      }

      const parent = this.blockManager.getBlockById(parentId);

      if (parent === undefined) {
        return null;
      }
      if (parent.name === 'column') {
        return parent.id;
      }

      return walk(parent.parentId);
    };

    return walk(targetBlock.parentId);
  }

  /**
   * Calculates the nesting depth a dragged block will land at, for any block
   * type. List items carry their depth via `data-list-depth`; every other block
   * carries a flat `indent` via `data-blok-indent`. Both are read uniformly via
   * {@link getBlockNestingDepth}, so a header/paragraph/image/etc. nests inside a
   * list exactly like a list item would. The result drives BOTH the drop
   * indicator and the depth applied on drop, so the preview always matches.
   *
   * When `clientX` is supplied, the cursor's horizontal position picks the
   * nesting depth (Notion's drag-to-indent): it snaps to a discrete indent step
   * relative to the editor content's inline-start edge and is clamped to the legal range
   * by {@link resolveTargetDepth}. Omitting `clientX` (unit tests, the parity
   * guard) falls back to the neighbour-based auto-resolution unchanged.
   *
   * @param targetBlock - Block being dropped onto
   * @param targetEdge - Edge of target ('top' or 'bottom')
   * @param sourceBlock - Optional block being dragged (for accurate depth prediction)
   * @param clientX - Optional cursor X position to drive cursor-controlled depth
   * @param clientY - Optional cursor Y position: under a list row with no list row below, the nearer line wins first
   * @returns The target depth (0 for root level, 1+ for nested)
   */
  calculateTargetDepth(targetBlock: Block, targetEdge: 'top' | 'bottom', sourceBlock?: Block, clientX?: number, clientY?: number): number {
    return this.touchDrag && clientX !== undefined
      ? this.depthAt(targetBlock, targetEdge, sourceBlock, this.touchDepthX(targetBlock, targetEdge))
      : this.depthAt(targetBlock, targetEdge, sourceBlock, clientX, clientY);
  }

  /** {@link calculateTargetDepth} for a pointer at x, y. */
  private depthAt(targetBlock: Block, targetEdge: 'top' | 'bottom', sourceBlock?: Block, clientX?: number, clientY?: number): number {
    const raised = targetEdge === 'bottom' && clientX !== undefined && clientY !== undefined
      ? this.raisedSlotDepth(targetBlock, sourceBlock, clientX, clientY)
      : null;

    if (raised !== null) {
      return raised;
    }

    const targetIndex = this.blockManager.getBlockIndex(targetBlock);
    const dropIndex = targetEdge === 'top' ? targetIndex : targetIndex + 1;

    // First position always has depth 0
    if (dropIndex === 0) {
      return 0;
    }

    // Get the block that will be immediately before the drop position
    const previousBlock = this.blockManager.getBlockByIndex(dropIndex - 1);

    if (!previousBlock) {
      return 0;
    }

    // Choose the neighbour depth reader to MATCH what actually applies the depth
    // post-drop, so the indicator never lies:
    //   - a dragged list item gets its depth from the list tool's moved() hook,
    //     which considers ONLY list-item neighbours (data-list-depth) — so read
    //     neighbours list-only too.
    //   - any other dragged block gets a flat `indent` applied by the drop, which
    //     nests relative to ANY nesting context (list item OR indented block) —
    //     so read neighbours generically.
    const sourceIsList = sourceBlock !== undefined && getListItemDepth(sourceBlock) !== null;
    const depthOf = (block: Block): number | null =>
      sourceIsList ? getListItemDepth(block) : getBlockNestingDepth(block);

    const previousDepth = depthOf(previousBlock);
    // "Nesting context" = a block a following block may nest one level under:
    // any list item, or any already-indented block. Plain root blocks are not.
    const previousIsNestingContext = previousDepth !== null;
    const prevDepthValue = previousDepth ?? 0;

    // Get the block that will be immediately after the drop position
    const nextBlock = this.blockManager.getBlockByIndex(dropIndex);
    const nextDepth = nextBlock ? depthOf(nextBlock) : null;
    const nextIsNestingContext = nextDepth !== null;
    const nextDepthValue = nextDepth ?? 0;

    // Between a list item and its first (flat) child the only slot is that
    // child's: Notion offers its line alone there, whatever the pointer's x.
    if (
      nextBlock !== undefined
      && nextBlock.parentId === previousBlock.id
      && previousBlock.name === 'list'
      && !this.dragged.has(nextBlock)
      && !previousBlock.holder.contains(nextBlock.holder)
      && nextDepth !== null
    ) {
      return nextDepth;
    }

    // Predict the exact post-drop depth for ANY dragged block via the SAME
    // resolveTargetDepth the list tool's move hook uses, so the indicator can
    // never predict a depth different from the one the drop applies. The source's
    // current depth is its list depth (list items) or its flat indent (others),
    // defaulting to 0 — including the defensive no-source case (production always
    // supplies the dragged block), so every path goes through one rule.
    const sourceDepth = sourceBlock ? depthOf(sourceBlock) ?? 0 : 0;

    // The cursor's horizontal position, snapped to a discrete indent step,
    // overrides the auto-promotion when a nesting predecessor exists. The depth-0
    // anchor is the content's inline-start edge. A list item indents from its
    // own text's start, which may oppose the editor's; any other block nests
    // on its holder, in the editor's direction. The drop line follows the same split.
    const axisElement = getListItemDepth(targetBlock) !== null
      ? targetBlock.holder.querySelector(createSelector(DATA_ATTR.elementContent)) ?? targetBlock.holder
      : targetBlock.holder;
    // Depth d's line starts d steps in from the block box, 6px out of the content.
    // Inside a toggle, callout or quote the depths count from its children's slot.
    const direction = getElementDirection(axisElement);
    const slot = this.containerSlotRect(targetBlock);
    const pointerDepth = clientX !== undefined
      ? Math.min(
        selectPointerDepth(
          inlineStartOffset(clientX, slot ?? this.ui.contentRect, direction),
          -DRAG_CONFIG.blockBoxOutset,
          // The zones match the indent the dragged block lands at.
          sourceIsList ? INDENT_PER_LEVEL : this.blockIndentStep
        ),
        clientY === undefined ? Number.MAX_SAFE_INTEGER : this.deepestLineReaching(clientX, direction, slot)
      )
      : undefined;

    const resolvedDepth = resolveTargetDepth({
      currentDepth: sourceDepth,
      previousIsListItem: previousIsNestingContext,
      previousDepth: prevDepthValue,
      nextIsListItem: nextIsNestingContext,
      nextDepth: nextDepthValue,
      pointerDepth,
      // A predecessor block always exists here (dropIndex > 0 was guarded above),
      // so the cursor may nest under it even when it is not a list — Notion nests
      // under any preceding block.
      previousExists: true,
    });

    return this.clampToApplicableDepth(resolvedDepth, dropIndex, sourceBlock, pointerDepth !== undefined);
  }

  /**
   * The x a touch drop reads its depth at (see {@link setTouchDrag}): the far
   * end for the slot under a list row, its child slot; none elsewhere, for the
   * neighbours' depth.
   */
  private touchDepthX(targetBlock: Block, targetEdge: 'top' | 'bottom'): number | undefined {
    if (targetEdge !== 'bottom' || getListItemDepth(targetBlock) === null) {
      return undefined;
    }

    return getElementDirection(targetBlock.holder) === 'rtl' ? -Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
  }

  /**
   * The deepest depth whose line still reaches x: Notion's line at depth d ends
   * 6px further in per level, and a pointer past a line's end is out of its band.
   * Only for a live pointer: the reads for the deepest or shallowest depth pass
   * a far x and no y.
   */
  private deepestLineReaching(clientX: number, direction: TextDirection, slot: { left: number; right: number } | null = null): number {
    const { left, right } = slot ?? this.ui.contentRect;
    // A slot's children are one level in already: their box ends on the slot's edge.
    const room = (direction === 'rtl' ? clientX - left : right - clientX) + (slot === null ? DRAG_CONFIG.blockBoxOutset : 0);

    return Math.max(0, Math.floor(room / NEST_END_STEP));
  }

  /**
   * The children slot of the toggle, callout or quote a block's row sits in,
   * or null at the top level and in columns and tabs, whose depths count from
   * the editor's content column.
   */
  private containerSlotRect(block: Block): DOMRect | null {
    const container = this.rowContainer(block);
    const slot = container === null ? null : block.holder.parentElement?.closest(`[${DATA_ATTR.nestedBlocks}]`);

    if (!(slot instanceof HTMLElement) || container === null || !container.holder.contains(slot)) {
      return null;
    }

    // A toggle indents its children with the slot's padding: they start inside it.
    const rect = slot.getBoundingClientRect();
    const style = getComputedStyle(slot);
    const left = rect.left + (parseFloat(style.paddingLeft) || 0);
    const right = rect.right - (parseFloat(style.paddingRight) || 0);

    return new DOMRect(left, rect.top, right - left, rect.height);
  }

  /** How many non-layout ancestors wrap the block's holder (toggle, callout, quote). */
  private wrappingLevels(block: Block, seen: Set<string> = new Set()): number {
    const parent = block.parentId === null || seen.has(block.id) ? undefined : this.blockManager.getBlockById(block.parentId);

    if (parent === undefined) {
      return 0;
    }

    const wraps = !LAYOUT_TOOLS.has(parent.name) && parent.holder !== block.holder && parent.holder.contains(block.holder);

    return (wraps ? 1 : 0) + this.wrappingLevels(parent, seen.add(block.id));
  }

  /** The nearest non-list ancestor whose holder wraps the block's, unless it is layout. */
  private rowContainer(block: Block, seen: Set<string> = new Set()): Block | null {
    const parent = block.parentId === null || seen.has(block.id) ? undefined : this.blockManager.getBlockById(block.parentId);

    if (parent === undefined) {
      return null;
    }

    if (parent.name === 'list' || !parent.holder.contains(block.holder)) {
      return this.rowContainer(parent, seen.add(block.id));
    }

    // Layout pieces (their tools declare isLayout), read by name as the stubs carry no tool.
    return LAYOUT_TOOLS.has(parent.name) ? null : parent;
  }

  /**
   * Caps a previewed depth at the deepest one the drop can actually apply.
   *
   * A non-list block realises its depth ONLY by becoming a structural child, and
   * the drop refuses to parent it under anything but a list item. Without this
   * cap the indicator tucked itself one indent step in whenever the cursor moved
   * right — promising a nesting the drop then declined, so the block silently
   * landed at root. List items are exempt: they carry their own indent via the
   * list tool's moved() hook, so their previewed depth is honest either way —
   * except under a block that takes no children, where no drop nests at all.
   *
   * @param depth - the depth resolved from the cursor / neighbours
   * @param dropIndex - index of the slot the block is dropping into
   * @param sourceBlock - the dragged block, when known
   * @param pointerDriven - whether the pointer picked the depth (a real drag)
   * @returns the depth to preview
   */
  private clampToApplicableDepth(depth: number, dropIndex: number, sourceBlock?: Block, pointerDriven = false): number {
    // No source (unit tests, the parity guard) leaves auto-resolution untouched.
    if (depth <= 0 || sourceBlock === undefined) {
      return depth;
    }

    const nearest = this.stayingBlockBefore(dropIndex);
    // Measure depth relative to the enclosing non-list container (toggle,
    // callout, column) so a block inside a container matches its sibling list
    // item at relative depth 0 rather than skipping to the container.
    const visitedAncestors = new Set<string>();
    const findContainerBaseDepth = (ancestorId: string | null | undefined): number => {
      if (ancestorId === null || ancestorId === undefined || visitedAncestors.has(ancestorId)) {
        return 0;
      }
      visitedAncestors.add(ancestorId);
      const ancestor = this.blockManager.getBlockById(ancestorId);

      if (ancestor === undefined) {
        return 0;
      }

      return ancestor.name !== 'list'
        ? this.structuralDepthOf(ancestor) + 1
        : findContainerBaseDepth(ancestor.parentId);
    };
    const containerBaseDepth = findContainerBaseDepth(nearest?.parentId);

    if (sourceBlock.name === 'list') {
      // A list item keeps its previewed depth, except right under a block that
      // takes no children, or, when the pointer picks the depth (a real drag),
      // one that is no list item: Notion lands it beside that block. Without a
      // pointer the list tool's own rule applies (a list may begin nested).
      const parentSlot = this.parentCandidates(dropIndex, containerBaseDepth, sourceBlock.name)
        .find(candidate => candidate.depth <= depth - 1);
      const relativeSlotDepth = parentSlot === undefined ? -1 : parentSlot.depth;
      const refuses = parentSlot !== undefined && (!parentSlot.acceptsChildren || (pointerDriven && !parentSlot.isList));

      return relativeSlotDepth === depth - 1 && refuses ? relativeSlotDepth : depth;
    }

    // A block in a toggle, callout or quote nests under a list item there as at
    // the top level. Columns keep the page's count: their zones measure from
    // the editor, so a relative count there would nest at any x.
    const inLayout = nearest !== undefined && this.rowContainer(nearest) === null;
    const base = inLayout ? 0 : containerBaseDepth;

    return deepestLegalStructuralDepth(false, depth, this.parentCandidates(dropIndex, base, sourceBlock.name));
  }

  /** The nearest block before `index` that is not dragged. */
  private stayingBlockBefore(index: number): Block | undefined {
    const cursor = { index: index - 1 };
    const isStaying = (block: Block | undefined): boolean => block !== undefined && !this.dragged.has(block);

    while (cursor.index >= 0 && !isStaying(this.blockManager.getBlockByIndex(cursor.index))) {
      cursor.index--;
    }

    return cursor.index < 0 ? undefined : this.blockManager.getBlockByIndex(cursor.index);
  }

  /**
   * The blocks a drop at `dropIndex` may nest under, nearest first, up to the
   * first one at depth 0: the nesting rule never looks past it.
   * @param dropIndex - index of the slot
   * @param base - the depth the slot's container counts from
   * @param toolName - the dragged block's tool
   */
  private parentCandidates(dropIndex: number, base: number, toolName: string): StructuralParentCandidate[] {
    const candidates: StructuralParentCandidate[] = [];
    const cursor = { block: this.stayingBlockBefore(dropIndex) };

    while (cursor.block !== undefined) {
      const { block } = cursor;
      const depth = this.structuralDepthOf(block) - base;

      candidates.push({
        id: block.id,
        isList: block.name === 'list',
        acceptsChildren: isChildToolAllowed(block, toolName) && !isBlockReadOnly(block, id => this.blockManager.getBlockById(id)),
        depth,
      });
      cursor.block = depth <= 0 ? undefined : this.stayingBlockBefore(this.blockManager.getBlockIndex(block));
    }

    return candidates;
  }

  /**
   * Structural depth of a block — the length of its parentId chain, matching
   * BlockManager.getBlockDepth (which the drop path reads). The `visited` guard
   * mirrors it too, so a malformed parent cycle cannot hang the drag.
   *
   * @param block - block to measure
   * @returns depth (0 for a root block)
   */
  private structuralDepthOf(block: Block): number {
    const visited = new Set<string>([block.id]);

    const walk = (parentId: string | null | undefined): number => {
      if (parentId == null || visited.has(parentId)) {
        return 0;
      }

      visited.add(parentId);

      const parent = this.blockManager.getBlockById(parentId);

      // A dragged ancestor leaves with the drag, so the chain ends at it.
      return 1 + walk(parent === undefined || this.dragged.has(parent) ? null : parent.parentId);
    };

    return walk(block.parentId);
  }

  /**
   * The first-child drop into a container showing a drop-into zone, or null
   * when the container is (inside) a dragged block or refuses a dragged tool.
   * @param owner - the block whose holder shows the zone
   * @param sourceBlock - the primary dragged block
   */
  /**
   * A drop on a part that names a page (a crumb), or null.
   * @param element - the element under the pointer
   * @param sourceBlock - the primary dragged block
   */
  private pagePartTarget(element: Element, sourceBlock: Block): DropTarget | null {
    const part = element.closest(`[${DATA_ATTR.dropPage}]`);

    // A tool root names its whole block; the block's band decides (determineDropTarget).
    if (!(part instanceof HTMLElement) || part.hasAttribute(DATA_ATTR.tool)) {
      return null;
    }
    const holder = part.closest(`[${DATA_ATTR.element}]`);
    const owner = blockAtHolder(this.blockManager.blocks, holder);

    return owner === undefined ? null : this.pageTarget(owner, part.getAttribute(DATA_ATTR.dropPage) ?? '', part, sourceBlock);
  }

  /**
   * The drop into `pageId`, or null when the host cannot take it or the drag
   * carries that page itself, or the block that shows it.
   * @param owner - the page block or the breadcrumb
   * @param pageId - the page the blocks move into
   * @param part - the crumb that shows the plate; null for the page block
   * @param sourceBlock - the primary dragged block
   */
  private pageTarget(owner: Block, pageId: string, part: HTMLElement | null, sourceBlock: Block): DropTarget | null {
    const sources = this.sourceBlocks.length > 0 ? this.sourceBlocks : [sourceBlock];

    if (pageId === '' || this.pageDropCheck === null || !this.pageDropCheck(owner, pageId)) {
      return null;
    }
    if (sources.some(source => source === owner || source.holder.contains(owner.holder) || ownPageId(source) === pageId)) {
      return null;
    }
    // A drag never takes a block out of its table cell.
    if (sources.some(source => source.holder.closest('[data-blok-table-cell-blocks]') !== null)) {
      return null;
    }

    return { block: owner, edge: 'bottom', depth: 0, parentId: owner.parentId, page: { pageId, part } };
  }

  private dropIntoTarget(owner: Block, sourceBlock: Block): DropTarget | null {
    const sources = this.sourceBlocks.length > 0 ? this.sourceBlocks : [sourceBlock];
    const sourceIds = new Set(sources.map(block => block.id));
    const roots = sources.filter(block => block.parentId === null || !sourceIds.has(block.parentId));
    const isInsideSource = (block: Block | undefined, seen: Set<string>): boolean =>
      block !== undefined && !seen.has(block.id) && (
        sourceIds.has(block.id)
        || (block.parentId !== null && isInsideSource(this.blockManager.getBlockById(block.parentId), seen.add(block.id)))
      );

    if (isInsideSource(owner, new Set<string>()) || roots.some(root => !isChildToolAllowed(owner, root.name))) {
      return null;
    }

    return { block: owner, edge: 'bottom', depth: 0, parentId: owner.id };
  }

  /**
   * The drop into an empty toggle (list or heading, open or closed), or null.
   * The top of the title row keeps the drop above the toggle, and so does the
   * bottom of a closed one: there a drop below it is still a sibling. The
   * bottom band of an open plain toggle drops after it.
   * @param block - the block under the pointer
   * @param clientY - pointer Y
   * @param sourceBlock - the primary dragged block
   */
  private emptyToggleIntoTarget(block: Block, clientY: number, sourceBlock: Block): DropTarget | null {
    if (!isToggleBlock(block) || childrenIn(this.blockManager.blocks, block.id).length > 0) {
      return null;
    }

    const title = findOwn(block.holder, '[contenteditable]');

    if (!(title instanceof HTMLElement)) {
      return null;
    }

    const titleRect = title.getBoundingClientRect();
    // Notion's open empty toggle: into from its title's middle; its box's last px drop after it.
    const openPlain = block.name === 'toggle' && isOpenToggleBlock(block);

    if (openPlain && clientY >= this.blockBoxY(block.holder, block.holder.getBoundingClientRect()).bottom - DRAG_CONFIG.emptyToggleAfterBand) {
      return { block, edge: 'bottom', depth: 0, parentId: block.parentId, after: true };
    }
    const edgeBand = openPlain ? titleRect.height / 2 : titleRect.height * (1 - DRAG_CONFIG.sideBandRatio) / 2;
    const belowTop = clientY >= titleRect.top + edgeBand;
    const aboveBottom = isOpenToggleBlock(block) || clientY <= titleRect.bottom - edgeBand;

    if (!belowTop || !aboveBottom) {
      return null;
    }

    const target = this.dropIntoTarget(block, sourceBlock);

    return target === null ? null : { ...target, into: true };
  }

  /**
   * Calculates the indicator depth for a child being dropped inside a toggle.
   * Returns 0 so the drop indicator is full-width and visually consistent with
   * root-level indicators, regardless of toggle nesting depth.
   */
  private getToggleChildIndicatorDepth(_toggleBlock: Block): number {
    return 0;
  }

  /**
   * Post-processes a DropTarget to add toggle nesting information.
   * Determines whether the drop should nest inside a toggle block.
   */
  private resolveToggleNesting(target: DropTarget, _elementUnderCursor: Element): DropTarget {
    const { block: targetBlock, edge } = target;

    // Case 1: Bottom edge of an open container → "insert as first child".
    // Notion keeps even the container's own child inside when it is dropped here.
    if (edge === 'bottom' && takesDropAsFirstChild(targetBlock)) {
      // Notion draws the first-child slot as a line on top of the first child.
      const firstChildHolder = firstShownNestedChild(targetBlock);
      const firstChild = blockAtHolder(this.blockManager.blocks, firstChildHolder);

      if (firstChild !== undefined && !this.dragged.has(firstChild)) {
        return this.isFramedTitle(firstChild)
          ? { block: firstChild, edge: 'bottom', depth: 0, parentId: targetBlock.id }
          : { block: firstChild, edge: 'top', depth: 0, parentId: targetBlock.id };
      }

      return { ...target, parentId: targetBlock.id, depth: this.getToggleChildIndicatorDepth(targetBlock) };
    }

    // Case 2: Target block is a child of an open toggle
    if (targetBlock.parentId !== null) {
      const parentBlock = this.blockManager.getBlockById(targetBlock.parentId);

      if (parentBlock !== undefined && isOpenToggleBlock(parentBlock)) {
        const childDepth = this.getToggleChildIndicatorDepth(parentBlock);

        // Under a list item in the toggle the drop nests one step in, as on the page.
        return { ...target, parentId: parentBlock.id, depth: Math.max(target.depth, childDepth) };
      }
    }

    return { ...target, parentId: null };
  }

  /**
   * A pointer over a table cell. Notion offers only side drops there: a bar
   * beside the table, left or right of its middle. Without columns (or on a
   * stacked layout) it falls back to the table's top or bottom half.
   *
   * @param cellContainer - The [data-blok-table-cell-blocks] element containing the target
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   * @returns Drop target pointing to the table block, or null if table block not found
   */
  private redirectToTableBlock(cellContainer: Element, clientX: number, clientY: number): DropTarget | null {
    const tableHolder = cellContainer.closest(createSelector(DATA_ATTR.element));
    const tableBlock = blockAtHolder(this.blockManager.blocks, tableHolder);

    if (!tableBlock) {
      return null;
    }

    const tableRect = tableBlock.holder.getBoundingClientRect();

    if (this.isColumnsEnabled() && window.innerWidth > MOBILE_SCREEN_BREAKPOINT) {
      const grid = tableGridRect(tableBlock.holder) ?? tableRect;
      const edge: 'left' | 'right' = clientX < grid.left + grid.width / 2 ? 'left' : 'right';

      return { block: tableBlock, edge, depth: 0, parentId: this.findEnclosingColumnId(tableBlock) };
    }

    const isTopHalf = clientY < tableRect.top + tableRect.height / 2;

    return { block: tableBlock, edge: isTopHalf ? 'top' : 'bottom', depth: 0, parentId: null };
  }


}
