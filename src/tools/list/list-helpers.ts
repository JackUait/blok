/**
 * List Helpers - Helper functions for ListItem operations.
 *
 * Extracted from ListItem to reduce file size.
 */

import { INDENT_PER_LEVEL } from './constants';
import { applyChecklistCheckedState } from './dom-builder';
import type { ListDepthValidator } from './depth-validator';
import type { BlocksAPI , ListMarkerCalculator } from './marker-calculator';
import type { ListItemStyle } from './types';

/**
 * Get the content element from a list item wrapper
 */
export const getContentElement = (
  element: HTMLElement | null,
  style: ListItemStyle
): HTMLElement | null => {
  if (!element) return null;

  if (style === 'checklist') {
    const checklistContent = element.querySelector('[data-blok-testid="list-checklist-content"]');
    return checklistContent instanceof HTMLElement ? checklistContent : null;
  }

  const contentContainer = element.querySelector('[data-blok-testid="list-content-container"]');
  return contentContainer instanceof HTMLElement ? contentContainer : null;
}

/**
 * Update the checked state for checklist items — syncs the checkbox control
 * and the text element (data-checked + strike-through) via the shared updater.
 */
export const updateCheckboxState = (
  element: HTMLElement | null,
  checked: boolean
): void => {
  const checkbox = element?.querySelector('input[type="checkbox"]');

  if (!(checkbox instanceof HTMLInputElement)) {
    return;
  }

  applyChecklistCheckedState(checkbox, getContentElement(element ?? null, 'checklist'), checked);
}

/**
 * Adjust the depth of a list item to the specified value
 */
export const adjustDepthTo = (
  element: HTMLElement | null,
  data: { depth?: number },
  newDepth: number
): void => {
  // Update the data-list-depth attribute on the wrapper
  if (element) {
    element.setAttribute('data-list-depth', String(newDepth));
  }

  // Update DOM element's indentation
  const listItemEl = element?.querySelector('[role="listitem"]');

  if (listItemEl instanceof HTMLElement) {
    listItemEl.style.marginInlineStart = newDepth > 0
      ? `${newDepth * INDENT_PER_LEVEL}px`
      : '';
  }

  // Update data depth after DOM updates
  // eslint-disable-next-line no-param-reassign
  data.depth = newDepth;
};

/**
 * Get the depth of a block by reading from its DOM
 */
export const getBlockDepth = (
  block: ReturnType<BlocksAPI['getBlockByIndex']>,
  depthValidator: ListDepthValidator
): number => {
  return depthValidator.getBlockDepth(block);
}

/**
 * Get the style of a block by reading from its DOM
 */
export const getBlockStyle = (
  block: ReturnType<BlocksAPI['getBlockByIndex']>,
  markerCalculator: ListMarkerCalculator
): ListItemStyle | null => {
  return markerCalculator.getBlockStyle(block);
}

/**
 * Get the appropriate bullet character based on nesting depth
 */
export const getBulletCharacter = (
  depth: number,
  markerCalculator: ListMarkerCalculator
): string => {
  return markerCalculator.getBulletCharacter(depth);
}

/**
 * Get the sibling index for marker calculation
 */
export const getSiblingIndex = (
  blockId: string | undefined,
  currentDepth: number,
  style: ListItemStyle,
  blocks: BlocksAPI,
  markerCalculator: ListMarkerCalculator
): number => {
  const currentBlockIndex = blockId
    ? blocks.getBlockIndex(blockId) ?? blocks.getCurrentBlockIndex()
    : blocks.getCurrentBlockIndex();

  if (currentBlockIndex <= 0) {
    return 0;
  }

  return markerCalculator.getSiblingIndex(currentBlockIndex, currentDepth, style);
}

/**
 * Get the starting number for this list group
 */
export const getListStartValue = (
  siblingIndex: number,
  targetDepth: number,
  blockId: string | undefined,
  data: { start?: number; style: ListItemStyle },
  blocks: BlocksAPI,
  markerCalculator: ListMarkerCalculator
): number => {
  if (siblingIndex === 0) {
    return data.start ?? 1;
  }

  const currentBlockIndex = blockId
    ? blocks.getBlockIndex(blockId) ?? blocks.getCurrentBlockIndex()
    : blocks.getCurrentBlockIndex();

  const firstItemIndex = markerCalculator.findFirstItemIndex(
    currentBlockIndex - 1,
    targetDepth,
    siblingIndex,
    data.style
  );
  if (firstItemIndex === null) {
    return 1;
  }

  return markerCalculator.getBlockStartValue(firstItemIndex);
}

/**
 * Get the ordered list marker text based on depth and index
 */
export const getOrderedMarkerText = (
  index: number,
  depth: number,
  data: { start?: number; style: ListItemStyle },
  blockId: string | undefined,
  blocks: BlocksAPI,
  markerCalculator: ListMarkerCalculator
): string => {
  const startValue = getListStartValue(index, depth, blockId, data, blocks, markerCalculator);
  const actualNumber = startValue + index;

  const blockIndex = blockId
    ? blocks.getBlockIndex(blockId) ?? blocks.getCurrentBlockIndex()
    : blocks.getCurrentBlockIndex();
  const visualDepth = markerCalculator.getVisualDepth(blockIndex, depth);

  return markerCalculator.formatNumber(actualNumber, visualDepth);
}
