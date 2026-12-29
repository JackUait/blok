import type * as Y from 'yjs';

import type { RichText } from '../../../../types/rich-text';
import type { BlokModules } from '../../../types-internal/blok-modules';
import type { ModuleConfig } from '../../../types-internal/module-config';
import type { Attribution } from '../../../shared/agent/attribution';
import { modificationsObserverBatchTimeout } from '../../constants';
import { Module } from '../../__module';
import { BlocksRendered } from '../../events';
import { logLabeled } from '../../utils';
import { whenIdle, type SliceTask } from '../../utils/slices';

import { BlockObserver } from './block-observer';
import { DocumentStore, type DataKeySnapshot } from './document-store';
import { cleanPageField, readPageFields, writePageField, type PageFieldKey, type PageFieldValue, type PageFields } from './page-fields';
import { YBlockSerializer, type YjsOutputBlockData } from './serializer';
import type { AwarenessChange, BlockChangeCallback, BlockPlacement, CaretHistoryEntry, CaretSnapshot, OutsideStepEffects } from './types';
import { UndoHistory } from './undo-history';
import type { ClosedStep, GestureKind } from './undo-history';
import { BlockWriteBuffer, type BufferedBlockWriteFlush } from './write-buffer';

/**
 * Report failures from a teardown path that has no catchable caller.
 *
 * Both call sites run inside `void`-called async work (BlockManager's
 * `syncBlockDataToYjs`), so a rethrow becomes an unhandled rejection at the
 * worst possible moment — tab close or SPA teardown — which hosts see as an
 * unattributed page error. Logging keeps the "nothing is swallowed" property
 * while giving the failure a name.
 * @param message - what failed, for the console label
 * @param failures - collected errors; an empty list reports nothing
 */
const reportTeardownFailure = (message: string, failures: readonly unknown[]): void => {
  if (failures.length === 0) {
    return;
  }

  logLabeled(message, 'error', failures.length === 1 ? failures[0] : new AggregateError(failures, message));
};

/**
 * @class YjsManager
 * @classdesc Manages Yjs document and block synchronization
 * @module YjsManager
 *
 * This is a facade that coordinates:
 * - DocumentStore: Y.Doc management and block CRUD
 * - UndoHistory: Undo/redo with move tracking, caret tracking, and smart grouping
 * - BlockObserver: Yjs event observation and domain event emission
 * - YBlockSerializer: Data conversion between Yjs and OutputBlockData formats
 */
export class YjsManager extends Module {
  /**
   * Document store for Y.Doc management and block operations
   */
  private documentStore: DocumentStore;

  /**
   * Undo/redo history manager
   */
  private undoHistory: UndoHistory;

  /**
   * Serializer for Yjs ↔ OutputBlockData conversion
   */
  private serializer: YBlockSerializer;

  /**
   * Block observer for change events
   */
  private blockObserver: BlockObserver;

  /**
   * `history.track` callbacks, by key. One per key: tracking a key again
   * replaces its callback.
   */
  private readonly valueListeners = new Map<string, (value: unknown, source: 'undo' | 'redo' | 'remote') => void>();

  /** The values map {@link onValuesChanged} watches; swapped by a lineage reset. */
  private observedValues: Y.Map<unknown> | null = null;

  private readonly pageListeners = new Set<(key: PageFieldKey, source: 'undo' | 'redo' | 'remote') => void>();

  /** The page map {@link onPageChanged} watches; swapped by a lineage reset. */
  private observedPage: Y.Map<unknown> | null = null;

  private readonly beforeUserStep = new Set<() => void>();

  /**
   * Coalescing buffer for typing-driven block data writes (leading + trailing
   * flush on the 400ms mutation batch window). Drained synchronously by
   * `flushPendingBlockWrites`, which every structural chokepoint calls first.
   */
  private writeBuffer = new BlockWriteBuffer(modificationsObserverBatchTimeout);

  /** Above zero inside `withoutAuthor`: new blocks get no `createdBy`. */
  private anonymousDepth = 0;

  /** Set inside an agent write: who is credited with the blocks it adds (see agentAttribution). */
  private creationAuthor: ((blockId: string) => Attribution | undefined) | null = null;

  /**
   * One token per `block.save()` round-trip in flight between a DOM mutation
   * and the `enqueueBlockDataWrite` it will produce. The flush barrier cannot
   * see those writes — they have not been buffered yet — so `destroy()` waits
   * for them instead of tearing the document down underneath them.
   */
  private readonly pendingBlockWrites = new Set<symbol>();

  /** In-flight saves each gesture start is waiting on; see {@link beginGesture}. */
  private splitsAfterWrites: Array<{ tokens: Set<symbol>; closed: ClosedStep | null; landedInOpenStep?: boolean }> = [];

  /** The token behind each release callback {@link beginPendingBlockDataWrite} handed out. */
  private readonly tokenByRelease = new WeakMap<() => void, symbol>();

  /** The block each in-flight save belongs to, when its caller named one. */
  private readonly pendingWritesOf = new Map<string, Set<symbol>>();

  /** Work waiting on in-flight saves; see {@link runAfterSavesOf}. */
  private readonly afterSaves = new Map<symbol, Array<{ tokens: Set<symbol>; run: () => void }>>();

  /**
   * Destroy's OWN continuation, run once `pendingBlockWrites` falls back to
   * zero. Separate from {@link pendingBlockWritesSettledListeners} because it
   * destroys the document store and therefore must run LAST.
   */
  private pendingBlockWritesDrained: (() => void) | null = null;

  /**
   * One-shot public subscribers to "the last in-flight save has landed".
   * Notified BEFORE `pendingBlockWritesDrained`, so a subscriber that takes
   * the document down with it (the Collaboration provider, which clears
   * awareness and unhooks the doc) still sees a live store.
   */
  private readonly pendingBlockWritesSettledListeners = new Set<() => void>();

  /** True from the moment `destroy()` is entered, including while it waits. */
  private isTearingDown = false;

  /** True once the document store is actually gone. */
  private isDocumentDestroyed = false;

  /**
   * Nesting depth of open move groups; only the outermost one opens and
   * closes the history group.
   *
   * Read via the `isInMoveGroup` getter by `BlockManager.setBlockParent`,
   * which routes its Yjs writes through `transactWithoutCapture` while a
   * group is open so the parent change attaches to the in-flight move entry
   * instead of landing on Y.UndoManager as a separate stack item.
   */
  private moveGroupDepth = 0;

  /**
   * Whether the currently-open move group is a DRAG move group (the drag pipeline
   * fires the tool MOVED lifecycle hook itself via `move()`, so `setBlockParent`
   * must NOT also fire it). Keyboard move groups (Tab/Shift+Tab nesting) leave
   * this false: they do not fire MOVED elsewhere, so `setBlockParent` owns it.
   */
  private isDragMoveGroup = false;

  /** Nesting depth of {@link joinMovesToStep}. */
  private movesJoinStepDepth = 0;

  /** Replaced each time the history is cleared. */
  private historyMark: Record<string, unknown> = {};

  /**
   * Whether a move group is currently open (drag OR keyboard nesting).
   * See `isMoveGroupActive`.
   */
  public get isInMoveGroup(): boolean {
    return this.moveGroupDepth > 0;
  }

  /**
   * Whether the open move group is a drag move group (vs a keyboard one).
   * Used by `BlockManager.setBlockParent` to decide whether to fire the tool
   * MOVED hook (skipped for drag, which fires it itself).
   */
  public get isDragMoveGroupActive(): boolean {
    return this.isDragMoveGroup;
  }

  private lateToolMarks: SliceTask | null = null;

