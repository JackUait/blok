/**
 * @class BlockManager
 * @classdesc Manage blok`s blocks storage and appearance (Orchestrator)
 * @module BlockManager
 * @version 2.0.0
 */
import { Map as YMap, type UndoManager as YUndoManager } from 'yjs';

import type { BlockOrigin, BlockToolData, OutputBlockData, PasteEvent } from '../../../../types';
import type { PasteOptions } from './block-insertion';
import type { BlockTuneData } from '../../../../types/block-tunes/block-tune-data';
import type { BlockMutationEventMap, BlockMutationType } from '../../../../types/events/block';
import type { BlockMutationOrigin } from '../../../../types/events/block/Base';
import { BlockAddedMutationType } from '../../../../types/events/block/BlockAdded';
import { BlockChangedMutationType } from '../../../../types/events/block/BlockChanged';
import { BlockMovedMutationType } from '../../../../types/events/block/BlockMoved';
import { BlockRemovedMutationType } from '../../../../types/events/block/BlockRemoved';
import { Module } from '../../__module';
import { runtimePartsOwnerOf } from '../../tools/runtime-parts-owner';
import type { Block } from '../../block';
import { BlockToolAPI } from '../../block';
import { BlockAPI } from '../../block/api';
import { Blocks } from '../../blocks';
import { DATA_ATTR } from '../../constants';
import { BlockChanged, BlockRendered, BlockReplayed } from '../../events';
import { inOneGo } from '../../events/ChangeBatch';
import { generateBlockId, logLabeled } from '../../utils';
import { createTextCleaner, sanitizeBlocks } from '../../utils/sanitizer';
import { acceptsChildren, deletesChildren, isChildToolAllowed, resolveChildTool } from '../../utils/child-tools';
import { assertHierarchy, validateHierarchy } from '../../utils/hierarchy-invariant';
import { findOwn } from '../../utils/own-element';
import type { StringCleaner } from '../../../shared/sanitize-walk';
import { adoptsSectionOnConvert, endsSection } from '../../../shared/turn-into';
import { releasesChildrenOnTurnInto } from '../../utils/turn-into-children';
import type { TreePlacement } from '../../utils/tree-order';
import { lastChildBefore } from '../api/block-placement';
import { getBlockNestingDepth } from '../drag/utils/depthUtils';
import { isInsideTableCell } from '../../../tools/table/table-restrictions';
import { resolveHomeSlot } from '../../utils/home-slot';
import { SELF_PLACING_PARENTS } from '../../../tools/nested-blocks';
import { Dom as $ } from '../../dom';

// Imported modules
import { derivedDataKeys } from './derived-data-keys';
import { BlockEventBinder } from './event-binder';
import { BlockFactory } from './factory';
import { BlockHierarchy } from './hierarchy';
import { hideUnderCollapsedParent, isSelfPlacedParent } from './new-block-placement';
import { BlockOperations } from './operations';
import { BlockRepository } from './repository';
import { BlockShortcuts } from './shortcuts';
import type { BlocksStore, BlockMutationEventDetailWithoutTarget, ComposeBlockOptions, DerivedSource, InsertBlockOptions, InsertInsideParentOptions, PlannedConvert } from './types';
import { BlockYjsSync } from './yjs-sync';
import { carriesReadOnly } from '../../utils/read-only-blocks';
import { selectionRoots } from '../../utils/selection-roots';
import { holdsLockedRoot } from '../../utils/delete-confirm';
import { captureDataKeySnapshot, type DataKeySnapshot } from '../yjs/document-store';
import { agentAttribution, type Attribution } from '../../../shared/agent/attribution';
import { REPARENT_IN_PLACE } from '../../utils/index-move-neighbours';
import { announce } from '../../utils/announcer';
import { assistantPlaceholder } from '../../utils/placeholder';
import { blockOfHolder, indexIn } from '../../utils/block-structure';
import { setupSlicesOf } from '../../utils/slices';
import { SelectionTree } from '../../utils/selection-tree';
import { planSelectionMove } from '../blockEvents/composers/selection-move';

/** Whether a saved value has text at any depth. */
const holdsText = (value: unknown): boolean => {
  if (typeof value === 'string') {
    return value !== '';
  }

  return typeof value === 'object' && value !== null && Object.values(value).some(holdsText);
};

interface AgentScopeInput {
  ids: ReadonlySet<string>;
  actor: { id: string; name: string; onBehalfOf?: string };
  turnId: string;
  stampLastEditedBy?: boolean;
  /** Blocks a later edit of the batch moves to another parent, by that parent. */
  movingTo?: ReadonlyMap<string, string | null>;
}

type AgentScope = AgentScopeInput & { attribution: Attribution };

type BlocksStoreProxy = BlocksStore & {
  [index: number]: Block | undefined;
};

type JoinedStep = YUndoManager['undoStack'][number];

interface SyncBlockDataOptions {
  /** The write is the editor's, not the user's: no undo step. */
  untracked?: boolean;
  /**
   * A normalising write (see `normalizeBlockData`): unbuffered, whole or
   * missing keys only. 'record' writes nothing and only records the keys.
   */
  normalize?: 'all' | 'missing' | 'record';
  /** Data the tool worked out itself from these keys: it joins the undo step that wrote their values. */
  derivedFrom?: readonly string[];
  /**
   * Defaults the tool adds join the undo step that gave the block its current
   * type (an insert, a convert), so undoing that step removes them too. A
   * block whose type no step wrote (a loaded one) stays untracked.
   */
  joinTypeStep?: boolean;
  /** An undo step that is not an edit (`dispatchChange({ edit: false })`): no lastEditedAt/By stamp. */
  nonEdit?: boolean;
  /** The undo step of the derived write that set this change off: the write joins it. */
  joinStep?: JoinedStep;
  /**
   * A user edit held in an open reconcile window, landed early (see
   * `BlockYjsSync.landHeldUserEdits`). Dropped only if a reconcile body runs
   * when the save resolves.
   */
  heldUserEdit?: boolean;
  /** Shared by the blocks of one pass, so the rules of a field are merged once. */
  cleaner?: StringCleaner;
}

/** The hint from the options of the block's tool, if they have one. */
const ownPlaceholder = (block: Block): string | false | undefined => {
  const { placeholder } = block.tool.settings;

  return typeof placeholder === 'string' || placeholder === false ? placeholder : undefined;
};

/**
 * @typedef {BlockManager} BlockManager
 * @property {number} currentBlockIndex - Index of current working block
 * @property {Proxy} _blocks - Proxy for Blocks instance {@link Blocks}
 */
export class BlockManager extends Module {
  private agentScope: AgentScope | null = null;

  /**
   * Credits the blocks in `scope.ids` per agentAttribution until the release runs.
   * stampLastEditedBy false is attributeTo 'user': only the person is named.
   * @param scope - the blocks, the agent and the turn
   * @returns release
   */
  public attributeTo(scope: AgentScopeInput): () => void {
    const attribution = agentAttribution(scope.actor, scope.stampLastEditedBy === false ? 'user' : 'agent');
    const current: AgentScope = { ...scope, attribution };

    this.agentScope = current;
    const releaseAuthor = this.Blok.YjsManager.authorBlocksAs((id) => (scope.ids.has(id) ? attribution : undefined));

    return () => {
      if (this.agentScope === current) {
        this.agentScope = null;
      }
      releaseAuthor();
    };
  }

  private agentFor(blockId: string): { id: string; name: string; turnId: string; movingTo?: string | null } | undefined {
    const scope = this.agentScope;

    if (scope === null || !scope.ids.has(blockId)) return undefined;
    const agent = { id: scope.actor.id, name: scope.actor.name, turnId: scope.turnId };

    return scope.movingTo?.has(blockId) === true ? { ...agent, movingTo: scope.movingTo.get(blockId) ?? null } : agent;
  }

  public stampBlockEdit(block: Block, at = Date.now()): void {
    const editedBlock = block;
    const scope = this.agentScope;
    const attribution = scope !== null && scope.ids.has(editedBlock.id) ? scope.attribution : undefined;
    const anonymous = this.Blok.YjsManager.isInAnonymousAnswer(editedBlock.id);
    const by = attribution?.by ?? this.config.user?.id ?? null;

    editedBlock.lastEditedAt = at;
    // The saver reads this copy, not the document, so it must drop the ids too.
    editedBlock.lastEditedBy = anonymous ? null : by;
    // A person's own edit names no agent, so it clears the old co-editor.
    editedBlock.lastEditedWith = anonymous || attribution?.by === undefined ? null : attribution.with ?? null;
    this.Blok.YjsManager.updateBlockMetadata(editedBlock.id, editedBlock.lastEditedAt, editedBlock.lastEditedBy, editedBlock.lastEditedWith ?? undefined);
  }

  /**
   * Returns current Block index
   * @returns {number}
   */
  public get currentBlockIndex(): number {
    return this.operations ? this.operations.currentBlockIndexValue : this._currentBlockIndex;
  }

  /**
   * Set current Block index and fire Block lifecycle callbacks
   * @param {number} newIndex - index of Block to set as current
   */
  public set currentBlockIndex(newIndex: number) {
    if (this.operations) {
      this.operations.currentBlockIndexValue = newIndex;

      return;
    }
    this._currentBlockIndex = newIndex;
  }

  /**
   * Returns first Block
   * @returns {Block}
   */
  public get firstBlock(): Block | undefined {
    return this.repository.firstBlock;
  }

  /**
   * Returns last Block of the DOCUMENT (last top-level block).
   *
   * Nested-block children (table cells, column children, toggle children) sit
   * in the same flat store, right after their parent, and are skipped — see
   * BlockRepository.lastBlock.
   * @returns {Block}
   */
  public get lastBlock(): Block | undefined {
    return this.repository.lastBlock;
  }

  /**
   * Blocks that live at the document root (no parent container).
   * @returns {Block[]}
   */
  public get topLevelBlocks(): Block[] {
    return this.repository.topLevelBlocks;
  }

  /**
   * Get current Block instance
   * @returns {Block}
   */
  public get currentBlock(): Block | undefined {
    return this.operations?.currentBlock;
  }

  /**
   * Set passed Block as a current
   * @param block - block to set as a current
   */
  public set currentBlock(block: Block | undefined) {
    if (block === undefined) {
      this.unsetCurrentBlock();

      return;
    }

    this.currentBlockIndex = this.repository.getBlockIndex(block);
  }

  /**
   * Returns next Block instance
   * @returns {Block|null}
   */
  public get nextBlock(): Block | null {
    return this.operations?.nextBlock ?? null;
  }

  /**
   * Return first Block with inputs after current Block
   * @returns {Block | undefined}
   */
  public get nextContentfulBlock(): Block | undefined {
    return this.repository.getNextContentfulBlock(this.currentBlockIndex);
  }

  /**
   * Return first Block with inputs before current Block
   * @returns {Block | undefined}
   */
  public get previousContentfulBlock(): Block | undefined {
    return this.repository.getPreviousContentfulBlock(this.currentBlockIndex);
  }

  /**
   * Returns previous Block instance
   * @returns {Block|null}
   */
  public get previousBlock(): Block | null {
    return this.operations?.previousBlock ?? null;
  }

  /**
   * Returns next visible Block instance (skips hidden blocks)
   * @returns {Block|null}
   */
  public get nextVisibleBlock(): Block | null {
    return this.operations?.nextVisibleBlock ?? null;
  }

  /**
   * Returns previous visible Block instance (skips hidden blocks)
   * @returns {Block|null}
   */
  public get previousVisibleBlock(): Block | null {
    return this.operations?.previousVisibleBlock ?? null;
  }

  /**
   * Get array of Block instances
   * @returns {Block[]} {@link Blocks#array}
   */
  public get blocks(): Block[] {
    return this.repository.blocks;
  }

  /**
   * Apply a new editor-level placeholder to existing blocks and future ones.
   * Backs the reactive `editor.placeholder` API: mutates the shared config,
   * updates the default tool adapter (so blocks created afterward use it), and
   * sweeps existing blocks for an in-place update.
   * @param value - new placeholder text, false to clear it, undefined for the default hint
   */
  public setPlaceholder(value: string | false | undefined): void {
    this.config.placeholder = value ?? false;

    const defaultToolName = this.config.defaultBlock ?? 'paragraph';

    this.Blok.Tools.blockTools.get(defaultToolName)?.setDefaultPlaceholder(value ?? assistantPlaceholder(this.config));

    // Called before prepare(): there are no blocks yet, and new ones read the config.
    if (this._blocks === null) {
      return;
    }

    for (const block of this.blocks) {
      // Without a value, the hint a new block of this tool would get.
      block.setPlaceholder(value ?? ownPlaceholder(block));
    }
  }

  /**
   * Check if each Block is empty
   * @returns {boolean}
   */
  public get isBlokEmpty(): boolean {
    return this.repository.isBlokEmpty();
  }

  /**
   * Runs a view rebuild — a clear + render of blocks that are already in the
   * document — with document writes suppressed for its whole (async) duration.
   *
   * `clear`/`render` take `skipYjsSync` for their own explicit writes, but the
   * `rendered()` hooks they fire also write: tools re-create nested children
   * and re-sync parent references, each landing as a fresh undo entry that
   * buries the user's real edits. Holding `isSyncingFromYjs` across the whole
   * cycle is what makes the rebuild invisible to the document.
   * @param rebuild - the clear + render cycle to run
   */
  public async withViewRebuild(rebuild: () => Promise<void>): Promise<void> {
    await this.yjsSync.withAtomicOperationAsync(rebuild, { extendThroughRAF: true });
  }

  /**
   * Returns true when a Yjs sync operation (undo/redo) is in progress.
   * Used by the Blocks API to expose sync state to tools.
   */
  public get isSyncingFromYjs(): boolean {
    return this.yjsSync.isSyncingFromYjs;
  }

  /**
   * Whether the editor is applying a change another client made.
   */
  public get isApplyingRemoteChange(): boolean {
    return this.yjsSync.isMaterializingFromPeer;
  }

  /**
   * What a change applied from another client is called in mutation events.
   */
  private remoteOriginLabel: 'tab' | 'remote' = 'remote';

  /**
   * Name the source of changes applied from another client: 'tab' when they
   * come from another tab of this browser, 'remote' from a collaboration peer.
   * @param label - the origin mutation events carry for those changes
   */
  public setRemoteOriginLabel(label: 'tab' | 'remote'): void {
    this.remoteOriginLabel = label;
  }

  /**
   * When true, suppresses DOM-mutation-triggered Yjs syncs.
   * Set by the table tool's cell-selection handler during a pointer drag
   * to prevent cross-cell browser DOM mutations from corrupting Yjs state.
   */
  private _isPointerDragActive = false;

  /**
   * Sets whether a pointer drag interaction is currently active.
   * While true, `syncBlockDataToYjs` is suppressed so that any incidental
   * DOM mutations caused by the browser during a drag do not corrupt Yjs.
   */
  public setPointerDragActive(active: boolean): void {
    this._isPointerDragActive = active;
  }

  /**
   * Returns true while a pointer drag interaction is active.
   * The read-only counterpart of {@link setPointerDragActive}; exposed so
   * framework adapters can defer a programmatic `dispatchChange` mid-drag
   * (a change dispatched while this is true is silently dropped by the
   * `blockDidMutated` gate) and re-dispatch it on drag-end.
   */
  public get isPointerDragActive(): boolean {
    return this._isPointerDragActive;
  }

  /**
   * Current block index before `operations` exists; after that, operations
   * owns the current block.
   */
  private _currentBlockIndex = -1;

  /**
   * Proxy for Blocks instance {@link Blocks}
   * @type {Proxy}
   * @private
   */
  private _blocks: BlocksStoreProxy | null = null;

  /**
   * Event binder for block-level events
   */
  private eventBinder!: BlockEventBinder;

  /**
   * Keyboard shortcuts handler
   */
  private shortcuts!: BlockShortcuts;

  /**
   * Repository for block queries
   */
  private repository!: BlockRepository;

  /**
   * Factory for creating blocks
   */
  private factory!: BlockFactory;

  /**
   * Hierarchy manager for parent/child relationships
   */
  private hierarchy!: BlockHierarchy;

  /**
   * Yjs synchronization handler
   */
  private yjsSync!: BlockYjsSync;

  /**
   * Set of parent block IDs awaiting deferred Yjs sync.
   * Batched via queueMicrotask to avoid multiple syncs during batch operations.
   */
  private parentsSyncScheduled = new Set<string>();

  /**
   * Scheduled parents with at least one change made outside
   * `transactWithoutCapture`. The rest sync untracked.
   */
  private readonly trackedParentSyncs = new Set<string>();

  /** Marks of saves left to a scheduled parent sync, by parent. Closing the editor waits for them. */
  private readonly savesLeftToParentSync = new Map<string, Array<() => void>>();

  /** Scheduled parents changed by a derived write, with the undo step it joined. */
  private readonly joinedParentSyncs = new Map<string, JoinedStep>();

  /**
   * Tracks the in-flight promise from flushParentSyncs so that transactForTool
   * can chain stopCapturing after all parent data has been written to Yjs.
   */
  private pendingParentSyncPromise: Promise<void> | null = null;

  /**
   * Tool transactions opened and not yet closed. A close lands asynchronously,
   * so closes may finish out of order: only the one that brings this to zero
   * closes the undo group. Nested begins and ends never split it.
   */
  private toolTransactionDepth = 0;

  /** Releases the stopCapturing hold the open tool transaction took. */
  private releaseToolTransactionHold: (() => void) | null = null;

