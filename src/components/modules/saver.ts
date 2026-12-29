/**
 * Blok Saver
 * @module Saver
 * @author Blok Team
 * @version 2.0.0
 */
import type { OutputBlockData, OutputData, SanitizerConfig } from '../../../types';
import type { RichText } from '../../../types/rich-text';
import type { BlockTuneData } from '../../../types/block-tunes/block-tune-data';
import type { BlockToolData } from '../../../types/tools';
import type { SavedData, ValidatedData } from '../../../types/data-formats';
import type { ModuleConfig } from '../../types-internal/module-config';
import { Module } from '../__module';
import type { Block } from '../block';
import { NOT_SYNC } from '../block/data-persistence-manager';
import { BlockChanged, SaveFailed } from '../events';
import { getBlokVersion, isEmpty, isObject, log, logLabeled } from '../utils';
import { childrenIn, indexIn } from '../utils/block-structure';
import { collapseToLegacy, shouldCollapseToLegacy } from '../utils/data-model-transform';
import {
  resolveRuntimeEnv,
  validateHierarchy,
  validateHolderAttachment,
  validateHomeSlots,
  validateTreeOrder
} from '../utils/hierarchy-invariant';
import { createTextCleaner, sanitizeBlocks } from '../utils/sanitizer';
import { generateDocumentId } from '../utils/id-generator';
import { dfsOrder } from '../utils/tree-order';
import { normalizeInlineImages } from './normalizeInlineImages';
import { copyHostData } from '../utils/clone-output-blocks';
import { isMarkupFree } from '../utils/html-cleaner';
import { LastRunMemo } from '../utils/last-run-memo';
import { htmlToSegmentsDom } from '../utils/rich-text-dom';
import { outputBlocksToSegments } from '../../shared/rich-text/block-data';
import { richTextOutputForHost } from '../utils/rich-text-output';
import type { BlockToolAdapter } from '../tools/block';

type SaverValidatedData = ValidatedData & {
  tunes?: Record<string, BlockTuneData>;
  /**
   * Parent block id for hierarchical structure (Notion-like flat-with-references model)
   */
  parentId?: string | null;
  /**
   * Array of child block ids (Notion-like flat-with-references model)
   */
  contentIds?: string[];
  /**
   * Timestamp of the last edit to this block
   */
  lastEditedAt?: number;
  /**
   * Identifier of the user who last edited this block
   */
  lastEditedBy?: string | null;
  /** The agent that made the last edit with `lastEditedBy` */
  lastEditedWith?: string | null;
  /** When the block was created, from the document */
  createdAt?: number;
  /** Who created the block, from the document */
  createdBy?: string;
  /** The agent that created the block with `createdBy`, from the document */
  createdWith?: string;
};

type SanitizableBlockData = SaverValidatedData & Pick<SavedData, 'data' | 'tool'>;

/**
 * @classdesc This method reduces all Blocks asyncronically and calls Block's save method to extract data
 * @typedef {Saver} Saver
 * @property {Element} html - Blok HTML content
 * @property {string} json - Blok JSON output
 */
export class Saver extends Module {
  /**
   * Stores the last error raised during save attempt
   */
  private lastSaveError?: unknown;

  /** Texts the last save cleaned. The tools are always asked; only the same text is not cleaned twice. */
  private readonly cleanedTexts = new LastRunMemo<string>();

  /** The rich text the last host save made of each cleaned text. */
  private readonly readTexts = new LastRunMemo<RichText>();

  /**
   * Stores the in-flight save promise for deduplication.
   * If a save is already in progress, subsequent calls return the same promise.
   */
  private pendingSave: Promise<OutputData | undefined> | null = null;

  /**
   * Counts document mutations. Only the ordering matters: a save started at a
   * lower value read the document before the change that produced the higher one.
   */
  private documentRevision = 0;

  /**
   * {@link documentRevision} at the moment the in-flight save was started.
   */
  private pendingSaveRevision = 0;

  /**
   * The single follow-up save queued behind the in-flight one, shared by every
   * caller whose change the in-flight save missed.
   */
  private queuedSave: Promise<OutputData | undefined> | null = null;

  private documentRecordId: string | null = null;
  private mintedDocumentId = false;

  /**
   * @param options - module options
   * @param options.config - Blok configuration object
   * @param options.eventsDispatcher - common Blok event bus
   */
  constructor({ config, eventsDispatcher }: ModuleConfig) {
    super({
      config,
      eventsDispatcher,
    });

    /**
     * The same signal the modifications observer keys onSave off, so a save it
     * schedules for a change always runs after the bump that change produced.
     */
    this.eventsDispatcher.on(BlockChanged, () => {
      this.documentRevision += 1;
    });
  }

  /**
   * The id the next save writes. Read lazily: core replaces `config.data`
   * with the persisted document after modules are built.
   */
  public getDocumentRecordId(): string {
    if (this.documentRecordId === null) {
      const loaded = this.config.data?.id;

      if (typeof loaded === 'string' && loaded !== '') {
        this.documentRecordId = loaded;
      } else {
        this.documentRecordId = generateDocumentId();
        this.mintedDocumentId = true;
      }
    }

    return this.documentRecordId;
  }

  /**
   * True when this tab minted the id rather than loading or adopting it.
   */
  public hasMintedDocumentId(): boolean {
    return this.mintedDocumentId;
  }

  /**
   * Take another tab's id, so a leader hand-off never changes the stored id.
   * @param id - the leader's document id
   */
  public adoptDocumentRecordId(id: string): void {
    this.documentRecordId = id;
    this.mintedDocumentId = false;
  }

  /**
   * Mint a fresh id for a new document. Eager, not lazy: `config.data` still
   * holds the previous document's id.
   */
  public resetDocumentRecordId(): void {
    this.documentRecordId = generateDocumentId();
    this.mintedDocumentId = true;
  }