  /**
   * Constructor - initializes all components
   */
  constructor(params: ModuleConfig) {
    super(params);

    // Initialize components
    // Lazy: Tools is not ready at construct time, and test stubs may lack it.
    this.serializer = new YBlockSerializer({
      richTextFieldsFor: (type) => this.Blok?.Tools?.blockTools?.get(type)?.richTextFields ?? [],
    });
    this.documentStore = new DocumentStore(this.serializer);
    // Lazy: BlockManager is not ready at construct time, and test stubs may lack it.
    this.documentStore.onUnsigned = (ids) => ids.forEach((id) => this.Blok?.BlockManager?.getBlockById(id)?.unsign());
    this.blockObserver = new BlockObserver(this.serializer);
    this.undoHistory = new UndoHistory(
      this.documentStore.undoScope,
      this.Blok
    );

    // Carried text belongs to the step that typed it: undo takes it back from where it is now.
    this.documentStore.carriedTextWriter = (write, typedIn) => this.undoHistory.withoutCaretMark(() => {
      if (typedIn === null) {
        write();
      } else {
        this.undoHistory.addToStepThatInserted(typedIn, write);
      }
    });
    this.documentStore.onDeletionSettled = (deleted) => this.undoHistory.forgetDeletions(deleted);

    // ONE placement callback replays recorded moves during move-undo /
    // move-redo (parent restore + position, see replayMovePlacement).
    this.undoHistory.setRunCallback((ids, placement, origin) => this.replayRunPlacement(ids, placement, origin));
    this.undoHistory.setPlacementCallback((blockId, placement, origin) => {
      this.replayMovePlacement(blockId, placement, origin);
    });
    this.undoHistory.setMoveSettler(() => this.Blok?.BlockManager?.flushMoveReplaySync());

    // Barrier inside UndoHistory so every split it makes on its own (typing
    // window, sub-step) flushes buffered typing writes first.
    this.undoHistory.setFlushPendingWritesHook(() => this.flushPendingBlockWrites());
    this.undoHistory.setBeforeGestureHook(() => this.beforeUserStep.forEach((listener) => listener()));

    // A trailing flush lands up to 400ms after the typing it carries. Anchor
    // the undo captureTimeout at the typing time, not the flush time —
    // otherwise two actions the user separated by more than the capture
    // window merge into one undo entry.
    this.writeBuffer.onTrailingFlush((lastEnqueueAt) => {
      this.undoHistory.rewindCaptureClock(lastEnqueueAt);
    });

    this.observeDocument();

    this.eventsDispatcher.on(BlocksRendered, this.onBlocksRendered);
  }

  private readonly onBlocksRendered = (): void => {
    this.lateToolMarks?.cancel();
    this.lateToolMarks = whenIdle(() => this.undoHistory.watchToolMarks());
  };

  /**
   * Point the observer at the store's CURRENT roots and undo manager. Called
   * once at construction and again after a lineage reset swaps both.
   */
  private observeDocument(): void {
    this.observedValues?.unobserve(this.onValuesChanged);
    this.observedValues = this.documentStore.values;
    this.observedValues.observe(this.onValuesChanged);
    this.observedPage?.unobserve(this.onPageChanged);
    this.observedPage = this.documentStore.page;
    this.observedPage.observe(this.onPageChanged);
    this.blockObserver.observe(
      {
        blocksMap: this.documentStore.blocksMap,
        rootOrder: this.documentStore.rootOrder,
      },
      this.undoHistory.undoManager
    );
  }

  /**
   * Hands a tracked value back to the host when it changes other than by the
   * host's own write: undo, redo, or a peer.
   */
  private readonly onValuesChanged = (event: Y.YMapEvent<unknown>): void => {
    const { transaction } = event;

    const { undoManager } = this.undoHistory;

    if (transaction.local && transaction.origin !== undoManager) {
      return;
    }

    const replay = undoManager.redoing ? 'redo' : 'undo';
    const source = transaction.local ? replay : 'remote';

    event.keysChanged.forEach((key: string) => {
      const listener = this.valueListeners.get(key);

      if (listener !== undefined) {
        this.undoHistory.noteHostHeard();
        listener(event.target.get(key), source);
      }
    });
  };

  // Same source rules as onValuesChanged: own writes and loads stay silent.
  private readonly onPageChanged = (event: Y.YMapEvent<unknown>, transaction: Y.Transaction): void => {
    const { undoManager } = this.undoHistory;

    if (transaction.local && transaction.origin !== undoManager) {
      return;
    }
    const replay = undoManager.redoing ? 'redo' : 'undo';
    const source = transaction.local ? replay : 'remote';

    event.keysChanged.forEach((key: string) => {
      if (key === 'title' || key === 'icon' || key === 'cover') {
        this.pageListeners.forEach((listener) => listener(key, source));
      }
    });
  };

  /**
   * Discard this document and start over on a genuinely FRESH Y.Doc, because
   * the server reset the room and our history no longer belongs to it.
   *
   * Every step is ordered against the swap, and every one of them is a bug if
   * moved:
   *
   * 1. FLUSH the write buffer. A pending flush closure captured the OLD Y.Maps;
   *    running it after the swap would write typing into a dead document —
   *    silently, since `updateBlockData` on a missing block just returns false.
   *    Flushing also cancels the trailing timers, so nothing fires later.
   * 2. CLEAR the undo history while the old document is still alive:
   *    `Y.UndoManager.clear` transacts on its doc.
   * 3. UNOBSERVE, so the dying document's teardown classifies nothing. The
   *    observer keeps its subscribers, so `BlockYjsSync` never re-subscribes.
   * 4. SWAP the document (the store owns the seam handlers and Awareness).
   * 5. REBIND the undo manager to the new roots — an UndoManager is bound to
   *    its scope's document at construction.
   * 6. RE-OBSERVE, with the NEW undo manager, or every post-reset undo would
   *    be misclassified as a remote change.
   *
   * The rendered DOM is NOT this method's business: the Collaboration module
   * clears it (with `skipYjsSync`) so the fresh initial sync materialises
   * through the ordinary remote path.
   */
  public resetForRelineage(): void {
    this.flushPendingBlockWrites();
    this.undoHistory.clear();
    this.blockObserver.unobserve();

    this.documentStore.resetForRelineage();

    this.undoHistory.rebindScope(this.documentStore.undoScope);
    this.observeDocument();
  }

  /**
   * Replay one recorded move step during move-undo/move-redo: restore the
   * block to the recorded {parentId, afterId} placement.
   *
   * The parent restore runs FIRST in BOTH directions and stays INVISIBLE
   * to the sync layer: it goes through `applyPlacement` under 'no-capture'
   * (maps to a 'local' event origin `BlockYjsSync` deliberately ignores,
   * and Y.UndoManager does not track it), so the in-memory reparent goes
   * DIRECT via `reparentFromHistoryReplay`.
   *
   * The position restore then re-asserts the SAME placement under the
   * replay origin. By then the doc's parentId already agrees, and
   * `applyPlacement`'s idempotent parentId write skips it — the visible
   * transaction touches order arrays only, so the observer emits a pure
   * 'move' under 'undo'/'redo' and `BlockYjsSync` resyncs the DOM order
   * (never `setData`). Degradation is applyPlacement's: a since-deleted
   * afterId appends to the parent's order; a since-deleted parent leaves
   * the block an orphan (stays in the doc, renders at the end).
   */
  private replayMovePlacement(
    blockId: string,
    placement: BlockPlacement,
    origin: 'move-undo' | 'move-redo'
  ): void {
    const yblock = this.documentStore.getBlockById(blockId);

    if (yblock === undefined) {
      return;
    }

    const rawParentId = yblock.get('parentId');
    const docParentId = typeof rawParentId === 'string' ? rawParentId : null;

    if (docParentId !== placement.parentId) {
      this.documentStore.applyPlacement(blockId, placement, 'no-capture');
      this.reparentInMemoryFromReplay(blockId, placement.parentId);
    }

    this.documentStore.applyPlacement(blockId, placement, origin);
  }

  /**
   * {@link replayMovePlacement} for blocks that go one after another: one
   * write of the document and one of the page instead of one per block.
   * @param ids - the blocks, in their new order
   * @param placement - where the first one goes
   * @param origin - the direction
   * @returns false, with nothing changed, when they must go one by one
   */
  private replayRunPlacement(ids: readonly string[], placement: BlockPlacement, origin: 'move-undo' | 'move-redo'): boolean {
    if (!this.documentStore.canPlaceRun(ids, placement)) {
      return false;
    }

    const staying = ids.filter((id) => this.documentStore.parentOf(id) === placement.parentId);

    if (staying.length === 0) {
      const blockManager = this.Blok?.BlockManager;

      if (!blockManager?.canReplayRun(ids, placement)) {
        return false;
      }
      this.documentStore.applyRunPlacement(ids, placement, 'no-capture');
      blockManager.reparentRunFromHistoryReplay(ids, placement, origin);
    } else if (staying.length !== ids.length) {
      return false;
    }

    this.documentStore.applyRunPlacement(ids, placement, origin);

    return true;
  }