  /**
   * Whether the open tool transaction holds the undo capture. An end with no
   * begin must not release a hold someone else took (a pointer drag's).
   */
  private toolTransactionHoldsCapture = false;

  private toolTransactionCallbacks: Array<() => void> = [];

  /**
   * Every top-level data key each block's save() has emitted. Removing one of
   * these is the user's edit; removing any other key is normalisation.
   */
  private readonly emittedDataKeys = new WeakMap<Block, Set<string>>();

  /**
   * Per block whose keys are only recorded (see `normalizeBlockData`): the
   * defaults its save() added that the document lacked, as JSON. The editor's
   * own untracked writes skip exactly these values, and an edit writes them
   * only next to a real difference (see `isFixedDefault`). Any other value is
   * a user's edit (a replayed one too), and dropping it loses it for peers.
   */
  private readonly recordedDefaults = new Map<string, Map<string, string>>();

  /** Blocks with a buffered write that is an edit, so its flush stamps lastEditedAt/By. */
  private readonly editsAwaitingFlush = new Set<string>();

  /** True while `insertMany` renders a document; see `normalizeRenderedBlocks`. */
  private isRenderingDocumentNow = false;

  /**
   * Whether the blocks being drawn now come from a document load, not an
   * undo, redo or peer replay. Tools read it in `rendered()`.
   */
  public get isRenderingDocument(): boolean {
    return this.isRenderingDocumentNow;
  }

  private readonly createdHere = new Set<string>();

  /**
   * Operations handler for state changes
   */
  private operations!: BlockOperations;

  /**
   * Should be called after Blok.UI preparation
   * Define this._blocks property
   */
  public prepare(): void {
    const blocks = new Blocks(this.Blok.UI.nodes.redactor, this.eventsDispatcher);

    /**
     * We need to use Proxy to overload set/get [] operator.
     * So we can use array-like syntax to access blocks
     * @example
     * this._blocks[0] = new Block(...);
     *
     * block = this._blocks[0];
     * @todo proxy the enumerate method
     * @type {Proxy}
     * @private
     */
    this._blocks = new Proxy(blocks, {
      set: Blocks.set,
      get: Blocks.get,
    }) as BlocksStoreProxy;

    // Initialize services
    this.initializeServices();

    // A document render normalises its blocks itself, after its DOM rewrites
    // (Renderer.insertRenderedBlocks). A block created, pasted or replayed here
    // only gets the keys its document record lacks. A peer's block is left to
    // its author (see `BlockYjsSync.isMaterializingFromPeer`).
    this.eventsDispatcher.on(BlockRendered, ({ blockId }) => {
      const skip = this.isRenderingDocumentNow || this.Blok.ReadOnly.isEnabled;
      const block = skip ? undefined : this.getBlockById(blockId);

      if (block === undefined) {
        return;
      }
      if (this.yjsSync.isMaterializingFromPeer) {
        this.normalizeBlockData(block, { recordOnly: true });

        return;
      }
      // A block that only moved has nothing new to add, unless its tool may write in rendered().
      if (!block.has(BlockToolAPI.RENDERED) && this.documentHasEmittedKeys(block)) {
        return;
      }
      this.normalizeBlockData(block, { onlyMissingKeys: true, joinTypeStep: true });
    });

    /** Copy event */
    this.listeners.on(
      document,
      'copy',
      (event: Event) => {
        this.Blok.BlockEvents.handleCommandC(event as ClipboardEvent);
      }
    );

    // Register keyboard shortcuts
    this.shortcuts.register();

    // Subscribe to Yjs changes for undo/redo DOM synchronization
    this.yjsSync.subscribe();
  }

  /**
   * Initialize all service modules
   */
  private initializeServices(): void {
    // Initialize repository
    this.repository = new BlockRepository();
    this.repository.initialize(this.blocksStore);

    // Initialize event binder
    this.eventBinder = new BlockEventBinder({
      blockEvents: this.Blok.BlockEvents,
      listeners: this.readOnlyMutableListeners,
      eventsDispatcher: this.eventsDispatcher,
      getBlockIndex: (block) => this.repository.getBlockIndex(block),
      onBlockMutated: this.blockDidMutated.bind(this),
      finishSetupAt: (event: Event) => {
        if (!setupSlicesOf(this.eventsDispatcher).pending) {
          return;
        }
        event.composedPath().forEach((node) => {
          if (node instanceof Element) {
            blockOfHolder(node)?.finishSetup();
          }
        });
      },
      shouldHandleEvent: (event: Event) => {
        const target = event.target;

        if (target instanceof Element) {
          const closestEditor = target.closest('[data-blok-testid="blok-editor"]');

          return closestEditor === null || closestEditor === this.Blok.UI.nodes.wrapper;
        }

        return true;
      },
    });

    // Initialize factory
    this.factory = new BlockFactory(
      {
        API: this.Blok.API,
        eventsDispatcher: this.eventsDispatcher,
        tools: this.Blok.Tools.blockTools,
        moduleInstances: this.Blok,
        migrations: this.config.migrations,
        onComposed: (block, origin) => this.trackCreatedHere(block.id, origin),
      },
      this.bindBlockEvents.bind(this),
      (block) => this.eventBinder.bindBlockChanges(block)
    );

    // Initialize hierarchy with callback to sync parent data to Yjs.
    // The third argument exposes `yjsSync.isSyncingFromYjs` lazily (yjsSync is
    // constructed later in this ctor) so the Layer 7 dangling-parentId guard
    // can exempt remote sync paths from throwing — a remote peer may legally
    // deliver a transiently-dangling parent id during conflict resolution.
    this.hierarchy = new BlockHierarchy(
      this.repository,
      (parentId) => {
        // Inside a sync window the parent's data came from the doc — unless a
        // child under it was just minted here, which the doc only half has.
        const hasLocalChild = (): boolean =>
          this.yjsSync.hasLocalAddDuringSync(this.repository.getBlockById(parentId)?.contentIds ?? []);

        if (!this.yjsSync.isSyncingFromYjs || hasLocalChild()) {
          this.scheduleParentSync(parentId);
        }
      },
      () => Boolean(this.yjsSync?.isSyncingFromYjs),
      this.blocksStore,
      () => Boolean(this.yjsSync?.isMaterializingFromPeer)
    );

    // Initialize operations first (before yjsSync) to allow circular dependency resolution
    this.operations = new BlockOperations(
      {
        config: this.config,
        YjsManager: this.Blok.YjsManager,
        Caret: this.Blok.Caret,
        I18n: this.Blok.I18n,
        eventsDispatcher: this.eventsDispatcher,
        isRecordedDefault: (blockId, key, value) => this.isRecordedDefault(blockId, key, value),
        stampBlockEdit: (blockId) => {
          const block = this.getBlockById(blockId);

          if (block !== undefined) {
            this.stampBlockEdit(block);
          }
        },
      },
      this.repository,
      this.factory,
      this.hierarchy,
      this.blockDidMutated.bind(this),
      this._currentBlockIndex
    );

    // Initialize yjs sync with reference to operations for suppressStopCapturing
    this.yjsSync = new BlockYjsSync(
      {
        YjsManager: this.Blok.YjsManager,
        operations: this.operations,
        sanitizer: this.config.sanitizer,
        // Lazy: `ReadOnly` arbitrates the host's wish against collaboration's
        // veto, and that answer changes over the editor's life (a ticket
        // refresh can revoke write access), so it must be read per call.
        isReadOnly: () => this.Blok.ReadOnly.isEnabled,
        isShared: () => this.Blok.Collaboration?.isEnabled ?? false,
      },
      this.repository,
      this.factory,
      {
        getBlockIndex: (block) => this.repository.getBlockIndex(block),
        insertDefaultBlock: (skipYjsSync, id) => {
          return this.insert({ skipYjsSync, id });
        },
        setBlockParent: (block, parentId) => {
          this.hierarchy.setBlockParent(block, parentId);
        },
        isAlreadyPlaced: (block, parentId) => this.hierarchy.isAlreadyPlaced(block, parentId),
        setParentOfRun: (run, parentId) => this.hierarchy.setParentOfRun(run, parentId),
        placeBlock: (block, placement) => {
          const oldParentId = block.parentId;
          const withDom = this.hierarchy.mayMountHolder(block, placement.parentId);

          this.hierarchy.placeBlock(block, placement, { dom: withDom });
          if (!withDom) {
            this.hierarchy.reindentSubtree(block);
          }
          this.hierarchy.syncVisibilityWithParent(block, oldParentId);
          this.hierarchy.announceChildPlaced(placement.parentId);
        },
        replaceBlock: (index, newBlock) => {
          this.blocksStore.replace(index, newBlock);
        },
        reindentSubtree: (block) => {
          this.hierarchy.reindentSubtree(block);
        },
        onBlockRemoved: (block, index, replaySource) => {
          this.operations.forgetCurrentBlock(block);
          this.Blok.BlockSelection.forgetRemovedBlock(block);
          this.Blok.RectangleSelection.forgetRemovedBlock(block);
          this.blockDidMutated(BlockRemovedMutationType, block, { index, replaySource });
        },
        resyncBlockData: (block, options) => {
          // A drag can begin after the mutation was recorded. The browser
          // mutates contenteditable DOM across block boundaries mid-drag, and
          // the replay must not be the path that lands it in the document.
          if (this._isPointerDragActive) {
            return;
          }

          void this.syncBlockDataToYjs(block, options);
        },
        onBlockAdded: (block, index, replaySource) => {
          this.blockDidMutated(BlockAddedMutationType, block, { index, replaySource });
        },
        onBlockChanged: (block, replaySource) => {
          this.blockDidMutated(BlockChangedMutationType, block, { index: this.repository.getBlockIndex(block), replaySource }, 'replay');
        },
        announceBlockChanged: (block) => {
          this.emitBlockMutation(BlockChangedMutationType, block, { index: this.repository.getBlockIndex(block) });
        },
        onBlockReplayed: (capture) => {
          this.eventsDispatcher.emitNotification(BlockReplayed, capture);
        },
      },
      this.blocksStore
    );

    // Set yjsSync on operations to complete circular dependency
    this.operations.setYjsSync(this.yjsSync);
    this.operations.setParentWriter(
      (block, parentId) => this.setBlockParent(block, parentId),
      (run, parentId) => this.setParentOfRun(run, parentId)
    );

    // Initialize shortcuts
    this.shortcuts = new BlockShortcuts(
      this.Blok.UI.nodes.wrapper,
      {
        onMoveUp: this.moveCurrentBlockUp.bind(this),
        onMoveDown: this.moveCurrentBlockDown.bind(this),
        onCopyAsMarkdown: () => void this.Blok.BlockSelection.copySelectedBlocksAsMarkdown(),
        onDuplicate: this.duplicateCurrentBlock.bind(this),
        onDuplicateWithoutContent: this.duplicateSelectedWithoutContent.bind(this),
        isReadOnly: () => this.Blok.ReadOnly.isEnabled,
      }
    );
  }

  /**
   * Returns the proxied Blocks storage ensuring it is initialized.
   * @throws {Error} if the storage is not prepared.
   */
  private get blocksStore(): BlocksStore {
    if (this._blocks === null) {
      throw new Error('BlockManager: blocks store is not initialized. Call prepare() before accessing blocks.');
    }

    return this._blocks;
  }

  /**
   * Toggle read-only state
   *
   * If readOnly is true:
   * - Unbind event handlers from created Blocks
   *
   * if readOnly is false:
   * - Bind event handlers to all existing Blocks
   * @param {boolean} readOnlyEnabled - "read only" state
   */
  public toggleReadOnly(readOnlyEnabled: boolean): void {
    if (!readOnlyEnabled) {
      this.eventBinder.enableBindings(this.blocks);
    } else {
      // Late setup after this would bind the keys again.
      this.blocks.forEach((block) => block.finishSetup());
      this.eventBinder.disableBindings();
    }
  }

  /**
   * Creates Block instance by tool name
   * @param {object} options - block creation options
   * @param {string} options.tool - tools passed in blok config {@link BlokConfig#tools}
   * @param {string} [options.id] - unique id for this block
   * @param {BlockToolData} [options.data] - constructor params
   * @param {string} [options.parentId] - parent block id for hierarchical structure
   * @param {string[]} [options.contentIds] - array of child block ids
   * @param [options.origin] - why the Block is being composed (creation vs restore); defaults to 'api'
   * @returns {Block}
   */
  public composeBlock(options: ComposeBlockOptions): Block {
    return this.factory.composeBlock(options);
  }

  /**
   * True for a block this tab created after the document rendered.
   * @param blockId - the block to check
   */
  public isCreatedHere(blockId: string): boolean {
    return this.createdHere.has(blockId);
  }

  /**
   * Classified by origin, not by render/sync flags: inserts reach the factory
   * directly, and `isSyncingFromYjs` is still true just after render.
   * @param id - id of the block just composed
   * @param origin - why it was composed
   */
  private trackCreatedHere(id: string, origin: BlockOrigin): void {
    // Undo, redo and remote are never created here, even when they rebuild in place.
    if (origin === 'load' || origin === 'replay') {
      this.createdHere.delete(id);

      return;
    }

    // Convert reuses the old block's id, so it must win before the rebuild check.
    if (origin === 'convert') {
      this.createdHere.add(id);

      return;
    }

    // An existing id is a rebuild in place (setData fallback): keep its status.
    if (origin !== 'probe' && this.repository.getBlockById(id) === undefined) {
      this.createdHere.add(id);
    }
  }

  /**
   * Insert new block into _blocks
   * @param {object} options - insert options
   * @param {string} [options.id] - block's unique id
   * @param {string} [options.tool] - plugin name, by default method inserts the default block type
   * @param {object} [options.data] - plugin data
   * @param {number} [options.index] - index where to insert new Block
   * @param {boolean} [options.needToFocus] - flag shows if needed to update current Block index
   * @param {boolean} [options.replace] - flag shows if block by passed index should be replaced with inserted one
   * @param {boolean} [options.skipYjsSync] - if true, skip syncing to Yjs (caller handles sync separately)
   * @param [options.origin] - why the Block is being created (creation vs restore); defaults to 'api'
   * @returns {Block}
   */
  public insert(options: InsertBlockOptions = {}): Block {
    return this.operations.insert(options, this.blocksStore);
  }

  /**
   * Inserts several blocks at once
   * Used during initial rendering of the editor
   * @param blocks - blocks to insert
   * @param index - index where to insert
   * @param options - extra behavior
   * @param options.notify - when true, emit ONE BlockChanged (block-added) mutation
   *   for the whole batch so reactive consumers (e.g. the React useBlocks hook)
   *   re-render. Defaults to false: the render/seed path (Renderer.render) loads a
   *   document without firing a change mutation. The public api.blocks.insertMany
   *   wrapper passes true so a programmatic bulk insert mirrors single insert().
   * @param options.yjsSync - how the batch reaches the document. 'replace' (default)
   *   is the LOAD path: `fromJSON` wipes the doc and reloads it from this batch.
   *   'add' is the INSERT path: the batch is added to whatever the doc already
   *   holds. Anything inserting into a live document must pass 'add' — 'replace'
   *   destroys every other block in the doc (and the undo history) while the
   *   in-memory store, and therefore `save()`, still looks correct.
   *   Ignored when `skipYjsSync` is set.
   */
  public insertMany(
    blocks: Block[],
    index = 0,
    { notify = false, skipYjsSync = false, yjsSync = 'replace' }: {
      notify?: boolean | 'each';
      skipYjsSync?: boolean;
      yjsSync?: 'replace' | 'add';
    } = {}
  ): void {
    const blockById = new Map<string, Block>();

    for (const block of blocks) {
      blockById.set(block.id, block);
    }

    // Only a live insert has blocks outside the batch to hang children on.
    const underExistingParents = yjsSync === 'add' && !skipYjsSync
      ? this.placementsUnderExistingParents(blocks, blockById, index)
      : new Map<Block, TreePlacement>();

    this.reconcileChildrenToParents(blocks.filter(block => !underExistingParents.has(block)), blockById);
    this.reconcileParentsToChildren(blocks, blockById);
    this.assertInsertManyHierarchy(blocks, underExistingParents);

    // Load blocks into Yjs BEFORE adding to the store.
    // blocksStore.insertMany() triggers rendered() on each block, which may
    // create nested blocks (e.g., table cell paragraphs) via api.blocks.insert().
    // Those nested inserts sync to Yjs. If fromJSON() ran after, it would wipe
    // them (fromJSON replaces the entire Yjs array). Running fromJSON first
    // ensures nested blocks created during rendered() persist in Yjs.
    const blockDataArray: OutputBlockData[] = blocks.map(block => {
      const tunes = block.preservedTunes;

      return {
        id: block.id,
        type: block.name,
        data: block.preservedData,
        ...(Object.keys(tunes).length > 0 && { tunes }),
        ...(block.parentId !== null && { parent: block.parentId }),
        ...(block.contentIds.length > 0 && { content: block.contentIds }),
        ...(block.lastEditedAt !== undefined && { lastEditedAt: block.lastEditedAt }),
        ...(typeof block.lastEditedBy === 'string' && { lastEditedBy: block.lastEditedBy }),
        ...(typeof block.lastEditedWith === 'string' && { lastEditedWith: block.lastEditedWith }),
        ...block.creation,
      };
    });

    /*
     * `fromJSON` replaces the whole Yjs array and clears the undo history —
     * right when a document is being loaded, wrong when the view is merely
     * being rebuilt from blocks that are already in the document. The blocks
     * keep their ids, so the existing Yjs state already describes them.
     */
    if (!skipYjsSync) {
      if (yjsSync === 'add') {
        // Inside a sync window the parent's own data (a table's cell references) is written only for these.
        blocks.forEach((block) => this.yjsSync.noteLocalAddDuringSync(block.id));
        this.addBlocksToDocument(blockDataArray, index, underExistingParents);
      } else {
        this.Blok.YjsManager.fromJSON(blockDataArray);
      }
    }

    // Wrap in atomic operation so that RENDERED lifecycle hooks (which may
    // create nested blocks, e.g. table cell paragraphs, or call setBlockParent)
    // run with isSyncingFromYjs = true. This prevents:
    // 1. operations.insert() from syncing duplicate blocks to Yjs
    // 2. scheduleParentSync from writing back data already in Yjs
    // Both would create 'local' origin transactions that pollute the undo stack.
    const isDocumentRender = skipYjsSync || yjsSync === 'replace';

    this.isRenderingDocumentNow = isDocumentRender;

    try {
      this.yjsSync.withAtomicOperation(() => {
        // A load is not an edit: what tools write while rendering it (a
        // callout seeding its body) must not become an undo step either. Yjs
        // keeps the outer origin, so every nested write here is untracked.
        if (isDocumentRender) {
          this.Blok.YjsManager.transactWithoutCapture(() => this.blocksStore.insertMany(blocks, index));
        } else {
          this.blocksStore.insertMany(blocks, index);
        }
      }, { extendThroughRAF: isDocumentRender });
    } finally {
      this.isRenderingDocumentNow = false;
    }

    this.placeUnderExistingParents(underExistingParents);

    // Apply indentation for blocks with parentId (hierarchical structure).
    blocks.forEach(block => {
      if (block.parentId !== null) {
        this.updateBlockIndentation(block);
      }
    });

    // Notify reactive consumers (React useBlocks hook) that blocks were added.
    // Single insert() fires one BlockAdded mutation per block; a bulk insert
    // fires ONE for the whole atomic batch — enough to bump a subscription
    // version without an event storm. Gated on `notify` so the render/seed path
    // (Renderer.render) stays silent (it has its own block:rendered events).
    // 'each' is for a caller that once inserted them one by one: hosts keep their events.
    if (notify !== false) {
      blocks.slice(0, notify === 'each' ? undefined : 1).forEach((block, i) =>
        this.blockDidMutated(BlockAddedMutationType, block, { index: index + i, parentId: block.parentId }));
    }
  }

