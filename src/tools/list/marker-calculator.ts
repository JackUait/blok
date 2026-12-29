/**
 * ListMarkerCalculator - Handles all marker-related logic for ordered lists.
 *
 * This class extracts the complex marker calculation logic from ListItem,
 * making it testable in isolation without DOM rendering.
 */

import { orderStamp } from '../../components/utils/block-structure';
import { TOOL_NAME } from './constants';
import type { ListItemStyle } from './types';
import { numberToLowerAlpha, numberToLowerRoman } from './utils';

/**
 * Block API interface for accessing blocks
 */
export interface BlocksAPI {
  getBlockByIndex(index: number): { id: string; name: string; parentId?: string | null; holder?: { querySelector(selector: string): Element | null } } | undefined;
  getBlockIndex(id: string): number | undefined;
  getBlocksCount(): number;
  getCurrentBlockIndex(): number;
}

/**
 * Options for getting marker text
 */
export interface MarkerOptions {
  /** Current block index */
  blockIndex: number;
  /** Current depth */
  depth: number;
  /** Current list style */
  style: ListItemStyle;
  /** Start value for the list (defaults to 1) */
  start?: number;
}

/** Where the run of list blocks around an index starts, until a block is added, removed or moved. */
const runStarts = new WeakMap<BlocksAPI, { order: number; starts: Map<number, number> }>();

/**
 * Calculates marker text and sibling indices for list items.
 * Pure functions that read from the BlocksAPI but don't mutate state.
 */
export class ListMarkerCalculator {
  constructor(private blocks: BlocksAPI) {}

  /**
   * Get the marker text for a list item at a specific position and depth.
   * For unordered lists, returns the bullet character.
   * For ordered lists, returns the numbered marker.
   *
   * @param options - Marker calculation options
   * @returns The marker text (e.g., "1.", "a.", "i.", "•")
   */
  getMarkerText(options: MarkerOptions): string {
    const { blockIndex, depth, style, start } = options;

    if (style !== 'ordered') {
      return this.getBulletCharacter(depth);
    }

    const siblingIndex = this.getSiblingIndex(blockIndex, depth, style);
    const startValue = start ?? this.getGroupStartValue(blockIndex, depth, siblingIndex, style);
    const actualNumber = startValue + siblingIndex;

    return this.formatNumber(actualNumber, depth);
  }

  /**
   * Get the bullet character based on depth (unordered lists)
   */
  getBulletCharacter(depth: number): string {
    const bullets = ['•', '◦', '▪'];
    return bullets[depth % bullets.length];
  }

  /**
   * Calculate the sibling index (0-based) within a consecutive list group.
   * Siblings are consecutive list items at the same depth with the same style.
   *
   * @param blockIndex - The current block's index
   * @param depth - The depth to check for siblings
   * @param style - The list style (must match)
   * @returns The number of preceding siblings at the same depth and style
   */
  getSiblingIndex(blockIndex: number, depth: number, style: ListItemStyle): number {
    if (blockIndex <= 0) {
      return 0;
    }

    return this.walkBack(blockIndex - 1, depth, style).count;
  }

  /**
   * Find the starting index of a list group by walking backwards.
   * Stops at style boundaries at the same depth (when encountering a different list style).
   * Items at deeper depths are skipped regardless of their style.
   *
   * @param blockIndex - The starting block index
   * @param depth - The target depth
   * @param style - The target style
   * @returns The starting index of the list group
   */
  findGroupStart(blockIndex: number, depth: number, style: ListItemStyle): number {
    return this.walkBack(blockIndex - 1, depth, style).first ?? blockIndex;
  }

  /**
   * Format a number based on depth (decimal, alpha, or roman).
   * Depth 0, 3, 6... → decimal (1, 2, 3...)
   * Depth 1, 4, 7... → alpha (a, b, c...)
   * Depth 2, 5, 8... → roman (i, ii, iii...)
   */
  formatNumber(number: number, depth: number): string {
    const style = depth % 3;

    if (style === 1) {
      return `${numberToLowerAlpha(number)}.`;
    }
    if (style === 2) {
      return `${numberToLowerRoman(number)}.`;
    }
    return `${number}.`;
  }

  /**
   * Get the start value for a list group.
   * Walks back to find the first item in the group and reads its start attribute.
   */
  getGroupStartValue(blockIndex: number, depth: number, siblingIndex: number, style: ListItemStyle): number {
    if (siblingIndex === 0) {
      // When we're the first item in the group, read our own start value from the DOM
      return this.getBlockStartValue(blockIndex);
    }

    const firstItemIndex = this.findFirstItemIndex(blockIndex - 1, depth, siblingIndex, style);
    if (firstItemIndex === null) {
      return 1;
    }

    return this.getBlockStartValue(firstItemIndex);
  }