  /**
   * In-memory half of the replay parent restore (see replayMovePlacement).
   */
  private reparentInMemoryFromReplay(blockId: string, parentId: string | null): void {
    const blockManager = this.Blok?.BlockManager;
    const block = blockManager?.getBlockById(blockId);

    if (blockManager !== undefined && block !== undefined) {
      blockManager.reparentFromHistoryReplay(block, parentId);
    }
  }

  /**
   * Set Blok modules (called by Core after initialization)
   */
  public override set state(Blok: BlokModules) {
    super.state = Blok;
    this.undoHistory.setBlok(Blok);
  }

  // ========== Public API: CRUD ==========

  /** Another object once the history is cleared, as a newly loaded document does. */
  public get currentHistory(): Record<string, unknown> {
    return this.historyMark;
  }

  /**
   * Load blocks from JSON data.
   * Clears all history when loading new data.
   * @param blocks - Array of block data to load
   */
  public fromJSON(blocks: YjsOutputBlockData[]): void {
    this.flushPendingBlockWrites();

    // Clear all history when loading new data
    this.undoHistory.clear();
    this.historyMark = {};

    this.documentStore.fromJSON(blocks);
  }

  /**
   * Serialize blocks to JSON format.
   * @returns Array of block data
   */
  public toJSON(): YjsOutputBlockData[] {
    this.flushPendingBlockWrites();

    return this.documentStore.toJSON();
  }

  /** See `DocumentStore.keptBlocks`: for reading only. */
  public keptBlocks(): YjsOutputBlockData[] {
    this.flushPendingBlockWrites();

    return this.documentStore.keptBlocks();
  }

  /** See `DocumentStore.keptData`: for comparing only. Flushes nothing. */
  public keptData(blockId: string): Record<string, unknown> | undefined {
    return this.documentStore.keptData(blockId);
  }

  /**
   * The ids `toJSON` would emit, in order, without serializing block data.
   * Same barrier as `toJSON` so the reconciler keeps its flush timing.
   */
  public orderedIds(): string[] {
    this.flushPendingBlockWrites();

    return this.documentStore.orderedIds();
  }

  /**
   * Add a new block.
   * @param blockData - Block data to add
   * @param index - Optional index to insert at
   * @returns The created Y.Map
   */
  public addBlock(blockData: YjsOutputBlockData, index?: number): Y.Map<unknown> {
    this.flushPendingBlockWrites();
    this.markCaretBeforeWrite();

    return this.documentStore.addBlock(this.withCreationStamp(blockData, blockData.parent), index);
  }

  /**
   * Stamp a block this editor creates. Only the creating peer stamps, inside
   * the transaction that adds the block, so the stamp rides that undo step and
   * a peer or a reload reads it rather than minting its own. A stamp the data
   * already carries (a host's saved block) wins.
   * An anonymous form answer and every block under it get no user id at all.
   * @param blockData - the new block
   * @param parentId - where it goes
   * @returns the block with `createdAt`, and `createdBy` when a user is configured
   */
  private withCreationStamp(blockData: YjsOutputBlockData, parentId: string | null | undefined): YjsOutputBlockData {
    // `data` may be null in a wire DTO.
    const isAnonymousAnswer = blockData.type === 'database-row' && (blockData.data as Record<string, unknown> | null)?.anonymous === true;

    if (isAnonymousAnswer || this.documentStore.isInAnonymousAnswer(undefined, parentId)) {
      const { createdBy: _createdBy, createdWith: _createdWith, lastEditedBy: _lastEditedBy, lastEditedWith: _lastEditedWith, ...unsigned } = blockData;

      return { ...unsigned, createdAt: blockData.createdAt ?? Date.now() };
    }

    const agent = typeof blockData.id === 'string' ? this.creationAuthor?.(blockData.id) : undefined;
    const userId = this.anonymousDepth > 0 ? undefined : agent?.by ?? this.config.user?.id;
    const coAuthor = this.anonymousDepth > 0 ? undefined : agent?.with;

    // A stamp the data carries wins whole: never a co-author on someone else's createdBy.
    if (blockData.createdBy !== undefined || typeof userId !== 'string' || userId === '') {
      return { ...blockData, createdAt: blockData.createdAt ?? Date.now() };
    }

    return {
      ...blockData,
      createdAt: blockData.createdAt ?? Date.now(),
      createdBy: userId,
      ...(coAuthor !== undefined && { createdWith: coAuthor }),
    };
  }

  /**
   * Whether a block is an anonymous form answer or sits under one.
   * @param id - Block id
   * @returns true when no user id may be stamped on it
   */
  public isInAnonymousAnswer(id: string): boolean {
    return this.documentStore.isInAnonymousAnswer(id);
  }

  /**
   * Runs `fn` with no author on the blocks it adds: they get no `createdBy`.
   * @param fn - the insert
   * @returns what `fn` returns
   */
  public withoutAuthor<T>(fn: () => T): T {
    this.anonymousDepth += 1;
    try {
      return fn();
    } finally {
      this.anonymousDepth -= 1;
    }
  }

  /**
   * Credits `author` with the blocks added until the release runs.
   * @param author - who is credited for a block id, or undefined to fall back to the user
   * @returns release
   */
  public authorBlocksAs(author: (blockId: string) => Attribution | undefined): () => void {
    this.creationAuthor = author;

    return () => {
      if (this.creationAuthor === author) {
        this.creationAuthor = null;
      }
    };
  }

  /**
   * A block's creation stamp, read from the document.
   * @param id - Block id
   * @returns the stamp; absent fields are undefined
   */
  public getBlockCreation(id: string): { createdAt?: number; createdBy?: string; createdWith?: string } {
    return this.documentStore.blockCreation(id);
  }

  /**
   * Add a new block at a placement (see `DocumentStore.addBlockAt`).
   * @param blockData - Block data to add
   * @param placement - Target parent (null = root) and preceding sibling (null = first)
   * @returns The created Y.Map
   */
  public addBlockAt(blockData: YjsOutputBlockData, placement: BlockPlacement): Y.Map<unknown> {
    this.flushPendingBlockWrites();
    this.markCaretBeforeWrite();

    return this.documentStore.addBlockAt(this.withCreationStamp(blockData, placement.parentId), placement);
  }

  /**
   * Add a run of blocks at a placement (see `DocumentStore.addBlocksAt`).
   * @param blockDatas - Blocks to add, in order
   * @param placement - Target parent (null = root) and the sibling the first block follows
   */
  public addBlocksAt(blockDatas: YjsOutputBlockData[], placement: BlockPlacement): void {
    this.flushPendingBlockWrites();
    this.markCaretBeforeWrite();
    this.documentStore.addBlocksAt(blockDatas.map(blockData => this.withCreationStamp(blockData, placement.parentId)), placement);
  }

  /**
   * Remove a block by id.
   * @param id - Block id to remove
   */
  public removeBlock(id: string): void {
    this.flushPendingBlockWrites();
    this.markCaretBeforeWrite();

    this.documentStore.removeBlock(id);
  }

  /**
   * Remove many blocks (see `DocumentStore.removeBlocks`).
   * @param ids - Block ids to remove
   */
  public removeBlocks(ids: readonly string[]): void {
    this.flushPendingBlockWrites();
    this.markCaretBeforeWrite();

    this.documentStore.removeBlocks(ids);
  }

  /**
   * Replace a block's tool TYPE and DATA in place (turn-into / markdown
   * conversion), preserving its id, position, parentId, contentIds and tunes.
   * Emits an `update` event so undo/redo re-renders the correct tool — unlike a
   * remove+add of the same id, which the observer misreads as a no-op move.
   * @param id - Block id whose content to replace
   * @param type - New tool name
   * @param data - New tool data
   * @returns true if the block existed and was mutated
   */
  public replaceBlockContent(id: string, type: string, data: Record<string, unknown>): boolean {
    this.flushPendingBlockWrites();
    this.markCaretBeforeWrite();

    return this.documentStore.replaceBlockContent(id, type, data);
  }

