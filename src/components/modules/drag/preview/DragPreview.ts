/**
 * DragPreview - Manages the visual preview element during drag operations
 */

import type { Block } from '../../../block';
import { Dom as $ } from '../../../dom';
import { twMerge } from '../../../utils/tw';
import { PREVIEW_STYLES } from '../utils/drag.constants';

/** The selection plate and flash draw from these marks (main.css); a copy keeps them, so the ghost would show a plate. */
const PLATE_MARKS = ['data-blok-plate', 'data-blok-plate-cover', 'data-blok-flash'];

const stripPlateMarks = (clone: HTMLElement): void => {
  [clone, ...clone.querySelectorAll(PLATE_MARKS.map((mark) => `[${mark}]`).join(','))].forEach((el) => {
    PLATE_MARKS.forEach((mark) => el.removeAttribute(mark));
  });
};

export class DragPreview {
  private element: HTMLElement | null = null;
  /** Pointer position inside the grabbed block, so the ghost keeps that spot under the pointer (Notion). */
  private grabX = 0;
  private grabY = 0;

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

    // Remove toggle children container — it causes visual duplication in the ghost
    // since the children are also dragged as separate blocks
    clone.querySelector('[data-blok-toggle-children]')?.remove();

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

    preview.setAttribute('data-blok-testid', 'drag-preview');
    // Body-mounted: scope attribute required for scoped utilities — see createSingle.
    preview.setAttribute('data-blok-interface', 'drag-preview');
    // The clones duplicate block content that already exists in the DOM, which
    // would otherwise enter the accessibility tree twice. Hide the ghost.
    preview.setAttribute('aria-hidden', 'true');
    preview.setAttribute('inert', '');

    // Get block holder dimensions to capture actual spacing
    const blockInfo = blocks.map((block) => {
      const holderRect = block.holder.getBoundingClientRect();
      const contentElement = block.holder.querySelector('[data-blok-element-content]');

      if (!contentElement) {
        return { width: 0, height: 0, element: null, holderHeight: 0 };
      }

      const contentRect = contentElement.getBoundingClientRect();

      return {
        width: contentRect.width,
        height: contentRect.height,
        element: contentElement,
        holderHeight: holderRect.height, // Includes margins/padding
      };
    });

    // Calculate cumulative top positions using actual block holder heights
    const positions = blockInfo.reduce<number[]>((acc, _, index) => {
      if (index === 0) {
        acc.push(0);
      } else {
        const previousTop = acc[index - 1];
        const previousHolderHeight = blockInfo[index - 1].holderHeight;

        acc.push(previousTop + previousHolderHeight);
      }

      return acc;
    }, []);

    // Calculate total dimensions
    const maxWidth = Math.max(...blockInfo.map(info => info.width), 0);
    const lastIndex = blockInfo.length - 1;
    const totalHeight = lastIndex >= 0
      ? positions[lastIndex] + blockInfo[lastIndex].height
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
      clone.style.left = '0';
      clone.style.zIndex = `${blocks.length - index}`;

      preview.appendChild(clone);
    });

    // Set explicit dimensions on the preview container
    // This is necessary because absolutely positioned children don't contribute to parent size
    preview.style.width = `${maxWidth}px`;
    preview.style.height = `${totalHeight}px`;

    this.element = preview;

    return preview;
  }

  /**
   * Update preview position based on cursor coordinates
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   */
  updatePosition(clientX: number, clientY: number): void {
    if (!this.element) {
      return;
    }

    this.element.style.left = `${clientX - this.grabX}px`;
    this.element.style.top = `${clientY - this.grabY}px`;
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
   * Hand the element over to a caller-driven animation (e.g. the column-drop
   * ghost settle) and forget it, so a later destroy() won't remove it mid-flight.
   * @returns The preview element, or null when none exists
   */
  release(): HTMLElement | null {
    const element = this.element;

    this.element = null;

    return element;
  }

  /**
   * Remove the preview element from DOM and clean up
   */
  destroy(): void {
    if (this.element && this.element.parentNode) {
      this.element.remove();
    }

    this.element = null;
  }
}
