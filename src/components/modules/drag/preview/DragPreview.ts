/**
 * DragPreview - Manages the visual preview element during drag operations
 */

import type { Block } from '../../../block';
import { DATA_ATTR } from '../../../constants/data-attributes';
import { Dom as $ } from '../../../dom';
import { twMerge } from '../../../utils/tw';
import { DRAG_CONFIG, PREVIEW_STYLES } from '../utils/drag.constants';
import { tableGridRect } from '../utils/tableGrid';
import { largest } from '../../../../shared/large-arrays';

/** The selection plate and flash draw from these marks (main.css); a copy keeps them, so the ghost would show a plate. */
const PLATE_MARKS = ['data-blok-plate', 'data-blok-plate-cover', 'data-blok-flash'];

const stripPlateMarks = (clone: HTMLElement): void => {
  [clone, ...clone.querySelectorAll(PLATE_MARKS.map((mark) => `[${mark}]`).join(','))].forEach((el) => {
    PLATE_MARKS.forEach((mark) => el.removeAttribute(mark));
  });
};

/** A table's grid with its outer border: the table element draws that border, outside the rows. */
const tableGhostRect = (content: HTMLElement): DOMRect | null => {
  const table = content.querySelector('[data-blok-table-row]')?.closest('table');

  return table instanceof HTMLElement ? table.getBoundingClientRect() : tableGridRect(content);
};

export class DragPreview {
  private element: HTMLElement | null = null;
  /** The pointer when the ghost got its `left` and `top`. */
  private placedAt: { element: HTMLElement; x: number; y: number } | null = null;
  /** Pointer position inside the grabbed block, so the ghost keeps that spot under the pointer (Notion). */
  private grabX = 0;
  private grabY = 0;
  /** How far the ghost's box starts left of and above the grabbed content. */
  private boxX: number = DRAG_CONFIG.blockBoxOutset;
  private boxY = 0;

  /**
   * Remember where in the block the pointer grabbed it.
   * @param x - pointer X minus the block's left
   * @param y - pointer Y minus the block's top
   */
  setGrabOffset(x: number, y: number): void {
    this.grabX = x;
    this.grabY = y;
  }

  /**
   * Create a single-block preview element
   * @param contentElement - Element to clone for preview
   * @param isStretched - Whether block is stretched
   * @param block - Optional block being dragged (used to show children badge)
   * @returns Preview element
   */
  createSingle(contentElement: HTMLElement, isStretched: boolean, block?: Block): HTMLElement {
    const preview = $.make('div', PREVIEW_STYLES.base);

    preview.setAttribute('data-blok-testid', 'drag-preview');
    // The preview is body-mounted, outside the editor root. Compiled Tailwind
    // utilities are scoped to `[data-blok-interface]`/`[data-blok-popover]`
    // roots, so without this bare attribute the preview's own base styles
    // (fixed positioning, opacity) and the cloned content's typography die in
    // consumer apps. Enforced by body-mount-scope-law.test.ts.
    preview.setAttribute('data-blok-interface', 'drag-preview');
    // The clone duplicates block content that already exists in the DOM, which
    // would otherwise enter the accessibility tree twice. Hide the ghost.
    preview.setAttribute('aria-hidden', 'true');
    preview.setAttribute('inert', '');
    const clone = contentElement.cloneNode(true) as HTMLElement;

    stripPlateMarks(clone);

    // Notion's ghost clones the whole block: a callout keeps its lines and an
    // open toggle its children. A closed toggle's children stay hidden in the clone.

    // Reset styles on clone
    clone.className = twMerge(PREVIEW_STYLES.content, isStretched ? 'max-w-none' : '');

    // Set explicit width on clone so percentage-based children (e.g. table cells)
    // have a sizing reference inside the position:fixed preview container
    const computedWidth = contentElement.getBoundingClientRect().width;

    if (computedWidth > 0) {
      clone.style.width = `${computedWidth}px`;
    }

    // Reset margin on the tool's rendered element (first child) to prevent offset
    const toolElement = clone.firstElementChild as HTMLElement | null;

    if (toolElement) {
      toolElement.className = twMerge(toolElement.className, 'm-0!');
    }

    preview.appendChild(clone);

    const part = contentElement.querySelector(`[${DATA_ATTR.dragGhost}]`);
    const grid = block?.name === 'table'
      ? tableGhostRect(contentElement)
      : part?.getBoundingClientRect() ?? null;

    if (grid !== null) {
      // Notion's table ghost is its grid alone; a block may mark the part its ghost shows.
      const content = contentElement.getBoundingClientRect();

      this.boxX = content.left - grid.left;
      this.boxY = content.top - grid.top;
      preview.style.width = `${grid.width}px`;
      preview.style.height = `${grid.height}px`;
      preview.style.overflow = 'hidden';
      clone.style.marginLeft = `${this.boxX}px`;
      clone.style.marginTop = `${this.boxY}px`;
    } else {
      // Notion's ghost is the block box: the content plus 6px on each side.
      // A stretched block (a database) already spans it.
      this.boxX = isStretched ? 0 : DRAG_CONFIG.blockBoxOutset;
      this.boxY = 0;
      preview.style.paddingLeft = `${this.boxX}px`;
      preview.style.paddingRight = `${this.boxX}px`;
    }

    // Show a subtle badge when dragging a block that has hidden children
    const childCount = block?.contentIds?.length ?? 0;

    if (childCount > 0) {
      const badge = $.make('span', 'absolute bottom-1 right-1 text-xs text-gray-400 bg-white/80 px-1 rounded-(--blok-radius-control-sm)');
      badge.setAttribute('data-blok-children-badge', '');
      badge.textContent = `+${childCount}`;
      preview.appendChild(badge);
    }

    this.element = preview;

    return preview;
  }

