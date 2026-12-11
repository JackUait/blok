import type { API, BlockAPI, BlockToolData } from '../../../types';
import { logLabeled } from '../../components/utils/logger';

/**
 * The block that now carries `blockId`, or `null`.
 *
 * Deliberately NOT `api.blocks.getById`: that logs
 * `There is no block with id ...` at WARN on a miss (api/blocks.ts:131), and a
 * miss is the ORDINARY case on both of these paths — every delete of a media
 * block would print it and hosts report it as a bug. Walking the flat store by
 * index never warns, because every index below `getBlocksCount()` is in range.
 * @param api - the tool's editor API
 * @param blockId - id to look for
 */
const findLiveBlock = (api: API, blockId: string): BlockAPI | null => {
  const count = api.blocks.getBlocksCount();

  for (const index of Array(count).keys()) {
    const candidate = api.blocks.getBlockByIndex(index);

    if (candidate?.id === blockId) {
      return candidate;
    }
  }

  return null;
};

/**
 * Run `fn`'s block writes as data worked out from `from` keys of block
 * `blockId`: they join the undo step that wrote those values, add no step and
 * keep redo. `fn` may run later, once the block's in-flight saves have landed.
 * See `api.blocks.transactWithoutCapture`.
 * @param api - the tool's editor API
 * @param blockId - the block the data comes from
 * @param from - keys of its data the writes were worked out from
 * @param fn - the writes
 */
export const writeDerived = (api: API, blockId: string, from: readonly string[], fn: () => void): void => {
  const scope = api.blocks.transactWithoutCapture;

  if (scope === undefined) {
    fn();

    return;
  }
  scope(fn, { derivedFrom: blockId, from });
};

/**
 * @param live - the block now carrying the upload's block id
 * @param startedFrom - values it must still hold; none means no check
 * @returns whether every value in `startedFrom` is still in the block's data
 */
const stillHolds = async (live: BlockAPI, startedFrom: Partial<BlockToolData> | undefined): Promise<boolean> => {
  if (startedFrom === undefined) {
    return true;
  }

  const saved = await live.save();
  const current: Partial<BlockToolData> = saved?.data ?? {};

  return Object.entries(startedFrom).every(([key, value]) => current[key] === value);
};

/**
 * Hand a finished upload to whatever block now carries `block.id`.
 *
 * A media block can be REBUILT under an in-flight upload. None of the media
 * tools implement `setData`, so a peer's edit cannot be applied in place
 * (`Block.setData`'s innerHTML fallback needs a contenteditable tool root and a
 * media root is a plain `<div>`); the reconciler therefore rematerialises the
 * block, and `Blocks.replace` calls `removed()` + `destroy()` on THIS instance.
 * `destroy()` clears the Block's event emitter, so every later
 * `block.dispatchChange()` reaches nobody: the file sits in the consumer's
 * storage with nothing in the document pointing at it, and the author just sees
 * the pre-upload state.
 *
 * Only the keys the upload produced are sent. The detached instance's `data`
 * predates the peer's edit, so writing all of it back would undo their change;
 * `api.blocks.update` merges the delta onto the live block's current data.
 *
 * Two cases get no write, because there is nothing to write to:
 * - the peer DELETED the block;
 * - the peer CONVERTED it. `BlockMutation.replace` keeps the block id across a
 *   conversion, so the id alone does not say the block is still this tool.
 *   Writing `{url, fileName}` into, say, a paragraph recomposes it — which
 *   costs the author their caret mid-typing — and the keys are pruned again by
 *   the next full save, so the write buys nothing.
 *
 * Neither is silent: the uploaded file is named in a warning, so an author or
 * host can still reach it. Nothing is resurrected — re-inserting a media block
 * the peer deliberately removed or converted would fight their edit, and every
 * peer running the same upload would insert its own copy.
 *
 * A third case gets no write either: with `startedFrom`, a block that no
 * longer holds those values (the pick that started the upload was undone, or
 * the block got another file) keeps what it has.
 *
 * The write is derived data (see {@link writeDerived}): it joins the undo step
 * that wrote the block's `from` values, never adds one, and keeps redo.
 * @param api - the tool's editor API
 * @param block - the block API this tool was constructed with
 * @param label - tool name used in the log line
 * @param data - only the fields the upload produced
 * @param startedFrom - values the block held when the upload started
 * @param from - keys of the block's data the upload was worked out from
 */
export const deliverToRebuiltBlock = (
  api: API,
  block: BlockAPI,
  label: string,
  data: Partial<BlockToolData>,
  startedFrom?: Partial<BlockToolData>,
  from: readonly string[] = []
): void => {
  try {
    const live = findLiveBlock(api, block.id);

    if (live === null) {
      logLabeled(
        `${label}: the block was removed while the upload was running, so the uploaded file is not referenced by the document`,
        'warn',
        data
      );

      return;
    }

    if (live.name !== block.name) {
      logLabeled(
        `${label}: the block became a "${live.name}" while the upload was running, so the uploaded file is not referenced by the document`,
        'warn',
        data
      );

      return;
    }

    void stillHolds(live, startedFrom)
      .then((holds) => {
        if (!holds) {
          logLabeled(
            `${label}: the edit that started the upload was undone or replaced, so the uploaded file is not referenced by the document`,
            'warn',
            data
          );

          return;
        }

        const warn = (error: unknown): void => logLabeled(`${label}: could not store the finished upload`, 'warn', error);

        // Caught here: the write may run after this returns (see writeDerived).
        writeDerived(api, block.id, from, () => {
          api.blocks.update(block.id, data).catch(warn);
        });
      })
      .catch((error: unknown) => {
        logLabeled(`${label}: could not store the finished upload`, 'warn', error);
      });
  } catch (error) {
    logLabeled(`${label}: could not store the finished upload`, 'warn', error);
  }
};

/**
 * A failed upload's counterpart of {@link deliverToRebuiltBlock}: put `data`
 * (the values the upload's edit replaced) back on the block that now carries
 * `block.id`, while it still holds `startedFrom`. Nothing was uploaded, so a
 * block that is gone or changed needs no write and no warning.
 * @param api - the tool's editor API
 * @param block - the block API this tool was constructed with
 * @param data - the values to put back
 * @param startedFrom - values the edit wrote
 * @param from - keys of the block's data the edit wrote
 */
export const putBackOnRebuiltBlock = (
  api: API,
  block: BlockAPI,
  data: Partial<BlockToolData>,
  startedFrom: Partial<BlockToolData>,
  from: readonly string[]
): void => {
  const warn = (error: unknown): void => logLabeled(`${block.name}: could not clear a failed upload`, 'warn', error);

  try {
    const live = findLiveBlock(api, block.id);

    if (live === null || live.name !== block.name) {
      return;
    }
    void stillHolds(live, startedFrom)
      .then((holds) => {
        if (!holds) {
          return;
        }

        // Caught here: the write may run after this returns (see writeDerived).
        writeDerived(api, block.id, from, () => {
          api.blocks.update(block.id, data).catch(warn);
        });
      })
      .catch(warn);
  } catch (error) {
    warn(error);
  }
};

/**
 * Whether the document still has a block with this id. Removing a block and
 * rebuilding it (undo, collab replay) look the same to its tool; this tells
 * them apart. A torn-down editor answers false.
 * @param api - the tool's editor API
 * @param blockId - id to look for
 */
export const isStillInDocument = (api: API, blockId: string): boolean => {
  try {
    return findLiveBlock(api, blockId) !== null;
  } catch {
    return false;
  }
};