  /**
   * Move a block to a placement. Records `{from, to}` for move-undo/redo,
   * so a parent change undoes with the position in one step.
   * @param id - Block id to move
   * @param placement - Target parent (null = root) and preceding sibling (null = first)
   */
  public moveBlockTo(id: string, placement: BlockPlacement): void {
    this.flushPendingBlockWrites();

    // Read BEFORE the mutation: it is what undo restores.
    const from = this.documentStore.getPlacement(id);

    // A no-op (refused cycle included) records nothing: no empty undo step,
    // and no caret mark left pending for the NEXT change to take as its own.
    if (from === null || this.documentStore.isNoOpMove(id, placement)) {
      return;
    }

    this.undoHistory.markCaretBeforeChange();

    if (this.movesJoinStep) {
      this.documentStore.applyPlacement(id, placement, 'local');

      return;
    }

    this.documentStore.moveBlockTo(id, placement);

    // Where it LANDED, not what was asked: a missing anchor appends, and a
    // redo replaying that anchor would append again past later blocks.
    const to = this.documentStore.getPlacement(id) ?? placement;

    this.undoHistory.recordMove({ blockId: id, from, to }, this.isInMoveGroup);
  }

  /**
   * {@link moveBlockTo} for blocks that go one after another: one document
   * write, and the history entries the moves one by one would record.
   * @param ids - Block ids to move, in their new order
   * @param placement - Target parent and the sibling the first one follows
   */
  public moveBlocksTo(ids: readonly string[], placement: BlockPlacement): void {
    this.flushPendingBlockWrites();

    const entries = this.documentStore.planRunMove(ids, placement);

    if (entries === null) {
      ids.forEach((id, at) => this.moveBlockTo(id, { parentId: placement.parentId, afterId: at === 0 ? placement.afterId : ids[at - 1] }));

      return;
    }

    this.undoHistory.markCaretBeforeChange();
    this.documentStore.applyRunPlacement(ids, placement, this.movesJoinStep ? 'local' : 'move');

    if (!this.movesJoinStep) {
      entries.forEach((entry) => this.undoHistory.recordMove(entry, this.isInMoveGroup));
    }
  }

  /**
   * A block's current doc placement (parent + preceding sibling), or null
   * when the block is not in the doc. `BlockManager.setBlockParent` reads
   * this BEFORE a drag-reparent write so the pending move entry records
   * the true from-placement.
   * @param id - Block id
   */
  public getBlockPlacement(id: string): BlockPlacement | null {
    return this.documentStore.getPlacement(id);
  }

  /**
   * Place a block in the doc: ONE transaction owning the parentId
   * set/delete AND order-array membership (root array included). This is
   * the single write path for reparents — BlockManager delegates here and
   * never touches contentIds Y.Arrays directly.
   * @param id - Block id to place
   * @param placement - Target parent (null = root) and preceding sibling (null = first)
   * @param options.capture - true (default): a tracked 'local' transaction
   *   that lands on the undo stack. false: 'no-capture', for drag move
   *   groups whose parent change attaches to the in-flight move entry via
   *   `recordParentChangeForPendingMove` instead.
   */
  public applyBlockPlacement(
    id: string,
    placement: BlockPlacement,
    options?: { capture?: boolean }
  ): void {
    const capture = (options?.capture ?? true) || this.movesJoinStep;

    if (capture) {
      this.flushPendingBlockWrites();
    }

    this.documentStore.applyPlacement(id, placement, capture ? 'local' : 'no-capture');
  }

  /**
   * {@link applyBlockPlacement} for blocks that go one after another.
   * @param ids - Block ids, in their new order
   * @param placement - Target parent and the sibling the first one follows
   */
  public applyRunPlacement(ids: readonly string[], placement: BlockPlacement): void {
    this.flushPendingBlockWrites();
    this.documentStore.applyRunPlacement(ids, placement, 'local');
  }

  /**
   * Update a property in block data.
   * @param id - Block id
   * @param key - Data property key
   * @param value - New value
   * @param seen - what the block's nested containers held when this value was
   *   captured; a nested key that appeared after it (a peer's) is never
   *   deleted. See `DocumentStore.updateBlockData`.
   */
  public updateBlockData(id: string, key: string, value: unknown, seen?: DataKeySnapshot): boolean {
    // Barrier: a fresh write (api.blocks.update, split, merge) must land AFTER
    // the buffered typing it supersedes. Without it the still-open window's
    // trailing flush lands 400ms later and REGRESSES the doc to the stale
    // value. The flush body calls this method itself, but the buffer's
    // dispatch guard makes that nested drain a no-op, not a recursion.
    this.flushPendingBlockWrites();
    this.markCaretBeforeWrite();

    return this.documentStore.updateBlockData(id, key, value, seen);
  }

  /**
   * Drop the top-level data keys of a block that the new full save no longer
   * carries. Full-save flushes only — see `DocumentStore.pruneBlockData`.
   * @param id - Block id
   * @param keep - keys the new data carries
   * @param seen - keys the data had when that save was captured; a key added
   *   after it (a peer's) is never deleted. See `DocumentStore.pruneBlockData`.
   * @returns true if any key was deleted
   */
  public pruneBlockData(id: string, keep: ReadonlySet<string>, seen?: ReadonlySet<string>): boolean {
    // Same barrier as updateBlockData — see there. The flush body calls this
    // itself, where the buffer's dispatch guard makes the drain a no-op.
    this.flushPendingBlockWrites();

    return this.documentStore.pruneBlockData(id, keep, seen);
  }

  /**
   * Update a tune in block tunes.
   * @param id - Block id
   * @param tuneName - Tune name
   * @param tuneData - Tune data value
   */
  public updateBlockTune(id: string, tuneName: string, tuneData: unknown): void {
    // Barrier: a tune write is a structural chokepoint like every other
    // non-flush-body write — buffered typing must land first so the tune
    // change never reorders ahead of the text it followed.
    this.flushPendingBlockWrites();
    this.markCaretBeforeWrite();

    this.documentStore.updateBlockTune(id, tuneName, tuneData);
  }

  /**
   * Update a block's edit metadata.
   * @param id - Block id
   * @param lastEditedAt - Timestamp in milliseconds
   * @param lastEditedBy - User ID, or null
   * @param lastEditedWith - the agent that edited with them; omitted removes the old one
   */
  public updateBlockMetadata(id: string, lastEditedAt: number, lastEditedBy: string | null, lastEditedWith?: string): boolean {
    // Same barrier as updateBlockData — see there.
    this.flushPendingBlockWrites();

    return this.documentStore.updateBlockMetadata(id, lastEditedAt, lastEditedBy, lastEditedWith);
  }

  // ========== Public API: Typing write coalescing ==========

  /**
   * Buffer a typing-driven block data write (BlockManager's didMutated →
   * save() path). The first write of an idle block flushes immediately
   * (leading edge — preserves the undo captureTimeout anchor and caret-listener
   * timing); follow-up writes coalesce until the trailing flush at the 400ms
   * mutation batch window. The caret-before snapshot is marked HERE, at
   * enqueue, so a deferred flush cannot record a post-typing caret as
   * "before".
   * @param blockId - block whose data is being written
   * @param data - saved data entries from block.save()
   * @param flush - callback performing the actual Yjs writes for this block
   * @param pending - the release callback of the save this write comes from
   */
  public enqueueBlockDataWrite(
    blockId: string,
    data: Record<string, unknown>,
    flush: BufferedBlockWriteFlush,
    pending?: () => void
  ): void {
    if (this.isDocumentDestroyed) {
      return;
    }

    if (pending !== undefined && this.landWriteOfClosedStep(pending, data, flush)) {
      return;
    }

    this.undoHistory.markCaretBeforeChange();
    this.writeBuffer.enqueue(blockId, data, flush);

    if (this.isTearingDown) {
      // Teardown is waiting for exactly this write. Land it now: a coalescing
      // window would arm a trailing timer against a document that is about to
      // be destroyed, and the flush barriers have all already run.
      this.writeBuffer.flushAll();
    }
  }

  /**
   * Mark one `block.save()` as in flight, from BEFORE the save starts until
   * the write it produces has been enqueued. See {@link pendingBlockWrites}.
   * @returns release callback, safe to call more than once
   */
  public beginPendingBlockDataWrite(blockId?: string): () => void {
    const token = Symbol('pending block data write');

    this.pendingBlockWrites.add(token);
    if (blockId !== undefined) {
      this.pendingWritesOf.set(blockId, (this.pendingWritesOf.get(blockId) ?? new Set<symbol>()).add(token));
    }

    const release = (): void => {
      // A token is released once; a second call finds nothing to delete.
      if (!this.pendingBlockWrites.delete(token)) {
        return;
      }
      if (blockId !== undefined) {
        this.forgetPendingWriteOf(blockId, token);
      }

      this.splitAfterLandedWrite(token);
      this.runWorkAfterSave(token);

      if (this.pendingBlockWrites.size > 0) {
        return;
      }

      this.notifyPendingBlockWritesSettled();
    };

    this.tokenByRelease.set(release, token);

    return release;
  }