  /**
   * Add a batch to the document, leaving everything already in it alone.
   *
   * ONE `transact`, so the batch is a single undo entry carrying the same
   * 'local' origin a single `insert()` writes with — a non-local origin would
   * either skip the undo stack or be replayed back as a remote change.
   *
   * Each block goes in by placement, before the batch reaches memory. A
   * child of a batch block follows the nearest earlier sibling (in its
   * parent's contentIds) already written, so the doc keeps contentIds order
   * whatever the batch order. A root block follows the previous batch root,
   * the first one the root block before `index`.
   * @param blockDataArray - the batch, in flat document order
   * @param index - flat index the batch starts at
   * @param underExistingParents - placements of batch blocks whose parent is outside the batch
   */
  private addBlocksToDocument(
    blockDataArray: OutputBlockData[],
    index: number,
    underExistingParents: ReadonlyMap<Block, TreePlacement>
  ): void {
    const idsInBatch = new Set(blockDataArray.map((blockData) => blockData.id));
    const placedById = new Map([...underExistingParents].map(([block, placement]) => [block.id, placement]));
    const contentById = new Map(blockDataArray.map((blockData) => [blockData.id, blockData.content ?? []]));
    const written = new Set<string>();
    const previous: { root?: string | null } = {};
    // Asked only for a root block: from inside a long table it walks back over every cell.
    const previousRoot = (): string | null => {
      previous.root ??= lastChildBefore({ blocks: this.blocks, getBlockById: (id) => this.getBlockById(id) }, null, index);

      return previous.root;
    };

    const placementOf = (blockData: OutputBlockData, id: string): TreePlacement => {
      const placed = placedById.get(id);

      if (placed !== undefined) {
        return placed;
      }

      if (blockData.parent === undefined || blockData.parent === null) {
        return { parentId: null, afterId: previousRoot() };
      }

      const siblings = contentById.get(blockData.parent) ?? [];
      const afterId = siblings.slice(0, siblings.indexOf(id)).reverse().find((siblingId) => written.has(siblingId));

      return { parentId: blockData.parent, afterId: afterId ?? null };
    };

    // Blocks that follow each other under one parent go in as one run.
    const runs: Array<{ placement: TreePlacement; blocks: OutputBlockData[] }> = [];

    blockDataArray.forEach((blockData) => {
      const id = blockData.id;

      if (id === undefined) {
        return;
      }

      const placement = placementOf(blockData, id);
      const content = blockData.content?.filter((childId) => !idsInBatch.has(childId));
      const unparented = { ...blockData, ...(content !== undefined && { content }) };
      const run = runs.at(-1);

      delete unparented.parent;

      if (run !== undefined && run.placement.parentId === placement.parentId && run.blocks.at(-1)?.id === placement.afterId) {
        run.blocks.push(unparented);
      } else {
        runs.push({ placement, blocks: [unparented] });
      }
      written.add(id);

      if (placement.parentId === null) {
        previous.root = id;
      }
    });

    this.Blok.YjsManager.transact(() => {
      runs.forEach(({ placement, blocks }) => this.Blok.YjsManager.addBlocksAt(blocks, placement));
    });
  }

  /**
   * insertMany helper: puts each batch block under its parent outside the
   * batch. A run under a table or database that already sits in its flat slot
   * is written in one go; everything else is placed block by block.
   * @param placements - batch blocks whose parent is outside the batch, in batch order
   */
  private placeUnderExistingParents(placements: ReadonlyMap<Block, TreePlacement>): void {
    const runs: Array<{ placement: TreePlacement; blocks: Block[] }> = [];

    for (const [block, placement] of placements) {
      const run = runs.at(-1);

      if (run !== undefined && run.placement.parentId === placement.parentId && run.blocks.at(-1)?.id === placement.afterId) {
        run.blocks.push(block);
      } else {
        runs.push({ placement, blocks: [block] });
      }
    }

    for (const { placement, blocks } of runs) {
      if (this.hierarchy.placeRunInPlace(blocks, placement)) {
        continue;
      }

      blocks.forEach((block, i) => {
        this.hierarchy.placeBlock(block, i === 0 ? placement : { parentId: placement.parentId, afterId: blocks[i - 1].id });
        this.hierarchy.mountOutsidersInFirstSlot(block);
        hideUnderCollapsedParent(block, (id) => this.getBlockById(id));
      });
    }

    // The parent's data (a table's cell claim) reaches the doc only through this sync.
    new Set(runs.map(({ placement }) => placement.parentId)).forEach((parentId) => this.hierarchy.announceChildPlaced(parentId));
  }

  /**
   * Update Block data
   * @param block - block to update
   * @param data - (optional) new data
   * @param tunes - (optional) tune data
   * @param derivedFrom - (optional) where the data was worked out from: see `api.blocks.transactWithoutCapture`
   * @param deleteKeys - (optional) data keys to remove
   * @param untracked - (optional) the write is not an undo step: see `api.blocks.transactWithoutCapture`
   */
  public async update(block: Block, data?: Partial<BlockToolData>, tunes?: { [name: string]: BlockTuneData }, derivedFrom?: DerivedSource, deleteKeys?: readonly string[], untracked = false): Promise<Block> {
    return this.operations.update(block, this.blocksStore, data, tunes, derivedFrom, deleteKeys, untracked);
  }

  /**
   * Replace passed Block with the new one with specified Tool and data
   * @param block - block to replace
   * @param newTool - new Tool name
   * @param data - new Tool data
   */
  public replace(block: Block, newTool: string, data: BlockToolData): Block {
    return this.operations.replace(block, newTool, data, this.blocksStore);
  }

  /**
   * Insert pasted content. Call onPaste callback after insert.
   * @param {string} toolName - name of Tool to insert
   * @param {PasteEvent} pasteEvent - pasted data
   * @param {boolean} replace - should replace current block
   * @param {BlockToolData} data - initial tool data for the inserted block
   * @param options - see PasteOptions
   */
  public async paste(
    toolName: string,
    pasteEvent: PasteEvent,
    replace = false,
    data?: BlockToolData,
    options?: PasteOptions
  ): Promise<Block> {
    return this.operations.paste(toolName, pasteEvent, replace, this.blocksStore, data, options);
  }

  /**
   * Insert new default block at passed index
   * @param {number} index - index where Block should be inserted
   * @param {boolean} needToFocus - if true, updates current Block index
   * @param {boolean} skipYjsSync - if true, skip syncing to Yjs (caller handles sync separately)
   * @returns {Block} inserted Block
   */
  public insertDefaultBlockAtIndex(
    index: number,
    needToFocus = false,
    skipYjsSync = false,
    forceTopLevel = false
  ): Block {
    return this.operations.insertDefaultBlockAtIndex(index, needToFocus, skipYjsSync, this.blocksStore, forceTopLevel);
  }

  /**
   * Always inserts at the end
   * @returns {Block}
   */
  public insertAtEnd(): Block {
    return this.operations.insertAtEnd(this.blocksStore);
  }

  /**
   * Merge two blocks
   * @param {Block} targetBlock - previous block will be append to this block
   * @param {Block} blockToMerge - block that will be merged with target block
   * @param options - `acrossParents` lets the target sit under another parent
   * @returns {Promise} - the sequence that can be continued
   */
  public async mergeBlocks(targetBlock: Block, blockToMerge: Block, options: { acrossParents?: boolean; keepChildrenOutside?: boolean } = {}): Promise<void> {
    return this.operations.mergeBlocks(targetBlock, blockToMerge, this.blocksStore, options);
  }

  /**
   * Remove passed Block
   * @param block - Block to remove
   * @param addLastBlock - if true, inserts a new default block when the last block is removed
   * @param skipYjsSync - if true, skip syncing to Yjs (caller handles sync separately)
   */
  public removeBlock(block: Block, addLastBlock = true, skipYjsSync = false): Promise<void> {
    // Teardown is not a deletion: a container's destroy() must not delete its children from the doc.
    if (this.isDestroyed) {
      return Promise.resolve();
    }

    return this.operations.removeBlock(block, addLastBlock, skipYjsSync, this.blocksStore);
  }

  /**
   * Remove many blocks as one undo entry. They leave the shared document in one
   * write: a write each reads its whole order list. Hosts hear of each block.
   * @param blocks - the blocks, highest index first; first to last when children
   *   of a block stay, because each child is placed after the block before it
   * @param options - how to remove them
   * @param options.addLastBlock - insert a default block when none is left
   * @param options.beforeCleanup - runs after the shared write, before the blocks leave the page
   */
  public removeTogether(
    blocks: readonly Block[],
    { addLastBlock, beforeCleanup }: { addLastBlock: boolean; beforeCleanup?: () => void }
  ): Promise<void> {
    // Teardown is not a deletion, see removeBlock.
    if (this.isDestroyed) {
      return Promise.resolve();
    }
    const removals: Promise<void>[] = [];

    this.Blok.YjsManager.transact(() => {
      this.Blok.YjsManager.removeBlocks(blocks.map((block) => block.id));
      beforeCleanup?.();

      // Inside the transact: a removal can cascade to an emptied column that
      // writes Yjs itself, and that write must join this undo entry.
      inOneGo(() => blocks.forEach((block) => {
        if (this.getBlockIndex(block) !== -1) {
          // Children that stay move up, and only the full removal writes their new parent.
          removals.push(this.removeBlock(block, addLastBlock, block.contentIds.length === 0));
        }
      }));
    });

    return Promise.all(removals).then(() => undefined);
  }

  /**
   * Expand a set of blocks to include each block's flat-indent followers — the
   * consecutive following blocks nested more deeply via the unified list-nesting
   * depth ({@link getBlockNestingDepth}). This mirrors Notion, where selecting a
   * Tab-indented parent also selects everything nested under it, so a delete on
   * the parent carries its nested children as a unit.
   * @param blocks - the explicitly selected blocks
   * @returns the expanded set, in document order, deduplicated
   */
  private withFlatIndentFollowers(blocks: Block[]): Block[] {
    const all = this.blocks;
    const included = new Set<Block>();

    const followersOf = (block: Block): Block[] => {
      const startIndex = indexIn(all, block);

      if (startIndex < 0) {
        return [];
      }

      const parentDepth = getBlockNestingDepth(block) ?? 0;
      const cursor = { end: startIndex + 1 };

      while (cursor.end < all.length && (getBlockNestingDepth(all[cursor.end]) ?? 0) > parentDepth) {
        cursor.end++;
      }

      return all.slice(startIndex + 1, cursor.end);
    };

    // DOM depth is 0 for every block in a table cell, so a toggle there has no
    // depth followers. Its children are taken by parentId instead. A container
    // that deletes or places its own children (table, database, columns)
    // handles them itself, so the walk stops at it.
    const managesOwnChildren = (block: Block): boolean =>
      deletesChildren(block) || SELF_PLACING_PARENTS.has(block.name);
    const childrenOf = new Map<string, Block[]>();

    for (const block of all) {
      const siblings = block.parentId === null ? undefined : childrenOf.get(block.parentId);

      if (siblings !== undefined) {
        siblings.push(block);
      } else if (block.parentId !== null) {
        childrenOf.set(block.parentId, [block]);
      }
    }

    const walked = new Set<Block>();
    const addPromotedDescendants = (block: Block): void => {
      if (walked.has(block) || managesOwnChildren(block)) {
        return;
      }
      walked.add(block);

      for (const child of childrenOf.get(block.id) ?? []) {
        included.add(child);
        addPromotedDescendants(child);
      }
    };

    for (const block of blocks) {
      included.add(block);

      for (const follower of followersOf(block)) {
        included.add(follower);
      }

      addPromotedDescendants(block);
    }

    return all.filter((block) => included.has(block));
  }

  /**
   * Delete all selected blocks and insert a replacement block at their position.
   *
   * A replacement block is inserted when the whole document was selected (so the
   * editor is never left empty) or when {@link forceReplacement} is set. Typing
   * over a cross-block selection passes `forceReplacement` so the typed character
   * always lands in ONE clean block at the seam of the deleted span, instead of
   * merging into whichever adjacent block still holds the caret (Notion parity).
   * Backspace/Delete leaves it `false` so a partial multi-block delete does not
   * spawn a stray empty paragraph. A container emptied by the delete that has no
   * text of its own (a callout) gets the replacement inside it, so the caret has
   * somewhere to go.
   * @param forceReplacement - always insert a replacement block, even for a
   *   partial (non-whole-document) selection
   */
  public deleteSelectedBlocksAndInsertReplacement(forceReplacement = false): Block | undefined {
    // Collect selected blocks, expanded to include each one's flat-indent
    // followers (Notion deletes a Tab-nested parent together with its children)
    // and to the layouts they fill, so no empty column_list is left behind.
    // Then attach indices sorted descending for safe removal.
    // Read-only blocks drop out before the layout lift, so a layout holding one
    // is never covered and never deleted with it.
    const isWritable = (block: Block): boolean => !carriesReadOnly(block, (id) => this.getBlockById(id));
    // A selected column list that holds a read-only block stays; its other blocks go, nested lists too.
    const writableUnits = (block: Block): Block[] => {
      if (isWritable(block)) {
        return [block];
      }

      return block.tool.isLayout ? this.repository.unitsInside(block).flatMap(writableUnits) : [];
    };
    const writableSelected = this.blocks
      .filter((block) => block.selected)
      .flatMap(writableUnits);
    const expandedBlocks = this.withFlatIndentFollowers(this.withCoveredLayouts(writableSelected))
      .filter(isWritable);
    const selectedBlockEntries = expandedBlocks
      .map((block) => ({ block, index: indexIn(this.blocks, block) }))
      .sort((a, b) => b.index - a.index);

    if (selectedBlockEntries.length === 0) {
      return undefined;
    }

    // Insert a replacement when the whole document is being cleared (never leave
    // an empty editor) or when the caller demands one (typing over the selection).
    // A selected block whose tool deletesChildren takes unselected descendants (database rows) with it.
    const doomed = new Set(expandedBlocks);
    const takenByAncestor = (block: Block, seen: Set<Block>): boolean => {
      const parent = block.parentId === null ? undefined : this.getBlockById(block.parentId);

      if (parent === undefined || seen.has(parent)) return false;
      seen.add(parent);

      return (doomed.has(parent) && deletesChildren(parent)) || takenByAncestor(parent, seen);
    };
    const isGone = (block: Block): boolean => doomed.has(block) || takenByAncestor(block, new Set([block]));
    const allBlocksDeleted = this.blocks.every(isGone);

    // Get insertion index (minimum index among selected blocks)
    const firstSelected = selectedBlockEntries[selectedBlockEntries.length - 1];
    const insertionIndex = firstSelected.index;
    const selectionParent = firstSelected.block.parentId === null ? undefined : this.getBlockById(firstSelected.block.parentId);
    const emptiedContainer = selectionParent !== undefined && !isGone(selectionParent) &&
      this.blocks.every((block) => block.parentId !== selectionParent.id || isGone(block)) &&
      this.leftWithoutCaretPlace(selectionParent, firstSelected.block)
      ? selectionParent
      : undefined;
    const shouldInsertReplacement = allBlocksDeleted || forceReplacement || emptiedContainer !== undefined;

    // An emptied container gets the replacement inside it. Otherwise the
    // replacement goes to the root, after the root blocks before the
    // selection. A table/database cell keeps the index insert: the table
    // claims the new block into the cell.
    const placement: TreePlacement | undefined = (() => {
      if (emptiedContainer !== undefined) {
        return { parentId: emptiedContainer.id, afterId: null };
      }

      return selectionParent !== undefined && isSelfPlacedParent(selectionParent, (id) => this.getBlockById(id))
        ? undefined
        : { parentId: null, afterId: lastChildBefore({ blocks: this.blocks, getBlockById: (id) => this.getBlockById(id) }, null, insertionIndex) };
    })();

    const defaultBlock = this.config.defaultBlock;

    if (defaultBlock === undefined) {
      throw new Error('Could not insert default Block. Default block tool is not defined in the configuration.');
    }

    const defaultToolName = emptiedContainer === undefined ? defaultBlock : resolveChildTool(emptiedContainer, defaultBlock, defaultBlock);

    // Generate new block ID upfront for the transaction (only if needed)
    const newBlockId = shouldInsertReplacement ? generateBlockId() : undefined;

    // The replacement joins the removals' undo entry.
    void this.removeTogether(selectedBlockEntries.map(({ block }) => block), {
      addLastBlock: false,
      beforeCleanup: () => {
        if (newBlockId !== undefined && placement !== undefined) {
          this.Blok.YjsManager.addBlockAt({ id: newBlockId, type: defaultToolName, data: {} }, placement);
        } else if (newBlockId !== undefined) {
          this.Blok.YjsManager.addBlock({ id: newBlockId, type: defaultToolName, data: {} }, insertionIndex);
        }
      },
    });

    // Insert replacement block (skip Yjs sync since we handled it above)
    if (newBlockId !== undefined) {
      return this.insert({
        id: newBlockId,
        tool: defaultToolName,
        ...(placement !== undefined ? { placement } : { index: insertionIndex }),
        needToFocus: true,
        skipYjsSync: true,
      });
    }

    return undefined;
  }