  /**
   * Composes new chain of Promises to fire them alternatelly.
   * Deduplicates concurrent calls — if a save is already in-flight AND the
   * document has not changed since it started reading, returns the same promise.
   * @param options - save behaviour
   * @param options.dialect - `'host'` (default) produces what the host asked
   *   for, including the legacy collapse when the document was loaded in that
   *   format. `'internal'` produces the editor's own model instead: the
   *   legacy dialect can only express nesting as nested `items[]`, so feeding
   *   its output back into `render()` drops every flat `data.depth` carrier —
   *   fine for an export the host stores, wrong for a round-trip the editor
   *   performs on itself (see `repaintBlocks`).
   * @returns {OutputData | undefined}
   */
  public async save({ dialect = 'host' }: { dialect?: 'host' | 'internal' } = {}): Promise<OutputData | undefined> {
    if (this.isDestroyed) {
      return undefined;
    }

    /*
     * The two dialects produce different shapes, so an internal save can
     * neither be served by nor handed to a host-facing one.
     */
    if (dialect === 'internal') {
      return this.doSave({ dialect });
    }

    if (this.pendingSave !== null) {
      /*
       * Sharing the in-flight promise is only safe while the document has not
       * moved: its blocks were read before the change, so a caller trying to
       * persist that change would receive a serialization that predates it —
       * the edit is silently lost, because nothing re-arms on a stale result.
       */
      if (this.documentRevision === this.pendingSaveRevision) {
        return this.pendingSave;
      }

      return this.queueSave(dialect);
    }

    return this.startSave(dialect);
  }

  /**
   * The given blocks and everything under them, as a host save writes them,
   * without reading any other block. A block whose parent is not among them
   * comes without `parent`. In the legacy format a child is in the data of its
   * root, so there the whole page comes back.
   * @param ids - the blocks to save
   */
  public async savePart(ids: ReadonlySet<string>): Promise<OutputBlockData[] | undefined> {
    // The format is known only once the page is rendered.
    await this.Blok.Renderer?.pendingRender;

    if (this.isDestroyed) {
      return undefined;
    }
    if (this.savesLegacy()) {
      return (await this.save())?.blocks;
    }
    const output = await this.doSave({ dialect: 'host', only: ids });

    if (output !== undefined) {
      this.Blok.MediaFailures.onSave();
    }

    return output?.blocks;
  }

  /** Whether a host save folds children into the data of their root. */
  private savesLegacy(): boolean {
    return shouldCollapseToLegacy(this.config.dataModel || 'auto', this.Blok.Renderer?.getDetectedInputFormat?.() ?? 'flat');
  }

  /**
   * The teardown save. Call it BEFORE the editor marks its modules destroyed:
   * with no render pending, every tool's `save()` runs synchronously inside
   * this call, so it reads the still-mounted document. Its result is handed
   * back even though teardown finishes before it settles.
   *
   * Skips the in-flight dedup on purpose: that promise read the document
   * before the newest edit, and a queued follow-up would start after teardown.
   */
  public saveBeforeTeardown(): Promise<OutputData | undefined> {
    return this.doSave({ dialect: 'host', outlivesTeardown: true });
  }

  /**
   * {@link saveBeforeTeardown} finished inside this call, so a host can get
   * the data while its own teardown is still running.
   *
   * Returns undefined, with nothing reported, whenever the async save is
   * needed instead: a render is pending, a tool's `save()` or `validate()`
   * returned a promise, or the save threw. The async save then reports any
   * error once.
   */
  public saveSyncBeforeTeardown(): OutputData | undefined {
    if (this.isDestroyed || (this.Blok.Renderer?.pendingRender ?? null) !== null) {
      return undefined;
    }

    try {
      const plan = this.planSave();

      if (plan.kind === 'empty') {
        return plan.output;
      }

      const orderedBlocks = this.enforceDomOrderInvariant(plan.treeOrdered, plan.effectiveParentId, plan.childrenByParent);
      const extractedData: SaverValidatedData[] = [];
      // Stops at the first async tool: the async save will ask every tool again.
      const allSync = orderedBlocks.every((block) => {
        const item = this.getSavedDataSync(
          block,
          plan.childrenByParent.get(block.id) ?? [],
          plan.effectiveParentId.get(block.id) ?? null
        );

        if (item !== NOT_SYNC) {
          extractedData.push(item);
        }

        return item !== NOT_SYNC;
      });

      if (!allSync) {
        return undefined;
      }

      const output = this.serializeExtracted(extractedData, 'host', true);

      this.lastSaveError = undefined;

      return output;
    } catch {
      return undefined;
    }
  }

  /**
   * Runs a serialization and installs it as the in-flight one.
   * @param dialect - output dialect, see {@link Saver.save}
   */
  private startSave(dialect: 'host' | 'internal'): Promise<OutputData | undefined> {
    this.pendingSaveRevision = this.documentRevision;

    // Only here, not in doSave: internal saves (undo, collaboration) must not toast.
    const started = this.doSave({ dialect }).then((output) => {
      if (output !== undefined) {
        this.Blok.MediaFailures.onSave();
      }

      return output;
    }).finally(() => {
      this.pendingSave = null;
    });

    this.pendingSave = started;

    return started;
  }

  /**
   * Queues one follow-up serialization behind the in-flight save for callers
   * whose change it missed. It runs AFTER the in-flight one, never alongside
   * it, so two serializations still never read the document — or race over
   * `lastSaveError` — at the same time. Later callers join the same follow-up:
   * it has not read anything yet, so it covers their changes too.
   * @param dialect - output dialect, see {@link Saver.save}
   */
  private queueSave(dialect: 'host' | 'internal'): Promise<OutputData | undefined> {
    if (this.queuedSave !== null) {
      return this.queuedSave;
    }

    const inFlight = this.pendingSave;

    const queued = (async (): Promise<OutputData | undefined> => {
      await inFlight?.catch(() => undefined);

      // Free the slot before reading: callers from here on belong to the next save.
      this.queuedSave = null;

      if (this.isDestroyed) {
        return undefined;
      }

      return this.startSave(dialect);
    })();

    this.queuedSave = queued;

    return queued;
  }

