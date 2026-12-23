/**
 * Toggle Lifecycle - Lifecycle methods for ToggleItem (render, state updates).
 *
 * Extracted from ToggleItem to reduce file size.
 */

import type { API } from '../../../types';

import { mountChildBlocks, withSlotlessDescendants } from '../nested-blocks';
import { isTextBlankWithoutChrome } from '../../components/utils/own-element';
import { setupPlaceholder } from '../../components/utils/placeholder';

import { hide as hideTooltip, show as showTooltip } from '../../components/utils/tooltip';

import { TOGGLE_ATTR } from './constants';
import { buildToggleItem } from './dom-builder';
import type { ArrowTooltip, ToggleDOMBuilderContext } from './dom-builder';

/**
 * Tooltip callbacks for the disclosure arrow. delay 500 matches the editor's
 * other chrome controls (plus button, settings toggler).
 */
export const createArrowTooltip = (): ArrowTooltip => ({
  show: (element, content) => showTooltip(element, content, { delay: 500 }),
  hide: hideTooltip,
});

/**
 * Whether a click on a read-only toggle's title should open or close it.
 * A click on a link, or one that ends a text selection, should not.
 *
 * @param event - the click on the title
 */
export const isTitleToggleClick = (event: MouseEvent): boolean => {
  const target = event.target;

  if (target instanceof Element && target.closest('a, button, [role="link"], [role="button"]') !== null) {
    return false;
  }

  const selection = window.getSelection();

  return selection === null || selection.isCollapsed;
};

/**
 * Sync the wrapper's data-blok-toggle-empty attribute to reflect whether the
 * toggle's body has any visible text. Reads `textContent` off the child
 * container directly so the state updates live as the user types (or deletes).
 * The attribute hollows the arrow's triangle via the
 * in-data-[blok-toggle-empty=true] Tailwind variant on ARROW_STYLES.
 *
 * @param wrapper - The toggle wrapper element that receives the attribute
 * @param childContainer - The element that hosts the child block holders
 */
export const updateToggleEmptyState = (
  wrapper: HTMLElement | null,
  childContainer: HTMLElement | null
): void => {
  if (wrapper === null) {
    return;
  }

  // A nested toggle's arrow and body placeholder are chrome, not content.
  const isEmpty = String(childContainer === null || isTextBlankWithoutChrome(childContainer));

  // Every toggle runs this on every add or remove in the document. Writing an
  // equal value still reports the toggle itself as changed.
  if (wrapper.getAttribute(TOGGLE_ATTR.toggleEmpty) !== isEmpty) {
    wrapper.setAttribute(TOGGLE_ATTR.toggleEmpty, isEmpty);
  }
};

/**
 * Context for rendering a toggle item
 */
export interface ToggleRenderContext extends ToggleDOMBuilderContext {
  placeholder: string;
}

/**
 * Result of rendering a toggle item
 */
export interface ToggleRenderResult {
  wrapper: HTMLElement;
  contentElement: HTMLElement;
  arrowElement: HTMLElement;
  bodyPlaceholderElement: HTMLElement;
  childContainerElement: HTMLElement;
}

/**
 * Render a toggle item with placeholder support.
 *
 * @param context - The render context
 * @returns Object containing the wrapper, content, arrow, and body placeholder elements
 */
export const renderToggleItem = (context: ToggleRenderContext): ToggleRenderResult => {
  const result = buildToggleItem(context);

  if (result.contentElement) {
    setupPlaceholder(result.contentElement, context.placeholder, 'data-blok-placeholder-active', 'always-active');
  }

  return result;
};

/**
 * Update the arrow rotation and wrapper's open state attribute.
 *
 * @param arrowEl - The arrow element to rotate
 * @param wrapper - The wrapper element to update the open attribute on
 * @param isOpen - Whether the toggle is open
 */
export const updateArrowState = (
  arrowEl: HTMLElement,
  wrapper: HTMLElement,
  isOpen: boolean,
  ariaLabels: { collapse: string; expand: string } = { collapse: 'Collapse', expand: 'Expand' }
): void => {
  const svg = arrowEl.querySelector('svg');

  if (svg) {
    svg.style.transform = isOpen ? 'rotate(90deg)' : '';
  }

  arrowEl.setAttribute('aria-label', isOpen ? ariaLabels.collapse : ariaLabels.expand);
  arrowEl.setAttribute('aria-expanded', String(isOpen));
  wrapper.setAttribute(TOGGLE_ATTR.toggleOpen, String(isOpen));
};

/**
 * Show or hide child block holders based on the toggle's open state.
 * Covers descendants of slotless children too (see withSlotlessDescendants).
 * Children are hidden via the 'hidden' CSS class (display: none), not removed from the DOM.
 *
 * @param api - Blok API instance
 * @param blockId - The toggle block's id
 * @param isOpen - Whether the toggle is currently open (expanded)
 * @param childContainer - Optional child container element for aria-hidden management
 * @param arrowElement - Optional arrow element to receive focus when collapsing with focus inside children
 */
export const updateChildrenVisibility = (
  api: API,
  blockId: string,
  isOpen: boolean,
  childContainer?: HTMLElement | null,
  arrowElement?: HTMLElement | null
): void => {
  // A slotless child's own children live in this slot too, so they mount and
  // hide with it.
  const children = withSlotlessDescendants(api.blocks.getChildren(blockId), id => api.blocks.getChildren(id));

  // Before hiding, check if focus is inside the child container and move it to arrow
  if (!isOpen && childContainer && arrowElement && childContainer.contains(document.activeElement)) {
    arrowElement.focus();
  }

  if (childContainer) {
    mountChildBlocks(childContainer, children);
  }

  for (const child of children) {
    if (isOpen) {
      child.holder.classList.remove('hidden');
    } else {
      child.holder.classList.add('hidden');
    }
  }

  if (childContainer) {
    if (isOpen) {
      childContainer.removeAttribute('aria-hidden');
    } else {
      childContainer.setAttribute('aria-hidden', 'true');
    }
  }
};

/**
 * Update visibility of the body placeholder based on toggle state and children.
 * The placeholder is shown only when the toggle is open, has no children, and is not read-only.
 *
 * @param bodyPlaceholder - The body placeholder element
 * @param api - Blok API instance
 * @param blockId - The toggle block's id
 * @param isOpen - Whether the toggle is currently open
 * @param readOnly - Whether the editor is in read-only mode
 */
export const updateBodyPlaceholderVisibility = (
  bodyPlaceholder: HTMLElement | null,
  api: API,
  blockId: string,
  isOpen: boolean,
  readOnly: boolean
): void => {
  if (bodyPlaceholder === null) {
    return;
  }

  if (readOnly) {
    bodyPlaceholder.classList.add('hidden');

    return;
  }

  const children = api.blocks.getChildren(blockId);
  const shouldShow = isOpen && children.length === 0;

  if (shouldShow) {
    bodyPlaceholder.classList.remove('hidden');
  } else {
    bodyPlaceholder.classList.add('hidden');
  }
};
