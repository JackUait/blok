/**
 * One depth-first walk over a document's blocks, for the readers that need no
 * recursion. An explicit stack: saved blocks can nest deeper than the call stack.
 *
 * PURITY CONTRACT: only pure imports (src/view/*).
 */
import type { ViewBlock } from './document-model';

interface Level<Context> {
  blocks: ViewBlock[];
  at: number;
  context: Context;
  /** The block these children belong to; it leaves `active` when they are done. */
  ownerId?: string;
}

/**
 * Visit blocks and their children in reading order. A block already open
 * above itself is skipped, which breaks parent-reference cycles.
 * @param roots - blocks to start from
 * @param context - value handed to `enter` for the roots
 * @param enter - reads one block and returns the children to walk, with their context
 * @param active - ids open around this walk
 */
export const walkBlocks = <Context>(
  roots: ViewBlock[],
  context: Context,
  enter: (block: ViewBlock, context: Context) => { children: ViewBlock[]; context: Context },
  active: Set<string> = new Set()
): void => {
  const levels: Array<Level<Context>> = [{ blocks: roots, at: 0, context }];
  const leave = (id: string | undefined): void => {
    if (id !== undefined) {
      active.delete(id);
    }
  };

  while (levels.length > 0) {
    const level = levels[levels.length - 1];

    if (level.at >= level.blocks.length) {
      leave(levels.pop()?.ownerId);
      continue;
    }

    const block = level.blocks[level.at++];

    if (block.id !== undefined && active.has(block.id)) {
      continue;
    }
    // Before `enter`: a table reads its cells' blocks there, and one may name the table.
    if (block.id !== undefined) {
      active.add(block.id);
    }

    const next = enter(block, level.context);

    // Most blocks have no children: no level for those.
    if (next.children.length === 0) {
      leave(block.id);
      continue;
    }
    levels.push({ blocks: next.children, at: 0, context: next.context, ownerId: block.id });
  }
};