  /**
   * Replace the selected blocks with one empty default block, for typing or
   * pasting over them. A nested selection swaps its first block in place, so
   * the new block keeps that block's parent and slot (a toggle, a table cell).
   * The shared replacement would go to the root, or sit in a cell with no parent.
   * @returns the empty block, or undefined when nothing was replaced
   */
  public replaceSelectedBlocks(): Block | undefined {
    const first = this.blocks.find((block) => block.selected);
    const parent = first === undefined || first.parentId === null ? undefined : this.getBlockById(first.parentId);
    const defaultTool = this.config.defaultBlock;
    const inPlace = first !== undefined && parent !== undefined && defaultTool !== undefined &&
      isChildToolAllowed(parent, defaultTool) && !carriesReadOnly(first, (id) => this.getBlockById(id));

    if (!inPlace) {
      return this.deleteSelectedBlocksAndInsertReplacement(true);
    }

    // replace() hands the old block's children to the new one; they go with
    // the selection, as Backspace takes them.
    const children = first.contentIds.map((id) => this.getBlockById(id)).filter((block) => block !== undefined);
    const replacement = this.replace(first, defaultTool, {});

    for (const child of children) {
      child.selected = true;
    }
    this.deleteSelectedBlocksAndInsertReplacement();

    return replacement;
  }

  /**
   * Whether removing all of `container`'s children leaves the caret nowhere to
   * go inside it: the children sat in its own nested-blocks slot and it has no
   * text of its own (a callout, not a toggle or a parent paragraph). Layout
   * pieces and tools that manage their own children keep their empty state.
   * @param container - the parent of the deleted blocks
   * @param child - one of the deleted children, still mounted
   */
  private leftWithoutCaretPlace(container: Block, child: Block): boolean {
    const { tool } = container;

    if (tool.isLayout || tool.ownsChildren || SELF_PLACING_PARENTS.has(container.name) || !acceptsChildren(container)) {
      return false;
    }

    const slot = child.holder.parentElement?.closest(`[${DATA_ATTR.nestedBlocks}]`);
    const ownerOf = (element: Element): Element | null => element.closest(`[${DATA_ATTR.element}]`);

    if (slot === null || slot === undefined || ownerOf(slot) !== container.holder) {
      return false;
    }

    return $.findAllInputs(container.holder).every((input) => ownerOf(input) !== container.holder);
  }

  /**
   * Attention!
   * After removing insert the new default typed Block and focus on it
   * Removes all blocks
   */
  public removeAllBlocks(): void {
    // Create a copy of the blocks array
    const blocksToRemove = [...this.blocks];
    const blockIds = blocksToRemove.map(block => block.id);

    // Single Yjs transaction for all removals (single undo entry)
    this.Blok.YjsManager.transact(() => {
      this.Blok.YjsManager.removeBlocks(blockIds);
    });

    // DOM cleanup - remove all blocks (from end to avoid index shifting)
    while (this.blocksStore.length > 0) {
      this.blocksStore.remove(this.blocksStore.length - 1);
    }

    this.unsetCurrentBlock();
    this.insert();
    const currentBlock = this.currentBlock;
    const firstInput = currentBlock?.firstInput;

    if (firstInput !== undefined) {
      firstInput.focus();
    }
  }

  /**
   * Split current Block
   * @param tailTool - tool for the second half; the current block's tool when omitted
   */
  public split(tailTool?: string): Block {
    return this.operations.split(this.blocksStore, tailTool);
  }

  /**
   * Execute a function with stopCapturing suppressed.
   * All block operations within fn are kept in the same undo group.
   * Used by tools that perform multi-step structural operations
   * (e.g., table add row = multiple block inserts).
   */
  public transactForTool(fn: () => void): void {
    this.beginToolTransaction();

    try {
      if (this.operations === undefined) {
        fn();
      } else {
        this.operations.withDevChecksAtEnd(fn);
      }
    } finally {
      this.endToolTransaction();
    }
  }

  /**
   * Open an undo group that block operations will not split.
   *
   * Unlike `transactForTool`, this may stay open across async boundaries, so a
   * pointer gesture (table corner drag, "+" button drag) commits as a single
   * undo entry instead of one per row or column. Block operations otherwise
   * call `stopCapturing()` per operation, and the Yjs `captureTimeout`
   * does not merge them.
   *
   * Every call MUST be paired with `endToolTransaction()`.
   */
  public beginToolTransaction(): void {
    if (this.toolTransactionDepth === 0) {
      this.Blok.YjsManager.stopCapturing();
      // An API call inside the group would otherwise start a gesture of its
      // own and split the group in two.
      this.Blok.YjsManager.holdCapture();
      this.toolTransactionHoldsCapture = true;
      this.releaseToolTransactionHold = this.operations.holdStopCapturing();
    }

    this.toolTransactionDepth++;
  }

  /**
   * Close the undo group opened by `beginToolTransaction()`.
   */
  public endToolTransaction(onClosed?: () => void): void {
    if (onClosed !== undefined) {
      this.toolTransactionCallbacks.push(onClosed);
    }

    // Closing boundary uses two nested queueMicrotask calls to ensure correct ordering.
    //
    // Microtask ordering after the operation returns:
    //   [D1..D4 continuations, C (schedulePendingCellCheck), T (outer)]
    //
    // C runs BEFORE T (outer). During C, ensureCellHasBlock inserts fire, and
    // scheduleParentSync queues P2 (flushParentSyncs). P2 is appended to the queue
    // AFTER T (outer), so when T (outer) runs, P2 hasn't run yet.
    //
    // By queueing T_inner from inside T (outer), T_inner lands AFTER P2 in the queue:
    //   After C runs: [T (outer), P2]
    //   T (outer) runs, queues T_inner: [P2, T_inner]
    //   P2 runs: sets pendingParentSyncPromise
    //   T_inner runs: finds pendingParentSyncPromise set → waits for it → stopCapturing()
    //
    // This ensures the parent sync's updateBlockData fires inside the same undo group
    // as the structural operation (deletes + empty cell inserts + table data update).
    // Then wait for block saves still in flight (the table's own content
    // write comes from a mutation-driven save): the group must hold them too.
    const close = (): void => {
      // An end without a begin must not drive the count below zero.
      this.toolTransactionDepth = Math.max(0, this.toolTransactionDepth - 1);

      if (this.toolTransactionDepth > 0) {
        return;
      }

      this.Blok.YjsManager.stopCapturing();

      if (this.toolTransactionHoldsCapture) {
        this.toolTransactionHoldsCapture = false;
        this.Blok.YjsManager.releaseCapture();
      }
      this.releaseToolTransactionHold?.();
      this.releaseToolTransactionHold = null;

      const callbacks = this.toolTransactionCallbacks;

      this.toolTransactionCallbacks = [];
      for (const callback of callbacks) {
        callback();
      }
    };
    const closeWhenWritesSettle = (): void => {
      this.Blok.YjsManager.onPendingBlockWritesSettled(close);
    };

    queueMicrotask(() => {
      queueMicrotask(() => {
        if (this.pendingParentSyncPromise !== null) {
          void this.pendingParentSyncPromise.then(closeWhenWritesSettle);
        } else {
          closeWhenWritesSettle();
        }
      });
    });
  }

  /**
   * Insert a new block as a child of the given parent, atomically.
   * Block creation and parent assignment are grouped into a single undo entry.
   *
   * @param parentId - id of the parent block
   * @param insertIndex - flat block index where the new block should appear
   * @param childData - optional data for the new child block
   * @param toolName - optional tool to create; defaults to `config.defaultBlock`
   * @returns the newly created child block
   */
  public insertInsideParent(
    parentId: string,
    insertIndex: number,
    childData?: BlockToolData,
    toolName?: string,
    options?: InsertInsideParentOptions
  ): Block {
    return this.operations.insertInsideParent(parentId, insertIndex, this.blocksStore, childData, toolName, options);
  }

  /**
   * True when an atomic operation (convert, split, drag, etc.) is in progress
   * and callers should NOT break the current undo group with `stopCapturing()`.
   * Consumed by api-layer wrappers like `insertInsideParent` that normally
   * force a new undo entry.
   */
  public get suppressStopCapturing(): boolean {
    return this.operations?.suppressStopCapturing ?? false;
  }

  /**
   * Splits a block by updating the current block's data and inserting a new block.
   * Both operations are grouped into a single undo entry.
   */
  public splitBlockWithData(
    currentBlockId: string,
    currentBlockData: Partial<BlockToolData>,
    newBlockType: string,
    newBlockData: BlockToolData,
    insertIndex: number
  ): Block {
    return this.operations.splitBlockWithData(
      currentBlockId,
      currentBlockData,
      newBlockType,
      newBlockData,
      insertIndex,
      this.blocksStore
    );
  }

  /**
   * Returns Block by passed index
   */
  public getBlockByIndex(index: number): Block | undefined {
    return this.repository.getBlockByIndex(index);
  }

  /**
   * Returns an index for passed Block
   * @param block - block to find index
   */
  public getBlockIndex(block: Block): number {
    return this.repository.getBlockIndex(block);
  }

  /**
   * Returns the Block by passed id
   * @param id - id of block to get
   * @returns {Block}
   */
  public getBlockById(id: string): Block | undefined {
    return this.repository.getBlockById(id);
  }

  /**
   * Walks up the parentId chain and returns the top-level (root) block.
   * If the block has no parent, returns it as-is.
   * @param block - the block to resolve
   * @returns {Block} the root ancestor block
   */
  public resolveToRootBlock(block: Block): Block {
    return this.repository.resolveToRootBlock(block);
  }

  /**
   * The block a selection gesture aimed at `block` actually targets — the same
   * unit the block toolbar anchors to. See
   * {@link BlockRepository.resolveToSelectableBlock}.
   * @param block - the block a gesture landed on
   * @returns {Block} the block that owns the gesture
   */
  public resolveToSelectableBlock(block: Block): Block {
    return this.repository.resolveToSelectableBlock(block);
  }

  /**
   * Whether the block is a unit a selection gesture may target on its own.
   * See {@link BlockRepository.isSelectionUnit}.
   * @param block - the block to test
   * @returns {boolean}
   */
  public isSelectionUnit(block: Block): boolean {
    return this.repository.isSelectionUnit(block);
  }

  /**
   * The blocks a range gesture spanning `anchor`→`target` selects. See
   * {@link BlockRepository.getSelectionSiblingRange}.
   * @param anchor - the block the gesture started on
   * @param target - the block the gesture currently reaches
   * @returns {Block[]} the blocks to select, in document order
   */
  public getSelectionSiblingRange(anchor: Block, target: Block): Block[] {
    return this.repository.getSelectionSiblingRange(anchor, target);
  }

  /**
   * See {@link BlockRepository.withCoveredLayouts}.
   * @param blocks - selected blocks, in document order
   * @returns {Block[]} the blocks, with covered layouts in place of their units
   */
  public withCoveredLayouts(blocks: Block[]): Block[] {
    return this.repository.withCoveredLayouts(blocks);
  }

  /**
   * Returns the depth (nesting level) of a block in the hierarchy.
   * @param block - the block to get depth for
   * @returns {number} - depth level (0 for root, 1 for first level children, etc.)
   */
  public getBlockDepth(block: Block): number {
    return this.hierarchy.getBlockDepth(block);
  }

  /**
   * Sets the parent of a block, updating both the block's parentId and the parent's contentIds.
   *
   * The doc write delegates to `YjsManager.applyBlockPlacement` — ONE
   * transaction owning the parentId set/delete AND order-array membership
   * (old parent's contentIds, new parent's contentIds, and the root order).
   * The parentId write and the order writes must never split across
   * transactions: concurrent peers reparenting siblings would drift on both
   * parents, and undo snapshots would restore a child no parent claims.
   * BlockManager itself never touches contentIds Y.Arrays — DocumentStore
   * owns every order-array write.
   * @param block - the block to reparent
   * @param newParentId - the new parent block id, or null for root level
   */
  public setBlockParent(block: Block, newParentId: string | null): void {
    // Re-asserting the current parent stays allowed: drag and replay re-place
    // children a stored document already put there.
    if (newParentId !== null && newParentId !== block.parentId && !acceptsChildren(this.getBlockById(newParentId))) {
      logLabeled(`Block «${block.id}» was not nested under «${newParentId}»: that block takes no children.`, 'warn');

      return;
    }

    // Capture the old parent id BEFORE hierarchy.setBlockParent mutates it —
    // the BlockMoved emission guard below compares against it.
    const oldParentId = block.parentId;
    // setBlockParent can move the block in the flat array, which shifts the
    // index of the current block.
    const prevCurrentIndex = this.currentBlockIndex;

    this.hierarchy.setBlockParent(block, newParentId);
    this.operations.endUndoStepIfCurrentIndexChanged(prevCurrentIndex);

    // Notify 'block changed' listeners that the tree structure changed, so
    // consumers like the React `useBlocks` hook re-render on a programmatic
    // nest/unnest. A reparent is a move in the tree — emit BlockMoved (which,
    // unlike BlockChanged, does not re-sync block data to Yjs; setBlockParent
    // owns its own parentId/contentIds Yjs writes below).
    //
    // Guard against the paths that emit their own structural events:
    //   - reparents that do not actually change the parent (drag re-asserts the
    //     same parent to fix DOM placement; tools re-claim already-owned blocks),
    //   - the drag move pipeline (pointer drag / open move group) which fires
    //     BlockMoved through `move()` already,
    //   - Yjs sync (undo/redo/remote) which drives re-renders via its own path.
    //     Only an operation BODY counts: the RAF tail that `extendThroughRAF`
    //     keeps open after a local insert would swallow the next API call's move.
    this.announceNewParent(block, oldParentId);

    // Sync the child block's parentId to Yjs so undo/redo can restore the relationship.
    // Without this, blocks created via insertDefaultBlockAtIndex + setBlockParent (e.g.,
    // pressing Enter in a child paragraph) lose their parentId on redo because the
    // initial addBlock wrote to Yjs before setBlockParent was called.
    const yblock = this.Blok.YjsManager.getBlockById(block.id);

    if (yblock === undefined) {
      return;
    }

    // During a genuine undo/redo/remote REPLAY the Yjs record already carries the
    // authoritative parentId (the replay handlers read it FROM the doc and call
    // setBlockParent only to mirror it into memory), so re-writing would be
    // redundant and could pollute the undo stack — skip it.
    //
    // But `isSyncingFromYjs` is ALSO elevated by the RENDERED-hook atomic wrapper
    // (blockManager.renderBlocks / operations insert), under which a tool's
    // rendered() may ESTABLISH a brand-new relationship the doc does not have yet
    // — the canonical case is ColumnList.seedColumns → setBlockParent(column,
    // column_list). Blanket-skipping there strands the columns parent-less IN THE
    // DOC, so they re-materialise orphaned at root on the next undo/redo (the
    // "2 columns became 4 / columns escaped their list" corruption). The precise
    // discriminator is the doc itself: only skip when Yjs ALREADY agrees; if it
    // does not, this is a new relationship that must be persisted. (A true replay
    // always already agrees, so this stays a no-op there.)
    if (this.yjsSync.isSyncingFromYjs) {
      const yParent = yblock.get('parentId') as string | null | undefined;
      const yParentNormalized = yParent === undefined ? null : yParent;

      if (yParentNormalized === newParentId) {
        return;
      }
    }

    // Doc write: ONE applyPlacement transaction owning the parentId
    // set/delete + order-array membership (old parent, new parent, AND the
    // root array — the delegation is what retires the stale-root-entry
    // hole and the addBlock/helper double-writer). The placement's afterId
    // comes from the in-memory hierarchy, which `hierarchy.setBlockParent`
    // above already updated. The REQUESTED newParentId goes to the doc even
    // when the hierarchy sanitized a dangling parent to null in memory —
    // the doc's orphan tolerance keeps the relationship for when the parent
    // arrives from a peer.
    const placement = this.resolveYjsPlacement(block, newParentId);

    // Drag-reparent path: when a move group is open (DragController wraps
    // its drop handler in `YjsManager.transactMoves`), the write must not
    // land on Y.UndoManager as a separate stack item — no-capture, and the
    // parent change attaches to the in-flight move entry instead so
    // undo/redo rewinds both atomically.
    if (this.Blok.YjsManager.isInMoveGroup) {
      // From-placement must be read BEFORE the write below mutates the doc.
      const fromPlacement = this.Blok.YjsManager.getBlockPlacement(block.id);

      this.Blok.YjsManager.applyBlockPlacement(block.id, placement, { capture: false });

      if (fromPlacement !== null) {
        this.Blok.YjsManager.recordParentChangeForPendingMove(block.id, fromPlacement, placement);
      }

      return;
    }

    this.Blok.YjsManager.applyBlockPlacement(block.id, placement, { capture: true });
  }

