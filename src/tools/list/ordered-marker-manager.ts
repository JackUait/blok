/**
 * Ordered Marker Manager - Handles ordered list marker DOM updates.
 *
 * This class extracts marker update logic for ordered lists from ListItem,
 * making it testable and reusable.
 */

import { TOOL_NAME } from './constants';
import { ListDepthValidator } from './depth-validator';
import { ListMarkerCalculator, type BlocksAPI } from './marker-calculator';
import type { ListItemStyle } from './types';

/**
 * Static state to deduplicate marker updates across all instances.
 * Prevents redundant updates when multiple list items respond to the same event.
 */
const pendingState = { value: false };

/**
 * Reset the pending marker update flag.
 * Called after updates are scheduled.
 */
export const resetPendingMarkerUpdate = (): void => {
  pendingState.value = false;
};

/**
 * Get the current pending marker update state.
 */
export const getPendingMarkerUpdate = (): boolean => pendingState.value;

/**
 * Set the pending marker update flag.
 */
export const setPendingMarkerUpdate = (value: boolean): void => {
  pendingState.value = value;
};

/** The items counted so far in one list group at one depth. */
interface NumberedGroup {
  style: ListItemStyle | null;
  count: number;
  /** The start value of the group's first item. */
  start: number;
  /** Depth of the first item in the unbroken run of list blocks. */
  baseDepth: number;
}

/** The group still open at each depth. */
type OpenGroups = Map<number, NumberedGroup>;

interface NumberedMarker {
  marker: Element;
  text: string;
}

const writeMarker = (numbered: NumberedMarker | null): void => {
  // An equal write still counts as a DOM change and costs a layout.
  if (numbered !== null && numbered.marker.textContent !== numbered.text) {
    numbered.marker.replaceChildren(numbered.text);
  }
};

/**
 * Manager for ordered list marker updates.
 * Only instantiated for ordered lists; bullet/checklist use static helpers.
 */
export class OrderedMarkerManager {
  private depthValidator: ListDepthValidator;
  private markerCalculator: ListMarkerCalculator;

  constructor(private blocks: BlocksAPI) {
    this.depthValidator = new ListDepthValidator(blocks);
    this.markerCalculator = new ListMarkerCalculator(blocks);
  }

  /**
   * Update this block's marker element with the correct index.
   *
   * @param blockHolder - The block's holder element
   * @param blockIndex - The block's index
   * @param blockDepth - The block's depth
   */
  updateMarker(blockHolder: HTMLElement, blockIndex: number, blockDepth: number): void {
    const marker = blockHolder.querySelector('[data-list-marker]');
    if (!marker) {
      return;
    }

    const siblingIndex = this.markerCalculator.getSiblingIndex(blockIndex, blockDepth, 'ordered');
    const startValue = this.markerCalculator.getGroupStartValue(blockIndex, blockDepth, siblingIndex, 'ordered');

    // If this is the first item in the group, read its start value from the data attribute
    // The data-list-start attribute is on the blockHolder wrapper
    const actualStartValue = (siblingIndex === 0 && startValue === 1)
      ? (() => {
        const startAttr = blockHolder.getAttribute('data-list-start');
        if (!startAttr) return startValue;
        const parsedStart = parseInt(startAttr, 10);
        return isNaN(parsedStart) ? startValue : parsedStart;
      })()
      : startValue;

    const actualNumber = actualStartValue + siblingIndex;
    const visualDepth = this.markerCalculator.getVisualDepth(blockIndex, blockDepth);
    const markerText = this.markerCalculator.formatNumber(actualNumber, visualDepth);

    marker.textContent = markerText;
  }

  /**
   * Update markers on all sibling ordered list items.
   * Called when this block is moved to ensure all list numbers are correct.
   * Respects style boundaries - only updates items with the same style.
   *
   * @param currentBlockIndex - Current block's index
   * @param currentDepth - Current block's depth
   */
  updateSiblingMarkers(currentBlockIndex: number, currentDepth: number): void {
    const blocksCount = this.blocks.getBlocksCount();

    // Find the start of this list group by walking backwards (respecting style boundaries)
    const groupStartIndex = this.findListGroupStartIndex(currentBlockIndex, currentDepth, 'ordered');

    // Update all ordered list items from groupStartIndex forward
    this.updateMarkersInRange(groupStartIndex, blocksCount, currentBlockIndex, currentDepth, 'ordered');
  }

  /**
   * Update markers on all ordered list items in the editor.
   * Called when a list item is removed to ensure correct renumbering.
   */
  updateAllMarkers(): void {
    const groups: OpenGroups = new Map();
    const blocksCount = this.blocks.getBlocksCount();

    Array.from({ length: blocksCount }).forEach((_, index) => {
      writeMarker(this.numberNext(this.blocks.getBlockByIndex(index), index, groups));
    });
  }

