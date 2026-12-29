/**
 * Shared contract between the BlockOperations coordinator and its focused
 * worker classes (BlockInsertion, BlockRemoval, BlockMutation).
 *
 * BlockOperations owns the mutable shared state (current block,
 * suppressStopCapturing), the navigation accessors and a few cross-cutting
 * helpers. The workers receive it as an `OperationsContext` so they can read
 * and mutate that shared state without each re-implementing it.
 */
import type { BlockOrigin, BlockToolData, BlokConfig } from '../../../../types';
import type { BlockMutationType } from '../../../../types/events/block';
import type { Block } from '../../block';
import type { BlokEventMap } from '../../events';
import type { EventsDispatcher } from '../../utils/events';
import type { Caret } from '../caret';
import type { I18n } from '../i18n';
import type { YjsManager } from '../yjs';
import type { BlockFactory } from './factory';
import type { BlockHierarchy } from './hierarchy';
import type { BlockRepository } from './repository';
import type { InsertBlockOptions, BlockMutationEventDetailWithoutTarget, BlocksStore } from './types';
import type { BlockYjsSync } from './yjs-sync';

/**
 * Dependencies needed by BlockOperations
 */
export interface BlockOperationsDependencies {
  /** Blok configuration */
  config: BlokConfig;
  /** YjsManager instance */
  YjsManager: YjsManager;
  /** Caret module */
  Caret: Caret;
  /** I18n module */
  I18n: I18n;
  /** Events dispatcher */
  eventsDispatcher: EventsDispatcher<BlokEventMap>;
  /** Runs inside the transaction of a changed data patch. */
  stampBlockEdit?: (blockId: string) => void;
  /** Whether `value` is a default this editor only recorded for a block another client authored. */
  isRecordedDefault?: (blockId: string, key: string, value: unknown) => boolean;
}

/**
 * Block mutation callback signature
 */
export type BlockDidMutated = <Type extends BlockMutationType>(
  mutationType: Type,
  block: Block,
  detailData: BlockMutationEventDetailWithoutTarget<Type>
) => Block;

/**
 * Surface the worker classes rely on. Implemented by BlockOperations.
 */
export interface OperationsContext {
  /** Required dependencies */
  readonly dependencies: BlockOperationsDependencies;
  /** BlockRepository for block lookups */
  readonly repository: BlockRepository;
  /** BlockFactory for creating blocks */
  readonly factory: BlockFactory;
  /** BlockHierarchy for parent/child operations */
  readonly hierarchy: BlockHierarchy;
  /** YjsSync instance (set after initialization) */
  readonly yjsSync: BlockYjsSync;
  /** Callback for block mutations */
  readonly blockDidMutated: BlockDidMutated;
  /**
   * Reparent that also writes the parent to the shared document (and into an
   * open move group). `hierarchy.setBlockParent` changes memory only.
   */
  readonly parentWriter: (block: Block, parentId: string | null) => void;
  /** {@link parentWriter} for siblings next to each other, in flat order. */
  readonly runParentWriter: (run: readonly Block[], parentId: string | null) => void;

  /** Current block index, read with no stopCapturing side effect. */
  readonly rawCurrentBlockIndex: number;

  /**
   * Current block index with stopCapturing side effect on change.
   */
  currentBlockIndexValue: number;

  /** Point the current block at a block, with no stopCapturing side effect. */
  setCurrentBlockRaw(block: Block | undefined): void;

  /** Ends the open undo step when the current block's index moved off `previousIndex`. */
  endUndoStepIfCurrentIndexChanged(previousIndex: number): void;

  /** Whether an atomic operation holds the undo step open. */
  readonly suppressStopCapturing: boolean;

  /** Hold the undo step open until the returned release runs. */
  holdStopCapturing(): () => void;

  /** Current block (undefined when no block is selected) */
  readonly currentBlock: Block | undefined;

  /** Insert a new block (delegated to BlockInsertion) */
  insert(options: InsertBlockOptions, blocksStore: BlocksStore): Block;

  /** Remove a block (delegated to BlockRemoval) */
  removeBlock(block: Block, addLastBlock: boolean, skipYjsSync: boolean, blocksStore: BlocksStore): Promise<void>;

  /** Replace a block with a new tool (delegated to BlockMutation) */
  replace(block: Block, newTool: string, data: BlockToolData, blocksStore: BlocksStore, origin?: BlockOrigin): Block;

  /**
   * Attach `newBlock` to the old parent in place of the old block id,
   * preserving the original position in the parent's contentIds[].
   */
  transferParentLinkToNewBlock(oldBlockId: string, newBlock: Block, oldParentId: string): void;

  /** Dev/test invariant gate run after each mutation */
  assertHierarchyInvariantInDev(context: string): void;
}
