import { changeTouchesSubtree, createBlocksApiForEditor, EMPTY_API } from '@bloklabs/core/adapters';
import type { UseBlocksApi } from '@bloklabs/core/adapters';
import type { Blok } from '@/types';
import { safeOff } from './safe-off';
import { solid } from './solid-runtime';

const BLOCK_CHANGED_EVENT = 'block changed';

export interface UseBlocksOptions {
  /**
   * Follow only changes to this block and what is inside it. Null follows the
   * whole document. It limits when reads run again, not what they can see. A
   * container block should set it to its own id, or it redraws on every
   * keystroke in the document.
   */
  within?: () => string | null;
}

/**
 * A reactive view of the block tree. Reads in JSX, a memo or an effect run again
 * when blocks change. Writes go through the editor, so undo and sync work. Call
 * it in a component body. While the editor is null, reads are empty and writes
 * do nothing.
 * @param editor - reads the editor
 * @param options - see {@link UseBlocksOptions}
 */
export const useBlocks = (editor: () => Blok | null, options: UseBlocksOptions = {}): UseBlocksApi => {
  const changes = solid.cell({});
  // In a memo, so a getter that reads more than the editor does not subscribe again.
  const current = solid.memo(editor);
  const api = solid.memo<UseBlocksApi>(() => {
    const ed = current();

    return ed === null ? EMPTY_API : createBlocksApiForEditor(ed, () => void changes.get());
  });

  // It subscribes at once, so a block that a child adds in its first effect is seen.
  solid.syncEffect(current, (ed) => {
    if (ed === null) {
      return undefined;
    }

    // Untracked: an effect that writes blocks would else run again forever.
    const onChanged = (payload?: unknown): void =>
      solid.untrack(() => {
        const within = options.within?.() ?? null;

        if (within === null || changeTouchesSubtree(ed, payload, within)) {
          changes.set({});
        }
      });

    ed.on(BLOCK_CHANGED_EVENT, onChanged);

    return () => safeOff(ed, BLOCK_CHANGED_EVENT, onChanged);
  });

  /** An effect may write blocks: what it reads on the way is not its own to follow. */
  const write = <T>(run: () => T): T => solid.untrack(run);

  // Every method by name: a missing one is then a type error.
  return {
    getById: (id) => api().getById(id),
    getChildren: (parentId) => api().getChildren(parentId),
    insert: (spec) => write(() => api().insert(spec)),
    insertMany: (specs) => write(() => api().insertMany(specs)),
    insertTree: (spec) => write(() => api().insertTree(spec)),
    insertMarkdown: (markdown, opts) => write(() => api().insertMarkdown(markdown, opts)),
    exportMarkdown: (options) => api().exportMarkdown(options),
    move: (id, target) => write(() => api().move(id, target)),
    nest: (id, parentId) => write(() => api().nest(id, parentId)),
    unnest: (id) => write(() => api().unnest(id)),
    remove: (id) => write(() => api().remove(id)),
    update: (id, data, tunes) => write(() => api().update(id, data, tunes)),
    convert: (id, newType, dataOverrides, options) => write(() => api().convert(id, newType, dataOverrides, options)),
    transact: (fn) => write(() => api().transact(fn)),
    transactWithoutCapture: (fn, options) => write(() => api().transactWithoutCapture(fn, options)),
    getBlocksCount: () => api().getBlocksCount(),
    getCurrentBlockIndex: () => api().getCurrentBlockIndex(),
    getBlockByIndex: (index) => api().getBlockByIndex(index),
    getBlockByElement: (element) => api().getBlockByElement(element),
    getBlockData: (id) => api().getBlockData(id),
    getBlockIndex: (id) => api().getBlockIndex(id),
    composeBlockData: (toolName) => write(() => api().composeBlockData(toolName)),
    renderFromHTML: (html) => write(() => api().renderFromHTML(html)),
    insertOutputData: (blocks, options) => write(() => api().insertOutputData(blocks, options)),
    splitBlock: (currentBlockId, currentBlockData, newBlockType, newBlockData, insertIndex) =>
      write(() => api().splitBlock(currentBlockId, currentBlockData, newBlockType, newBlockData, insertIndex)),
    insertInsideParent: (parentId, insertIndex, childData) =>
      write(() => api().insertInsideParent(parentId, insertIndex, childData)),
    create: (spec) => write(() => api().create(spec)),
    render: (data) => write(() => api().render(data)),
    clear: () => write(() => api().clear()),
    isSyncingFromYjs: () => api().isSyncingFromYjs(),
  };
};