  /**
   * Internal save implementation.
   * Waits for any pending render to complete before reading blocks.
   * @param options - save behaviour, see {@link Saver.save}
   * @param options.dialect - output dialect
   * @param options.outlivesTeardown - see {@link Saver.saveBeforeTeardown}
   * @param options.only - see {@link Saver.savePart}
   * @returns {OutputData | undefined}
   */
  private async doSave({ dialect, outlivesTeardown = false, only }: {
    dialect: 'host' | 'internal';
    outlivesTeardown?: boolean;
    only?: ReadonlySet<string>;
  }): Promise<OutputData | undefined> {
    // Wait for any in-progress render to complete before reading blocks
    const pendingRender = this.Blok.Renderer?.pendingRender;

    if (pendingRender !== null && pendingRender !== undefined) {
      await pendingRender;
    }

    // Check again after awaiting — editor may have been destroyed during the wait
    if (this.isDestroyed) {
      return undefined;
    }

    const part = only === undefined ? undefined : this.withDescendants(only);
    const plan = this.planSave(part);

    if (plan.kind === 'empty') {
      return plan.output;
    }

    this.lastSaveError = undefined;

    try {
      /**
       * WYSIWYG order guard: the flat-array order of a container's children
       * must match their DOM order (what the user sees). See
       * {@link enforceDomOrderInvariant} for semantics — throws in dev/test,
       * repairs the output to DOM order in production.
       */
      const orderedBlocks = this.enforceDomOrderInvariant(plan.treeOrdered, plan.effectiveParentId, plan.childrenByParent);

      const chainData: Array<Promise<SaverValidatedData>> = orderedBlocks.map((block: Block) => {
        return this.getSavedData(
          block,
          plan.childrenByParent.get(block.id) ?? [],
          plan.effectiveParentId.get(block.id) ?? null
        );
      });

      const extractedData = await Promise.all(chainData);

      return this.serializeExtracted(extractedData, dialect, outlivesTeardown, part && new Set(part.map(({ id }) => id)));
    } catch (error: unknown) {
      this.lastSaveError = error;

      const normalizedError = error instanceof Error ? error : new Error(String(error));

      logLabeled(`Saving failed due to the Error %o`, 'error', normalizedError);

      /**
       * Surface the failure instead of only logging it: this is the single
       * choke point for every save (the debounced auto-save AND explicit
       * `save()`), so both the `onError` config hook and the `SaveFailed`
       * event fire here exactly once per failed attempt.
       */
      this.config.onError?.(normalizedError, { source: 'save' });
      this.eventsDispatcher.emit(SaveFailed, { error: normalizedError });

      return undefined;
    }
  }

  /**
   * @param ids - ids of blocks
   * @returns these blocks and every block under them, in page order
   */
  private withDescendants(ids: ReadonlySet<string>): Block[] {
    const { blocks } = this.Blok.BlockManager;
    const taken = new Set([...ids].flatMap(id => this.Blok.BlockManager.getBlockById(id) ?? []));

    // A Set's loop also visits what is added on the way.
    for (const block of taken) {
      childrenIn(blocks, block.id).forEach(child => taken.add(child));
    }

    return [...taken].sort((left, right) => indexIn(blocks, left) - indexIn(blocks, right));
  }

  /**
   * The read-only part of a save that runs before any tool is asked for data.
   * Shared by the async and the sync save.
   * @param part - the only blocks to save, see {@link Saver.savePart}
   * @returns the empty-document output, or the tree to serialize
   */
  private planSave(part?: Block[]): { kind: 'empty'; output: OutputData } | {
    kind: 'tree';
    treeOrdered: Block[];
    effectiveParentId: Map<string, string | null>;
    childrenByParent: Map<string, string[]>;
  } {
    const page = this.Blok.BlockManager.blocks;
    const blocks = part ?? page;

    // They compare each block with its parent, which a part may leave out.
    if (part === undefined) {
      this.assertNoStrandedHolders(blocks);
      this.assertTreePlacement(blocks);
    }

    /**
     * If there is only one block and it is empty and it's the default tool, return empty blocks array.
     * Non-default blocks (like headers or lists created via shortcuts) should be preserved even when empty.
     */
    const shouldFilterSingleBlock = page.length === 1 && page[0].isEmpty && page[0].tool.isDefault;

    if (shouldFilterSingleBlock) {
      return {
        kind: 'empty',
        output: {
          id: this.getDocumentRecordId(),
          time: +new Date(),
          ...this.Blok.YjsManager.getPageFields(),
          blocks: [],
          version: getBlokVersion(),
        },
      };
    }

    /**
     * Dangling parentId repair pass (belt-and-braces).
     *
     * Before deriving content[] or running hierarchy validation, walk every
     * block and, if a block's parentId points at an id that does NOT exist in
     * the live blocks array, clear it in-memory. This promotes the orphan to
     * root-level — strictly better than emitting a dangling `parent` reference
     * downstream, which produces corrupted JSON for users. This is the final
     * exit ramp for the "container paste ejection" bug family: even if a
     * mutation path somewhere else regresses, the saver is physically incapable
     * of shipping output with a parent pointing to a non-existent block.
     */
    const blockIds = new Set(blocks.map(b => b.id));
    const isLive = (id: string): boolean =>
      blockIds.has(id) || (part !== undefined && this.Blok.BlockManager.getBlockById(id) !== undefined);

    /**
     * Compute an EFFECTIVE parentId per block WITHOUT mutating the live model.
     *
     * save() is a read path — mutating `block.parentId` here diverges the
     * in-memory model from the Yjs source of truth (the repair never reaches
     * Yjs, and a later observe could re-apply the stale value) and makes save()
     * non-idempotent. So a block whose parentId dangles (points at an id not in
     * the live array) is treated as root-level for output purposes ONLY, via
     * this map; the live `block.parentId` is left untouched.
     */
    const effectiveParentId = new Map<string, string | null>();
    for (const block of blocks) {
      if (block.parentId !== null && !isLive(block.parentId)) {
        logLabeled(`Saver: treating dangling parentId ${block.parentId} on block ${block.id} as root in output`, 'warn');
        effectiveParentId.set(block.id, null);
      } else {
        effectiveParentId.set(block.id, block.parentId);
      }
    }

    /**
     * Each parent's content[] in tree order: its contentIds first, then any
     * child whose parentId names it but contentIds omits, in flat order.
     * collapseToLegacy reads content[] as the nesting source, so a child
     * missing from it would be ejected from its parent.
     * The output array follows the same walk; it equals the flat array
     * whenever the tree-order gate above passes.
     */
    const blockById = new Map<string, Block>();

    blocks.forEach(block => {
      if (!blockById.has(block.id)) {
        blockById.set(block.id, block);
      }
    });

    const treeOrdered = dfsOrder({ blocks, getById: id => blockById.get(id) });
    const childrenByParent = new Map<string, string[]>();
    for (const block of treeOrdered) {
      const parentId = effectiveParentId.get(block.id) ?? null;

      if (parentId === null) {
        continue;
      }
      const siblings = childrenByParent.get(parentId);
      if (siblings === undefined) {
        childrenByParent.set(parentId, [block.id]);
      } else {
        siblings.push(block.id);
      }
    }

    return { kind: 'tree', treeOrdered, effectiveParentId, childrenByParent };
  }