  /**
   * Fires what a new parent means for listeners and for the block's tool.
   * @param block - the block, already under its new parent
   * @param oldParentId - the parent it had
   * @param previousSiblingId - the sibling it follows, when the caller knows it
   */
  private announceNewParent(block: Block, oldParentId: string | null, previousSiblingId?: string | null): void {
    const actualNewParentId = block.parentId;
    /**
     * Only a DRAG move group (or an adapter-flagged pointer drag) fires the tool
     * MOVED hook itself via the drag `move()` pipeline, so skip it here to avoid a
     * double-fire. A KEYBOARD move group (Tab/Shift+Tab nesting) does NOT fire
     * MOVED elsewhere, so this path must fire it — otherwise a list item nested via
     * the keyboard updates its model (parentId) but never re-renders its indent.
     */
    const isDragMove = this.Blok.YjsManager.isDragMoveGroupActive || this._isPointerDragActive;

    if (actualNewParentId !== oldParentId && !this.yjsSync.isRunningOperationBody && !isDragMove) {
      const index = this.repository.getBlockIndex(block);

      this.blockDidMutated(BlockMovedMutationType, block, {
        fromIndex: index,
        toIndex: index,
        parentId: actualNewParentId,
        oldParentId,
        ...(previousSiblingId !== undefined && { previousSiblingId }),
      });

      // A reparent IS a move in the tree, so fire the tool's MOVED lifecycle hook
      // too — not just the BlockMoved mutation event. Tools re-render their
      // nesting-dependent UI here (e.g. the list tool recomputes its structural
      // depth and applies the indent margin in moved()). Without this, keyboard
      // Tab/Shift+Tab nesting changed the model but left the block visually
      // un-indented. The drag path fires MOVED itself (and is excluded above via
      // isDragMove), so this never double-fires.
      block.call(BlockToolAPI.MOVED, {
        fromIndex: index,
        toIndex: index,
        [REPARENT_IN_PLACE]: true,
      });
    }
  }

  /**
   * {@link setBlockParent} for siblings next to each other. When they keep
   * their places in the page, all of it is one write to the page and one to
   * the document; else each goes on its own.
   * @param run - the siblings, in flat order
   * @param newParentId - the parent they get, or null for the root
   */
  public setParentOfRun(run: readonly Block[], newParentId: string | null): void {
    if (run.length === 0) {
      return;
    }

    const { YjsManager } = this.Blok;
    const oldParentId = run[0].parentId;
    const inOrder = this.hierarchy.inLeavingOrder(run, newParentId);
    const parent = newParentId === null ? undefined : this.getBlockById(newParentId);
    // A move group records each block, and a replay may write only what the document lacks.
    const isNewToDocument = !this.yjsSync.isSyncingFromYjs
      || run.every(block => (YjsManager.getBlockById(block.id)?.get('parentId') ?? null) !== newParentId);
    const together = isNewToDocument && !YjsManager.isInMoveGroup && !this.yjsSync.isRunningOperationBody
      && (newParentId === null || acceptsChildren(parent))
      && this.hierarchy.setParentOfRun(run, newParentId);

    if (!together) {
      inOrder.forEach(block => this.setBlockParent(block, newParentId));

      return;
    }

    const placement = this.resolveYjsPlacement(run[0], newParentId);
    // One by one, each leaving block lands right after the parent it leaves.
    const isLeaving = inOrder !== run;

    inOrder.forEach((block, at) =>
      this.announceNewParent(block, oldParentId, isLeaving || at === 0 ? placement.afterId : run[at - 1].id));
    YjsManager.applyRunPlacement(run.map(block => block.id), placement);
  }

  /**
   * The block's placement per the in-memory hierarchy: its parent plus the
   * sibling it follows (null = first). For root placement the preceding
   * sibling is the nearest ROOT-LEVEL block before it in the flat order.
   * @param block - the block whose placement to resolve
   * @param parentId - the block's (already updated) parent id, or null for root
   */
  private resolveYjsPlacement(block: Block, parentId: string | null): { parentId: string | null; afterId: string | null } {
    if (parentId !== null) {
      const siblings = this.repository.getBlockById(parentId)?.contentIds ?? [];
      const position = siblings.indexOf(block.id);

      if (position > 0) {
        return { parentId, afterId: siblings[position - 1] };
      }

      // Not listed (dangling in-memory state) → append after the last sibling.
      if (position === -1 && siblings.length > 0) {
        return { parentId, afterId: siblings[siblings.length - 1] };
      }

      return { parentId, afterId: null };
    }

    const blocks = this.repository.blocks;
    const index = blocks.indexOf(block);
    const precedingRootBlock = blocks
      .slice(0, Math.max(index, 0))
      .reverse()
      .find((candidate) => candidate.parentId === null);

    return { parentId: null, afterId: precedingRootBlock?.id ?? null };
  }

  /**
   * Puts replayed moves' holders at their places now, instead of a microtask
   * later. See BlockYjsSync.flushMoveSync.
   */
  public flushMoveReplaySync(): void {
    this.yjsSync.flushMoveSync();
  }

  /**
   * Reparent a block in response to UndoHistory replaying a drag move.
   *
   * The replay path has ALREADY written the new parentId to Yjs under
   * `transactWithoutCapture`. This method exists so UndoHistory has a
   * stable entry point for the in-memory reparent that:
   *   - routes through `BlockHierarchy.setBlockParent` so contentIds, DOM
   *     placement, and indentation all stay consistent
   *   - does NOT re-write Yjs (that would double-emit or re-enter capture)
   * @param block - the block being reparented during move-undo/move-redo
   * @param newParentId - the parent id to restore
   */
  public reparentFromHistoryReplay(block: Block, newParentId: string | null): void {
    // Run inside withAtomicOperation so `isSyncingFromYjs` is true for the
    // duration of the hierarchy update. This suppresses:
    //   - `onParentChanged` → `scheduleParentSync` → a fresh Yjs write that
    //     would land on Y.UndoManager (polluting the undo stack)
    //   - any DOM mutation observer write-back into Yjs
    //
    // extendThroughRAF: reparenting a block out of (or into) a container makes
    // the container re-render its empty/placeholder state on a DEFERRED DOM
    // callback. Without the RAF extension that callback fires
    // syncBlockDataToYjs with 'local' origin after this window closed — a
    // fresh TRACKED undo item that clears the caret redo stack, so the move
    // entry being replayed here could never be redone. Same window the
    // block-removal replay uses (yjs-sync removeBlockForUndoRedo).
    this.yjsSync.withAtomicOperation(() => {
      // The replay wrote the doc placement already.
      if (!this.yjsSync.placeFromDocument(block, newParentId)) {
        this.hierarchy.setBlockParent(block, newParentId);
      }

      // Fire the tool's MOVED lifecycle hook, mirroring the public
      // setBlockParent path (~1053). The public path recomputes nesting-dependent
      // UI here (e.g. the list tool re-derives its structural depth in moved()).
      // Undo/redo replays a keyboard reparent through THIS method, so without
      // firing MOVED the block's parentId is restored but the tool's cached
      // structural state (list _data.depth) stays stale and save() returns the
      // wrong depth. Runs inside withAtomicOperation (isSyncingFromYjs === true),
      // so the handler only mutates tool-local _data/DOM and never emits an extra
      // Yjs write.
      const index = this.repository.getBlockIndex(block);

      block.call(BlockToolAPI.MOVED, {
        fromIndex: index,
        toIndex: index,
        // Mark this a STRUCTURAL move so a depth-carrying tool (list) recomputes
        // its depth from the restored tree position instead of a stale in-memory
        // carrier — essential on undo, where the block may be a freshly-rendered
        // instance that lost its "was nested" flag.
        structural: true,
      });
      // placeBlock fired the descendants' MOVED before this block's, so a
      // nested list item read this block's old depth for its bullet. Run them again.
      this.hierarchy.reindentSubtree(block);
    }, { extendThroughRAF: true });
  }

  /**
   * Whether {@link reparentRunFromHistoryReplay} can put these blocks at
   * `placement` in one write. Not into, out of or inside a table: it places
   * its cells itself.
   * @param ids - the blocks
   * @param placement - where the first one goes
   */
  public canReplayRun(ids: readonly string[], placement: TreePlacement): boolean {
    const { parentId, afterId } = placement;
    const blocks = ids.map((id) => this.repository.getBlockById(id));
    const hasOwnHome = (id: string | null): boolean => {
      const home = resolveHomeSlot(id, (blockId) => this.repository.getBlockById(blockId));

      return home.kind === 'root' || (home.kind === 'slot' && home.slot.closest('[data-blok-table-cell-blocks]') === null);
    };

    return (parentId === null || this.repository.getBlockById(parentId) !== undefined)
      && (afterId === null || this.repository.getBlockById(afterId)?.parentId === parentId)
      && blocks.every((block) => block !== undefined && !isInsideTableCell(block) && this.hierarchy.mayMountHolder(block, parentId))
      && [ parentId, ...new Set(blocks.map((block) => block?.parentId ?? null)) ].every(hasOwnHome);
  }

  /**
   * {@link reparentFromHistoryReplay} for blocks that go one after another.
   * The caller asked {@link canReplayRun}.
   * @param ids - the blocks, in their new order
   * @param placement - where the first one goes
   * @param origin - undo tells the last block first, as its moves replay
   */
  public reparentRunFromHistoryReplay(ids: readonly string[], placement: TreePlacement, origin: 'move-undo' | 'move-redo'): void {
    const run = ids.map((id) => this.repository.getBlockById(id)).filter((block): block is Block => block !== undefined);
    const oldParentIds = new Map(run.map((block) => [ block, block.parentId ]));
    const told = origin === 'move-undo' ? [ ...run ].reverse() : run;
    const syncVisibility = this.hierarchy.visibilitySyncFor(run, placement.parentId);

    // Same window as reparentFromHistoryReplay.
    this.yjsSync.withAtomicOperation(() => {
      this.hierarchy.placeBlocks(run, placement);

      told.forEach((block) => {
        syncVisibility(block, oldParentIds.get(block) ?? null);

        const index = this.repository.getBlockIndex(block);

        block.call(BlockToolAPI.MOVED, { fromIndex: index, toIndex: index, structural: true });
        this.hierarchy.reindentSubtree(block);
      });
      this.hierarchy.announceChildPlaced(placement.parentId);
    }, { extendThroughRAF: true });
  }

  /**
   * Updates the visual indentation of a block based on its depth in the hierarchy.
   * @param block - the block to update indentation for
   */
  public updateBlockIndentation(block: Block): void {
    return this.hierarchy.updateBlockIndentation(block);
  }

  /**
   * Get Block instance by html element
   */
  public getBlock(element: HTMLElement): Block | undefined {
    return this.repository.getBlock(element);
  }

  /**
   * 1) Find first-level Block from passed child Node
   * 2) Mark it as current
   */
  public setCurrentBlockByChildNode(childNode: Node): Block | undefined {
    /**
     * Find the block whose holder contains this child node.
     * Uses the blocks array (not DOM children of the working area)
     * so that blocks inside table cells are found correctly.
     */
    const block = this.repository.getBlockByChildNode(childNode);

    if (!block) {
      return undefined;
    }

    /**
     * Support multiple Blok instances,
     * by checking whether the found block belongs to the current instance
     */
    const blokWrapper = block.holder.closest(`[${DATA_ATTR.editor}]`);
    const wrapper = this.Blok.UI.nodes.wrapper;
    const isBlockBelongsToCurrentInstance = blokWrapper === wrapper;

    if (!isBlockBelongsToCurrentInstance) {
      return undefined;
    }

    this.currentBlockIndex = this.repository.getBlockIndex(block);

    block.updateCurrentInput();

    return block;
  }

  /**
   * Return block which contents passed node
   */
  public getBlockByChildNode(childNode: Node): Block | undefined {
    return this.repository.getBlockByChildNode(childNode);
  }

  /** See `BlockYjsSync.localCaret`. */
  public localCaret(): ReturnType<BlockYjsSync['localCaret']> {
    return this.yjsSync.localCaret();
  }

  /** See `BlockYjsSync.followCaret`. */
  public followCaret(...args: Parameters<BlockYjsSync['followCaret']>): void {
    this.yjsSync.followCaret(...args);
  }

  /**
   * See `BlockYjsSync.noteUserAct`.
   * @param target - what the person's event went to
   */
  public noteUserAct(target: EventTarget | null): void {
    // Runs on every key and press; the lookups below matter only in a window.
    if (!this.yjsSync.isSyncingFromYjs) {
      return;
    }
    const nodes = [target, window.getSelection()?.anchorNode];

    this.yjsSync.noteUserAct(nodes.map((node) => node instanceof Node ? this.repository.getBlockByChildNode(node) : undefined));
  }

  /** A step of the user starts. The event it comes from, if any, has told more: where they act. */
  public noteUserStep(): void {
    if (!this.yjsSync.isUserActing) {
      this.noteUserAct(null);
    }
  }

  /** See `BlockYjsSync.landHeldUserEdits`. */
  public landHeldUserEdits(): void {
    this.yjsSync.landHeldUserEdits();
  }

  /**
   * Note that a user input event targeted `node`'s block, so a mutation that
   * follows inside an open reconcile window is a keystroke rather than the
   * reconciler's own rewrite. See `BlockYjsSync.noteUserInput`.
   * @param node - the input event's target
   */
  public noteUserInput(node: Node): void {
    const block = this.repository.getBlockByChildNode(node);

    if (block !== undefined) {
      this.yjsSync.noteUserInput(block);
    }
  }

  /**
   * Move a block to a new index
   */
  public move(toIndex: number, fromIndex: number = this.currentBlockIndex, skipDOM = false, skipMovedHook = false): void {
    const block = this.repository.getBlockByIndex(fromIndex);

    this.moveCellBlock(block, () => this.operations.move(toIndex, fromIndex, skipDOM, this.blocksStore, skipMovedHook));
  }

  /**
   * Move a block and its subtree to a placement, as one undo step. The
   * caller checks that the parent accepts it.
   * @param block - the block to move
   * @param placement - its new parent and previous sibling
   */
  public moveTo(block: Block, placement: TreePlacement): void {
    this.moveCellBlock(block, () => this.operations.moveTo(block, placement, this.blocksStore));
  }

  /**
   * {@link moveTo} for several blocks, one after another, as one undo step:
   * one write of the page and of the document for all of them.
   * @param roots - the blocks to move, in document order, none inside another
   * @param placement - their new parent and the first one's previous sibling
   */
  public moveAllTo(roots: readonly Block[], placement: TreePlacement): void {
    const isTogether = roots.every((root) => root.parentId !== placement.parentId && root.id !== placement.afterId);

    this.Blok.YjsManager.transactMoves(() => {
      if (isTogether) {
        this.operations.moveAllTo(roots, placement, this.blocksStore);
      } else {
        roots.forEach((root, at) => this.moveTo(root, { parentId: placement.parentId, afterId: at === 0 ? placement.afterId : roots[at - 1].id }));
      }
    });
  }

  private moveCellBlock(block: Block | undefined, move: () => void): void {
    if (!isInsideTableCell(block) || this.Blok.YjsManager.isInMoveGroup || this._isPointerDragActive) {
      move();

      return;
    }

    // The deferred table-data write must join the placement's undo step.
    this.Blok.YjsManager.beginApiCall();
    this.Blok.YjsManager.joinMovesToStep(() => this.transactForTool(move));
  }