  /**
   * Run `run` once every save of `blockId` in flight now has been handed to
   * the write buffer; at once when there is none.
   * @param blockId - the block whose saves to wait for
   * @param run - the work
   */
  public runAfterSavesOf(blockId: string, run: () => void): void {
    const tokens = new Set(this.pendingWritesOf.get(blockId));

    if (tokens.size === 0) {
      run();

      return;
    }

    const work = { tokens, run };

    tokens.forEach((token) => {
      const waiting = this.afterSaves.get(token) ?? [];

      waiting.push(work);
      this.afterSaves.set(token, waiting);
    });
  }

  private forgetPendingWriteOf(blockId: string, token: symbol): void {
    const tokens = this.pendingWritesOf.get(blockId);

    tokens?.delete(token);
    if (tokens?.size === 0) {
      this.pendingWritesOf.delete(blockId);
    }
  }

  /**
   * @param token - a save that was just handed to the write buffer
   */
  private runWorkAfterSave(token: symbol): void {
    const waiting = this.afterSaves.get(token) ?? [];

    this.afterSaves.delete(token);
    const ready = waiting.filter((entry) => entry.tokens.delete(token) && entry.tokens.size === 0);

    ready.forEach(({ run }) => {
      try {
        run();
      } catch (error) {
        logLabeled('Blok: work waiting on a block save failed', 'error', error);
      }
    });
  }

  /**
   * Land a save that was in flight when a gesture started, in the step that
   * gesture closed, once the gesture has written. Unbuffered: the buffer
   * coalesces by block and would merge it with the gesture's own write.
   * @param pending - the save's release callback
   * @param data - the saved data
   * @param flush - the write
   * @returns false when the write must go through the buffer as usual
   */
  private landWriteOfClosedStep(pending: () => void, data: Record<string, unknown>, flush: BufferedBlockWriteFlush): boolean {
    const token = this.tokenByRelease.get(pending);
    const waiting = token === undefined ? undefined : this.splitsAfterWrites.find((entry) => entry.tokens.has(token));

    if (token === undefined || waiting === undefined || waiting.closed === null) {
      return false;
    }

    // The gesture's buffered writes are its own; land them in its step first.
    this.flushPendingBlockWrites();

    const entries = new Map(Object.entries(data));
    const landed = this.undoHistory.landLateWrite(
      waiting.closed,
      () => {
        flush(entries);
      },
      () => this.documentStore.transactWithoutCapture(() => {
        flush(entries);
      })
    );

    if (landed) {
      // Landed where it belongs: the gesture's step must stay open.
      waiting.tokens.delete(token);
      this.splitsAfterWrites = this.splitsAfterWrites.filter((entry) => entry.tokens.size > 0);
    } else {
      waiting.landedInOpenStep = true;
    }

    return landed;
  }

  /**
   * Close the step for each gesture that was waiting on `token`'s write as
   * the last of its in-flight saves.
   * @param token - the save that just landed
   */
  private splitAfterLandedWrite(token: symbol): void {
    const landed = this.splitsAfterWrites.filter(({ tokens }) => {
      tokens.delete(token);

      return tokens.size === 0;
    });

    this.splitsAfterWrites = this.splitsAfterWrites.filter(({ tokens }) => tokens.size > 0);

    // A gesture that already wrote keeps its step open: its late saves landed
    // in the closed step (see `landWriteOfClosedStep`), or wrote nothing.
    const mustSplit = landed.some(({ closed, landedInOpenStep }) =>
      landedInOpenStep === true || closed === null || !this.undoHistory.gestureWroteSince(closed));

    if (mustSplit) {
      this.undoHistory.splitStep();
    }
  }

  /**
   * Whether a block save is in flight: started, not yet landed in the document.
   * @returns true while one is
   */
  public hasPendingBlockWrites(): boolean {
    return this.pendingBlockWrites.size > 0;
  }

  /**
   * Run `callback` once the last in-flight block save has landed in the
   * document. Fires synchronously and immediately when nothing is in flight.
   *
   * One-shot: a listener runs at most once and is dropped as it runs, so it
   * cannot be woken again by the next burst of typing.
   * @param callback - run when no block save is in flight any more
   * @returns unsubscribe
   */
  public onPendingBlockWritesSettled(callback: () => void): () => void {
    if (this.pendingBlockWrites.size === 0) {
      callback();

      return (): void => {};
    }

    this.pendingBlockWritesSettledListeners.add(callback);

    return (): void => {
      this.pendingBlockWritesSettledListeners.delete(callback);
    };
  }

  /**
   * Notify the settled listeners, then destroy's own continuation.
   *
   * Every listener runs even when one throws, and teardown still proceeds:
   * the alternative is a document store kept alive forever by one bad
   * subscriber. Nothing is swallowed — the failures are REPORTED once
   * everything has run, not rethrown: this runs from the release callback in
   * BlockManager's `void syncBlockDataToYjs(...)` `finally`, so a throw here
   * has no catcher anywhere and would surface as an unhandled rejection at
   * tab close.
   */
  private notifyPendingBlockWritesSettled(): void {
    const listeners = Array.from(this.pendingBlockWritesSettledListeners);

    this.pendingBlockWritesSettledListeners.clear();

    const failures: unknown[] = [];

    for (const listener of listeners) {
      try {
        listener();
      } catch (error) {
        failures.push(error);
      }
    }

    const drained = this.pendingBlockWritesDrained;

    this.pendingBlockWritesDrained = null;

    try {
      drained?.();
    } catch (error) {
      failures.push(error);
    }

    reportTeardownFailure('Blok: tearing the collaborative document down failed', failures);
  }

  /**
   * Flush barrier: synchronously land every buffered typing write.
   * Called at the START of every structural chokepoint (undo/redo/
   * stopCapturing via UndoHistory, block CRUD, transact/transactMoves,
   * toJSON/fromJSON/getBlockDataObject, destroy) so no operation ever
   * observes or reorders around a stale buffered value.
   */
  public flushPendingBlockWrites(): void {
    this.writeBuffer.flushAll();
  }

  /**
   * Tells when typing starts to wait for that flush, and when none waits any more.
   * @param listener - gets whether typing waits
   * @returns unsubscribe
   */
  public onBufferedWritesChange(listener: (waiting: boolean) => void): () => void {
    return this.writeBuffer.onWaitingChange(listener);
  }

  /**
   * Get block Y.Map by id.
   * @param id - Block id
   * @returns Y.Map or undefined if not found
   */
  public getBlockById(id: string): Y.Map<unknown> | undefined {
    return this.documentStore.getBlockById(id);
  }

  /**
   * Get a block's `data` as a plain object by id.
   *
   * Used when an operation must create a sibling that inherits the source
   * block's full tool data (e.g. a header's `level`) rather than only its
   * text — writing a partial `data` leaves keys missing in Yjs, which a later
   * didMutated→syncBlockDataToYjs then fills in as a SEPARATE transaction,
   * producing a spurious extra undo entry.
   *
   * @param id - Block id
   * @returns Plain object of the block's data, or undefined if not found
   */
  public getBlockDataObject(id: string): Record<string, unknown> | undefined {
    this.flushPendingBlockWrites();

    const yblock = this.documentStore.getBlockById(id);

    if (yblock === undefined) {
      return undefined;
    }

    return this.serializer.yMapToObject(yblock.get('data') as Y.Map<unknown>);
  }

  // ========== Public API: Undo/Redo ==========

  /** See {@link UndoHistory.bindOutsideStep}. */
  public bindOutsideStep(token: CaretHistoryEntry, effects: OutsideStepEffects): void {
    this.undoHistory.bindOutsideStep(token, effects);
  }

  public topUndoToken(): CaretHistoryEntry | undefined {
    return this.undoHistory.topUndoToken();
  }

  public topRedoToken(): CaretHistoryEntry | undefined {
    return this.undoHistory.topRedoToken();
  }

  public hasUndoToken(token: CaretHistoryEntry): boolean {
    return this.undoHistory.hasUndoToken(token);
  }

  public tagTopUndoStep(tag: { actorId: string; sessionId: string }): void {
    this.undoHistory.tagTopUndo(tag);
  }

