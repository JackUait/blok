import type { OutputBlockData, OutputData } from '../../../../../types';
import type { OutsideResult, OutsideStepEffects } from '../../yjs/types';
import { withoutAnnotations } from '../../../../shared/annotation-blocks';
import { numberedCopyOf } from '../../../../shared/database/linked-source';
import { logLabeled } from '../../../utils/logger';
import { withFreshBlockIds } from '../../../utils/unique-block-ids';
import type { CopyAsLinkResolver } from '../operations/DragOperations';

/** The page tool hooks a drop into another page's document needs. */
export interface PageDropHost {
  loadDocument(pageId: string): OutputData | null | Promise<OutputData | null>;
  saveDocument(pageId: string, data: OutputData): void | Promise<void>;
  canMoveInto?(pageId: string): boolean | Promise<boolean>;
  /** The pages down to the one this editor shows, that page last. */
  trail?(): readonly { pageId: string }[] | Promise<readonly { pageId: string }[]>;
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
  const { loadDocument, saveDocument, canMoveInto, trail } = settings as Partial<Record<keyof PageDropHost, unknown>>;

  if (typeof loadDocument !== 'function' || typeof saveDocument !== 'function') {
    return null;
  }

  return {
    loadDocument,
    saveDocument,
    ...(typeof canMoveInto === 'function' ? { canMoveInto } : {}),
    ...(typeof trail === 'function' ? { trail } : {}),
  } as PageDropHost;
};

/**
 * Whether `pageId` is the page this editor shows, by the host's trail. A Link
 * to page can name it; the drop would then write this document from outside.
 * @param host - the hooks
 * @param pageId - the page a drop names
 */
export const isShownPage = async (host: PageDropHost, pageId: string): Promise<boolean> => {
  const trail: readonly { pageId: string }[] = (await host.trail?.()) ?? [];

  return trail.at(-1)?.pageId === pageId;
};

/**
 * Whether a drop may go into `pageId`: `refused` when the host says no,
 * `shown` when it is the page this editor shows, else `other`.
 * @param host - the hooks
 * @param pageId - the page a drop names
 */
export const pageVerdict = async (host: PageDropHost, pageId: string): Promise<'refused' | 'shown' | 'other'> => {
  // `unknown`: a JS host may answer any value, and only `true` allows the move.
  const allowed: unknown = host.canMoveInto === undefined ? true : await host.canMoveInto(pageId);

  if (allowed !== true) {
    logLabeled('Drop into a page: canMoveInto refused the page; nothing moved.', 'warn');

    return 'refused';
  }

  return (await isShownPage(host, pageId)) ? 'shown' : 'other';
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
 * Copies of the dragged blocks for another page, by the rules of an Alt drop
 * here: new ids, comment threads left behind, a numbered database, and the
 * form a tool gives its copy.
 * @param saved - this document's saved blocks
 * @param ids - the dragged blocks
 * @param copyForm - what a block copies as: null as it is, false not at all
 */
export const copiesForPage = (
  saved: readonly OutputBlockData[],
  ids: ReadonlySet<string>,
  copyForm: CopyAsLinkResolver
): OutputBlockData[] => {
  const copies = withoutAnnotations(blocksForPage(saved, ids)).flatMap((block): OutputBlockData[] => {
    const form = copyForm(block.type, block.data);

    if (form === false) {
      return [];
    }
    if (form !== null) {
      return [{
        id: block.id,
        type: form.tool,
        data: form.data,
        ...(block.parent === undefined ? {} : { parent: block.parent }),
        // A link holds nothing; the tool's own copy keeps its children.
        ...(form.tool === block.type && block.content !== undefined ? { content: block.content } : {}),
      }];
    }

    return [{ ...block, data: block.parent === undefined ? numberedCopyOf(block.type, block.data) : block.data }];
  });
  const kept = new Set(copies.map((block) => block.id));

  return withFreshBlockIds(copies.map(({ parent, content, ...block }) => ({
    ...block,
    ...(parent !== undefined && kept.has(parent) ? { parent } : {}),
    ...(content === undefined ? {} : { content: content.filter((id) => kept.has(id)) }),
  })));
};

/**
 * The page's half of a drop's undo step: undo takes the moved blocks back out
 * of the page, redo puts them in again. `gone` when the page no longer
 * exists; `failed` when it cannot be written (see UndoHistory.bindOutsideStep).
 * @param host - the page tool's hooks
 * @param pageId - the page the blocks moved into
 * @param moved - the blocks as the drop saved them in the page
 */
export const pageMoveEffects = (
  host: PageDropHost,
  pageId: string,
  moved: readonly OutputBlockData[]
): OutsideStepEffects => {
  const ids = new Set(moved.map((block) => block.id));
  const write = async (change: (blocks: OutputBlockData[]) => OutputBlockData[] | null): Promise<OutsideResult> => {
    try {
      const document = await host.loadDocument(pageId);

      if (document === null || document === undefined) {
        return 'gone';
      }
      const blocks = change(document.blocks);

      if (blocks === null) {
        return 'failed';
      }
      await host.saveDocument(pageId, { ...document, blocks });

      return 'applied';
    } catch {
      return 'failed';
    }
  };

  return {
    undo: () => write((blocks) => blocks.filter((block) => !ids.has(block.id))),
    // A page that took one of them meanwhile would get a second block with the same id.
    redo: () => write((blocks) => (blocks.some((block) => ids.has(block.id)) ? null : [...blocks, ...moved])),
  };
};