  /**
   * Converts passed Block to the new Tool
   * @param block - Block to convert
   * @param targetToolName - Tool to convert to
   * @param blockDataOverrides - optional new Block data overrides
   * @param options - options.skipSectionAdoption disables the toggle-heading
   *   section adoption; the multi-select convert loop passes it so each block
   *   in the selection becomes its OWN toggle heading instead of the earlier
   *   conversions swallowing the later ones. options.planned marks a convert
   *   the agent planner already shaped (see PlannedConvert): no release, no
   *   adoption, no first-line hoist here.
   */
  public async convert(
    block: Block,
    targetToolName: string,
    blockDataOverrides?: BlockToolData,
    options: { skipSectionAdoption?: boolean; planned?: PlannedConvert } = {}
  ): Promise<Block> {
    /**
     * Notion parity: turning a TOGGLE HEADING into a non-toggle target via the
     * "Turn into" menu must RELEASE its children as following siblings — exactly
     * what the "Toggle heading" tune switch already does (setToggleable(false) →
     * releaseChildrenAsSiblings). Without this, the generic convert() → replace()
     * path RE-NESTS the children under the now-plain heading, so the two UIs
     * disagree. Notion releases heading children on this conversion.
     *
     * Notion parity M-5: a TOGGLE LIST (the standalone `toggle` tool) is the
     * opposite — converting it to a non-toggle type keeps its children NESTED one
     * level under the new block; only the collapse affordance disappears. So the
     * toggle-list source must fall through to the generic convert() → replace()
     * path, which re-nests children (block-mutation.replace → reparentChildren).
     *
     * The rule lives in `releasesChildrenOnTurnInto`, shared with the slash-menu
     * replace. Children go to the heading's own parent (a callout keeps them),
     * inside the convert's undo entry.
     */
    const { planned } = options;
    const sourceIsToggle = findOwn(block.holder, '[data-blok-toggle-open]') !== null;
    const releasesChildren = planned === undefined && releasesChildrenOnTurnInto(block, targetToolName, blockDataOverrides);

    const newBlock = await this.operations.convert(
      block,
      targetToolName,
      this.blocksStore,
      blockDataOverrides,
      releasesChildren ? () => this.releaseChildrenToOwnLevel(block) : undefined,
      planned
    );

    /**
     * Notion parity, the ON direction: turning a NON-toggle block into a toggle
     * heading adopts its whole section — every following sibling until the next
     * heading of the same or higher rank — as children ("all of the content
     * within those headings will now be collapsible"). Sources that are already
     * a toggle (toggle heading level change, toggle list) keep exactly the
     * children they had and adopt nothing new.
     */
    if (planned === undefined && options.skipSectionAdoption !== true && adoptsSectionOnConvert(sourceIsToggle, targetToolName, blockDataOverrides)) {
      this.adoptFollowingSectionIntoToggleHeading(newBlock);
    }

    return newBlock;
  }

  /**
   * Move every following sibling of `toggleHeading` — up to, but not including,
   * the next heading of the same or higher rank — inside it, in document order.
   *
   * Siblings are the flat-array followers sharing the heading's `parentId`, so
   * a heading inside a column adopts only within that column. A descendant of
   * an adopted sibling (or a child the convert already re-nested onto the new
   * heading) rides along with its container and is never reparented directly.
   * @param toggleHeading - the freshly converted toggle heading block
   */
  private adoptFollowingSectionIntoToggleHeading(toggleHeading: Block): void {
    const level = this.resolveHeadingLevel(toggleHeading);

    if (level === null) {
      return;
    }

    const flat = this.blocks;
    const startIndex = flat.indexOf(toggleHeading);

    if (startIndex === -1) {
      return;
    }

    const sectionParentId = toggleHeading.parentId ?? null;
    const sectionIds = new Set<string>([toggleHeading.id]);
    const siblingsToAdopt: Block[] = [];

    for (const candidate of flat.slice(startIndex + 1)) {
      const candidateParentId = candidate.parentId ?? null;

      if (candidateParentId !== null && sectionIds.has(candidateParentId)) {
        sectionIds.add(candidate.id);
        continue;
      }

      if (candidateParentId !== sectionParentId) {
        break;
      }

      if (endsSection(this.resolveHeadingLevel(candidate), level)) {
        break;
      }

      siblingsToAdopt.push(candidate);
      sectionIds.add(candidate.id);
    }

    if (siblingsToAdopt.length === 0) {
      return;
    }

    // Not in a move group: that would put the adoption on the move stack, one
    // undo apart from the convert. Plain reparents are tracked writes and join
    // the convert's step, like the release in the other direction.
    this.setParentOfRun(siblingsToAdopt, toggleHeading.id);
  }

  /**
   * Read a header block's level from its OWN rendered heading. The level
   * attribute comes first: a `levelOverrides` tag may render a non-<hN>
   * element, and a raw query would then read a nested child heading's level.
   * Returns null for non-header blocks.
   * @param block - block whose heading level to read
   */
  private resolveHeadingLevel(block: Block): number | null {
    if (block.name !== 'header') {
      return null;
    }

    const levelAttr = findOwn(block.holder, `[${DATA_ATTR.headingLevel}]`)?.getAttribute(DATA_ATTR.headingLevel);

    if (levelAttr !== undefined && levelAttr !== null) {
      return Number(levelAttr);
    }

    const heading = findOwn(block.holder, 'h1, h2, h3, h4, h5, h6');

    return heading !== null ? Number(heading.tagName.charAt(1)) : null;
  }

  /**
   * Move every child of `block` up to `block`'s own parent, right after it, in
   * order. Inside a callout or column they stay in it.
   * @param block - the (toggle) container whose children are released
   */
  private releaseChildrenToOwnLevel(block: Block): void {
    const children = block.contentIds
      .map(childId => this.getBlockById(childId))
      .filter((child): child is Block => child !== undefined);

    this.setParentOfRun(children, block.parentId);
  }

  /**
   * Sets current Block Index -1 which means unknown
   * and clear highlights
   */
  public unsetCurrentBlock(): void {
    this.currentBlockIndex = -1;
  }

  /**
   * Clears Blok
   * @param needToAddDefaultBlock - insert an empty default block afterwards
   * @param options - clear behaviour
   * @param options.skipYjsSync - tear down the rendered blocks only, leaving
   *   the Yjs document (and the undo history) untouched. For view rebuilds
   *   that render the very same blocks again — see `repaintBlocks`.
   */
  public async clear(
    needToAddDefaultBlock = false,
    { skipYjsSync = false }: { skipYjsSync?: boolean } = {}
  ): Promise<void> {
    // Create a copy of the blocks array to avoid issues with array modification during iteration
    const blocksToRemove = [...this.blocks];
    const blockIds = blocksToRemove.map(block => block.id);

    // Generate ID for default block if needed (so we can include it in the transaction)
    const defaultBlockId = needToAddDefaultBlock ? generateBlockId() : undefined;
    const defaultToolName = this.config.defaultBlock;

    // Single Yjs transaction for all removals + default block add (single undo entry)
    const syncRemovalsToYjs = (): void => this.Blok.YjsManager.transact(() => {
      this.Blok.YjsManager.removeBlocks(blockIds);

      // Include default block in transaction so undo removes it along with restoring original blocks
      if (needToAddDefaultBlock && defaultBlockId !== undefined && defaultToolName !== undefined) {
        this.Blok.YjsManager.addBlockAt({
          id: defaultBlockId,
          type: defaultToolName,
          data: {},
        }, { parentId: null, afterId: null });
      }
    });

    if (!skipYjsSync) {
      syncRemovalsToYjs();
    }

    // DOM cleanup (skip Yjs sync — already done above)
    for (const block of blocksToRemove) {
      const index = this.getBlockIndex(block);

      if (index !== -1) {
        this.blocksStore.remove(index);

        // Emit BlockRemoved event so onChange gets notified
        this.blockDidMutated(BlockRemovedMutationType, block, {
          index,
        });
      }
    }

    this.unsetCurrentBlock();

    if (needToAddDefaultBlock && defaultBlockId !== undefined) {
      // Insert with skipYjsSync since we already synced in the transaction above
      this.insert({ id: defaultBlockId, skipYjsSync: true });
    }

    /**
     * Add empty modifier
     */
    this.Blok.UI.checkEmptiness();
  }

  /**
   * Whether moving the current block in this direction would do something.
   * @param direction - up or down
   */
  public canMoveCurrentBlock(direction: 'up' | 'down'): boolean {
    return !this.movesReadOnly(undefined) && !this.movesLocked(undefined) && this.operations.canMoveCurrentBlock(direction);
  }

  /**
   * Moves the current block up by one position
   */
  public moveCurrentBlockUp(): void {
    /**
     * Layer 21: block move shortcuts while a drag is in progress.
     *
     * Regression: "wrong block dropped" family. Cmd/Ctrl+Shift+ArrowUp routes
     * through BlockShortcuts → this method → BlockOperations.moveCurrentBlockUp,
     * which mutates the flat blocks array. If DragController is mid-drag (it
     * holds live source/target Block references captured on dragstart), the
     * array reshuffle leaves its stored indices pointing at the wrong rows
     * and handleDrop silently drops an unrelated block.
     *
     * Mirrors the Cmd+Z-during-drag guard (layer 18) and the paste-during-drag
     * guard (layer 20): swallow the shortcut so the drag completes cleanly,
     * then the user can retry the move.
     */
    if (this.Blok.DragManager?.isDragging) {
      return;
    }

    const selectedBlocks = this.selectedBlocksForMove();

    if (this.movesReadOnly(selectedBlocks) || this.movesLocked(selectedBlocks)) {
      return;
    }

    if (selectedBlocks !== undefined && this.moveSelectionBySlot(selectedBlocks, false)) {
      this.reselectAfterMove(selectedBlocks);

      return;
    }

    this.moveCellBlock(selectedBlocks?.[0] ?? this.currentBlock, () => {
      this.operations.moveCurrentBlockUp(this.blocksStore, selectedBlocks);
    });

    this.reselectAfterMove(selectedBlocks);
  }

  /**
   * Moves the current block down by one position
   */
  public moveCurrentBlockDown(): void {
    // Layer 21: see moveCurrentBlockUp above for rationale.
    if (this.Blok.DragManager?.isDragging) {
      return;
    }

    const selectedBlocks = this.selectedBlocksForMove();

    if (this.movesReadOnly(selectedBlocks) || this.movesLocked(selectedBlocks)) {
      return;
    }

    if (selectedBlocks !== undefined && this.moveSelectionBySlot(selectedBlocks, true)) {
      this.reselectAfterMove(selectedBlocks);

      return;
    }

    this.moveCellBlock(selectedBlocks?.[0] ?? this.currentBlock, () => {
      this.operations.moveCurrentBlockDown(this.blocksStore, selectedBlocks);
    });

    this.reselectAfterMove(selectedBlocks);
  }

  /**
   * Moves a block selection one drop slot (RULES K25, K26), as one undo step.
   * @param selectedBlocks - the selected blocks
   * @param down - true for Cmd+Shift+Down
   * @returns false when these slots do not cover the set (a table's cell
   *   lines), so the sibling move runs instead
   */
  private moveSelectionBySlot(selectedBlocks: Block[], down: boolean): boolean {
    const tree = new SelectionTree(this);
    const nodes = tree.roots(selectedBlocks);
    const steps = planSelectionMove(this, tree, nodes, down);

    if (steps === null) {
      return false;
    }

    const { I18n, YjsManager } = this.Blok;

    if (steps.length === 0) {
      announce(I18n.t(down ? 'a11y.atBottom' : 'a11y.atTop'), { politeness: 'polite' });

      return true;
    }

    // Undo gives the moved blocks back selected (Notion U111).
    YjsManager.markBlocksBefore(selectedBlocks.map((block) => block.id));

    const run = (): void => YjsManager.transactMoves(() => {
      for (const step of steps) {
        this.moveTo(step.block, step.placement());
      }
    });

    // A column the move empties deletes itself a few microtasks later; that
    // cleanup must land in the same undo step, as the drag's does.
    const moved = new Set(steps.map((step) => step.block.id));
    const emptiesColumn = steps.some((step) => {
      const parent = step.block.parentId === null ? undefined : this.getBlockById(step.block.parentId);

      return parent?.name === 'column' && parent.contentIds.every((id) => moved.has(id));
    });

    if (emptiesColumn) {
      YjsManager.beginApiCall();
      YjsManager.joinMovesToStep(() => this.transactForTool(run));
    } else {
      run();
    }

    const anchor = nodes[0];

    announce(I18n.t(down ? 'a11y.movedDown' : 'a11y.movedUp', {
      position: this.getBlockIndex(anchor) + 1,
      total: this.blocks.length,
    }), { politeness: 'assertive' });

    return true;
  }

  /**
   * Whether a keyboard move would carry a read-only block (BlockTool.isReadOnly).
   * Moving a block past one stays allowed, as a drag past it does.
   * @param selectedBlocks - the block selection, or undefined for the current block
   */
  private movesReadOnly(selectedBlocks: Block[] | undefined): boolean {
    return (selectedBlocks ?? [this.currentBlock]).some((block) => carriesReadOnly(block, (id) => this.getBlockById(id)));
  }

  /**
   * Whether a keyboard move would carry a locked block (BlockTool.isLocked).
   * Notion leaves a locked database in place (notion-motion.md Round 69 §1);
   * a block may still move past it.
   * @param selectedBlocks - the block selection, or undefined for the current block
   */
  private movesLocked(selectedBlocks: Block[] | undefined): boolean {
    const blocks = selectedBlocks ?? (this.currentBlock === undefined ? [] : [this.currentBlock]);

    return holdsLockedRoot(selectionRoots(blocks));
  }

  /**
   * Block-level selection that a keyboard move should carry as one group, or
   * undefined for a plain caret move. Returns the selected blocks in document
   * order so the move resolves a contiguous span.
   */
  private selectedBlocksForMove(): Block[] | undefined {
    const { BlockSelection } = this.Blok;

    if (BlockSelection === undefined || !BlockSelection.anyBlockSelected) {
      return undefined;
    }

    const selected = BlockSelection.selectedBlocks;

    return selected.length > 0 ? selected : undefined;
  }

  /**
   * Re-applies block-level selection to the moved blocks so a multi/single
   * block selection survives the move and the user can repeat the shortcut.
   * No-op for caret moves (selectedBlocks undefined).
   * @param selectedBlocks - the selection captured before the move
   */
  private reselectAfterMove(selectedBlocks: Block[] | undefined): void {
    if (selectedBlocks === undefined) {
      return;
    }

    const { BlockSelection } = this.Blok;

    for (const block of selectedBlocks) {
      BlockSelection.selectBlock(block);
    }
  }

  /**
   * Duplicate the current block (or the whole block selection) right below it,
   * carrying nested children/flat-indent followers — Notion's Cmd/Ctrl+D. Reuses
   * the drag module's duplicate pipeline so saves, deep-clones and internal
   * reparenting stay consistent with alt-drag duplication.
   */
  public duplicateCurrentBlock(): void {
    // Layer 21: see moveCurrentBlockUp above — never mutate mid-drag.
    if (this.Blok.DragManager?.isDragging) {
      return;
    }

    const { BlockSelection } = this.Blok;
    const selected = BlockSelection.selectedBlocks;
    const anchor = BlockSelection.anyBlockSelected
      ? selected[selected.length - 1]
      : this.currentBlock;

    if (anchor === undefined) {
      return;
    }

    // notion-motion.md Round 68 §5: a database copy is titled " (1)", as the block menu's Duplicate does.
    void this.Blok.DragManager?.duplicateBlocksInPlace(anchor, { numberCopies: true });
  }

  /**
   * Notion's Cmd/Ctrl+Shift+D: copies the one selected block without its
   * content (a database without its rows), titled " (1)" as Notion's copy is
   * (notion-motion.md Round 69 §2). A database with no rows is still copied.
   * False when no selected block has content to leave out.
   */
  public duplicateSelectedWithoutContent(): boolean {
    // A selected database may carry its selected rows: count roots only.
    const roots = selectionRoots(this.Blok.BlockSelection.selectedBlocks);

    if (this.Blok.DragManager?.isDragging || roots.length !== 1 || !roots[0].hasContentBlocks) {
      return false;
    }
    void this.Blok.DragManager?.duplicateBlocksInPlace(roots[0], { leaveOut: roots[0].contentBlockIds(), numberCopies: true });

    return true;
  }

  /**
   * Cleans up all the block tools' resources
   */
  public async destroy(): Promise<void> {
    // An editor whose start failed before prepare() has no blocks and no services.
    if (this._blocks === null) {
      return;
    }

    // Unregister keyboard shortcuts
    this.shortcuts.unregister();

    // Before the blocks go: a reconcile queued for the current batch would
    // otherwise run against the half-dismantled DOM below.
    this.yjsSync.destroy();

    await Promise.all(this.blocks.map((block) => {
      return block.destroy();
    }));
  }

  /**
   * Bind Block events
   */
  private bindBlockEvents(block: Block): void {
    this.eventBinder.bindBlockEvents(block);
  }

  /**
   * Block mutation callback
   * @param mutationType - what happened to the block
   * @param block - the block
   * @param detailData - event details
   * @param source - 'replay' when the reconciler reports a change it applied
   */
  private blockDidMutated<Type extends BlockMutationType>(
    mutationType: Type,
    block: Block,
    detailData: BlockMutationEventDetailWithoutTarget<Type>,
    source: 'mutation' | 'replay' = 'mutation'
  ): Block {
    const isEcho = this.yjsSync.isSyncingFromYjs && this.yjsSync.isReconciling(block);

    // Before the announcement below: the user's own change always goes out.
    if (isEcho && source === 'mutation' && mutationType === BlockChangedMutationType) {
      this.yjsSync.claimForUser(block);
    }

    // A keystroke inside a remote window is the user's own.
    const fromRemote = isEcho && this.yjsSync.isApplyingRemote && !this.yjsSync.hasUserTypedWhileReconciling(block);
    const origin = fromRemote ? this.remoteOriginLabel : 'local';

    if (mutationType !== BlockChangedMutationType || !isEcho || this.yjsSync.claimChangeAnnouncement(block, source)) {
      this.emitBlockMutation(mutationType, block, detailData, origin);
    }

    // Sync content changes to Yjs for undo/redo support
    // Skip the reconciler's own echo (undo/redo/remote) to avoid corrupting the undo stack.
    // Also skip if a pointer drag is active — the browser can mutate contenteditable DOM across
    // cell boundaries during a drag, and we must not write that corrupted state to Yjs.
    // A change that only draws a gesture has nothing to save yet.
    if (mutationType === BlockChangedMutationType && !this._isPointerDragActive && !block.isDrawnOnlyChange) {
      // A replay announcement is not a local edit; only a real mutation
      // needs checking when the window closes.
      // A tool's own dispatchChange after a local insert's body is the caller's
      // write, not the insert's echo: it must join the caller's undo step.
      const ownWrite = isEcho && source === 'mutation' && block.isDispatchedChange && this.yjsSync.isOwnWriteInLocalWindow(block);

      if (isEcho && source === 'mutation' && !ownWrite) {
        this.yjsSync.noteSuppressedMutation(block);
      } else if (!isEcho || ownWrite) {
        this.syncMutation(block);
      }
    }

    return block;
  }