  /**
   * Numbers one block, given the groups open right before it. Walking the list
   * once keeps a long list from recounting itself for each item.
   * @param block - the block at `index`
   * @param index - its place in the document
   * @param groups - the open group per depth; updated for the next block
   * @returns the marker and its text, or null when the block has no number
   */
  private numberNext(block: ReturnType<BlocksAPI['getBlockByIndex']>, index: number, groups: OpenGroups): NumberedMarker | null {
    if (!block || block.name !== TOOL_NAME) {
      groups.clear();

      return null;
    }

    const depth = this.depthValidator.getBlockDepth(block);
    const style = this.getBlockStyle(block);
    const known = groups.get(depth);
    const continues = known !== undefined && known.style === (style ?? 'ordered');
    const group = continues
      ? { ...known, count: known.count + 1 }
      : { style, count: 1, start: this.markerCalculator.getBlockStartValue(index), baseDepth: [...groups.values()][0]?.baseDepth ?? depth };

    // An item with no style of its own still ends the group it interrupts.
    groups.set(depth, { ...group, style });
    [...groups.keys()].filter((open) => open > depth).forEach((open) => groups.delete(open));

    const item = block.holder?.querySelector('[data-list-style="ordered"]');
    const marker = item?.querySelector('[data-list-marker]');

    if (!item || !marker) {
      return null;
    }

    // A first item's start may sit on an element around the styled one.
    const outerStart = group.count === 1 && group.start === 1
      ? parseInt(item.closest('[data-list-start]')?.getAttribute('data-list-start') ?? '', 10)
      : NaN;
    const start = isNaN(outerStart) ? group.start : outerStart;

    return { marker, text: this.markerCalculator.formatNumber(start + group.count - 1, Math.max(0, depth - group.baseDepth)) };
  }

  /**
   * Schedule an update of all markers for the next frame.
   * Uses a static flag to deduplicate multiple calls in the same frame.
   */
  scheduleUpdateAll(): void {
    // Deduplicate: only schedule one update per frame across all instances
    if (pendingState.value) {
      return;
    }

    pendingState.value = true;
    requestAnimationFrame(() => {
      pendingState.value = false;
      this.updateAllMarkers();
    });
  }

  /**
   * Find the starting index of a list group by walking backwards.
   * Stops at style boundaries at the same depth.
   */
  private findListGroupStartIndex(currentBlockIndex: number, currentDepth: number, currentStyle: ListItemStyle): number {
    return this.markerCalculator.findGroupStart(currentBlockIndex, currentDepth, currentStyle);
  }

  /**
   * Update markers for all list items in a range at the given depth.
   * Stops at style boundaries at the same depth.
   */
  private updateMarkersInRange(
    startIndex: number,
    endIndex: number,
    skipIndex: number,
    targetDepth: number,
    targetStyle: ListItemStyle
  ): void {
    const groups: OpenGroups = new Map();
    const runStart = this.findRunStart(startIndex);

    // Counted from the start of the run: earlier items decide the depth style.
    Array.from({ length: startIndex - runStart }).forEach((_, offset) => {
      this.numberNext(this.blocks.getBlockByIndex(runStart + offset), runStart + offset, groups);
    });

    const indices = Array.from({ length: endIndex - startIndex }, (_, idx) => startIndex + idx);

    for (const i of indices) {
      const block = this.blocks.getBlockByIndex(i);
      const numbered = this.numberNext(block, i, groups);

      if (i === skipIndex) {
        continue;
      }

      if (!block || block.name !== TOOL_NAME) {
        return; // Stop when we hit a non-list block
      }

      const blockDepth = this.depthValidator.getBlockDepth(block);
      if (blockDepth < targetDepth) {
        return; // Hit a parent, stop searching forward
      }

      // If at deeper depth, skip it and continue
      if (blockDepth > targetDepth) {
        continue;
      }

      // At same depth - check style boundary
      const blockStyle = this.getBlockStyle(block);
      if (blockStyle !== targetStyle) {
        return; // Style boundary at same depth - stop updating
      }

      // Same depth and same style - update marker and continue
      writeMarker(numbered);
    }
  }

  /** The first block of the unbroken run of list blocks that holds `index`. */
  private findRunStart(index: number): number {
    const state = { index };

    while (state.index > 0 && this.blocks.getBlockByIndex(state.index - 1)?.name === TOOL_NAME) {
      state.index--;
    }

    return state.index;
  }

  /**
   * Get the style of a block by reading from its DOM.
   */
  private getBlockStyle(block: ReturnType<BlocksAPI['getBlockByIndex']>): ListItemStyle | null {
    return this.markerCalculator.getBlockStyle(block);
  }
}