  public undoStepTag(token: CaretHistoryEntry | undefined): { actorId: string; sessionId: string } | undefined {
    return this.undoHistory.tagOf(token);
  }

  public gestureCount(): number {
    return this.undoHistory.gestureCount;
  }

  public mergeTopUndoSteps(
    previous: CaretHistoryEntry,
    current: CaretHistoryEntry,
    expected: { actorId: string; sessionId: string; gestureCount: number }
  ): boolean {
    if (this.isInMoveGroup || this.movesJoinStep) {
      return false;
    }

    return this.undoHistory.mergeTopUndoSteps(previous, current, expected);
  }

  public undoStep(token: CaretHistoryEntry, userPress = false): boolean {
    return this.undoHistory.undoStep(token, userPress);
  }

  public redoStep(token: CaretHistoryEntry): boolean {
    return this.undoHistory.redoStep(token);
  }

  /** See {@link UndoHistory.discardRedoTop}. */
  public discardRedoTop(token: CaretHistoryEntry): void {
    this.undoHistory.discardRedoTop(token);
  }

  /**
   * Undo the last operation.
   * @param keyPress - the user pressed the undo key, not an API call
   * @returns whether a step applied
   */
  public undo(keyPress = false): boolean {
    this.beforeUserStep.forEach((listener) => listener());

    return this.undoHistory.undo(undefined, keyPress);
  }

  /**
   * Runs as a gesture or API call starts and before each undo or redo (not
   * undoStep/redoStep), so an agent turn can join its batch steps into one first.
   * @param listener - called before the step
   * @returns stops listening
   */
  public onBeforeUserStep(listener: () => void): () => void {
    this.beforeUserStep.add(listener);

    return () => {
      this.beforeUserStep.delete(listener);
    };
  }

  /**
   * Redo the last undone operation.
   * @param keyPress - the user pressed the redo key, not an API call
   * @returns whether a step applied
   */
  public redo(keyPress = false): boolean {
    this.beforeUserStep.forEach((listener) => listener());

    return this.undoHistory.redo(undefined, keyPress);
  }

  /**
   * Check if undo is available.
   * @returns true if undo is available
   */
  public canUndo(): boolean {
    return this.undoHistory.canUndo();
  }

  /**
   * Check if redo is available.
   * @returns true if redo is available
   */
  public canRedo(): boolean {
    return this.undoHistory.canRedo();
  }

  /**
   * See `history.track`.
   * @param key - the value's key
   * @param onChange - called when undo, redo or a peer changes the value
   */
  public trackValue(key: string, onChange: (value: unknown, source: 'undo' | 'redo' | 'remote') => void): void {
    this.valueListeners.set(key, onChange);
  }

  /**
   * @param key - the value's key
   * @returns the tracked value, or undefined when it was never set
   */
  public getValue(key: string): unknown {
    return this.documentStore.values.get(key);
  }

  /**
   * Write a tracked value. A recorded write is a step of its own, unless it
   * continues a typing run in the same key or another write in this task
   * already opened one (a host writing the value and inserting a block).
   * @param key - the value's key
   * @param value - JSON-compatible value
   * @param options - typing: continues a typing run; record: false keeps it out of the history
   */
  public setValue(key: string, value: unknown, options: { typing?: boolean; record?: boolean } = {}): void {
    const { values } = this.documentStore;

    if (values.has(key) && JSON.stringify(values.get(key)) === JSON.stringify(value)) {
      return;
    }

    if (options.record === false) {
      this.transactWithoutCapture(() => values.set(key, value));

      return;
    }

    if (!this.Blok.BlockManager.isApplyingRemoteChange && !this.documentStore.isTransactingWithoutCapture) {
      this.undoHistory.beginValueEdit(key, options.typing === true);
    }
    this.transact(() => values.set(key, value));
  }

  public getPageFields(): PageFields {
    return readPageFields(this.documentStore.page);
  }

  public loadPage(fields: PageFields): void {
    this.flushPendingBlockWrites();
    this.documentStore.pageFromJSON(fields);
  }

  public setPageField(key: PageFieldKey, value: Exclude<PageFieldValue, undefined>, options: { typing?: boolean; record?: boolean } = {}): void {
    const current = this.documentStore.page.get(key);
    // Cleaned before the compare: a write that only adds a NUL must not make an empty undo step.
    const clean = cleanPageField(value);

    if (JSON.stringify(current ?? null) === JSON.stringify(clean === '' ? null : clean)) {
      return;
    }
    if (options.record === false) {
      this.transactWithoutCapture(() => writePageField(this.documentStore.page, key, value));

      return;
    }
    if (!this.Blok.BlockManager.isApplyingRemoteChange && !this.documentStore.isTransactingWithoutCapture) {
      // 'page:' keeps the typing run apart from a host track() key of the same name.
      this.undoHistory.beginValueEdit(`page:${key}`, options.typing === true);
    }
    this.transact(() => writePageField(this.documentStore.page, key, value));
  }

  public onPageChange(listener: (key: PageFieldKey, source: 'undo' | 'redo' | 'remote') => void): () => void {
    this.pageListeners.add(listener);

    return () => this.pageListeners.delete(listener);
  }

  /**
   * Clear all history.
   */
  public clear(): void {
    // Barrier: a buffered write that lands AFTER the wipe arrives as a tracked
    // transaction and repopulates the history that was just cleared.
    this.flushPendingBlockWrites();

    this.undoHistory.clear();
    this.historyMark = {};
  }

  /**
   * Keep a replace-insert inside the undo entry that created the block it is
   * about to remove, so the pair is ONE undo press. No-op unless that creation
   * is still the newest entry. See {@link UndoHistory.continueEntryThatCreated}.
   *
   * Must run BEFORE the replace transaction: it reads the block's Y item, which
   * that transaction deletes. The flush is the usual structural barrier — and it
   * has to land first, since a buffered write that opens a new entry is exactly
   * the case that must NOT merge.
   * @param blockId - id of the block the replace removes
   */
  public continueUndoEntryThatCreated(blockId: string): void {
    this.flushPendingBlockWrites();

    this.undoHistory.continueEntryThatCreated(this.documentStore.getBlockById(blockId)?._item?.id ?? null);
  }

  /**
   * Stop capturing changes into current undo group.
   * Call this to force next change into a new undo entry.
   */
  public stopCapturing(): void {
    this.undoHistory.stopCapturing();
  }

  /**
   * See {@link UndoHistory.beginGesture}. A save still in flight belongs to
   * the step this gesture just closed, but its write lands later; close the
   * step again once it has landed, so the write does not join this gesture.
   * @param kind - see {@link UndoHistory.beginGesture}
   */
  public beginGesture(kind: GestureKind): void {
    // A paste that waited starts its step with no event of its own.
    this.Blok?.BlockManager?.noteUserStep?.();
    const inFlight = new Set(this.pendingBlockWrites);

    if (this.undoHistory.beginGesture(kind) && inFlight.size > 0) {
      this.splitsAfterWrites.push({ tokens: inFlight,
        closed: this.undoHistory.closedStep });
    }
  }

  /**
   * See {@link UndoHistory.beginApiCall}. Not a host call when a tool makes
   * it while a peer's change is applied or inside an untracked repair:
   * starting a step there would split the user's open one. Not
   * `isSyncingFromYjs`: a local insert holds that up for a frame, and a
   * host call in that frame must still start its own step.
   */
  public beginApiCall(): void {
    if (this.Blok.BlockManager.isApplyingRemoteChange || this.documentStore.isTransactingWithoutCapture) {
      return;
    }
    this.undoHistory.beginApiCall();
  }

  /**
   * A tool's typed write: see {@link UndoHistory.beginApiTyping}.
   * @param key - the typed value, so a run in another value starts a new step
   */
  public beginApiTyping(key: string): void {
    if (this.Blok.BlockManager.isApplyingRemoteChange || this.documentStore.isTransactingWithoutCapture) {
      return;
    }
    this.undoHistory.beginApiTyping(key);
  }

  /** See {@link UndoHistory.startSubStep}. */
  public startSubStep(): void {
    this.undoHistory.startSubStep();
  }

  /** See {@link UndoHistory.holdCapture}. */
  public holdCapture(): void {
    this.undoHistory.holdCapture();
  }