  /**
   * Save a changed block, unless the parent sync that already waits in this
   * turn does the very same save: a paste over a table's cells would read
   * every cell twice.
   * @param block - the block that changed
   */
  private syncMutation(block: Block): void {
    const options = this.mutationSyncOptions(block);

    if (options !== undefined || !this.parentsSyncScheduled.has(block.id) || !this.trackedParentSyncs.has(block.id)) {
      void this.syncBlockDataToYjs(block, options);

      return;
    }

    const left = this.savesLeftToParentSync.get(block.id) ?? [];

    left.push(this.Blok.YjsManager.beginPendingBlockDataWrite(block.id));
    this.savesLeftToParentSync.set(block.id, left);
  }

  /**
   * How a block's own `dispatchChange` reaches the document.
   * @param block - the block that reported the change
   * @returns sync options, or undefined for an ordinary edit
   */
  private mutationSyncOptions(block: Block): SyncBlockDataOptions | undefined {
    if (block.isDerivedChange) return { untracked: true, normalize: 'all', derivedFrom: block.derivedFrom };

    // A container answering a derived write (a table's cell reference to the
    // block an upload swapped in) is part of that write's undo step.
    const joining = this.Blok.YjsManager.joiningStep;

    if (joining !== undefined) return { untracked: true, normalize: 'all', joinStep: joining };

    return block.isNonEditChange ? { nonEdit: true } : undefined;
  }

  /**
   * Tell the host (onChange) about a block mutation.
   * @param mutationType - what happened to the block
   * @param block - the block
   * @param detailData - event details
   * @param origin - who made the change
   */
  private emitBlockMutation<Type extends BlockMutationType>(
    mutationType: Type,
    block: Block,
    detailData: BlockMutationEventDetailWithoutTarget<Type>,
    origin: BlockMutationOrigin = 'local'
  ): void {
    const agent = origin === 'local' ? this.agentFor(block.id) : undefined;
    const eventDetail = {
      target: new BlockAPI(block, this.Blok.API),
      ...this.placementDetail(mutationType, block, detailData),
      ...detailData,
      ...(agent !== undefined && { agent }),
      origin,
    };

    const event = new CustomEvent(mutationType, {
      detail: {
        ...eventDetail,
      },
    });

    /**
     * The CustomEvent#type getter is not enumerable by default, so it gets lost during structured cloning.
     * Define it explicitly to keep the type available for consumers like Playwright tests.
     */
    if (!Object.prototype.propertyIsEnumerable.call(event, 'type')) {
      Object.defineProperty(event, 'type', {
        value: mutationType,
        enumerable: true,
        configurable: true,
      });
    }

    /**
     * CustomEvent#detail is also non-enumerable, so preserve it for consumers outside of the browser context.
     */
    if (!Object.prototype.propertyIsEnumerable.call(event, 'detail')) {
      Object.defineProperty(event, 'detail', {
        value: eventDetail,
        enumerable: true,
        configurable: true,
      });
    }

    this.eventsDispatcher.emit(BlockChanged, {
      event: event as BlockMutationEventMap[Type],
    });
  }

  /**
   * Where an added or moved block sits, for its event: parent and previous
   * sibling. Only a dispatch site that knows the final parent passes
   * `parentId`; without it the event gets no placement, since the caller may
   * still set the parent.
   * @param mutationType - the event type
   * @param block - the added or moved block
   * @param detailData - the site's own detail fields
   */
  private placementDetail(
    mutationType: BlockMutationType,
    block: Block,
    detailData: Record<string, unknown>
  ): { parentId?: string | null; previousSiblingId?: string | null; oldParentId?: string | null } {
    // A move of many blocks brings its sibling: the search below would walk past all that landed.
    if ((mutationType !== BlockAddedMutationType && mutationType !== BlockMovedMutationType) || 'previousSiblingId' in detailData) {
      return {};
    }

    const given = detailData.parentId;

    if (given !== null && typeof given !== 'string') {
      return {};
    }

    const parentId = given;
    // Unit harnesses dispatch on a BlockManager that was never prepared.
    const blocks = (this.repository as BlockRepository | undefined)?.blocks ?? [];
    // In depth-first order the nearest earlier block with the same parent is
    // the previous sibling, unless the parent itself comes first.
    const cursor = { index: indexIn(blocks, block) - 1 };

    while (cursor.index >= 0 && blocks[cursor.index].id !== parentId && blocks[cursor.index].parentId !== parentId) {
      cursor.index--;
    }

    const previous = cursor.index < 0 ? undefined : blocks[cursor.index];
    const previousSiblingId = previous === undefined || previous.id === parentId ? null : previous.id;

    return { parentId, previousSiblingId };
  }

  /**
   * insertMany helper: where each batch block whose parent is already in the
   * editor (not in the batch) goes. Under that parent, after its last child
   * before `index`; later batch blocks under the same parent follow the
   * earlier ones. Left out, so the block falls back to the root as before:
   * a parent that owns its children (but a table or database, which places
   * its own), and one whose childTools refuse the block. `insertAt`
   * demotes a refused tool instead, but a batch block is already built with
   * its tool and data.
   * @param blocks - blocks being inserted
   * @param blockById - id→block lookup built from `blocks`
   * @param index - flat index the batch starts at
   */
  private placementsUnderExistingParents(blocks: Block[], blockById: Map<string, Block>, index: number): Map<Block, TreePlacement> {
    const placements = new Map<Block, TreePlacement>();
    const lastPlacedUnder = new Map<string, string>();
    const getBlock = (id: string): Block | undefined => this.getBlockById(id);

    for (const block of blocks) {
      const parent = block.parentId === null || blockById.has(block.parentId) ? undefined : getBlock(block.parentId);

      if (
        parent === undefined
        // A table or database owns its children, yet takes new ones the way insert() gives them.
        || (parent.tool.ownsChildren && !isSelfPlacedParent(parent, getBlock))
        || !isChildToolAllowed(parent, block.name)
      ) {
        continue;
      }

      const afterId = lastPlacedUnder.get(parent.id) ?? lastChildBefore({ blocks: this.blocks, getBlockById: getBlock }, parent.id, index);

      placements.set(block, { parentId: parent.id, afterId });
      lastPlacedUnder.set(parent.id, block.id);
    }

    return placements;
  }

  /**
   * insertMany helper: fills parent.contentIds from child.parentId.
   *
   * Hierarchical input JSON may carry `parent` on children without a matching
   * `content` on the parent (valid hierarchical data, but leaves the parent's
   * contentIds empty after composeBlock). Downstream code treats
   * `parent.contentIds` as the authoritative child list, so reconciling here
   * makes the invariant `child.parentId ⇒ parent.contentIds.includes(child.id)`
   * hold from the moment blocks enter the editor.
   *
   * If a child's parentId points to a block id that is not in the input, the
   * parentId is cleared — matching the editor's pre-existing permissive
   * behaviour of dropping dangling cross-references so the subsequent Fix 3
   * `assertHierarchy` pass can run on a consistent snapshot.
   * @param blocks - blocks being inserted
   * @param blockById - id→block lookup built from `blocks`
   */
  private reconcileChildrenToParents(blocks: Block[], blockById: Map<string, Block>): void {
    const listedBy = new Map<Block, Set<string>>();

    for (const block of blocks) {
      if (block.parentId === null) {
        continue;
      }
      const parent = blockById.get(block.parentId);

      if (parent === undefined) {
        // Dangling parentId: the referenced parent is missing from the input.
        // Clear the orphan reference so the block becomes root-level instead
        // of carrying a stale pointer into the editor state.
        block.parentId = null;

        continue;
      }

      const listed = listedBy.get(parent) ?? new Set(parent.contentIds);

      listedBy.set(parent, listed);
      if (!listed.has(block.id)) {
        listed.add(block.id);
        parent.contentIds.push(block.id);
      }
    }
  }

  /**
   * Fix 2: inverse reconcile — sanitise parent.contentIds against the children.
   *
   * The symmetric case: a parent with `content: ['c1']` whose child c1 has no
   * `parent` field (or points at a different parent). Child is the source of
   * truth, because the block physically carries the back-pointer downstream.
   * For every parent→child claim:
   *   - child missing from the input: drop the dangling id from parent.contentIds
   *   - child has no parentId: set child.parentId = parent.id (keep the claim)
   *   - child has a different parentId: trust the child, sanitise the parent
   * @param blocks - blocks being inserted
   * @param blockById - id→block lookup built from `blocks`
   */
  private reconcileParentsToChildren(blocks: Block[], blockById: Map<string, Block>): void {
    for (const block of blocks) {
      if (block.contentIds.length === 0) {
        continue;
      }
      block.contentIds = block.contentIds.filter((childId) =>
        this.resolveChildForParent(block, childId, blockById)
      );
    }
  }

  /**
   * Fix 2 helper: decide whether a parent.contentIds entry should be kept.
   *
   * Side effect: when a child exists and has no parentId, its parentId is set
   * to the claiming parent id (keeping the entry in the parent's contentIds).
   * @param parent - the parent block whose contentIds we are sanitising
   * @param childId - candidate child id from parent.contentIds
   * @param blockById - id→block lookup built from the insertMany input
   * @returns true when the child id should remain in parent.contentIds
   */
  private resolveChildForParent(
    parent: Block,
    childId: string,
    blockById: Map<string, Block>
  ): boolean {
    const child = blockById.get(childId);

    if (child === undefined) {
      return false;
    }
    if (child.parentId === null) {
      child.parentId = parent.id;

      return true;
    }

    return child.parentId === parent.id;
  }

  /**
   * Fix 3: assert the hierarchy invariant before handing the blocks off to Yjs.
   *
   * Matches the saver pattern (`saver.ts:287-295`): in test and development
   * builds, any residual drift throws loudly so the regression is caught at
   * the point of introduction; in production we only log, so an edge-case
   * drift never breaks user loads.
   * @param blocks - the fully reconciled blocks about to be handed to Yjs
   * @param underExistingParents - batch blocks whose parent is outside the batch
   */
  private assertInsertManyHierarchy(blocks: Block[], underExistingParents: ReadonlyMap<Block, TreePlacement>): void {
    // A parent outside the batch is not in the snapshot to check against.
    const snapshot: OutputBlockData[] = blocks.map((block) => ({
      id: block.id,
      type: block.name,
      data: {},
      ...(block.parentId !== null && !underExistingParents.has(block) && { parent: block.parentId }),
      ...(block.contentIds.length > 0 && { content: block.contentIds }),
    }));
    // The NODE_ENV test lets a production build fold this to undefined and drop the gate.
    const env = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production' ? process.env?.NODE_ENV : undefined;

    if (env === 'test' || env === 'development') {
      assertHierarchy(snapshot, 'BlockManager.insertMany');

      return;
    }
    const violations = validateHierarchy(snapshot);

    if (violations.length === 0) {
      return;
    }
    const summary = violations.map((v) => v.message).join('; ');

    logLabeled(`BlockManager.insertMany produced output with hierarchy drift: ${summary}`, 'error');
  }

  /**
   * Schedule a deferred sync of a parent block's data to Yjs.
   * Uses queueMicrotask to batch multiple parent changes (e.g. when initializing
   * all cells in a new table row) into a single flush.
   */
  private scheduleParentSync(parentId: string): void {
    if (this.parentsSyncScheduled.size === 0) {
      queueMicrotask(() => this.flushParentSyncs());
    }
    this.parentsSyncScheduled.add(parentId);

    // The flush runs after an untracked scope has closed, so it is told here.
    const joining = this.Blok.YjsManager.joiningStep;

    if (!this.Blok.YjsManager.isTransactingWithoutCapture) {
      this.trackedParentSyncs.add(parentId);
    } else if (joining !== undefined) {
      this.joinedParentSyncs.set(parentId, joining);
    }
  }

  /**
   * Flush all scheduled parent syncs to Yjs.
   * Called from the microtask scheduled by scheduleParentSync.
   */
  private flushParentSyncs(): void {
    const promises: Promise<void>[] = [];

    for (const parentId of this.parentsSyncScheduled) {
      const parent = this.repository.getBlockById(parentId);

      if (parent !== undefined) {
        promises.push(this.trackedParentSyncs.has(parentId)
          ? this.syncBlockDataToYjs(parent)
          : this.syncBlockDataToYjs(parent, { untracked: true, normalize: 'all', joinStep: this.joinedParentSyncs.get(parentId) }));
      }
    }
    const leftSaves = [...this.savesLeftToParentSync.values()].flat();

    this.parentsSyncScheduled.clear();
    this.trackedParentSyncs.clear();
    this.joinedParentSyncs.clear();
    this.savesLeftToParentSync.clear();

    if (promises.length > 0) {
      // Settled, not all: closing the editor waits for these marks, also when a save fails.
      this.pendingParentSyncPromise = Promise.allSettled(promises).then(() => {
        this.pendingParentSyncPromise = null;
        leftSaves.forEach((release) => release());
      });
    } else {
      leftSaves.forEach((release) => release());
    }
  }

  /**
   * Normalise every block after a document render. Called by the Renderer
   * AFTER its DOM rewrites (mark colours, link config), so the document takes
   * what save() returns once those are applied.
   * @param options - see `normalizeBlockData`
   * @param options.onlyMissingKeys - see `normalizeBlockData`
   * @param options.recordOnly - see `normalizeBlockData`
   * @param options.cleaner - the cleaner of that render: a text it met is not cleaned again
   */
  public normalizeRenderedBlocks(options?: { onlyMissingKeys?: boolean; recordOnly?: boolean; cleaner?: StringCleaner }): void {
    if (this.Blok.ReadOnly.isEnabled) {
      return;
    }

    this.blocks.forEach((block) => this.normalizeBlockData(block, options));
  }

  /**
   * Normalise the blocks that rendered while read-only, now that the editor
   * left read-only without re-rendering them. Under collaboration they came
   * from the shared document, so only their keys are recorded.
   */
  public normalizeBlocksRenderedReadOnly(): void {
    const recordOnly = this.Blok.Collaboration?.isEnabled ?? false;
    const cleaner = createTextCleaner();

    this.blocks
      .filter((block) => !this.emittedDataKeys.has(block))
      .forEach((block) => this.normalizeBlockData(block, { recordOnly, cleaner }));
  }

  /** Whether a save of this block was seen before, and the document still has every key of it. */
  private documentHasEmittedKeys(block: Block): boolean {
    const emitted = this.emittedDataKeys.get(block);
    const data = this.Blok.YjsManager.getBlockById(block.id)?.get('data');

    return emitted !== undefined && data instanceof YMap && [...emitted].every((key) => data.has(key));
  }

  /**
   * Bring the document to what the block's save() returns, as the editor's own
   * write: not an undo step and not an edit (no lastEditedAt/By).
   *
   * The document is seeded with the caller's data as given, and save() often
   * adds defaults or drops legacy keys. Left alone, the first later save-back
   * writes that difference as a tracked change: the first Cmd+Z then undoes
   * nothing visible, or undo deletes a key the tool re-adds and kills redo.
   * @param block - a block that has just rendered
   * @param options - how much to write
   * @param options.onlyMissingKeys - add keys the document lacks and touch
   *   nothing else. Use it for data this client did not author (a replay, a
   *   remote block): save() is this client's sanitised view, and writing it
   *   whole would strip a peer's markup.
   * @param options.recordOnly - write nothing, only record the keys save()
   *   emits. Use it for a block another client authored: a receiver's
   *   default races the author's own choice of that key. The record keeps
   *   the user's later removal of a key an undo step.
   * @param options.joinTypeStep - see `SyncBlockDataOptions.joinTypeStep`
   * @param options.cleaner - see `SyncBlockDataOptions.cleaner`
   */
  public normalizeBlockData(block: Block, options?: { onlyMissingKeys?: boolean; recordOnly?: boolean; joinTypeStep?: boolean; cleaner?: StringCleaner }): void {
    if (options?.recordOnly === true) {
      void this.syncBlockDataToYjs(block, { untracked: true, normalize: 'record', cleaner: options.cleaner });

      return;
    }

    void this.syncBlockDataToYjs(block, {
      untracked: true,
      normalize: options?.onlyMissingKeys === true ? 'missing' : 'all',
      joinTypeStep: options?.joinTypeStep,
      cleaner: options?.cleaner,
    });
  }

