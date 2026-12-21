import type { OutputBlockData, OutputData } from '../../../../../types';

/** The page tool hooks a drop into another page's document needs. */
export interface PageDropHost {
  loadDocument(pageId: string): OutputData | null | Promise<OutputData | null>;
  saveDocument(pageId: string, data: OutputData): void | Promise<void>;
  canMoveInto?(pageId: string): boolean | Promise<boolean>;
}

/**
 * The hooks from a page or breadcrumb tool's config. Null unless the host can
 * both read and write a page's document: without them a block cannot leave
 * this document, so the drop keeps its line.
 * @param settings - the tool's config
 */
export const pageDropHost = (settings: unknown): PageDropHost | null => {
  if (typeof settings !== 'object' || settings === null) {
    return null;
  }
  const { loadDocument, saveDocument, canMoveInto } = settings as Partial<Record<keyof PageDropHost, unknown>>;

  if (typeof loadDocument !== 'function' || typeof saveDocument !== 'function') {
    return null;
  }

  return {
    loadDocument,
    saveDocument,
    ...(typeof canMoveInto === 'function' ? { canMoveInto } : {}),
  } as PageDropHost;
};

/**
 * The dragged blocks as the page will hold them: in saved order, each with
 * every saved descendant. A block whose parent stays behind goes to the top
 * level of the page.
 * @param saved - this document's saved blocks
 * @param ids - the dragged blocks
 */
export const blocksForPage = (saved: readonly OutputBlockData[], ids: ReadonlySet<string>): OutputBlockData[] => {
  const taken = new Set(ids);
  const grows = (): boolean => saved.some((block) => {
    if (block.id === undefined || taken.has(block.id) || block.parent === undefined || !taken.has(block.parent)) {
      return false;
    }
    taken.add(block.id);

    return true;
  });

  while (grows()) {
    // Each pass takes the next level of children.
  }

  return saved
    .filter((block) => block.id !== undefined && taken.has(block.id))
    .map((block) => {
      if (block.parent === undefined || taken.has(block.parent)) {
        return block;
      }
      const { parent: _parent, ...top } = block;

      return top;
    });
};

/**
 * The page's half of a drop's undo step: undo takes the moved blocks back out
 * of the page, redo puts them in again. Each resolves `false` when the page
 * cannot be read or saved, so this document is left as it is too.
 * @param host - the page tool's hooks
 * @param pageId - the page the blocks moved into
 * @param moved - the blocks as the drop saved them in the page
 */
export const pageMoveEffects = (
  host: PageDropHost,
  pageId: string,
  moved: readonly OutputBlockData[]
): { undo(): Promise<boolean>; redo(): Promise<boolean> } => {
  const ids = new Set(moved.map((block) => block.id));
  const write = async (change: (blocks: OutputBlockData[]) => OutputBlockData[] | null): Promise<boolean> => {
    try {
      const document = await host.loadDocument(pageId);
      const blocks = document === null || document === undefined ? null : change(document.blocks);

      if (document === null || document === undefined || blocks === null) {
        return false;
      }
      await host.saveDocument(pageId, { ...document, blocks });

      return true;
    } catch {
      return false;
    }
  };

  return {
    undo: () => write((blocks) => blocks.filter((block) => !ids.has(block.id))),
    // A page that took one of them meanwhile would get a second block with the same id.
    redo: () => write((blocks) => (blocks.some((block) => ids.has(block.id)) ? null : [...blocks, ...moved])),
  };
};
