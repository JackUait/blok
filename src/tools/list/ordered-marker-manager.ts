/**
 * Ordered Marker Manager - Handles ordered list marker DOM updates.
 *
 * This class extracts marker update logic for ordered lists from ListItem,
 * making it testable and reusable.
 */

import { atBatchEnd } from '../../components/events/ChangeBatch';
import { oncePerFrame } from '../../components/utils/once-per-frame';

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

/** An item that asked for its marker after its run was counted. */
interface LateItem {
  numbers: RunNumbers;
  indexOf: () => number | undefined;
}

/**
 * The markers counted in this task. Opening a document draws every item in one
 * task, and a list of a few hundred counted once per item takes minutes.
 */
const counted: { texts: Map<Element, string>; late: Map<Element, LateItem> } = { texts: new Map(), late: new Map() };

/** Items made or moved while many blocks change one after another. */
const waiting = new Map<Element, LateItem>();

const showWaiting = (): void => {
  const items = [...waiting];

  waiting.clear();
  items.forEach(([marker, { numbers, indexOf }]) => numbers.showNow(marker, indexOf));
};

const showWaitingBeforePaint = oncePerFrame(showWaiting);

const writeMarker = (numbered: NumberedMarker | null): void => {
  // An equal write still counts as a DOM change and costs a layout.
  if (numbered !== null && numbered.marker.textContent !== numbered.text) {
    numbered.marker.replaceChildren(numbered.text);
  }
};

/**
 * Counts the items drawn in one task once per run of list blocks, not once per item.
 */
export class RunNumbers {
  private manager: OrderedMarkerManager;

  constructor(private blocks: BlocksAPI) {
    this.manager = new OrderedMarkerManager(blocks);
  }

  /**
   * Show an item's number or bullet, and the numbers around it. The first item
   * of a task is counted at once. The others wait for the end of the task,
   * before the page paints: the list may still change.
   * @param marker - the item's own marker
   * @param indexOf - reads the item's place in the document
   */
  show(marker: Element, indexOf: () => number | undefined): void {
    // Each of the changes ends a task, so each would count the whole list again.
    if (!atBatchEnd(showWaiting)) {
      this.showNow(marker, indexOf);

      return;
    }
    // Until the last one it is counted once a frame: more than that is never on screen.
    showWaitingBeforePaint();
    waiting.set(marker, { numbers: this, indexOf });
  }

  /** {@link show}, also in the middle of a batch. */
  showNow(marker: Element, indexOf: () => number | undefined): void {
    const index = indexOf();

    if (index === undefined) {
      return;
    }

    // Not only next to a counted item: a redo brings back every second item first.
    if (counted.texts.size > 0) {
      writeMarker({ marker, text: counted.texts.get(marker) ?? marker.textContent ?? '' });
      counted.late.set(marker, { numbers: this, indexOf });

      return;
    }

    queueMicrotask(RunNumbers.settle);
    this.count(marker, index);
  }

  /** Counts the run around `index`; writes its numbers and the asking item's marker. */
  private count(asking: Element, index: number): void {
    this.manager.numberRun(index).forEach(({ marker, text, isNumber }) => {
      counted.texts.set(marker, text);
      // Another item's bullet waits for that item to ask.
      if (isNumber || marker === asking) {
        writeMarker({ marker, text });
      }
    });
  }

  private static settle(this: void): void {
    const late = [...counted.late];

    counted.texts.clear();
    counted.late.clear();
    late.forEach(([marker, { numbers, indexOf }]) => {
      const index = indexOf();
      const text = counted.texts.get(marker);

      if (text !== undefined) {
        writeMarker({ marker, text });
      } else if (index !== undefined) {
        numbers.count(marker, index);
      }
    });
    counted.texts.clear();
  }
}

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
   * The markers of the unbroken run of list blocks around `index`.
   * @param index - a list block's place in the document
   */
  numberRun(index: number): Array<NumberedMarker & { isNumber: boolean }> {
    const groups: OpenGroups = new Map();
    const run: Array<NumberedMarker & { isNumber: boolean }> = [];

    for (const at of this.placesFrom(this.findRunStart(index))) {
      const block = this.blocks.getBlockByIndex(at);

      if (block?.name !== TOOL_NAME) {
        break;
      }

      const numbered = this.numberNext(block, at, groups);
      const bullet = numbered === null && this.getBlockStyle(block) === 'unordered' ? this.markerOf(block) : null;

      if (numbered !== null) {
        run.push({ ...numbered, isNumber: true });
      } else if (bullet !== null) {
        const depth = this.depthValidator.getBlockDepth(block);
        const base = [...groups.values()][0]?.baseDepth ?? depth;

        run.push({ marker: bullet, text: this.markerCalculator.getBulletCharacter(Math.max(0, depth - base)), isNumber: false });
      }
    }

    return run;
  }

  /** A list block's own number or bullet. */
  markerOf(block: ReturnType<BlocksAPI['getBlockByIndex']>): Element | null {
    // List items hold no other block's holder, so the first marker is their own.
    return block?.name === TOOL_NAME ? block.holder?.querySelector('[data-list-marker]') ?? null : null;
  }

  private *placesFrom(start: number): Generator<number> {
    const count = this.blocks.getBlocksCount();

    for (const offset of Array(Math.max(0, count - start)).keys()) {
      yield start + offset;
    }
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