  /** See {@link UndoHistory.markBlocksBefore}. */
  public markBlocksBefore(ids: readonly string[], shown: readonly string[] = []): void {
    this.undoHistory.markBlocksBefore(ids, shown);
  }

  /** See {@link UndoHistory.reapplyCaretAfterRebuild}. */
  public reapplyCaretAfterRebuild(blockId: string, moreFollow?: boolean): boolean {
    return this.undoHistory.reapplyCaretAfterRebuild(blockId, moreFollow);
  }

  /** See {@link UndoHistory.rebaseCaretSnapshots}. */
  public rebaseCaretSnapshots(blockId: string, rebase: (snapshot: CaretSnapshot) => CaretSnapshot): void {
    this.undoHistory.rebaseCaretSnapshots(blockId, rebase);
  }

  /** See {@link UndoHistory.releaseCapture}. */
  public releaseCapture(): void {
    this.undoHistory.releaseCapture();
  }

  /** Open {@link holdStep} sessions. */
  private stepHolds = 0;

  /** Whether a menu session holds the step; GestureController starts no gesture inside it. */
  public get stepHeld(): boolean {
    return this.stepHolds > 0;
  }

  /**
   * Hold the open step for a menu session, however long it lasts: its writes
   * join the step, and keys and presses inside its menu start no gesture.
   * @returns the release; calling it again does nothing
   */
  public holdStep(): () => void {
    const hold = { open: true };

    this.stepHolds++;
    this.holdCapture();

    return (): void => {
      if (!hold.open) {
        return;
      }
      hold.open = false;
      this.stepHolds--;
      this.releaseCapture();
    };
  }

  /**
   * The mark for the undo step a write may open. An untracked write opens none
   * and its mark is dropped, but taking it searches the whole editor, and a
   * page load writes every block.
   */
  private markCaretBeforeWrite(): void {
    if (!this.documentStore.isTransactingWithoutCapture) {
      this.undoHistory.markCaretBeforeChange();
    }
  }

  /**
   * Mark the caret position before a change starts.
   * Call this before any operation that might be undoable.
   * @param force - When true, re-capture even if a pending snapshot exists.
   *   Pass this from keyboard gesture handlers so a stale pending left by a
   *   prior operation cannot become this gesture's caret-before. See
   *   {@link UndoHistory.markCaretBeforeChange}.
   */
  public markCaretBeforeChange(force = false): void {
    this.undoHistory.markCaretBeforeChange(force);
  }

  /**
   * Capture the current caret position as a snapshot.
   * @returns CaretSnapshot or null if no block is focused
   */
  public captureCaretSnapshot(): CaretSnapshot | null {
    return this.undoHistory.captureCaretSnapshot();
  }

  /**
   * Update the "after" position of the most recent caret undo entry.
   */
  public updateLastCaretAfterPosition(): void {
    this.undoHistory.updateLastCaretAfterPosition();
  }

  /**
   * Execute multiple move operations as a single atomic undo group.
   * @param fn - Function containing move operations to execute atomically
   * @param isDrag - true when the group is a pointer drag (the drag pipeline
   *   fires the tool MOVED hook itself, so `setBlockParent` must not). Keyboard
   *   nesting leaves this false so `setBlockParent` fires MOVED.
   */
  public transactMoves(fn: () => void, isDrag = false): void {
    this.flushPendingBlockWrites();

    if (this.moveGroupDepth > 0) {
      fn();

      return;
    }

    this.moveGroupDepth++;
    this.isDragMoveGroup = isDrag;
    try {
      this.undoHistory.transactMoves(fn);
    } finally {
      this.moveGroupDepth--;
      this.isDragMoveGroup = false;
    }
  }

  /**
   * Attach a reparent to the in-flight move entry so `undo`/`redo`
   * restores the block's parent atomically with its position.
   *
   * Called from `BlockManager.setBlockParent` when a drag-backed move group
   * is open (see `isInMoveGroup`). The accompanying Yjs placement write
   * must use the no-capture flavor — otherwise Y.UndoManager records it as
   * a separate stack item and the drag splits into a two-step undo.
   * @param blockId - id of the block being reparented
   * @param from - the block's doc placement BEFORE the reparent write
   *   (read via `getBlockPlacement`)
   * @param to - the placement the reparent wrote
   */
  public recordParentChangeForPendingMove(
    blockId: string,
    from: BlockPlacement,
    to: BlockPlacement
  ): void {
    // The write was tracked (see applyBlockPlacement): the step undoes it.
    if (this.movesJoinStep) {
      return;
    }

    this.undoHistory.recordParentChangeForPendingMove(blockId, from, to);
  }

  /**
   * Run `fn` with its moves written as tracked placements, so they undo with
   * the open step instead of as move entries of their own. A move entry
   * stops capturing, which would split `blocks.transact` into several steps.
   * A move group already open keeps its moves: its entry must hold them all.
   * @param fn - code whose moves join the step
   */
  public joinMovesToStep(fn: () => void): void {
    if (this.isInMoveGroup) {
      fn();

      return;
    }

    this.movesJoinStepDepth++;
    try {
      fn();
    } finally {
      this.movesJoinStepDepth--;
    }
  }

  /** A drag can join a tracked step before its move group opens. */
  private get movesJoinStep(): boolean {
    return this.movesJoinStepDepth > 0;
  }

  /**
   * Execute multiple Yjs operations as a single atomic transaction.
   * All operations within the callback will be grouped into one undo entry.
   * @param fn - Function containing Yjs operations to execute atomically
   */
  public transact(fn: () => void): void {
    // Barrier first. Flush bodies themselves call transact — the buffer's
    // dispatch guard makes the nested flushAll a no-op, not a recursion.
    this.flushPendingBlockWrites();

    this.documentStore.transact(fn, 'local');
  }

  /** True from `destroy()` on, also while it waits for a last save to land. */
  public get isDestroying(): boolean {
    return this.isTearingDown;
  }

  /** True inside a {@link transactWithoutCapture} scope. */
  public get isTransactingWithoutCapture(): boolean {
    return this.documentStore.isTransactingWithoutCapture;
  }

  /**
   * Execute Yjs operations without adding them to the undo history.
   * Uses a non-tracked origin so the UndoManager ignores these changes.
   * Use this for auto-repair operations (e.g. ensuring empty cells have a block)
   * that should never be undoable by the user.
   * @param fn - Function containing Yjs operations to execute
   */
  public transactWithoutCapture(fn: () => void): void {
    // Barrier first: yjs keeps the OUTER origin for a nested transact, so a
    // buffered typing write drained inside this one would land untracked.
    this.flushPendingBlockWrites();

    this.undoHistory.withoutCaretMark(() => this.documentStore.transactWithoutCapture(fn));
  }

  /**
   * An untracked write of data a tool worked out itself (a finished upload),
   * added to the undo step that wrote the block's current `from` values. See
   * {@link UndoHistory.addToStepThatWrote}.
   * @param blockId - the block the data was worked out from
   * @param fn - the write
   * @param from - keys of that block's data the write was worked out from
   */
  public transactIntoStepThatWrote(blockId: string, fn: () => void, from?: readonly string[]): void {
    // Before the step lookup: the flush may itself open a step.
    this.flushPendingBlockWrites();

    const data = this.documentStore.getBlockById(blockId)?.get('data');

    this.undoHistory.withoutCaretMark(() => {
      this.undoHistory.addToStepThatWrote(data, () => this.documentStore.transactWithoutCapture(fn), from);
    });
  }

  /**
   * The undo step a derived write is joining right now, if any. Hand it back
   * to {@link transactIntoStep}.
   */
  public get joiningStep(): Y.UndoManager['undoStack'][number] | undefined {
    return this.undoHistory.joiningStep;
  }

  /**
   * An untracked write added to `step`, a step {@link joiningStep} gave. A
   * derived write's later echo (a table's save-back of the cell it changed)
   * belongs to the same undo step as the write.
   * @param step - the step to join
   * @param fn - the write
   */
  public transactIntoStep(step: Y.UndoManager['undoStack'][number], fn: () => void): void {
    this.flushPendingBlockWrites();

    this.undoHistory.withoutCaretMark(() => {
      this.undoHistory.addToStep(step, () => this.documentStore.transactWithoutCapture(fn));
    });
  }

