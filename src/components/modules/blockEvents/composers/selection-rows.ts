import type { Block } from '../../../block';
import { isHiddenInTree } from '../../blockManager/new-block-placement';

import { BlockEventComposer } from './__base';
import { shortcut, stepFromPivot } from './selection-actions';

const isArrow = shortcut([ 'ArrowUp', 'ArrowDown' ]);

const insideEditable = (element: Element | null): boolean =>
  element?.closest('[contenteditable]:not([contenteditable="false"])') != null;

/**
 * Rows a block draws itself, such as a database's, reached with Up and Down
 * (RULES C8, Q9). Core holds no block selection while a row is picked: the
 * block's own pick shows it, and the block's `onNavigationStep` moves it.
 * Core keeps only the block, so the next arrow goes back to it.
 */
export class SelectionRows extends BlockEventComposer {
  /** The block whose row is picked, until its pick ends. */
  private host: Block | undefined;

  /** Whether a block's row is picked by an arrow. */
  public get active(): boolean {
    return this.host !== undefined;
  }

  /**
   * Up onto a block from below picks its last row; Down from the one selected
   * block picks its first. Down from the block above selects the block first.
   * @param pivot - the selection's moving end
   * @param target - the block the step would select
   * @param step - 1 for down, -1 for up
   * @param alone - whether the pivot is the only selected root
   * @returns true when a row was picked
   */
  public enter(pivot: Block, target: Block, step: 1 | -1, alone: boolean): boolean {
    const host = step < 0 ? target : pivot;

    if (step < 0 ? target === pivot || this.isUnder(pivot, target) : !alone) {
      return false;
    }
    if (!host.onNavigationStep(step < 0 ? 'enter-last' : 'enter-first')) {
      return false;
    }
    this.Blok.BlockSelection.clearSelection();
    this.host = host;

    return true;
  }

  /**
   * An arrow while a row is picked: the block moves its pick, and past its
   * first or last row the block or the one after it is selected.
   * @param event - the keydown, with no block selected
   * @returns true when the key was taken
   */
  public key(event: KeyboardEvent): boolean {
    const host = this.host;

    if (host === undefined || !isArrow(event)) {
      return false;
    }
    if (!this.Blok.BlockManager.blocks.includes(host) || !host.onNavigationStep('holds')) {
      this.host = undefined;

      return false;
    }
    if (insideEditable(document.activeElement)) {
      this.drop();

      return false;
    }
    const up = event.key === 'ArrowUp';

    if (!host.onNavigationStep(up ? 'previous' : 'next')) {
      // Down past the last row: the block after, or the pick stays at the page end.
      const target = up ? host : stepFromPivot(this.Blok.BlockManager.blocks, host, 1, (block) => this.shows(block));

      if (up || target !== host) {
        this.drop();
        this.Blok.BlockSelection.navigateTo(target);
      }
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    return true;
  }

  /** Ends the pick: a block selection took over. */
  public drop(): void {
    this.host?.onNavigationStep('leave');
    this.host = undefined;
  }

  private shows(block: Block): boolean {
    return !isHiddenInTree(block, (id) => this.Blok.BlockManager.getBlockById(id));
  }

  /**
   * Whether `block` sits under `ancestor`.
   * @param block - the candidate descendant
   * @param ancestor - the ancestor
   * @param seen - blocks already walked, so a parent cycle ends
   */
  private isUnder(block: Block, ancestor: Block, seen: readonly Block[] = []): boolean {
    const parent = block.parentId === null ? undefined : this.Blok.BlockManager.getBlockById(block.parentId);

    return parent !== undefined && !seen.includes(parent) && (parent === ancestor || this.isUnder(parent, ancestor, [...seen, parent]));
  }
}