  /**
   * Get the start value from a block's data-list-start attribute.
   * The data-list-start attribute is on the element with data-list-style inside block.holder.
   */
  getBlockStartValue(blockIndex: number): number {
    const block = this.blocks.getBlockByIndex(blockIndex);
    if (!block) {
      return 1;
    }

    // First find the element with data-list-style, then get its data-list-start attribute
    const listStyleEl = block.holder?.querySelector('[data-list-style]');
    if (!listStyleEl) {
      return 1;
    }

    const startAttr = listStyleEl.getAttribute('data-list-start');
    return startAttr ? parseInt(startAttr, 10) : 1;
  }

  /**
   * Find the index of the first list item in a consecutive group.
   * Walks backwards counting items at the same depth and style.
   */
  findFirstItemIndex(index: number, targetDepth: number, remainingCount: number, targetStyle?: ListItemStyle): number | null {
    return this.walkBack(index, targetDepth, targetStyle, remainingCount).end + 1;
  }

  /**
   * Get the base depth of the contiguous list run containing the block at blockIndex.
   * Walks backward until a non-list block or the start of the editor is reached,
   * then returns the depth of the first list item in that run.
   *
   * @param blockIndex - The block index to look up
   * @returns The depth of the first list item in the run
   */
  getGroupBaseDepth(blockIndex: number): number {
    return this.getBlockDepth(this.blocks.getBlockByIndex(this.findRunStart(blockIndex)));
  }

  /** The index of the first block in the unbroken run of list blocks that ends at `blockIndex`. */
  private findRunStart(blockIndex: number): number {
    const order = orderStamp();
    const known = runStarts.get(this.blocks);
    const starts = known?.order === order ? known.starts : new Map<number, number>();
    const cursor = { index: Math.max(0, blockIndex) };

    // Every item of a long list asks, one after another: go back only to one that was asked before.
    while (cursor.index > 0 && !starts.has(cursor.index) && this.blocks.getBlockByIndex(cursor.index - 1)?.name === TOOL_NAME) {
      cursor.index--;
    }

    const start = starts.get(cursor.index) ?? cursor.index;

    starts.set(blockIndex, start);
    runStarts.set(this.blocks, { order, starts });

    return start;
  }

  /**
   * Get the visual depth for marker display.
   * Returns the depth relative to the list group's base, clamped to >= 0.
   *
   * @param blockIndex - The block index
   * @param actualDepth - The block's actual depth
   * @returns The visual depth for marker formatting
   */
  getVisualDepth(blockIndex: number, actualDepth: number): number {
    // At depth 0 the group's base does not matter, and finding it walks the whole list.
    return actualDepth <= 0 ? 0 : Math.max(0, actualDepth - this.getGroupBaseDepth(blockIndex));
  }

  /**
   * Get the depth of a block by reading from its DOM.
   */
  getBlockDepth(block: ReturnType<BlocksAPI['getBlockByIndex']>): number {
    if (!block) {
      return 0;
    }

    const depth = Number(block.holder?.querySelector('[data-list-depth]')?.getAttribute('data-list-depth'));

    return Number.isInteger(depth) && depth > 0 ? depth : 0;
  }

  /**
   * Get the style of a block by reading from its DOM.
   */
  getBlockStyle(block: ReturnType<BlocksAPI['getBlockByIndex']>): ListItemStyle | null {
    if (!block) {
      return null;
    }

    const style = block.holder?.querySelector('[data-list-style]')?.getAttribute('data-list-style');
    return this.isValidListItemStyle(style) ? style : null;
  }

  /**
   * Type guard to check if a string is a valid ListItemStyle.
   */
  private isValidListItemStyle(style: string | null | undefined): style is ListItemStyle {
    return style === 'unordered' || style === 'ordered' || style === 'checklist';
  }

  /**
   * Goes back over the items of one list, from `index` up: the ones at `depth`
   * with `style`, past any deeper ones. A loop, because a list can hold more
   * items than the engine allows nested calls.
   * @param index - the first block to look at
   * @param depth - the depth of the list
   * @param style - the style of the list; undefined = any
   * @param most - how many items to count at most
   * @returns how many there are, the index of the first one (null for none), and the index the walk ended on
   */
  private walkBack(index: number, depth: number, style: ListItemStyle | undefined, most = Infinity): { count: number; first: number | null; end: number } {
    const walk: { count: number; first: number | null; end: number } = { count: 0, first: null, end: index };

    while (walk.end >= 0 && walk.count < most) {
      const block = this.blocks.getBlockByIndex(walk.end);
      const blockDepth = block?.name === TOOL_NAME ? this.getBlockDepth(block) : -1;

      if (blockDepth < depth || (blockDepth === depth && style !== undefined && this.getBlockStyle(block) !== style)) {
        break;
      }
      if (blockDepth === depth) {
        walk.count++;
        walk.first = walk.end;
      }
      walk.end--;
    }

    return walk;
  }
}
