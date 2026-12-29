import type { BlokModules } from '../../types-internal/blok-modules';
import type { Block } from '../block';
import { isBlockReadOnly } from './read-only-blocks';

type Modules = Pick<BlokModules, 'ReadOnly' | 'BlockManager'>;

const blockAt = ({ BlockManager }: Modules, node: Node | null): Block | undefined => {
  const element = node instanceof HTMLElement ? node : node?.parentElement;

  return element ? BlockManager.getBlock(element) : undefined;
};

/** The blocks that hold selected text, from the first to the last. */
const blocksOf = (modules: Modules, { anchorNode, focusNode }: Selection, range: Range | null): Block[] => {
  const anchor = blockAt(modules, anchorNode);
  const focus = blockAt(modules, focusNode);

  if (!anchor || !focus || anchor === focus || range === null) {
    return [anchor, focus].flatMap((block) => block ?? []);
  }

  const { blocks } = modules.BlockManager;
  const [first, last] = [blocks.indexOf(anchor), blocks.indexOf(focus)].sort((one, other) => one - other);
  const end = document.createRange();

  // A triple click ends at the start of the next block and takes none of its text.
  end.setStart(blocks[last].holder, 0);
  end.setEnd(range.endContainer, range.endOffset);

  return blocks.slice(first, end.toString() === '' ? last : last + 1);
};

/**
 * Whether what stands in this element may only be read: the editor is
 * read-only, or the block of the element acts so (BlockTool.isReadOnly).
 * @param modules - the editor's modules
 * @param element - an element inside a block
 */
export const isElementReadOnly = ({ ReadOnly, BlockManager }: Modules, element: HTMLElement): boolean =>
  ReadOnly.isEnabled || isBlockReadOnly(BlockManager.getBlockByChildNode(element), (id) => BlockManager.getBlockById(id));

/**
 * Whether the selected text may only be read: the editor is read-only, or a
 * selected block acts so (BlockTool.isReadOnly, here or above).
 * @param modules - the editor's modules
 * @param selection - the current selection
 */
export const isTextReadOnly = (modules: Modules, selection: Selection | null): boolean => {
  if (modules.ReadOnly.isEnabled) {
    return true;
  }
  if (selection === null) {
    return false;
  }

  const range = selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

  return blocksOf(modules, selection, range).some((block) => isBlockReadOnly(block, (id) => modules.BlockManager.getBlockById(id)));
};
