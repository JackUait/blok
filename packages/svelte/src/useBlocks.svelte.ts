import { untrack } from 'svelte';
import { changeTouchesSubtree, createBlocksApiForEditor, EMPTY_API } from '@bloklabs/core/adapters';
import type { UseBlocksApi } from '@bloklabs/core/adapters';
import type { Blok } from '@/types';
import { follow } from './follow.js';
import { safeOff } from './safe-off.js';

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
 * A reactive view of the block tree. Reads in a template, `$derived` or
 * `$effect` run again when blocks change. Writes go through the editor, so undo
 * and sync work. Call it during component init. While the editor is null, reads
 * are empty and writes do nothing.
 * @param editor - reads the editor
 * @param options - see {@link UseBlocksOptions}
 */
export function useBlocks(editor: () => Blok | null, options: UseBlocksOptions = {}): UseBlocksApi {
  const changes = $state({ count: 0 });
  // Derived, so a getter that reads more than the editor does not subscribe again.
  const current = $derived(editor());
  const api = $derived<UseBlocksApi>(
    current === null ? EMPTY_API : createBlocksApiForEditor(current, () => follow(changes.count))
  );

  // `pre` runs at once, so no change is missed before the first draw.
  $effect.pre(() => {
    const ed = current;

    if (ed === null) {
      return undefined;
    }

    const onChanged = (payload?: unknown): void => {
      const within = options.within?.() ?? null;

      if (within === null || changeTouchesSubtree(ed, payload, within)) {
        // Untracked: an effect that writes blocks would else run again forever.
        untrack(() => {
          changes.count += 1;
        });
      }
    };

    ed.on(BLOCK_CHANGED_EVENT, onChanged);

    return () => safeOff(ed, BLOCK_CHANGED_EVENT, onChanged);
  });

  // Every method by name: a missing one is then a type error.
  return {
    getById: (id) => api.getById(id),
    getChildren: (parentId) => api.getChildren(parentId),
    insert: (spec) => api.insert(spec),
    insertMany: (specs) => api.insertMany(specs),
    insertTree: (spec) => api.insertTree(spec),
    insertMarkdown: (markdown, opts) => api.insertMarkdown(markdown, opts),
    exportMarkdown: (options) => api.exportMarkdown(options),
    move: (id, target) => api.move(id, target),
    nest: (id, parentId) => api.nest(id, parentId),
    unnest: (id) => api.unnest(id),
    remove: (id) => api.remove(id),
    update: (id, data, tunes) => api.update(id, data, tunes),
    convert: (id, newType, dataOverrides, options) => api.convert(id, newType, dataOverrides, options),
    transact: (fn) => api.transact(fn),
    transactWithoutCapture: (fn, options) => api.transactWithoutCapture(fn, options),
    getBlocksCount: () => api.getBlocksCount(),
    getCurrentBlockIndex: () => api.getCurrentBlockIndex(),
    getBlockByIndex: (index) => api.getBlockByIndex(index),
    getBlockByElement: (element) => api.getBlockByElement(element),
    getBlockData: (id) => api.getBlockData(id),
    getBlockIndex: (id) => api.getBlockIndex(id),
    composeBlockData: (toolName) => api.composeBlockData(toolName),
    renderFromHTML: (html) => api.renderFromHTML(html),
    insertOutputData: (blocks, options) => api.insertOutputData(blocks, options),
    splitBlock: (currentBlockId, currentBlockData, newBlockType, newBlockData, insertIndex) =>
      api.splitBlock(currentBlockId, currentBlockData, newBlockType, newBlockData, insertIndex),
    insertInsideParent: (parentId, insertIndex, childData) =>
      api.insertInsideParent(parentId, insertIndex, childData),
    create: (spec) => api.create(spec),
    render: (data) => api.render(data),
    clear: () => api.clear(),
    isSyncingFromYjs: () => api.isSyncingFromYjs(),
  };
}