  /**
   * An untracked write added to the undo step that set the block's current
   * `type` (its insert or its convert); untracked when no step on the stack did.
   * A write that puts back a data key an undo step deleted joins that step.
   * @param blockId - the block
   * @param fn - the write
   * @param keys - data keys the write may put back
   */
  public transactIntoStepThatSetType(blockId: string, fn: () => void, keys: readonly string[] = []): void {
    // Before the step lookup: the flush may itself open a step.
    this.flushPendingBlockWrites();

    const yblock = this.documentStore.getBlockById(blockId);

    this.undoHistory.withoutCaretMark(() => {
      this.undoHistory.addToStepThatDeletedOrSetType(yblock, () => this.documentStore.transactWithoutCapture(fn), keys);
    });
  }

  // ========== Public API: Events ==========

  /**
   * Register callback for block changes.
   * @param callback - Function to call on changes
   * @returns Unsubscribe function
   */
  public onBlocksChanged(callback: BlockChangeCallback): () => void {
    return this.blockObserver.onBlocksChanged(callback);
  }

  // ========== Public API: Binary provider seam ==========

  /**
   * Apply a binary Yjs update from a sync provider.
   * @param update - Encoded Yjs update
   * @param origin - Provider origin; must not be a LocalOriginTag
   */
  public applyRemoteUpdate(update: Uint8Array, origin?: unknown): void {
    this.flushPendingBlockWrites();

    // Read before the update: it can take the caret's block off the page.
    const caret = this.Blok?.BlockManager?.localCaret?.() ?? null;
    const moved = this.documentStore.applyRemoteUpdate(update, origin, caret?.blockId ?? null);
    const anchor = caret === null ? null : moved.follow(caret.blockId, caret.anchor);
    const head = caret === null ? null : moved.follow(caret.blockId, caret.head);

    if (head !== null) {
      this.Blok.BlockManager.followCaret(anchor?.blockId === head.blockId ? anchor : head, head);
    }
  }

  /**
   * Subscribe to this document's binary updates. Updates applied through
   * `applyRemoteUpdate` are filtered out (echo suppression).
   * @param callback - Receives the encoded update and its transaction origin
   * @returns Unsubscribe function
   */
  public onDocUpdate(callback: (update: Uint8Array, origin: unknown) => void): () => void {
    return this.documentStore.onUpdate(callback);
  }

  /**
   * Subscribe to EVERY binary update, remote ones included — for persistence,
   * never for broadcast. See `DocumentStore.onAnyUpdate`.
   * @param callback - Receives the encoded update and its transaction origin
   * @returns Unsubscribe function
   */
  public onAnyDocUpdate(callback: (update: Uint8Array, origin: unknown) => void): () => void {
    return this.documentStore.onAnyUpdate(callback);
  }

  /** See `DocumentStore.holdsSameBlocks`. */
  public holdsSameBlocks(update: Uint8Array): boolean {
    this.flushPendingBlockWrites();

    return this.documentStore.holdsSameBlocks(update);
  }

  /**
   * Encode this document's state vector for diff exchange with a peer.
   */
  public getStateVector(): Uint8Array {
    this.flushPendingBlockWrites();
    return this.documentStore.getStateVector();
  }

  /** See `DocumentStore.isPartial`. */
  public get isPartial(): boolean {
    return this.documentStore.isPartial;
  }

  public set isPartial(isPartial: boolean) {
    this.documentStore.isPartial = isPartial;
  }

  /**
   * Encode document state as a binary update, optionally as a diff against
   * a peer's state vector.
   * @param stateVector - Peer state vector; omit for the full document
   */
  public encodeStateAsUpdate(stateVector?: Uint8Array): Uint8Array {
    this.flushPendingBlockWrites();
    return this.documentStore.encodeStateAsUpdate(stateVector);
  }

  // ========== Public API: Awareness seam ==========

  /**
   * Turn presence on (idempotent). Lazily creates the Awareness; absent = zero
   * cost for single-player.
   */
  public enableAwareness(): void {
    this.documentStore.enableAwareness();
  }

  /**
   * Set one field of this peer's presence state.
   * @param field - Field name (e.g. `user`, `blockId`)
   * @param value - Field value
   */
  public setAwarenessField(field: string, value: unknown): void {
    this.documentStore.setAwarenessField(field, value);
  }

  /**
   * Every known peer's presence state, keyed by Yjs client id (presence face).
   */
  public getAwarenessStates(): Map<number, Record<string, unknown>> {
    return this.documentStore.getAwarenessStates();
  }

  /**
   * Subscribe to presence deltas.
   * @param callback - Receives the change delta and its origin
   * @returns Unsubscribe function
   */
  public onAwarenessChange(callback: (changes: AwarenessChange, origin: unknown) => void): () => void {
    return this.documentStore.onAwarenessChange(callback);
  }

  /**
   * Subscribe to every presence emission, keepalive renewals included — what a
   * provider must broadcast so peers never prune an idle collaborator.
   * @param callback - Receives the raw delta and its origin
   * @returns Unsubscribe function
   */
  public onAwarenessUpdate(callback: (changes: AwarenessChange, origin: unknown) => void): () => void {
    return this.documentStore.onAwarenessUpdate(callback);
  }

  /**
   * Encode a binary awareness update for the provider to broadcast.
   * @param clients - Client ids to include; defaults to every known state
   */
  public encodeAwarenessUpdate(clients?: number[]): Uint8Array {
    return this.documentStore.encodeAwarenessUpdate(clients);
  }

  /** Encode this client's own state alone, or null when it has none. */
  public encodeLocalAwarenessUpdate(): Uint8Array | null {
    return this.documentStore.encodeLocalAwarenessUpdate();
  }

  /**
   * Encode the frame that withdraws this client's presence, or null when
   * there is none to withdraw.
   */
  public encodeLocalAwarenessDeparture(): Uint8Array | null {
    return this.documentStore.encodeLocalAwarenessDeparture();
  }

  /**
   * Apply a binary awareness update received from a peer.
   * @param update - Encoded awareness update
   * @param origin - Provider origin carried on the emitted change
   */
  public applyAwarenessUpdate(update: Uint8Array, origin: unknown): void {
    this.documentStore.applyAwarenessUpdate(update, origin);
  }

  /**
   * Drop every remote peer's presence but keep this peer's own (disconnect).
   */
  public clearRemoteAwarenessStates(): void {
    this.documentStore.clearRemoteAwarenessStates();
  }

  // ========== Internal Helpers ==========

  /**
   * Convert Y.Map to plain object (used by BlockYjsSync).
   * @param ymap - Y.Map to convert
   * @returns Plain object representation
   */
  public yMapToObject(ymap: Y.Map<unknown>): Record<string, unknown> {
    return this.serializer.yMapToObject(ymap);
  }

  /**
   * A rich field value (HTML or segments) in the canonical form the write path
   * compares by; null for any other shape. Equal results are the same content
   * however the HTML is spelled.
   * @param value - the field's value
   */
  public richSegmentsOf(value: unknown): RichText | null {
    return this.serializer.toRichSegments(value);
  }

  // ========== Lifecycle ==========

  /**
   * Cleanup on destroy.
   */
  public destroy(): void {
    if (this.isTearingDown) {
      return;
    }
    this.isTearingDown = true;
    this.eventsDispatcher.off(BlocksRendered, this.onBlocksRendered);
    this.lateToolMarks?.cancel();

    // Land buffered writes while the doc is still observable, and cancel
    // trailing timers so nothing fires against a destroyed doc.
    this.flushPendingBlockWrites();

    if (this.pendingBlockWrites.size > 0) {
      // A `block.save()` started before this call is still running, so the
      // barrier above could not see the write it is about to produce — the
      // last keystroke burst before the tab closes. Finish the teardown once
      // that write has landed (enqueueBlockDataWrite flushes it immediately
      // while `isTearingDown`). If such a save never settles the document
      // store stays alive; that is the cost of not losing the edit.
      this.pendingBlockWritesDrained = (): void => this.finalizeDestroy();

      return;
    }

    this.finalizeDestroy();
  }

  /**
   * Tear the document down for real. Split out of `destroy` so a write still
   * in flight at destroy time can land first.
   */
  private finalizeDestroy(): void {
    this.isDocumentDestroyed = true;
    this.writeBuffer.destroy();

    this.blockObserver.destroy();
    this.undoHistory.destroy();
    this.documentStore.destroy();
  }
}

// Re-export types for consumers
export type { AwarenessChange, CaretSnapshot } from './types';
export type { YjsOutputBlockData };