  /**
   * Everything after the tools have answered: sanitize, inline images, table
   * guards and the output. Shared by the async and the sync save.
   * @param extractedData - one entry per block, in output order
   * @param dialect - output dialect, see {@link Saver.save}
   * @param outlivesTeardown - see {@link Saver.saveBeforeTeardown}
   * @param part - ids of the only blocks this save holds, see {@link Saver.savePart}
   */
  private serializeExtracted(
    extractedData: SaverValidatedData[],
    dialect: 'host' | 'internal',
    outlivesTeardown: boolean,
    part?: ReadonlySet<string>
  ): OutputData | undefined {
    const sanitizedData = this.sanitizeExtractedData(
      extractedData,
      (name) => this.Blok.Tools.blockTools.get(name)?.sanitizeConfig,
      this.config.sanitizer as SanitizerConfig
    );

    const normalizedData = normalizeInlineImages(sanitizedData);

    /**
     * Table view-reference guard: every child of a table must be referenced
     * by a grid cell and every grid reference must resolve. See
     * {@link enforceTableViewReferenceInvariant} — throws in dev/test,
     * repairs the output in production.
     */
    const guardedData = this.enforceTableViewReferenceInvariant(normalizedData, part);

    /**
     * Table cell order guard: within each grid cell, the saved block order
     * must match the visible DOM order of the mounted holders. See
     * {@link enforceTableCellOrderInvariant} — throws in dev/test, repairs
     * the output in production.
     */
    const orderGuardedData = this.enforceTableCellOrderInvariant(guardedData);

    // Check destruction one more time after async block.save() operations
    if (this.isDestroyed && !outlivesTeardown) {
      return undefined;
    }

    const output = this.makeOutput(orderGuardedData, dialect, part);

    // A part reads few texts: ending the run would forget those of the page.
    if (part !== undefined) {
      return output;
    }

    this.cleanedTexts.endRun();
    // An internal save makes no segments, so it must not end this run.
    if (dialect === 'host') {
      this.readTexts.endRun();
    }

    return output;
  }

  /**
   * Parents whose children's DOM order legitimately diverges from the flat
   * array: they render children through their own view layer (table cells by
   * grid coordinates, database rows by the active view's grouping/sort), so
   * the model order — not the DOM — is authoritative for them.
   */
  private static readonly DOM_ORDER_EXEMPT_PARENTS = new Set(['table', 'database']);

