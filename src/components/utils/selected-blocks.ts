import { SelectionFakeCursor } from '../selection/fake-cursor';

import { keepNoSelection } from './page-selection';

interface Selectable {
  selected: boolean;
}

/**
 * Selects exactly `marked`. A block that stays unselected is not written to:
 * each write touches its DOM, and Chrome reports every one of them back.
 * @param blocks - every block of the editor
 * @param marked - the blocks to select
 */
export const selectOnly = <B extends Selectable>(blocks: readonly B[], marked: ReadonlySet<B>): void => {
  // Deselecting is also what removes a fake cursor, even from an unselected block.
  const writeAll = SelectionFakeCursor.isPlaced();

  keepNoSelection(() => {
    for (const block of blocks) {
      const selected = marked.has(block);

      if (selected || writeAll || block.selected) {
        block.selected = selected;
      }
    }
  });
};
