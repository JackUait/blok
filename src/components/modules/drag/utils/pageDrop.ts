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