  /**
   * WYSIWYG order guard (regression family: "the image saved right under the
   * column title moved to the very bottom of the column after saving").
   *
   * The saver derives each parent's content[] and the output array order from
   * the model (contentIds), while the editor displays holders in DOM order. Any
   * code path that moves a holder in the DOM without moving the block in the
   * flat array (or vice versa) makes the saved document differ from what the
   * user sees — silent content reordering. The plus-button's raw DOM hoist was
   * one such path; this guard catches the whole class at the save boundary.
   *
   * For every parent whose children's holders are all connected and mounted
   * inside the parent's own holder (and whose tool does not own its child DOM
   * order — see {@link DOM_ORDER_EXEMPT_PARENTS}), the children's model order
   * must match their DOM document order. On divergence:
   *   - test/dev: THROW so the offending mutation path is fixed before it ships.
   *   - production: repair the OUTPUT to the DOM order — what the user actually
   *     saw — and log an error. The live model is left untouched (save() is a
   *     read path).
   * @param blocks - live blocks in tree order
   * @param effectiveParentId - per-block parent id used for output
   * @param childrenByParent - derived children map; repaired in place in production
   * @returns the block array to serialize (repaired copy in production, input otherwise)
   */
  private enforceDomOrderInvariant(
    blocks: Block[],
    effectiveParentId: Map<string, string | null>,
    childrenByParent: Map<string, string[]>
  ): Block[] {
    const blockById = new Map(blocks.map(block => [block.id, block]));
    const repairs = new Map<string, string[]>();

    for (const [parentId, childIds] of childrenByParent) {
      const parent = blockById.get(parentId);

      if (parent === undefined || childIds.length < 2 || Saver.DOM_ORDER_EXEMPT_PARENTS.has(parent.name)) {
        continue;
      }

      const parentHolder: unknown = parent.holder;

      if (!(parentHolder instanceof HTMLElement) || !parentHolder.isConnected) {
        continue;
      }

      const children = childIds.map(id => blockById.get(id));
      const comparable = children.every((child): child is Block =>
        child !== undefined &&
        child.holder instanceof HTMLElement &&
        child.holder.isConnected &&
        parentHolder.contains(child.holder));

      if (!comparable) {
        continue;
      }

      const domSorted = [...children].sort((a, b) => {
        if (a.holder === b.holder) {
          return 0;
        }

        return (a.holder.compareDocumentPosition(b.holder) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 ? -1 : 1;
      });
      const domSortedIds = domSorted.map(child => child.id);

      if (domSortedIds.some((id, index) => id !== childIds[index])) {
        repairs.set(parentId, domSortedIds);
      }
    }

    if (repairs.size === 0) {
      return blocks;
    }

    const message =
      `Saver: children of block(s) ${[...repairs.keys()].join(', ')} are saved in a different order than their DOM order — ` +
      'a mutation path moved a holder in the DOM without moving the block in the flat array (or vice versa), ' +
      'so the saved document would not match what the user sees.';
    // The NODE_ENV test lets a production build fold this to undefined and drop the gate.
    const nodeEnv = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production' ? process.env?.NODE_ENV : undefined;

    if (nodeEnv === 'test' || nodeEnv === 'development') {
      throw new Error(message);
    }

    logLabeled(message, 'error');

    // Production repair: within each affected parent, permute the children's
    // flat positions to the DOM order. Only within-group order matters
    // downstream (renderers mount children by per-parent flat filtering), so
    // the group's positions in the array are reused as-is.
    const repaired = [...blocks];

    for (const [parentId, domSortedIds] of repairs) {
      const groupPositions: number[] = [];

      repaired.forEach((block, index) => {
        if (effectiveParentId.get(block.id) === parentId) {
          groupPositions.push(index);
        }
      });

      groupPositions.forEach((position, k) => {
        const block = blockById.get(domSortedIds[k]);

        if (block !== undefined) {
          repaired[position] = block;
        }
      });

      childrenByParent.set(parentId, domSortedIds);
    }

    return repaired;
  }

  /**
   * Table view-reference guard (regression family: "Cmd+Z in a table, then
   * save → the table's text reappears line-by-line under the table").
   *
   * A table renders its children exclusively through its grid — `data.content`
   * cells hold the block-id lists. Any child of a table that no cell
   * references is INVISIBLE in the editor but still emitted by the saver, so
   * it resurfaces below the table on the consumer's next render as an
   * unremovable ghost paragraph. The inverse drift — a cell referencing a
   * block that does not exist — renders as an unfillable hole. Both are the
   * signature of a rebuild path (undo/redo replay, remote sync, readonly
   * toggle) desyncing the grid from the flat model.
   *
   * The mount-side fix lives in TableCellBlocks (own blocks stranded in a
   * previous render's grid are re-mounted, not duplicated); this guard is the
   * save-boundary backstop that catches the WHOLE class, including future
   * vectors:
   *   - test/dev: THROW so the offending mutation path is fixed before it ships.
   *   - production: repair the OUTPUT and log an error. An empty orphan child
   *     is pruned; an orphan with content is promoted to root, visible or not,
   *     matching what Table does on load, so its text is never lost. Dangling
   *     grid references are removed from the emitted table data. The live model is left untouched
   *     (save() is a read path).
   *
   * Legacy string-cell tables are skipped — they carry no block references.
   * @param extracted - saved data for all blocks, post-sanitization
   * @returns the array to serialize (repaired copy in production, input otherwise)
   */
  /**
   * Extracts the set of block ids referenced by a saved table's grid cells.
   * Returns null when the table carries no validatable references — a
   * malformed/absent grid or legacy string cells.
   * @param item - a saved block whose tool is 'table'
   */
  private static tableGridRefs(item: SaverValidatedData): Set<string> | null {
    const content = (item.data as { content?: unknown } | undefined)?.content;

    if (!Array.isArray(content) || !content.every(row => Array.isArray(row))) {
      return null;
    }

    const cells = (content as unknown[][]).flat();

    // Legacy string cell → this table has no block references to validate.
    if (cells.some(cell => typeof cell === 'string')) {
      return null;
    }

    return new Set(cells.flatMap(cell => {
      const blocks = (cell as { blocks?: unknown } | null)?.blocks;

      return Array.isArray(blocks) ? blocks.filter((id): id is string => typeof id === 'string') : [];
    }));
  }

  /**
   * Production-repair helper for {@link enforceTableViewReferenceInvariant}:
   * removes grid references to blocks missing from the saved output.
   * @param item - the saved table block to repair
   * @param savedIds - ids of all blocks present in the saved output
   */
  private static pruneDanglingGridRefs(item: SaverValidatedData, savedIds: Set<string>): SaverValidatedData {
    const content = (item.data as { content?: unknown[][] }).content ?? [];
    const pruneCell = (cell: unknown): unknown => {
      const blocks = (cell as { blocks?: unknown } | null)?.blocks;

      if (!Array.isArray(blocks)) {
        return cell;
      }

      return {
        ...(cell as Record<string, unknown>),
        blocks: blocks.filter(id => typeof id === 'string' && savedIds.has(id)),
      };
    };

    return {
      ...item,
      data: {
        ...(item.data as Record<string, unknown>),
        content: content.map(row => row.map(pruneCell)),
      },
    };
  }

  private enforceTableViewReferenceInvariant(extracted: SaverValidatedData[], part?: ReadonlySet<string>): SaverValidatedData[] {
    if (!extracted.some(item => item.tool === 'table')) {
      return extracted;
    }

    const childIdsByParent = new Map<string, string[]>();

    extracted.forEach(({ id, parentId }) => {
      if (typeof id === 'string' && typeof parentId === 'string') {
        const siblings = childIdsByParent.get(parentId) ?? [];

        siblings.push(id);
        childIdsByParent.set(parentId, siblings);
      }
    });

    const savedIds = new Set(extracted.map(item => item.id).filter((id): id is string => typeof id === 'string'));
    const liveBlockById = new Map(this.Blok.BlockManager.blocks.map(block => [block.id, block]));

    // A cell may name a block that lives outside the part: it is not missing.
    if (part !== undefined) {
      liveBlockById.forEach((_block, id) => part.has(id) || savedIds.add(id));
    }
    const problems: string[] = [];
    /** Orphan child ids → whether the block is empty. */
    const orphanEmptiness = new Map<string, boolean>();
    /** Table item ids that carry at least one dangling grid reference. */
    const tablesWithDanglingRefs = new Set<string>();

    for (const item of extracted) {
      if (item.tool !== 'table' || typeof item.id !== 'string') {
        continue;
      }

      const refs = Saver.tableGridRefs(item);

      if (refs === null) {
        continue;
      }

      const danglingRefs = [...refs].filter(ref => !savedIds.has(ref));

      if (danglingRefs.length > 0) {
        problems.push(...danglingRefs.map(ref => `table ${item.id} grid references missing block ${ref}`));
        tablesWithDanglingRefs.add(item.id);
      }

      const tableId = item.id;
      const orphanIds = (childIdsByParent.get(tableId) ?? []).filter(id => !refs.has(id));

      for (const orphanId of orphanIds) {
        const liveBlock = liveBlockById.get(orphanId);
        const liveHolder: unknown = liveBlock?.holder;
        const isVisible = liveHolder instanceof HTMLElement && liveHolder.isConnected;

        problems.push(`block ${orphanId} is a child of table ${tableId} but is not referenced by any cell (${isVisible ? 'visible' : 'invisible'} ghost)`);
        orphanEmptiness.set(orphanId, liveBlock?.isEmpty === true);
      }
    }

    if (problems.length === 0) {
      return extracted;
    }

    const message =
      `Saver: table children diverge from their grid references — a rebuild path desynced the table view from the flat model. ${problems.join('; ')}`;
    // The NODE_ENV test lets a production build fold this to undefined and drop the gate.
    const nodeEnv = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production' ? process.env?.NODE_ENV : undefined;

    if (nodeEnv === 'test' || nodeEnv === 'development') {
      throw new Error(message);
    }

    logLabeled(message, 'error');

    // Production repair: an orphan with content goes to the root, visible or
    // not, as the table does on load; an empty one is dropped.
    const droppedIds = new Set(
      [...orphanEmptiness.entries()].filter(([, empty]) => empty).map(([id]) => id)
    );

    return extracted
      .filter(item => typeof item.id !== 'string' || !droppedIds.has(item.id))
      .map(item => {
        const isKeptOrphan = typeof item.id === 'string' && orphanEmptiness.get(item.id) === false;
        const hasOrphanContentIds = item.contentIds !== undefined && item.contentIds.some(id => orphanEmptiness.has(id));
        const base: SaverValidatedData = {
          ...item,
          ...(isKeptOrphan && { parentId: null }),
          ...(hasOrphanContentIds && { contentIds: item.contentIds?.filter(id => !orphanEmptiness.has(id)) }),
        };

        return typeof base.id === 'string' && tablesWithDanglingRefs.has(base.id)
          ? Saver.pruneDanglingGridRefs(base, savedIds)
          : base;
      });
  }

  /**
   * Table cell order guard (regression family: "images inserted at the top of
   * a table cell moved to the bottom of the cell after saving").
   *
   * A table's per-cell block lists (`data.content[row][col].blocks`) are the
   * saved order, but they live in the tool's own model — invisible to
   * {@link enforceDomOrderInvariant} (tables are DOM_ORDER_EXEMPT) and to
   * {@link enforceTableViewReferenceInvariant} (which checks membership, not
   * order). Table.save() repairs its own order divergence, but silently — a
   * future regression there would ship unseen. This guard is the independent
   * save-boundary backstop for the ORDER half of the invariant:
   *   - test/dev: THROW so the offending mutation path is fixed before it ships.
   *   - production: repair the emitted cell order to the DOM order — what the
   *     user actually saw — and log an error. The live model is untouched.
   *
   * A cell is only comparable when EVERY referenced holder is connected and
   * mounted inside the same cell-blocks container; transitional states (block
   * mid-insert, detached grid) keep the model order.
   * @param extracted - saved data for all blocks, post view-reference guard
   * @returns the array to serialize (repaired copy in production, input otherwise)
   */
  private enforceTableCellOrderInvariant(extracted: SaverValidatedData[]): SaverValidatedData[] {
    if (!extracted.some(item => item.tool === 'table')) {
      return extracted;
    }

    const liveBlockById = new Map(this.Blok.BlockManager.blocks.map(block => [block.id, block]));

    /**
     * Returns the cell's block ids sorted by the DOM order of their mounted
     * holders, or null when the cell is not comparable (any holder missing,
     * disconnected, or mounted in a different cell container).
     */
    const domOrderOf = (blockIds: string[]): string[] | null => {
      const holders = blockIds.map(id => {
        const holder: unknown = liveBlockById.get(id)?.holder;

        return holder instanceof HTMLElement && holder.isConnected ? holder : null;
      });

      if (holders.some(holder => holder === null)) {
        return null;
      }

      const containers = holders.map(holder => (holder as HTMLElement).closest('[data-blok-table-cell-blocks]'));

      if (containers[0] === null || containers.some(container => container !== containers[0])) {
        return null;
      }

      return blockIds
        .map((id, index) => ({ id, holder: holders[index] as HTMLElement }))
        .sort((a, b) => {
          if (a.holder === b.holder) {
            return 0;
          }

          return (a.holder.compareDocumentPosition(b.holder) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 ? -1 : 1;
        })
        .map(entry => entry.id);
    };

    const problems: string[] = [];
    /** table item id → per-cell repairs keyed by "row:col". */
    const repairsByTable = new Map<string, Map<string, string[]>>();

    for (const item of extracted) {
      if (item.tool !== 'table' || typeof item.id !== 'string' || Saver.tableGridRefs(item) === null) {
        continue;
      }

      const tableId = item.id;
      const content = (item.data as { content?: unknown[][] }).content ?? [];

      content.forEach((row, rowIndex) => row.forEach((cell, colIndex) => {
        const blocks = (cell as { blocks?: unknown } | null)?.blocks;

        if (!Array.isArray(blocks) || blocks.length < 2 || !blocks.every((id): id is string => typeof id === 'string')) {
          return;
        }

        const domSorted = domOrderOf(blocks);

        if (domSorted === null || domSorted.every((id, index) => id === blocks[index])) {
          return;
        }

        problems.push(`table ${tableId} cell [${rowIndex},${colIndex}] saves order [${blocks.join(', ')}] but the DOM shows [${domSorted.join(', ')}]`);

        const cellRepairs = repairsByTable.get(tableId) ?? new Map<string, string[]>();

        cellRepairs.set(`${rowIndex}:${colIndex}`, domSorted);
        repairsByTable.set(tableId, cellRepairs);
      }));
    }

    if (problems.length === 0) {
      return extracted;
    }

    const message =
      `Saver: table cell block order diverges from the DOM order — a mutation path changed a cell's visible order without updating the table model, so the saved document would not match what the user sees. ${problems.join('; ')}`;
    // The NODE_ENV test lets a production build fold this to undefined and drop the gate.
    const nodeEnv = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production' ? process.env?.NODE_ENV : undefined;

    if (nodeEnv === 'test' || nodeEnv === 'development') {
      throw new Error(message);
    }

    logLabeled(message, 'error');

    // Production repair — emit each diverged cell in the order the user saw.
    return extracted.map(item => {
      const cellRepairs = typeof item.id === 'string' ? repairsByTable.get(item.id) : undefined;

      if (cellRepairs === undefined) {
        return item;
      }

      const content = (item.data as { content?: unknown[][] }).content ?? [];
      const repairedContent = content.map((row, rowIndex) => row.map((cell, colIndex) => {
        const repairedBlocks = cellRepairs.get(`${rowIndex}:${colIndex}`);

        return repairedBlocks === undefined
          ? cell
          : { ...(cell as Record<string, unknown>), blocks: repairedBlocks };
      }));

      return {
        ...item,
        data: {
          ...(item.data as Record<string, unknown>),
          content: repairedContent,
        },
      };
    });
  }

  /**
   * Saves and validates
   * @param block - block to save
   * @param derivedContentIds - the block's children in tree order (see doSave)
   * @param effectiveParentId - parentId to emit in output; a dangling parent is
   *        passed as null so the orphan ships at root WITHOUT mutating the block
   */
  private async getSavedData(
    block: Block,
    derivedContentIds: string[],
    effectiveParentId: string | null
  ): Promise<SaverValidatedData> {
    const savedData = this.withPreservedFallback(block, await block.save());

    if (savedData === undefined) {
      return { tool: block.name, isValid: false };
    }

    const isValid = await block.validate(savedData.data);

    return this.toValidatedData(block, savedData, isValid, derivedContentIds, effectiveParentId);
  }

  /**
   * {@link getSavedData} without awaiting.
   * @param block - block to save
   * @param derivedContentIds - see {@link getSavedData}
   * @param effectiveParentId - see {@link getSavedData}
   * @returns the entry, or NOT_SYNC when the tool answered with a promise
   */
  private getSavedDataSync(
    block: Block,
    derivedContentIds: string[],
    effectiveParentId: string | null
  ): SaverValidatedData | typeof NOT_SYNC {
    const blockData = block.saveSync();

    if (blockData === NOT_SYNC) {
      return NOT_SYNC;
    }

    const savedData = this.withPreservedFallback(block, blockData);

    if (savedData === undefined) {
      return { tool: block.name, isValid: false };
    }

    const isValid = block.validateSync(savedData.data);

    if (isValid === NOT_SYNC) {
      return NOT_SYNC;
    }

    return this.toValidatedData(block, savedData, isValid, derivedContentIds, effectiveParentId);
  }

  /**
   * @param block - the saved block
   * @param blockData - what the block's save returned
   * @returns that data, else the block's last saved data, else undefined
   */
  private withPreservedFallback(
    block: Block,
    blockData: Awaited<ReturnType<Block['save']>>
  ): (SavedData & { tunes?: Record<string, BlockTuneData> }) | undefined {
    return blockData?.data !== undefined ? blockData : this.getPreservedSavedData(block);
  }

  /**
   * @param block - the saved block
   * @param savedData - its data
   * @param isValid - the tool's verdict on that data
   * @param derivedContentIds - see {@link getSavedData}
   * @param effectiveParentId - see {@link getSavedData}
   */
  private toValidatedData(
    block: Block,
    savedData: SavedData & { tunes?: Record<string, BlockTuneData> },
    isValid: boolean,
    derivedContentIds: string[],
    effectiveParentId: string | null
  ): SaverValidatedData {
    const validated = {
      ...savedData,
      isValid,
      parentId: effectiveParentId,
      contentIds: derivedContentIds,
      lastEditedAt: block.lastEditedAt,
      lastEditedBy: block.lastEditedBy,
      lastEditedWith: block.lastEditedWith,
      ...block.creation,
      ...this.Blok.YjsManager.getBlockCreation(block.id),
    };

    if (!this.Blok.YjsManager.isInAnonymousAnswer(block.id)) {
      return validated;
    }

    // The in-memory copy may still hold an id from an older save or a move in.
    const { createdBy: _createdBy, createdWith: _createdWith, ...unsigned } = validated;

    return { ...unsigned, lastEditedBy: null, lastEditedWith: null };
  }

  /**
   * Stranded-holder gate (dev/test throw, prod log-only).
   *
   * A block whose PARENT holder is in the document while its own holder is
   * detached is content the user cannot see or reach — yet save() would still
   * emit it. That mismatch is the signature of the toggle-heading
   * level-convert data-loss bug: replace() removed the old container subtree
   * with the children's holders still inside it, and the reparent mount was
   * vetoed, leaving the children parked in the dead subtree while every save
   * kept claiming they existed.
   *
   * Save time is the settled chokepoint for this class: composite teardowns
   * (e.g. removing a table inside a toggle) legitimately pass through
   * transient strands mid-mutation, so per-mutation asserts would
   * false-positive; by the time anything saves, those transients must have
   * resolved. Uses resolveRuntimeEnv (not the `typeof process` pattern) so it
   * is live in real-browser e2e and dev-serve sessions, not just jsdom.
   * @param blocks - the live blocks about to be saved
   */
  private assertNoStrandedHolders(blocks: Block[]): void {
    /**
     * Children of self-managing containers (table/database) are exempt: cells
     * mount their blocks lazily (mountBlocksInCell), so an unmounted cell
     * child at save time is a legitimate transitional state, not a strand.
     * Same exemption set as the DOM-order guard above.
     */
    const exemptParentIds = new Set(
      blocks.filter(b => Saver.DOM_ORDER_EXEMPT_PARENTS.has(b.name)).map(b => b.id)
    );

    const violations = validateHolderAttachment(
      blocks
        .filter(b => b.parentId === null || !exemptParentIds.has(b.parentId))
        .map(b => ({ id: b.id, holder: b.holder, parentId: b.parentId }))
    );

    if (violations.length === 0) {
      return;
    }

    Saver.reportInvariant(
      `Saver: stranded block holder(s) detected — the save would emit content the user cannot see:\n${
        violations.map(v => `  - ${v.message}`).join('\n')}`
    );
  }

  /**
   * Tree placement gate (dev/test throw, prod log-only), same chokepoint and
   * reasoning as {@link assertNoStrandedHolders}:
   * - every connected holder sits directly in its home slot, so a nested
   *   block renders inside its container and hides when it collapses;
   * - the flat array is the tree's depth-first walk (children in contentIds
   *   order), so save order and ArrowUp/Down follow the tree.
   * @param blocks - the live blocks about to be saved
   */
  private assertTreePlacement(blocks: Block[]): void {
    const input = blocks.map(b => ({
      id: b.id,
      name: b.name,
      parentId: b.parentId,
      contentIds: b.contentIds,
      holder: b.holder instanceof Element ? b.holder : undefined,
    }));
    const rootArea: unknown = this.Blok.UI?.nodes?.redactor;
    const violations = [
      ...validateHomeSlots(input, rootArea instanceof Element ? rootArea : null),
      ...validateTreeOrder(input),
    ];

    if (violations.length === 0) {
      return;
    }

    Saver.reportInvariant(
      `Saver: block tree placement is broken — what the user sees would not match the saved tree:\n${
        violations.map(v => `  - ${v.message}`).join('\n')}`
    );
  }

  /**
   * Throws in test/development so the offending path gets fixed; only logs in
   * production so the user still gets a save.
   * @param message - the violation report
   */
  private static reportInvariant(message: string): void {
    const env = resolveRuntimeEnv();

    if (env === 'test' || env === 'development') {
      throw new Error(message);
    }

    logLabeled(message, 'error');
  }

  /** @param html - a cleaned rich text field */
  private toSegments(html: string): RichText {
    if (isMarkupFree(html)) {
      return htmlToSegmentsDom(html);
    }

    // The host owns the output and may change it, so it never gets the kept one.
    return copyHostData(this.readTexts.get(null, html, () => htmlToSegmentsDom(html)));
  }

  /**
   * Creates output object with saved data, time and version of blok
   * @param {ValidatedData} allExtractedData - data extracted from Blocks
   * @param dialect - output dialect, see {@link Saver.save}
   * @param part - ids of the only blocks this save holds, see {@link Saver.savePart}
   * @returns {OutputData}
   */
  private makeOutput(allExtractedData: SaverValidatedData[], dialect: 'host' | 'internal', part?: ReadonlySet<string>): OutputData {
    const extractedBlocks: OutputData['blocks'] = [];

    allExtractedData.forEach(({ id, tool, data, tunes, isValid, parentId, contentIds, lastEditedAt, lastEditedBy, lastEditedWith, createdAt, createdBy, createdWith }) => {
      const hasParent = parentId !== undefined && parentId !== null;
      const hasContent = contentIds !== undefined && contentIds.length > 0;

      // Dropping a block with children would leave them pointing at a missing parent.
      if (!isValid && !hasParent && !hasContent) {
        log(`Block «${tool}» skipped because saved data is invalid`);

        return;
      }

      if (tool === undefined || data === undefined) {
        log('Block skipped because saved data is missing required fields');

        return;
      }

      const isStub = tool === this.Blok.Tools.stubTool;

      if (isStub && !this.isStubSavedData(data)) {
        log('Stub block data is malformed and was skipped');

        return;
      }

      // A stub saves the block it stands for, placed where the stub lives now.
      const block = isStub && this.isStubSavedData(data) ? { type: data.type, data: data.data } : { type: tool, data };

      const isTunesEmpty = tunes === undefined || isEmpty(tunes);
      const hasLastEdited = lastEditedAt !== undefined;
      const hasLastEditedBy = lastEditedBy !== undefined && lastEditedBy !== null;

      const output: OutputData['blocks'][number] = {
        // id, type, data in this order: hosts compare saved JSON as text.
        id,
        ...block,
        ...!isTunesEmpty && {
          tunes,
        },
        ...hasParent && (part === undefined || part.has(parentId)) && {
          parent: parentId,
        },
        ...hasContent && {
          content: contentIds,
        },
        ...hasLastEdited && {
          lastEditedAt,
        },
        ...hasLastEditedBy && {
          lastEditedBy,
        },
        ...hasLastEditedBy && typeof lastEditedWith === 'string' && {
          lastEditedWith,
        },
        ...createdAt !== undefined && {
          createdAt,
        },
        ...createdBy !== undefined && {
          createdBy,
        },
        ...createdBy !== undefined && createdWith !== undefined && {
          createdWith,
        },
      };

      extractedBlocks.push(output);
    });

    // Apply data model transformation if needed
    const resolve = (type: string): string[] => this.Blok.Tools.blockTools.get(type)?.richTextFields ?? [];

    // Convert BEFORE the collapse: it moves text into legacy paths (items[].content,
    // toggleList.title, body.blocks) that a tool's flat richTextFields cannot name.
    const segmentBlocks = dialect === 'host'
      ? outputBlocksToSegments(extractedBlocks, resolve, html => this.toSegments(html))
      : extractedBlocks;

    const hostBlocks = dialect === 'host' && this.savesLegacy()
      ? collapseToLegacy(segmentBlocks)
      : segmentBlocks;

    // Defense-in-depth: assert the parent/content invariant on the final output
    // in test/dev builds. Any drift here means a mutation path elsewhere is
    // leaking inconsistent state through every reconciliation layer — that is
    // the exact failure mode behind the callout paste ejection bug family.
    // Throwing in test flushes the regression out of any future refactor; in
    // production we only log, so an edge-case drift never breaks user saves.
    const violations = validateHierarchy(hostBlocks);

    if (violations.length > 0) {
      const summary = violations.map(v => v.message).join('; ');
      const message = `Saver produced output with hierarchy drift: ${summary}`;
      // The NODE_ENV test lets a production build fold this to undefined and drop the gate.
      const nodeEnv = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production' ? process.env?.NODE_ENV : undefined;

      // Throw in test AND development so manual dev-time testing (yarn serve)
      // flushes drift out immediately. Only production silently logs so an
      // edge-case drift never breaks end-user saves.
      if (nodeEnv === 'test' || nodeEnv === 'development') {
        throw new Error(message);
      }
      logLabeled(message, 'error');
    }

    return {
      id: this.getDocumentRecordId(),
      time: +new Date(),
      ...this.Blok.YjsManager.getPageFields(),
      blocks: hostBlocks,
      version: getBlokVersion(),
    };
  }

  /**
   * One block's data the way a host save would write it, for host APIs that
   * skip the Saver (BlockAPI.save, getBlockData, importMarkdown). It must
   * convert like makeOutput, or a block's own save disagrees with the document.
   * @param tool - the block's tool
   * @param data - block data as the tool saved it
   * @returns `data` itself when nothing converts
   */
  public blockDataForHost(tool: BlockToolAdapter, data: BlockToolData): BlockToolData {
    return richTextOutputForHost(tool, data, name => this.Blok.Tools.blockTools.get(name));
  }

  /**
   * Sanitizes extracted block data in-place
   * @param extractedData - collection of saved block data
   * @param getToolSanitizeConfig - resolver for tool-specific sanitize config
   * @param globalSanitizer - global sanitizer config specified in blok settings
   */
  private sanitizeExtractedData(
    extractedData: SaverValidatedData[],
    getToolSanitizeConfig: (toolName: string) => SanitizerConfig | undefined,
    globalSanitizer: SanitizerConfig
  ): SaverValidatedData[] {
    const blocksToSanitize: Array<{ index: number; data: SanitizableBlockData }> = [];

    extractedData.forEach((blockData, index) => {
      if (this.hasSanitizableData(blockData)) {
        blocksToSanitize.push({
          index,
          data: blockData,
        });
      }
    });

    if (blocksToSanitize.length === 0) {
      return extractedData;
    }

    const sanitizedBlocks = sanitizeBlocks(
      blocksToSanitize.map(({ data }) => data),
      getToolSanitizeConfig,
      globalSanitizer,
      createTextCleaner(this.cleanedTexts)
    );

    const updatedData = extractedData.map((blockData) => ({ ...blockData }));

    blocksToSanitize.forEach(({ index }, sanitizedIndex) => {
      const sanitized = sanitizedBlocks[sanitizedIndex];

      updatedData[index] = {
        ...updatedData[index],
        data: sanitized.data,
      };
    });

    return updatedData;
  }

  /**
   * Checks whether block data contains fields required for sanitizing procedure
   * @param blockData - data to check
   */
  private hasSanitizableData(blockData: SaverValidatedData): blockData is SanitizableBlockData {
    return blockData.data !== undefined && typeof blockData.tool === 'string';
  }

  /**
   * Check that stub data matches OutputBlockData format
   * @param data - saved stub data that should represent original block payload
   */
  private isStubSavedData(data: unknown): data is OutputData['blocks'][number] {
    if (!isObject(data)) {
      return false;
    }

    const candidate = data;

    return typeof candidate.type === 'string' && candidate.data !== undefined;
  }

  /**
   * Returns the last error raised during save attempt
   */
  public getLastSaveError(): unknown {
    return this.lastSaveError;
  }

  /**
   * Returns the last successfully extracted data for the provided block, if any.
   * @param block - block whose preserved data should be returned
   */
  private getPreservedSavedData(block: Block): (SavedData & { tunes?: Record<string, BlockTuneData> }) | undefined {
    const preservedData = block.preservedData;

    if (isEmpty(preservedData)) {
      return undefined;
    }

    const preservedTunes = block.preservedTunes;

    return {
      id: block.id,
      tool: block.name,
      data: preservedData,
      ...( isEmpty(preservedTunes) ? {} : { tunes: preservedTunes }),
      time: 0,
    };
  }
}
