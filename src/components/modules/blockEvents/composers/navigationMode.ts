import { isEscapeConsumed } from '../../../utils/consumed-escape';

import type { Block } from '../../../block';

import { BlockEventComposer } from './__base';

/**
 * NavigationMode Composer: Escape from a caret selects the caret's block.
 * Keys on the selection go through BlockSelectionKeys' action table.
 */
export class NavigationMode extends BlockEventComposer {
  /**
   * Handles Escape key press to enable navigation mode.
   * Called when user presses Escape while editing a block.
   * @param event - keyboard event
   * @returns true if event was handled
   */
  public handleEscape(event: KeyboardEvent): boolean {
    // A popover closed on this press already. One Escape = one layer.
    if (event.key !== 'Escape' || isEscapeConsumed(event)) {
      return false;
    }

    const { BlockSelection, BlockSettings, InlineToolbar, Toolbar } = this.Blok;

    /**
     * If any toolbar is open, let the UI module handle closing it
     */
    if (BlockSettings.opened || InlineToolbar.opened || Toolbar.toolbox.opened) {
      return false;
    }

    /**
     * If blocks are selected, let the UI module handle clearing selection
     */
    if (BlockSelection.anyBlockSelected) {
      return false;
    }

    event.preventDefault();
    Toolbar.close();

    if (this.ancestorClaimsEscape(event)) {
      return true;
    }

    BlockSelection.enableNavigationMode();

    return true;
  }

  /**
   * A container may take the first Escape from a caret inside it, nearest first
   * (a table selects the cell, RULES C6).
   * @param event - the Escape keydown
   */
  private ancestorClaimsEscape(event: KeyboardEvent): boolean {
    const { BlockManager } = this.Blok;
    const parentOf = (block: Block): Block | undefined =>
      block.parentId === null ? undefined : BlockManager.getBlockById(block.parentId);
    const climb = (block: Block | undefined): boolean =>
      block !== undefined && (block.onNavigationEscape(event) || climb(parentOf(block)));
    const current = BlockManager.currentBlock;

    return current !== undefined && climb(parentOf(current));
  }
}
