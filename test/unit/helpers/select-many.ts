import type { Block } from '../../../src/components/block';

interface SelectsOne {
  selectBlock?: (block: Block) => void;
  unselectBlock?: (block: Block) => void;
}

/**
 * `selectBlocks` and `unselectBlocks` for a BlockSelection double: spread it in
 * next to the double's own `selectBlock` and `unselectBlock`, which then hear
 * of every block.
 */
export const selectMany = {
  selectBlocks(this: SelectsOne, blocks: readonly Block[]): void {
    blocks.forEach((block) => this.selectBlock?.(block));
  },
  unselectBlocks(this: SelectsOne, blocks: readonly Block[]): void {
    blocks.filter((block) => block.selected).forEach((block) => this.unselectBlock?.(block));
  },
};