  /**
   * Sync block data to Yjs after DOM mutation.
   *
   * The save() + equality diff stay per-mutation, but the resulting writes go
   * through YjsManager's coalescing buffer: the first write of an idle block
   * flushes immediately (today's timing), follow-ups coalesce into one trailing
   * flush per 400ms window. `flushBlockDataWrites` is the flush body.
   */
  private async syncBlockDataToYjs(block: Block, options?: SyncBlockDataOptions): Promise<void> {
    const { YjsManager } = this.Blok;
    // Registered BEFORE the save starts: between here and the enqueue below
    // this write is invisible to the flush barriers, so a destroy() landing in
    // the gap would tear the document down and drop the last thing typed.
    const releasePendingWrite = YjsManager.beginPendingBlockDataWrite(block.id);

    // Every caller voids this promise (`void this.syncBlockDataToYjs(...)`, and
    // `flushParentSyncs`' bare `Promise.allSettled(...).then`), so a rejection here has
    // no catcher anywhere and surfaces as an unhandled rejection — at teardown
    // that lands on tab close / SPA unmount, where a host reads it as an
    // unattributed page error. Nothing is swallowed: the failure is reported
    // with a label instead. `releasePendingWrite` is INSIDE the try because it
    // runs the settled listeners and destroy's own continuation, and a throw
    // from a `finally` escapes the try it belongs to.
    try {
      try {
        await this.saveAndEnqueueBlockDataWrite(block, options, releasePendingWrite);
      } finally {
        releasePendingWrite();
      }
    } catch (error) {
      logLabeled(`Blok: syncing block «${block.id}» to the collaborative document failed`, 'error', error);
    }
  }

  /**
   * `syncBlockDataToYjs`'s body: save the block and enqueue the resulting
   * write. Split out so the in-flight registration above wraps every exit.
   * @param block - block whose saved data goes to Yjs
   * @param options - see `SyncBlockDataOptions`
   * @param pending - this save's in-flight release callback
   */
  private async saveAndEnqueueBlockDataWrite(block: Block, options?: SyncBlockDataOptions, pending?: () => void): Promise<void> {
    // A stub's save() wraps the block it stands for. Its record already holds
    // that block, and writing the wrapper would replace the real data.
    // 'stub' is `Tools.stubTool`, read as a literal like Block does.
    if (block.name === 'stub') {
      this.yjsSync.settleMaterialization(block.id);

      return;
    }

    // Classified BEFORE the await: the settling window is measured from the
    // mutation, not from whenever this tool's save() happens to resolve.
    const isMaterializing = options?.untracked === true || this.yjsSync.isMaterializing(block);
    // Snapshot the document's key set BEFORE the save: `save()` is async and
    // the flush lands up to a coalescing window later, so a peer's key can
    // appear in between. The prune may delete only keys this save actually saw.
    // Read straight off the Y.Map — the plain-object reader is a buffer
    // barrier, and draining the buffer here would kill coalescing.
    // The same snapshot one level DOWN: every nested container's key set, so a
    // cell colour or a row property a peer adds mid-flight is not deleted by
    // this save's deep assign either. Key sets only — no clone of the values —
    // so a big table costs one `keys()` per cell, not a deep copy of its text.
    const ydata = this.Blok.YjsManager.getBlockById(block.id)?.get('data');
    const seenKeys = ydata instanceof YMap ? new Set<string>(ydata.keys()) : undefined;
    const seenNestedKeys = ydata instanceof YMap ? captureDataKeySnapshot(ydata) : undefined;
    // Read before the await: a move can land while save() runs, and a depth
    // saved under a list parent is still derived when the flush finds it at root.
    const derivedAtSave = this.derivedDataKeys(block);
    const savedData = await block.save();

    if (savedData === undefined) {
      return;
    }

    // Re-checked AFTER the await: `save()` may be asynchronous, and a peer's
    // update can land and rewrite this block's DOM while it is in flight. The
    // payload above was captured from the pre-rewrite DOM, so writing it now
    // would diff the peer's characters away — and the reconciler has already
    // replaced the DOM it came from, so replaying it later would too. The
    // block's own mutation record is the fresh path back. Only a rewrite of
    // THIS block counts: a paste's structural window opening mid-save must not
    // drop the text it just split.
    const rewriting = options?.heldUserEdit === true
      ? this.yjsSync.isRunningOperationBody
      : this.yjsSync.isSyncingFromYjs && this.yjsSync.isRewritingFromDocument(block);

    if (rewriting) {
      return;
    }

    // Stored as the Saver outputs it: save() reads the DOM, which may hold
    // derived markup (a rendered equation) the sanitizer reduces to its source.
    // Storing the DOM form makes every later rewrite of it diff the text.
    const [{ data }] = sanitizeBlocks(
      [{ tool: block.name, data: savedData.data }],
      () => block.tool.sanitizeConfig,
      this.config.sanitizer,
      options?.cleaner
    );
    const savedKeys = Object.keys(data);

    if (options?.normalize === 'record') {
      this.recordEmittedKeys(block, savedKeys);
      this.recordedDefaults.set(block.id, new Map(savedKeys
        .filter((key) => seenKeys !== undefined && !seenKeys.has(key))
        .map((key) => [key, JSON.stringify(data[key])])));
      // Stands in for the write-back the settling window waits for (see
      // `flushBlockDataWrites`), so the user's next edit is an undo step.
      this.yjsSync.settleMaterialization(block.id);

      return;
    }

    const flushOptions = { isMaterializing, savedKeys, seenKeys, seenNestedKeys, onlyMissingKeys: options?.normalize === 'missing', dropDerivedKeys: options?.normalize === 'all', derivedFrom: options?.derivedFrom, joinTypeStep: options?.joinTypeStep, joinStep: options?.joinStep, derivedAtSave };

    // Written now, not buffered: the buffer keeps only the newest flush
    // callback, so an untracked one would carry the user's buffered keystrokes
    // out of the undo stack. The write's own barrier drains those first.
    if (options?.normalize !== undefined) {
      this.flushBlockDataWrites(block, new Map(Object.entries(data)), flushOptions);

      return;
    }

    // The buffer keeps only the newest flush callback, so the stamp is owed per
    // block: a move coalesced with an edit of the same block still stamps.
    if (!isMaterializing && options?.nonEdit !== true) this.editsAwaitingFlush.add(block.id);

    this.Blok.YjsManager.enqueueBlockDataWrite(block.id, data, (entries) => {
      return this.flushBlockDataWrites(block, entries, flushOptions);
    }, pending);
  }

  /**
   * Flush body for coalesced block data writes.
   *
   * Only writes metadata (lastEditedAt / lastEditedBy) if at least one data field
   * actually changed. This preserves the invariant "no data change → no Yjs write →
   * no undo entry." Without this guard, a spurious metadata-only transaction lands
   * on the Yjs undo stack after every user operation, causing a single CMD+Z to pop
   * only the metadata entry instead of the actual data change.
   * This is the FULL-SAVE flush — `entries` come from `block.save()`, so the
   * saved key set is authoritative and a top-level key it no longer carries is
   * pruned from the document. The patch path (`BlockMutation.syncDataToYjs`)
   * must never prune: it receives a PARTIAL patch and would delete every key
   * the caller did not mention.
   * @param block - the block whose buffered writes are being flushed
   * @param entries - coalesced {key → latest value} data entries
   * @param options - how to flush
   * @param options.isMaterializing - the write belongs to the editor's own
   *   materialisation of the block, so it goes to the document WITHOUT
   *   becoming an undo step (see `BlockYjsSync.settlingBlocks`)
   * @param options.savedKeys - keys of the LATEST `block.save()`. The buffer
   *   coalesces by key, so a window that opened with a key the newest save no
   *   longer emits still carries it in `entries`; this set is the authority
   *   for both what to write and what to prune.
   * @param options.seenKeys - the keys the document held when that save was
   *   captured, or undefined when the block carried no data map yet. A key the
   *   document gained afterwards is a peer's, so the prune spares it.
   * @param options.seenNestedKeys - the same, per NESTED container: what each
   *   `Y.Map` inside the block's data held at that moment. A nested key the
   *   document gained afterwards is a peer's, so the deep assign spares it.
   * @param options.onlyMissingKeys - see `normalizeBlockData`
   * @param options.dropDerivedKeys - a whole normalise: prune derived keys too
   * @param options.derivedFrom - see `SyncBlockDataOptions.derivedFrom`
   * @param options.joinStep - see `SyncBlockDataOptions.joinStep`
   * @param options.derivedAtSave - keys that were derived when the save ran
   * @returns whether any Yjs write actually happened — the buffer skips its
   *   capture-clock rewind for a flush that wrote nothing (see BlockWriteBuffer).
   */
  private flushBlockDataWrites(
    block: Block,
    entries: ReadonlyMap<string, unknown>,
    options: {
      isMaterializing: boolean;
      savedKeys: readonly string[];
      seenKeys?: ReadonlySet<string>;
      seenNestedKeys?: DataKeySnapshot;
      onlyMissingKeys?: boolean;
      dropDerivedKeys?: boolean;
      derivedFrom?: readonly string[];
      joinTypeStep?: boolean;
      joinStep?: JoinedStep;
      derivedAtSave?: ReadonlySet<string>;
    }
  ): boolean {
    // Wrap data + metadata writes into a single Yjs transaction. Without this,
    // each updateBlockData / updateBlockMetadata call opens its own transaction
    // and fires a stack-item-added event, which runs caret capture that may
    // trigger stopCapturing() as a side effect — splitting a single logical
    // save across multiple undo groups (so a single CMD+Z only reverts the
    // metadata bump instead of the data change).
    const dataChangedRef = { value: false };

    // A list item structurally nested under another list item derives its
    // `depth` from the parentId chain (getStructuralListDepth), so persisting
    // depth to the CRDT is redundant — and harmful: the derived value lands as
    // a TRACKED write that pollutes the undo stack with a stray "depth-mirror"
    // entry a Cmd+Z would pop instead of the real structural move (the bug
    // behind "undo after Tab indentation restores original depth"). save()
    // still reports depth for the public output and reload re-derives it from
    // structure, so skipping the CRDT write is safe. Flat-carrier list items
    // (authored/drag-nested via data.depth with no LIST parent) keep depth as
    // their source of truth and are left untouched. Evaluated at FLUSH so a
    // Tab-nesting that happened mid-window uses the block's current parent.
    const derivedKeys = new Set([...this.derivedDataKeys(block), ...(options.derivedAtSave ?? [])]);

    // The prune must spare what the write loop deliberately skips, not merely
    // what save() omitted: deleting a derived key from the document is the same
    // depth bug approached from the other side.
    const keptKeys = new Set([...options.savedKeys, ...derivedKeys]);

    const documentData = this.Blok.YjsManager.getBlockById(block.id)?.get('data');
    const emitted = this.recordEmittedKeys(block, options.savedKeys);
    // A local step that set the block's type (a convert) still owns its defaults.
    const joinsStep = options.derivedFrom !== undefined || options.joinStep !== undefined;
    const plainWrite = !joinsStep && options.joinTypeStep !== true;
    const ownWrite = options.isMaterializing && plainWrite;
    const lacksKey = (key: string): boolean => !(documentData instanceof YMap && documentData.has(key));

    const write = (): void => {
      const heldDefaults: Array<[string, unknown]> = [];

      for (const [key, value] of entries) {
        if (derivedKeys.has(key) || !keptKeys.has(key)) {
          continue;
        }

        if (options.onlyMissingKeys === true && !lacksKey(key)) {
          continue;
        }

        // The editor's own write must not add a default to a block another
        // client authored: undo cannot take it back, and it races the author.
        if (ownWrite && lacksKey(key) && this.isRecordedDefault(block.id, key, value)) {
          continue;
        }

        if (!options.isMaterializing && plainWrite && lacksKey(key) && this.isFixedDefault(block, key, value)) {
          heldDefaults.push([key, value]);
          continue;
        }

        if (this.Blok.YjsManager.updateBlockData(block.id, key, value, options.seenNestedKeys)) {
          dataChangedRef.value = true;
        }
      }

      // A key this block's save() once emitted and now drops is the user
      // clearing it (a colour reset, a hidden caption), so it joins the edit.
      // Derived data drops it inside the step it joins: a failed upload taking
      // back the pick must net that step to nothing (see UndoHistory.changesNothing).
      if ((!options.isMaterializing || joinsStep) && options.seenKeys !== undefined) {
        const seenEmitted = new Set([...options.seenKeys].filter((key) => emitted.has(key)));

        if (this.Blok.YjsManager.pruneBlockData(block.id, keptKeys, seenEmitted)) {
          dataChangedRef.value = true;
        }
      }

      // Alone they are nobody's edit: opening a row or a code block reports a change too.
      if (dataChangedRef.value) {
        heldDefaults.forEach(([key, value]) => this.Blok.YjsManager.updateBlockData(block.id, key, value, options.seenNestedKeys));
      }

      // The editor's own write is not an edit.
      if (options.isMaterializing) {
        return;
      }

      const edited = this.editsAwaitingFlush.delete(block.id);

      if (dataChangedRef.value && edited) this.stampBlockEdit(block);
    };

    if (options.derivedFrom !== undefined) {
      this.Blok.YjsManager.transactIntoStepThatWrote(block.id, write, options.derivedFrom);
    } else if (options.joinStep !== undefined) {
      this.Blok.YjsManager.transactIntoStep(options.joinStep, write);
    } else if (options.joinTypeStep === true) {
      // A key a step deleted (block.update with null) and save() puts back joins that step.
      const written = [...entries.keys()].filter((key) => keptKeys.has(key) && !derivedKeys.has(key));

      this.Blok.YjsManager.transactIntoStepThatSetType(block.id, write, written);
    } else if (options.isMaterializing) {
      this.Blok.YjsManager.transactWithoutCapture(write);
    } else {
      this.Blok.YjsManager.transact(write);
    }

    // A key the tool's save() dropped — a transient import field, a legacy
    // `items` array, `checked` on an unordered list — must leave the document
    // too. Nothing else anywhere removes a top-level data key, so without this
    // the value survives every reload and the tool's own normalizer keeps
    // re-deriving from it.
    //
    // It is NORMALISATION, not an edit: the tool's save() never emitted the key,
    // so nobody typed it. Hence its own untracked transaction, outside `write`:
    //   - it must not bump lastEditedAt/lastEditedBy. A Tab on one list item
    //     flushes its parent too, and crediting that user with "last edited"
    //     on a sibling they never touched is wrong.
    //   - it must not become an undo step. The document is seeded verbatim from
    //     host-authored data, so the first flush of a block often prunes; landing
    //     that after a structural move let one Cmd+Z pop the normalisation and
    //     leave the move standing (the "undo after Tab indentation restores
    //     original depth" regression).
    // Untracked still writes to the document, so persistence is unchanged, and
    // `flushAll` is re-entrancy guarded so the nested flush here is a no-op.
    //
    // Only a key this save SAW is eligible: one that appeared after the capture
    // came from a peer, and deleting it would take their write off both sides.
    //
    // A whole normalise also drops a derived key the document was seeded with
    // (a nested list item loaded with `depth`). Kept, it goes stale the moment
    // the item leaves its list parent, and that later prune would be untracked,
    // so undoing the move could not bring it back.
    if (options.onlyMissingKeys !== true) {
      const pruneKeeps = options.dropDerivedKeys === true ? new Set(options.savedKeys.filter((key) => !derivedKeys.has(key))) : keptKeys;

      this.Blok.YjsManager.transactWithoutCapture(() => {
        this.Blok.YjsManager.pruneBlockData(block.id, pruneKeeps, options.seenKeys);
      });
    }

    // The write-back the settling window was waiting for has landed: close the
    // window now rather than at its timeout, so a user edit that follows in the
    // same window is tracked normally.
    if (options.isMaterializing) {
      this.yjsSync.settleMaterialization(block.id);
    }

    return dataChangedRef.value;
  }

  /**
   * Whether `value` is the default a record-only save of the block added for
   * `key` (see `recordedDefaults`).
   * @param blockId - id of the block
   * @param key - top-level data key
   * @param value - the value about to be written
   */
  private isRecordedDefault(blockId: string, key: string, value: unknown): boolean {
    const recorded = this.recordedDefaults.get(blockId)?.get(key);

    return recorded !== undefined && recorded === JSON.stringify(value);
  }

  /**
   * Whether `value` is a recorded default that every client fills in alike, so
   * the document can go without it. Text may be an id made up here (a column, a
   * cell's block) that other blocks point at, and held back it is lost. Only a
   * built-in tool's own text field is known to be none.
   * @param block - the saved block
   * @param key - top-level data key
   * @param value - the value about to be written
   */
  private isFixedDefault(block: Block, key: string, value: unknown): boolean {
    if (!this.isRecordedDefault(block.id, key, value)) {
      return false;
    }

    return typeof value === 'string'
      ? value === '' || runtimePartsOwnerOf(block.tool.toolClass) !== undefined
      : !holdsText(value);
  }

  /**
   * Add the keys a save() of `block` emitted to its record. A derived key
   * (see `flushBlockDataWrites`) was never the user's value, so dropping it
   * later is not the user's edit either.
   * @param block - the saved block
   * @param savedKeys - top-level keys of that save
   * @returns the block's record
   */
  private recordEmittedKeys(block: Block, savedKeys: readonly string[]): Set<string> {
    const emitted = this.emittedDataKeys.get(block) ?? new Set<string>();

    savedKeys.forEach((key) => emitted.add(key));
    this.derivedDataKeys(block).forEach((key) => emitted.delete(key));
    this.emittedDataKeys.set(block, emitted);

    return emitted;
  }

  /**
   * Keys save() reports that the block derives from the tree, not from its
   * own data. See `flushBlockDataWrites`.
   * @param block - the saved block
   */
  private derivedDataKeys(block: Block): Set<string> {
    return derivedDataKeys(block, this.repository);
  }
}
