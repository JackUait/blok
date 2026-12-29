import type { API, BlockAPI, OutputBlockData, OutputData } from '../../../types';
import type { BlockToolAdapter } from '../../components/tools/block';
import { BlocksLeave, type BlocksLeavePayload } from '../../components/events/BlocksLeave';
import { generateBlockId } from '../../components/utils/id-generator';
import { logLabeled } from '../../components/utils/logger';
import { htmlToPlainText } from '../../components/utils/plain-text';
import { isToolConvertable } from '../../components/utils/tools';
import { isRichText } from '../../shared/rich-text/guards';
import { segmentsToHtml } from '../../shared/rich-text/segments-to-html';
import { isInsideTableCell, isRestrictedInTableCell } from '../table/table-restrictions';
import { movedDatabases, subtreeOf } from './database-page-move';
import { createdId } from './page-values';
import type { PageConfig } from './types';

const toolsOf = (api: API): BlockToolAdapter[] => api.tools.getBlockTools() as BlockToolAdapter[];

/** The block whose words name the page: the block itself, or the first line of a callout. */
const titleBlockOf = (api: API, block: BlockAPI): BlockAPI | null => {
  const tools = toolsOf(api);
  const hasWords = (candidate: BlockAPI): boolean => {
    const tool = tools.find(({ name }) => name === candidate.name);

    return tool !== undefined && isToolConvertable(tool, 'export') && tool.richTextFields.includes('text');
  };
  const own = tools.find(({ name }) => name === block.name);

  if (own === undefined || !isToolConvertable(own, 'export')) return null;
  if (hasWords(block)) return block;
  const first = api.blocks.getChildren(block.id).at(0);

  return first !== undefined && hasWords(first) ? first : null;
};

/** The page tool that can take this block, or null when the menu must not offer it. */
export const pageToolFor = (api: API, tools: BlockToolAdapter[], blockId: string): BlockToolAdapter | null => {
  const tool = tools.find(({ settings }) => {
    const config = settings as PageConfig | undefined;

    return config?.turnIntoPage === true && typeof config.create === 'function';
  });

  if (tool === undefined) return null;
  const block = api.blocks.getById(blockId);

  if (block === null || titleBlockOf(api, block) === null) return null;

  return isRestrictedInTableCell(tool.name) && isInsideTableCell(block.holder) ? null : tool;
};

interface PageSource {
  title: string;
  /** What goes to the page. */
  blocks: OutputBlockData[];
  /** The block and everything under it, in saved order. */
  ids: string[];
}

const readSource = async (api: API, blockId: string): Promise<PageSource> => {
  const block = api.blocks.getById(blockId);
  const titleId = block === null ? undefined : titleBlockOf(api, block)?.id;
  const tree = subtreeOf((await api.saver.save()).blocks, blockId);
  const text: unknown = tree.find(({ id }) => id === titleId)?.data.text;
  const html = isRichText(text) ? segmentsToHtml(text) : text;
  const saved = new Set(tree.map(({ id }) => id));
  const isWhole = (id: string): boolean => saved.has(id) && api.blocks.getChildren(id).every((child) => isWhole(child.id));

  // A document saved in the legacy format folds children into data: they would be lost.
  if (typeof html !== 'string' || !isWhole(blockId)) {
    throw new Error(`Block ${blockId} cannot be read as a page`);
  }
  const left = new Set([blockId, titleId]);
  const blocks = tree.filter(({ id }) => !left.has(id)).map(({ parent, ...rest }) => (
    parent === undefined || left.has(parent) ? rest : { ...rest, parent }
  ));

  return {
    title: htmlToPlainText(html).replace(/\s+/g, ' ').trim(),
    blocks,
    ids: tree.flatMap(({ id }) => id ?? []),
  };
};

/**
 * Waits until the page holds what the block holds. A newer title goes to the
 * page through `rename`; anything else that changed cannot, so it rejects.
 * @param read - reads what the page would be made of now
 * @param known - what the page was made of
 */
export const catchUp = async <T extends { title: string }>(read: () => Promise<T>, config: PageConfig, pageId: string, known: T): Promise<void> => {
  const now = await read();

  if (JSON.stringify(now) === JSON.stringify(known)) return;
  if (config.rename === undefined || JSON.stringify({ ...now, title: known.title }) !== JSON.stringify(known)) {
    throw new Error(`The content of page ${pageId} changed while the page was made`);
  }
  await config.rename(pageId, now.title);
  // More may have been typed while the host renamed the page.
  await catchUp(read, config, pageId, now);
};

/** Whether somebody types in one of these blocks right now, in a field whose text the document does not have yet. */
export const isTypedIn = (api: API, blockIds: Iterable<string>): boolean => {
  const leaving = new Set(blockIds);
  const answer = { kept: false };
  const question: BlocksLeavePayload = {
    leaves: (id) => leaving.has(id),
    keep: () => {
      answer.kept = true;
    },
  };

  api.events.emit(BlocksLeave, question);

  return answer.kept;
};

/** Tells the host that nothing here links to a page it just made. */
export const discardPage = async (config: PageConfig, pageId: string): Promise<void> => {
  try {
    await config.discard?.(pageId);
  } catch (error) {
    logLabeled('The host could not discard an unused page', 'warn', error);
  }
};

/**
 * Makes a page of a block: its words are the title, what is inside is the
 * content, and a page link takes its place as one undo step.
 * Resolves to false when the host made no page. When the link cannot take the
 * place, the block stays, the host gets the page back and this rejects.
 */
export const turnIntoPage = async (api: API, tool: BlockToolAdapter, blockId: string): Promise<boolean> => {
  const config = tool.settings as PageConfig;
  const source = await readSource(api, blockId);
  const { title, blocks, ids } = source;
  const minted = generateBlockId();
  const document: OutputData = { title, blocks };
  const pageId = await Promise.resolve()
    .then(() => config.create?.({ pageId: minted, title, document }))
    .then((answer) => createdId(answer) ?? minted, () => null);

  if (pageId === null) return false;
  const linkId = generateBlockId();
  const replace = (): void => {
    api.blocks.insertAt(tool.name, { pageId }, { id: linkId, position: { before: blockId }, select: true });
    // Only once the link is in: a failed insert keeps the backend deletes of the databases inside.
    ids.forEach((id) => movedDatabases.add(id));
    // From the last one up: a removed parent would hand its children to its own parent.
    [...ids].reverse().forEach((id) => {
      const index = api.blocks.getBlockIndex(id);

      if (index !== undefined) void api.blocks.delete(index, false);
    });
  };

  try {
    await catchUp(async () => {
      const now = await readSource(api, blockId);

      if (isTypedIn(api, now.ids)) throw new Error(`Block ${blockId} is being edited`);

      return now;
    }, config, pageId, source);
    // The host can answer in the task of a key press, or during a composition:
    // without this the link joins the typing's step, and one undo takes both.
    api.history.beginDraft();
    if (api.blocks.transact === undefined) {
      replace();
    } else {
      api.blocks.transact(replace);
    }
  } catch (error) {
    if (api.blocks.getById(linkId) === null) await discardPage(config, pageId);
    throw error;
  }

  return true;
};