  /**
   * Create a stacked preview element for multiple blocks
   * @param blocks - Array of blocks to preview
   * @returns Preview element with stacked blocks
   */
  createMulti(blocks: Block[]): HTMLElement {
    const preview = $.make('div', PREVIEW_STYLES.base);

    this.boxX = DRAG_CONFIG.blockBoxOutset;
    this.boxY = 0;

    preview.setAttribute('data-blok-testid', 'drag-preview');
    // Body-mounted: scope attribute required for scoped utilities — see createSingle.
    preview.setAttribute('data-blok-interface', 'drag-preview');
    // The clones duplicate block content that already exists in the DOM, which
    // would otherwise enter the accessibility tree twice. Hide the ghost.
    preview.setAttribute('aria-hidden', 'true');
    preview.setAttribute('inert', '');

    // Each row keeps its place on the page, measured from the first row's top:
    // list rows overlap their holders, so summed holder heights spread them out.
    const blockInfo = blocks.map((block) => {
      const contentElement = block.holder.querySelector('[data-blok-element-content]');

      if (!contentElement) {
        return { width: 0, top: 0, bottom: 0, element: null };
      }

      const contentRect = contentElement.getBoundingClientRect();

      return { width: contentRect.width, top: contentRect.top, bottom: contentRect.bottom, element: contentElement };
    });

    const measured = blockInfo.filter(info => info.element !== null);
    const firstTop = measured.length > 0 ? measured[0].top : 0;
    const positions = blockInfo.map(info => info.top - firstTop);

    // Calculate total dimensions
    const maxWidth = Math.max(largest(blockInfo.map(info => info.width)), 0);
    const totalHeight = measured.length > 0
      ? largest(measured.map(info => info.bottom)) - firstTop
      : 0;

    // Create stacked blocks
    blocks.forEach((block, index) => {
      const info = blockInfo[index];

      if (!info.element) {
        return;
      }

      const clone = info.element.cloneNode(true) as HTMLElement;

      stripPlateMarks(clone);

      // Remove toggle children container — children are already represented as separate
      // stacked blocks in the multi-block preview
      clone.querySelector('[data-blok-toggle-children]')?.remove();

      clone.className = twMerge(PREVIEW_STYLES.content, block.stretched ? 'max-w-none' : '');

      // Reset margin on the tool's rendered element (first child) to prevent offset
      const toolElement = clone.firstElementChild as HTMLElement | null;

      if (toolElement) {
        toolElement.className = twMerge(toolElement.className, 'm-0!');
      }

      // Position with cumulative offset
      clone.style.position = 'absolute';
      clone.style.top = `${positions[index]}px`;
      clone.style.left = `${DRAG_CONFIG.blockBoxOutset}px`;
      clone.style.zIndex = `${blocks.length - index}`;

      preview.appendChild(clone);
    });

    // Set explicit dimensions on the preview container
    // This is necessary because absolutely positioned children don't contribute to parent size
    preview.style.width = `${maxWidth > 0 ? maxWidth + 2 * DRAG_CONFIG.blockBoxOutset : 0}px`;
    preview.style.height = `${totalHeight}px`;


    this.element = preview;

    return preview;
  }

  /**
   * Update preview position based on cursor coordinates. Only the first call
   * places the box. Later ones shift it: a new `left` or `top` lays out the
   * page, and after a layout the browser searches it for the pointer once more.
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   */
  updatePosition(clientX: number, clientY: number): void {
    if (!this.element) {
      return;
    }

    if (this.placedAt?.element === this.element) {
      // Whole device pixels, as a box is drawn at, or the text would blur.
      const snap = (shift: number): number => Math.round(shift * window.devicePixelRatio) / window.devicePixelRatio;

      this.element.style.transform = `translate(${snap(clientX - this.placedAt.x)}px, ${snap(clientY - this.placedAt.y)}px)`;

      return;
    }

    this.placedAt = { element: this.element, x: clientX, y: clientY };
    // The grab was measured from the content; the ghost starts at the block box.
    this.element.style.left = `${clientX - this.grabX - this.boxX}px`;
    this.element.style.top = `${clientY - this.grabY - this.boxY}px`;
  }

  /**
   * Show the preview element
   */
  show(): void {
    if (!this.element) {
      return;
    }

    this.element.style.display = 'block';
  }

  /**
   * Hide the preview element (without removing from DOM)
   */
  hide(): void {
    if (!this.element) {
      return;
    }

    this.element.style.display = 'none';
  }

  /**
   * Get the preview element
   */
  getElement(): HTMLElement | null {
    return this.element;
  }

  /**
   * Check if preview exists
   */
  exists(): boolean {
    return this.element !== null;
  }



  /**
   * Remove the preview element from DOM and clean up
   */
  destroy(): void {
    if (this.element && this.element.parentNode) {
      this.element.remove();
    }

    this.element = null;
    this.placedAt = null;
  }
}
