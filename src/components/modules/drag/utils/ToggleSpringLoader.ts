import type { Block } from '../../../block';
import { isCollapsedToggleBlock } from './toggleState';
import { flashBlock } from '../../../utils/flash-block';

const SPRING_LOAD_DELAY_MS = 500;
const SPRING_LOADING_ATTR = 'data-blok-spring-loading';

/**
 * Manages the spring-loading hover timer for collapsed toggle blocks during drag.
 * After SPRING_LOAD_DELAY_MS of hovering over a closed toggle, it auto-expands it.
 */
export class ToggleSpringLoader {
  private timerId: ReturnType<typeof setTimeout> | null = null;
  private currentBlock: Block | null = null;

  /**
   * Called on every mousemove during drag with the current hovered block (or null).
   * Starts/resets/cancels the spring-load timer as appropriate.
   */
  public update(block: Block | null): void {
    if (block === this.currentBlock) {
      return; // Same block — don't restart timer
    }

    this.clearTimer();

    if (block === null || !isCollapsedToggleBlock(block)) {
      this.currentBlock = null;
      return;
    }

    this.currentBlock = block;
    block.holder.setAttribute(SPRING_LOADING_ATTR, '');

    this.timerId = setTimeout(() => {
      this.timerId = null;
      if (this.currentBlock) {
        this.currentBlock.holder.removeAttribute(SPRING_LOADING_ATTR);
        this.currentBlock.call('expand');
        // The drop-into fill already marks the toggle; a flash would stack a second plate on it.
        if (this.currentBlock.holder.getAttribute('data-drop-indicator') !== 'into') {
          flashBlock(this.currentBlock.holder);
        }
        this.currentBlock = null;
      }
    }, SPRING_LOAD_DELAY_MS);
  }

  /**
   * Cancels any pending spring-load timer and cleans up visual state.
   * Call on drag end / cleanup.
   */
  public cancel(): void {
    this.clearTimer();
    this.currentBlock = null;
  }

  private clearTimer(): void {
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    if (this.currentBlock) {
      this.currentBlock.holder.removeAttribute(SPRING_LOADING_ATTR);
      this.currentBlock = null;
    }
  }
}
