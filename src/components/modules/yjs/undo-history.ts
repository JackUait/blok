import * as Y from 'yjs';

import { getCaretOffset, textOffsetOf } from '../../../components/utils/caret/index';
import { resolveCaretRange } from '../collaboration/caret-position';
import { applyDirectedSpanningSelection } from '../../selection/cross-block-range';
import { DATA_ATTR } from '../../constants/data-attributes';
import { forgetNoSelection, pageSelection, setSelectionAside } from '../../utils/page-selection';
import { selectOnly } from '../../utils/selected-blocks';
import { selectedChanges } from '../../utils/selected-changes';
import { restoreScroll, restoreScrollBeforePaint, scrollPlace, showCaret } from '../../utils/reveal-block';
import { AttributeWatch } from '../../utils/attribute-watch';
import { hiddenAncestors, hiddenAncestorsOnce, hiddenBlockCheck, isCollapsedContainer } from '../blockManager/new-block-placement';
import { carriesReadOnly, isBlockReadOnly } from '../../utils/read-only-blocks';
import type { BlokModules } from '../../../types-internal/blok-modules';
import type { Block } from '../../block';

import {
  blocksListedBy,
  dropPaddingOfRemovedColumn,
  type ColumnsLeft,
  gridWrapperItemOf,
  isCellBlockList,
  isEmptyParagraph,
  isGridCell,
  isGridEntry,
  isPaddingCell,
  namesOnlyPaddingCells,
} from './grid-padding';
import { CAPTURE_TIMEOUT_MS, TYPING_WINDOW_MS } from './serializer';
import { moveRuns } from './move-runs';
import { putBackOrder } from './put-back-order';
import type { BlockPlacement, CaretSnapshot, CaretHistoryEntry, MoveHistoryEntry, MoveReplayCallback, OutsideResult, OutsideStepEffects, RunReplayCallback, SingleMoveEntry, UndoScopeType } from './types';
import { structureStamp } from '../../utils/block-structure';
import { logLabeled } from '../../utils/logger';
import { replaceAll } from '../../../shared/large-arrays';

type StackItem = Y.UndoManager['undoStack'][number];

/**
 * How a user gesture starts: see {@link UndoHistory.beginGesture}.
 */
export type GestureKind = 'typing' | 'discrete' | 'split' | 'merge';

/** {@link UndoHistory} run keys; NUL keeps them apart from `blockId#index` and `value:` keys. */
const SPLIT_RUN = '\u0000split';
const MERGE_RUN = '\u0000merge';

/**
 * Stop Yjs from freeing a deleted item, as Y.UndoManager does for the items
 * its steps delete (yjs `keepItem`, which is not exported).
 * @param item - a deleted item a step may bring back
 */
const keepWithParents = (item: Y.Item | null): void => {
  if (item === null || item.keep) {
    return;
  }
  // eslint-disable-next-line no-param-reassign -- the flag lives on the item
  item.keep = true;
  keepWithParents(item.parent instanceof Y.AbstractType ? item.parent._item : null);
};

/**
 * @param set - a sorted delete set
 * @param taken - what to leave out of it
 * @returns the ranges of `set` that `taken` does not cover
 */
const withoutRanges = (set: StackItem['deletions'], taken: StackItem['deletions']): StackItem['deletions'] => {
  const rest = Y.createDeleteSet();

  set.clients.forEach((ranges, client) => {
    const holes = taken.clients.get(client) ?? [];
    const kept = holes.reduce((left, hole) => left.flatMap(({ clock, len }) => {
      const end = clock + len;
      const before = Math.min(end, hole.clock) - clock;
      const after = end - Math.max(clock, hole.clock + hole.len);

      return [
        ...(before > 0 ? [{ clock, len: before }] : []),
        ...(after > 0 ? [{ clock: end - after, len: after }] : []),
      ];
    }), ranges.map(({ clock, len }) => ({ clock, len })));

    if (kept.length > 0) {
      rest.clients.set(client, kept);
    }
  });

  return rest;
};

/** Whether this map entry holds a map, also once deleted. */
const isMapValue = (item: Y.Item | undefined): boolean =>
  (item?.content as { type?: unknown } | undefined)?.type instanceof Y.Map;

/**
 * @param item - a Y item
 * @returns whether it is a block's edit metadata (see DocumentStore.updateBlockMetadata)
 */
const isEditMetadata = (item: Y.Item): boolean =>
  (item.parentSub === 'lastEditedAt' || item.parentSub === 'lastEditedBy' || item.parentSub === 'lastEditedWith')
  // Not `get('data')`: a replay deletes the data before the block, and the answer must not change halfway.
  && item.parent instanceof Y.Map && isMapValue(item.parent._map.get('data'));

/**
 * @param a - a map entry
 * @param b - another map entry
 * @returns whether both hold the same plain value; a nested type never counts
 */
const sameValue = (a: Y.Item, b: Y.Item): boolean =>
  a.content instanceof Y.ContentAny && b.content instanceof Y.ContentAny
  && JSON.stringify(a.content.getContent()) === JSON.stringify(b.content.getContent());

/** One entry taken off the top of the undo stacks: its caret entry and its yjs item or move group. */
interface CaretStackTop {
  entry: CaretHistoryEntry | undefined;
  item?: StackItem;
  group?: MoveHistoryEntry;
}

/**
 * The state a move entry was last left in: where its block actually landed,
 * and which blocks existed at that moment.
 */
interface ReplayAnchor {
  placement: BlockPlacement | null;
  known: Set<string>;
}

/** What the newest yjs undo entry would create and bring back, by block id. */
interface PoppedEntryScan {
  born: Set<string>;
  resurrected: Set<string>;
  /** Existing blocks the entry moved: replaying it lists them where they were. */
  replaced: Set<string>;
  /** Every block the entry writes: its own key, a field below it, or its contentIds. */
  touched: Set<string>;
  /** The blocks whose `data` or `type` the entry writes. */
  dataWritten: Set<string>;
  /** The blocks that get back data the entry deleted. */
  dataRestored: Set<string>;
}

/** The step a gesture start closed, and where it ends on both stacks. */
export interface ClosedStep {
  /** The closed step when a write could still have joined it, else null. */
  open: StackItem | null;
  /** The undo stack's top right after the split. */
  top: StackItem | null;
  undoLength: number;
  caretLength: number;
}

interface StackItemEvent {
  type: 'undo' | 'redo';
  stackItem: StackItem;
  /** Every type the transaction changed, and each of their ancestors. */
  changedParentTypes: ReadonlyMap<unknown, unknown>;
}

/**
 * What a finished transaction inserted and deleted, as a stack item holds it.
 * Keeps the deleted content: yjs frees it when the transaction ends, and undo
 * needs it back.
 * @param transaction - the finished transaction
 */
const writtenBy = (transaction: Y.Transaction): Pick<StackItem, 'insertions' | 'deletions'> => {
  const insertions = Y.createDeleteSet();

  transaction.afterState.forEach((end, client) => {
    const start = transaction.beforeState.get(client) ?? 0;

    if (end > start) {
      insertions.clients.set(client, [{ clock: start, len: end - start }]);
    }
  });
  Y.iterateDeletedStructs(transaction, transaction.deleteSet, (struct) => {
    if (struct instanceof Y.Item) {
      keepWithParents(struct);
    }
  });

  return { insertions,
    deletions: transaction.deleteSet };
};

/**
 * A delete set that names exactly these items.
 * @param items - the items to name
 */
const deleteSetOf = (items: readonly Y.Item[]): StackItem['insertions'] => {
  const set = Y.createDeleteSet();

  items.forEach(({ id, length }) => {
    set.clients.set(id.client, [...(set.clients.get(id.client) ?? []), { clock: id.clock, len: length }]);
  });

  return set;
};

/**
 * UndoHistory manages all undo/redo state.
 *
 * Responsibilities:
 * - Wraps Yjs UndoManager for standard undo/redo
 * - Manages custom move history (Yjs UndoManager doesn't handle moves correctly)
 * - Tracks caret positions before/after undoable actions
 * - Groups typing into steps by the typing window
 */
interface ClockSpan { client: number; clock: number; length: number }

/**
 * Clock spans of a shared type's content items, deleted ones included: a
 * text edited in place keeps its own item in the map and changes these.
 * @param type - a Y.Text, Y.XmlText or Y.Array
 */
const contentSpans = (type: Y.AbstractType<unknown>): ClockSpan[] => {
  const spans: ClockSpan[] = [];
  // A loop, not recursion: a long edited text holds thousands of items.
  const cursor: { item: Y.Item | null } = { item: type._start };

  while (cursor.item !== null) {
    spans.push({ client: cursor.item.id.client, clock: cursor.item.id.clock, length: cursor.item.length });
    cursor.item = cursor.item.right;
  }

  return spans;
};

/**
 * Whether a delete set covers any clock of `span`. Yjs merges neighboring
 * items, so one item can hold clocks two steps wrote: test the whole range.
 * @param set - a step's insertions or deletions
 * @param span - the clocks to test
 */
const overlaps = (set: StackItem['insertions'], span: ClockSpan): boolean =>
  (set.clients.get(span.client) ?? []).some((range) => range.clock < span.clock + span.length && span.clock < range.clock + range.len);

export class UndoHistory {
  /**
   * Undo manager for history operations.
   *
   * Backed by a field rather than a readonly property because a lineage reset
   * swaps the whole Y.Doc: an UndoManager is bound to its scope's document at
   * construction, so it has to be rebuilt (see {@link rebindScope}).
   */
  private currentUndoManager: Y.UndoManager;

  /**
   * The blocks map of the tracked scope, or null when the scope has none (the
   * unit fixtures hand UndoHistory a bare array). The delete filter reads it to
   * tell which block an item belongs to; kept in sync by `createUndoManager`.
   */
  private blocksScope: Y.Map<Y.Map<unknown>> | null = null;

  /**
   * The root order array of the tracked scope, or null when the scope has none.
   * Read by {@link currentPlacement} to tell whether a recorded move is still
   * the last word on where a block sits; kept in sync by `createUndoManager`.
   */
  private rootOrderScope: Y.Array<string> | null = null;

  /**
   * The blocks the yjs entry currently being undone brought into being, as
   * collected by {@link scanTopEntry}. Empty outside an in-flight
   * undo or redo, so ordinary writes see no extra sparing.
   */
  private blocksBornInPoppedEntry = new Set<string>();

  /**
   * The blocks the entry being replayed moved, as collected by
   * {@link scanTopEntry}. Empty outside an in-flight undo or redo.
   */
  private blocksReplacedInPoppedEntry = new Set<string>();

  /**
   * The blocks the last replay moved back or rewrote, to show (lab 3 answer 4).
   * A block it brought back from a delete is not here: it returns hidden
   * where it was (sweep F).
   */
  private replayedBlocks: Set<string> | null = null;

  /**
   * Blocks the last replay moved or brought back. A child hidden under one
   * came along with it, so it does not open them.
   */
  private replayCarriers = new Set<string>();

  /**
   * What the stack item being replayed inserted. Null outside a replay.
   */
  private poppedInsertions: StackItem['insertions'] | null = null;

  /** For {@link dropPaddingOfRemovedColumn}: of this replay only. */
  private columnsLeft: ColumnsLeft = new Map();

  /**
   * Whether the in-flight replay spares the TEXT inside a block it spares, and
   * not just that block's structure. True for a redo, false for an undo.
   *
   * An undo unwinds what this editor did, down to the characters they typed
   * into a block a peer has since written in — that is the undo they asked
   * for. A redo RE-APPLIES an action, and when the action was a delete the
   * peer has made impossible, emptying the text out of a block that stays is
   * not a smaller version of removing it: it is content destroyed with no
   * gesture behind it. So a redo removes the block or does nothing, and the
   * entry stays on the stack (see {@link keepIfWaiting}).
   */
  private sparesTextOfBornBlocks = false;

  /**
   * The live undo manager. Callers MUST read it through this getter rather
   * than caching it — `rebindScope` replaces the instance.
   */
  public get undoManager(): Y.UndoManager {
    return this.currentUndoManager;
  }

  /**
   * Blok modules (for caret operations)
   */
  private blok: BlokModules;

  /**
   * Move history, kept apart from Y.UndoManager: to yjs a move is a
   * delete+insert, which undoes as a resurrection rather than a move. Each
   * entry is one group undone together.
   */
  private moveUndoStack: MoveHistoryEntry[] = [];

  /**
   * Custom move history stack for redo.
   */
  private moveRedoStack: MoveHistoryEntry[] = [];

  /**
   * Per move group, the blocks the user's own move left out of sight (dropped
   * onto a closed toggle). Redo puts them back out of sight: it does not
   * reveal what the user hid on purpose.
   */
  private landedHidden = new WeakMap<MoveHistoryEntry, ReadonlySet<string>>();

  /**
   * Where each recorded move left its block, and which blocks existed, the
   * last time the move was written or replayed. Keyed by the entry itself so
   * no shared type has to carry it. Read by {@link groupWasDisplacedSince};
   * written by {@link stampReplayAnchor}.
   */
  private readonly replayAnchors = new WeakMap<SingleMoveEntry, ReplayAnchor>();

  /**
   * Where each block a stack item deleted sat when it was deleted, read from
   * the order array before any later move could change the tombstone's
   * neighbours. See {@link putBackRestoredBlocks}.
   */
  private readonly deletedPlacements = new WeakMap<StackItem, Map<string, BlockPlacement>>();

  /**
   * Temporary buffer for collecting moves during a grouped operation.
   * When not null, moves are collected here instead of pushed to moveUndoStack.
   */
  private pendingMoveGroup: SingleMoveEntry[] | null = null;

  /**
   * Caret position history stack for undo.
   * Tracks caret position before/after each undoable action.
   */
  private caretUndoStack: CaretHistoryEntry[] = [];

  /**
   * Caret position history stack for redo.
   */
  private caretRedoStack: CaretHistoryEntry[] = [];

  private readonly stepTags = new WeakMap<CaretHistoryEntry, { actorId: string; sessionId: string }>();

  /** Steps that also changed another document (a drop into another page). Their undo and redo change it first. */
  private outsideSteps = new WeakMap<CaretHistoryEntry, OutsideStepEffects>();

  /** An outside effect is running: presses wait for it. */
  private outsideBusy = false;

  /** The outside effect has run: the walk applies this document's part. */
  private passOutside = false;
  private gestures = 0;

  /**
   * Pending caret snapshot captured before a change starts.
   * Used because Yjs 'stack-item-added' fires after the change.
   */
  private pendingCaretBefore: CaretSnapshot | null = null;

  /**
   * Flag indicating we have a pending caret snapshot.
   */
  private hasPendingCaret = false;

  /**
   * The caret entry recorded for each yjs stack item, by identity. One
   * `undo()` can pop SEVERAL items — yjs skips an item whose changes a peer
   * has since deleted and keeps popping until one performs a change — so
   * the caret stacks shed exactly the entries whose items left the yjs
   * stack, never "the top one".
   */
  private readonly entryByStackItem = new WeakMap<StackItem, CaretHistoryEntry>();

  /**
   * The item the in-flight undo/redo transaction added to the opposite yjs
   * stack; the caret entry carried across is keyed to it.
   */
  private replayStackItem: StackItem | null = null;

  /**
   * The popped item that actually changed the document during the in-flight
   * undo/redo — the one whose caret entry is worth restoring.
   */
  private poppedStackItem: StackItem | null = null;

  /**
   * For an entry a press reached past other entries to replay: the entries it
   * reached past. They stayed on the stack it left, so when it comes back to
   * that stack it goes under them (see {@link putBackUnderReachedPast}).
   */
  private readonly reachedPast = new WeakMap<CaretHistoryEntry, Set<CaretHistoryEntry>>();

  /**
   * Set when a press walked the whole undo stack and nothing could apply.
   * Any doc change clears it: the peer's content that blocked the stack may be gone.
   */
  private nothingUndoable = false;

  /** Stops the doc listeners set up by {@link watchDoc}. */
  private stopDocWatch: (() => void) | null = null;

  /**
   * The transaction whose `afterTransaction` is running. Yjs does not pass it
   * to `stack-item-updated`, and only its own deletes need a placement read.
   */
  private observedTransaction: Y.Transaction | null = null;

  /**
   * Flag to skip caret stack updates during explicit undo/redo operations.
   * When true, the stack-item-added listener won't modify caret stacks.
   */
  private isPerformingUndoRedo = false;

  /**
   * Set by the first {@link beginGesture}. From then on only a gesture start
   * (or the capture clock) closes a step, and {@link stopCapturing} only
   * flushes. Before it, stopCapturing still splits: code that drives the
   * editor with no user gesture keeps its old step boundaries.
   */
  private gesturesDriveSteps = false;

  /**
   * What the open step continues in: `blockId#inputIndex` of a typing run,
   * {@link SPLIT_RUN} or {@link MERGE_RUN}; null when nothing continues it.
   */
  private typingInputKey: string | null = null;

  /** When the open typing run's first key came (Date.now). */
  private typingRunStart = 0;

  /** A tracked value write is about to open a step; see {@link CaretHistoryEntry.outsideEditor}. */
  private pendingValueWrite = false;

  /** True from a gesture start until the end of its task (microtasks included). */
  private gestureTaskOpen = false;

  /** Nesting depth of {@link holdCapture}. */
  private captureHolds = 0;

  /**
   * A held step whose caret-after is taken at the end of the task instead of
   * on every write; see {@link deferHeldAfter}.
   */
  private heldAfterEntry: CaretHistoryEntry | null = null;

  /** Where the step the last gesture start closed ends; see {@link landLateWrite}. */
  private lastClosedStep: ClosedStep | null = null;

  /** The step {@link insertStepUnder} made for a closed step that was not open. */
  private readonly stepUnderGesture = new WeakMap<ClosedStep, StackItem>();

  /**
   * Nesting depth of {@link addToStepThatWrote}. While above 0 nothing may
   * open a step or reopen the newest one: a derived write leaves the stack as it was.
   */
  private joiningDepth = 0;

  /**
   * One live write per step that proves undoing it changes something. A paste
   * or a copy lands one derived write per block, and each asks again.
   */
  private readonly liveWriteOf = new WeakMap<StackItem, Y.ID>();

  /** The step {@link joinStepThatWrote} is adding a write to right now. */
  private stepBeingJoined: StackItem | undefined = undefined;

  /**
   * The caret entry recorded since the last gesture start. The next gesture
   * start sets its `after`: the caret is still where this gesture left it.
   */
  private openEntry: CaretHistoryEntry | null = null;

  /** Whether the page had a comment thread, as of a structure stamp. */
  private annotationsSeen: { stamp: number | null; hasAny: boolean } | null = null;

  /** Watches the redactor for `toolSelection` marks. See {@link hasToolSelectionMark}. */
  private toolMarks: AttributeWatch | null = null;

  /** Set when an undo/redo placed a caret, for {@link restoreScrollIfJumped} to reveal. */
  private caretJustRestored = false;
  /** The selection live at the undo press in progress. */
  private selectionAtUndoPress: CaretSnapshot | null = null;
  /** The undo in progress came from a key press, not an API call. */
  private undoIsKeyPress = false;

  /**
   * The scroll place may go back with the next paint. Only for a step no host heard of:
   * a host that scrolls after its own undo call must win.
   */
  private scrollMayWait = false;

  /** Puts back the browser selection that {@link putSelectionAside} took away. */
  private bringSelectionBack: (() => void) | null = null;
  /** A text caret was live at the redo press in progress. */
  private caretAtRedoPress = false;
  /** The caret the last undo or redo restored, until the next gesture. */
  private restoredCaret: CaretSnapshot | null = null;

  /** The block selection the last rebuild left whole, and {@link selectedChanges} right after it. */
  private rebuiltSelection: { ids: readonly string[]; wanted: ReadonlySet<string>; changes: number } | null = null;
  /** A block's own control (a to-do checkbox) focused at the press in progress. */
  private controlAtPress: { control: HTMLElement; blockId: string } | null = null;
  /** The selection live when each step was last undone. Its redo restores it. */
  private readonly selectionAtUndo = new WeakMap<CaretHistoryEntry, CaretSnapshot | null>();
  /** Steps made from a block's own control (a to-do tick). Only these keep focus on it. */
  private readonly controlSteps = new WeakSet<CaretHistoryEntry>();
  /**
   * Steps last undone by a key press. Their redo restores nothing when that
   * press had nothing live (Notion U047). An API undo also reads null, and
   * its redo keeps the step's own caret.
   */
  private readonly undoneByKeyPress = new WeakSet<CaretHistoryEntry>();

  private readonly selectionChangeHandler = (): void => this.dropPendingCaretIfMoved();

  /**
   * The ONE placement callback replaying a recorded move step (parent
   * restore + position) during move-undo/move-redo.
   *
   * Must not record its own history entry — the call is part of replaying
   * an existing `SingleMoveEntry`. Set by YjsManager.
   */
  private placementCallback: MoveReplayCallback;

  /** Replays neighboring moves of a group in one write. See `setRunCallback`. */
  private runCallback: RunReplayCallback = () => false;

  /** Puts the holders of replayed moves at their places. See {@link setMoveSettler}. */
  private settleReplayedMoves: () => void = () => undefined;

  /**
   * Flush barrier for coalesced typing writes (see BlockWriteBuffer). Runs at
   * the START of stopCapturing/undo/redo so buffered writes join the capture
   * group being closed or unwound. Living here (not only on YjsManager) is
   * load-bearing: the typing window splits internally, and without the
   * flush-first ordering a 400ms trailing write could land AFTER the split
   * it belongs before.
   */
  private flushPendingWritesHook: () => void = () => {
    // No-op until YjsManager wires the write buffer.
  };

  /** Runs as a gesture starts, before it closes the open step. */
  private beforeGestureHook: () => void = () => undefined;

  constructor(
    scope: UndoScopeType[],
    blok: BlokModules
  ) {
    this.blok = blok;

    this.currentUndoManager = this.createUndoManager(scope);

    this.setupCaretTracking();
    this.setupDeletedPlacementTracking();
    document.addEventListener('selectionchange', this.selectionChangeHandler);

    // Placement callback will be set by YjsManager
    this.placementCallback = () => {
      // Placeholder, will be set by setPlacementCallback
    };
  }

  /**
   * Build an UndoManager over the given roots. One place, so the constructor
   * and {@link rebindScope} can never drift on captureTimeout / trackedOrigins.
   * @param scope - the shared types to track
   */
  private createUndoManager(scope: UndoScopeType[]): Y.UndoManager {
    // The blocks map is the first Y.Map of the scope (see DocumentStore.undoScope).
    this.blocksScope = scope.find((root): root is Y.Map<Y.Map<unknown>> => root instanceof Y.Map) ?? null;
    this.rootOrderScope = scope.find((root): root is Y.Array<string> => root instanceof Y.Array) ?? null;
    this.watchDoc(this.blocksScope?.doc ?? null);

    return new Y.UndoManager(scope, {
      captureTimeout: this.captureHolds > 0 ? Infinity : CAPTURE_TIMEOUT_MS,
      trackedOrigins: new Set(['local']),
      deleteFilter: (item) => {
        // Here and not in `mayUndoDelete`: that also answers read-only probes, and this writes.
        if (this.isOrderArray(item.parent)) {
          this.settleMixedOrderItem(item);
        }

        const mayDelete = this.mayUndoDelete(item);

        if (mayDelete) {
          this.deleteStandIns([
            ...blocksListedBy((item.content as { type?: unknown }).type),
            ...dropPaddingOfRemovedColumn(item, this.poppedInsertions, this.isFiller, this.columnsLeft),
          ]);
        }

        return mayDelete;
      },
    });
  }

  /**
   * Clear {@link nothingUndoable} on every change to `doc`.
   * @param doc - the doc the undo scope lives in
   */
  private watchDoc(doc: Y.Doc | null): void {
    this.stopDocWatch?.();
    this.stopDocWatch = null;

    if (doc === null) {
      return;
    }

    // A read-only transact (see `scanTopEntry`) changes nothing and must not clear it.
    const clear = (transaction: Y.Transaction): void => {
      if (transaction.changed.size > 0 || transaction.deleteSet.clients.size > 0) {
        this.nothingUndoable = false;
      }
    };

    // `beforeObserverCalls` fires before `afterTransaction` of the same transaction.
    const observe = (transaction: Y.Transaction): void => {
      this.observedTransaction = transaction;
    };
    const forget = (): void => {
      this.observedTransaction = null;
    };

    doc.on('afterTransaction', clear);
    doc.on('beforeObserverCalls', observe);
    doc.on('afterTransactionCleanup', forget);
    this.stopDocWatch = () => {
      doc.off('afterTransaction', clear);
      doc.off('beforeObserverCalls', observe);
      doc.off('afterTransactionCleanup', forget);
      this.observedTransaction = null;
    };
  }

  /**
   * Whether undo/redo may delete this item.
   *
   * Yjs undoes an insert by deleting the items it created — and deleting the
   * item that holds a block's Y.Map deletes EVERYTHING below it, including the
   * sentence a peer typed into that block after the insert. Undo must unwind
   * what the undoing person did, never what somebody else wrote, so an item is
   * spared when removing it would take a peer's live content with it:
   *
   * - the item's own value still holds a peer's content (the block map, its
   *   `data` map, the `Y.Text` a peer typed into);
   * - it is a block id inside an order array naming such a block — that id has
   *   no subtree of its own, and dropping it would leave the block unreachable,
   *   which is the same loss by another route;
   * - it is a structural key (`id`, `type`, `data`…) of such a block, whose
   *   loss would leave a husk no tool can render;
   * - it is anywhere inside a block THIS VERY ENTRY created and the filter
   *   is therefore sparing (see {@link isInsideBlockBornInPoppedEntry}).
   *
   * Everything else is deleted as before — including the undoing peer's own
   * characters inside a block a peer also typed in, so undoing your own typing
   * keeps working in a shared paragraph.
   *
   * Solo editing is untouched: every item then belongs to the local client, no
   * block is ever peer-occupied, and the filter always says yes.
   *
   * When this spares every item of a stack item, yjs's own loop moves on to the
   * next one — the same skip it already performs for an insertion a peer has
   * deleted (see {@link entryByStackItem}). One press then unwinds the newest
   * action that still CAN be unwound, which is preferable to destroying the
   * peer's writing.
   * @param item - the item yjs is about to delete while unwinding a stack item
   */
  private mayUndoDelete(item: Y.Item): boolean {
    if (this.blocksScope === null) {
      return true;
    }

    const wrapper = gridWrapperItemOf(item);

    if (wrapper !== null) {
      return this.mayUndoDelete(wrapper);
    }

    // Moving a block back takes nothing from it, whoever wrote it.
    if (this.onlyUnlistsMovedBlocks(item)) {
      return true;
    }

    if (this.isOrderArray(item.parent)) {
      const namesKeptBlock = item.content
        .getContent()
        .some((value) => typeof value === 'string' && this.blockHoldsPeerContent(value));

      if (namesKeptBlock) {
        return false;
      }

      // An id naming only blocks this same undo deletes must go with them,
      // even inside a spared container. Kept, it dangles here, and only the
      // peers drop it (`reconcileStructure` runs on remote updates), so the
      // docs disagree.
      if (this.namesOnlyBlocksThisUndoDeletes(item)) {
        return true;
      }
    }

    // A table cell's id of a kept block: dropped, the block is under the table
    // with no cell, and nothing shows it.
    if (isCellBlockList(item.parent) && item.content.getContent()
      .some((value) => typeof value === 'string' && this.blockHoldsPeerContent(value))) {
      return false;
    }

    // A kept grid row or cell keeps its own keys (`id`, its column order…):
    // without them it reads back as a husk, not a row.
    if (isGridEntry(item.parent) && this.holdsPeerItem(item.parent, new Set())) {
      return false;
    }

    const owner = this.blockOwningKey(item);

    if (owner !== null && this.blockHoldsPeerContent(owner)) {
      return false;
    }

    // Asked BEFORE the shared-type split: a spared block's `items` array, its
    // grid map and its Y.Text are fields of that block just as much as its
    // primitives are, and a shared type this editor alone wrote answers "no
    // peer item" — which would strip the list of a spared list block and leave
    // the grid without the `__order` that makes it readable at all.
    if (this.isInsideBlockBornInPoppedEntry(item)) {
      return false;
    }

    const value = (item.content as { type?: unknown }).type;

    if (!(value instanceof Y.AbstractType)) {
      return true;
    }

    return !this.holdsPeerItem(value, new Set());
  }

  /**
   * Whether deleting this item only undoes where a moved block sits: its id
   * in the order array it was moved into, or its new `parentId`. The same
   * replay lists it back where it was (see `replaced` in {@link scanTopEntry}).
   * @param item - the item yjs is about to delete
   */
  private onlyUnlistsMovedBlocks(item: Y.Item): boolean {
    const moved = this.blocksReplacedInPoppedEntry;

    if (moved.size === 0) {
      return false;
    }

    if (this.isOrderArray(item.parent)) {
      const ids = item.content.getContent();

      return ids.length > 0 && ids.every((id) => typeof id === 'string' && moved.has(id));
    }

    const owner = item.parentSub === 'parentId' ? this.blockOwningKey(item) : null;

    return owner !== null && moved.has(owner);
  }

  /**
   * Whether this id names a block the popped entry created and no peer wrote
   * in, so the same undo removes that block.
   * @param id - an entry of an order array
   */
  private undoDeletesBlock(id: unknown): boolean {
    return typeof id === 'string' && this.blocksBornInPoppedEntry.has(id) && !this.blockHoldsPeerContent(id);
  }

  /**
   * Whether every id in this order-array item names a block the same undo removes.
   * @param item - an order-array item yjs is about to delete
   */
  private namesOnlyBlocksThisUndoDeletes(item: Y.Item): boolean {
    const ids = item.content.getContent();

    return ids.length > 0 && ids.every((id) => this.undoDeletesBlock(id));
  }

  /**
   * A block a grid cell may list and still count as padding (see `grid-padding.ts`).
   * @param id - a block id a cell lists
   */
  private readonly isFiller = (id: string): boolean =>
    this.undoDeletesBlock(id) || isEmptyParagraph(this.blocksScope?.get(id));

  /**
   * A grid cell's `id` or `rowId`. A peer rewrites them when it pads or
   * re-keys a row; that names the cell, it is not content in it.
   * @param item - a live item of a shared type
   */
  private isCellIdentity(item: Y.Item): boolean {
    return (item.parentSub === 'id' || item.parentSub === 'rowId')
      && item.parent instanceof Y.Map && isGridCell(item.parent);
  }

  /**
   * Delete the empty paragraphs the cells this undo removes listed. Left
   * behind, they stay children of the table that no cell names.
   * Runs inside the undo's transaction, so the redo brings them back.
   * @param ids - block ids the removed cells listed
   */
  private deleteStandIns(ids: string[]): void {
    const blocks = this.blocksScope;

    if (blocks === null) {
      return;
    }

    const gone = new Map<Y.Array<unknown>, Set<string>>();

    new Set(ids).forEach((id) => {
      const block = blocks.get(id);

      // The undo deletes its own blocks itself.
      if (this.undoDeletesBlock(id) || !isEmptyParagraph(block)) {
        return;
      }

      const parentId = block?.get('parentId');
      const parent = typeof parentId === 'string' ? blocks.get(parentId) : undefined;
      const siblings: unknown = parent?.get('contentIds');

      if (siblings instanceof Y.Array) {
        gone.set(siblings, (gone.get(siblings) ?? new Set()).add(id));
      }
      blocks.delete(id);
    });

    // Once per list: a column's cells all stand in the one long list of the table.
    gone.forEach((dropped, siblings) => {
      siblings.toArray().flatMap((sibling, index) => (typeof sibling === 'string' && dropped.has(sibling) ? [index] : [])).reverse()
        .forEach((index) => siblings.delete(index, 1));
    });
  }

  /**
   * One push of several ids is one Yjs item, and the filter can only keep or
   * drop a whole item. When this undo deletes some of the named blocks and
   * keeps others, split the item so `item` keeps only its first id, and judge
   * and delete the other pieces here: yjs only asks about `item`.
   * Runs inside the undo's own transaction, so the deletes are broadcast and
   * land on the redo stack like the rest of the undo.
   * @param item - an order-array item yjs is about to delete
   */
  private settleMixedOrderItem(item: Y.Item): void {
    const ids = item.content.getContent();
    const doc = item.parent instanceof Y.AbstractType ? item.parent.doc : null;

    if (ids.length < 2 || this.blocksBornInPoppedEntry.size === 0 || doc === null) {
      return;
    }

    const goes = ids.map((id) => this.undoDeletesBlock(id));

    if (goes.every((verdict) => verdict === goes[0])) {
      return;
    }

    doc.transact((transaction) => {
      const pieces = ids.slice(1).map((_, index) =>
        Y.getItemCleanStart(transaction, Y.createID(item.id.client, item.id.clock + index + 1)));

      pieces.filter((piece) => this.mayUndoDelete(piece)).forEach((piece) => piece.delete(transaction));
      // Nested in the undo's own transaction, which already has this origin.
    }, this.currentUndoManager);
  }

  /**
   * Whether this item lives INSIDE a block that this undo both created and is
   * about to spare.
   *
   * Sparing the block and then emptying it out is the same loss by another
   * route: the image that keeps its caption and loses its `url`, the list that
   * keeps its style and loses every item, the table whose grid loses the
   * `__order` that makes it readable at all. So the whole subtree of a spared
   * block is spared — every depth, not just its map keys: a list's items are
   * ARRAY elements and a paragraph's words are TEXT characters, and neither
   * has a `parentSub` to be recognised by.
   *
   * Narrow by construction: `blocksBornInPoppedEntry` holds only the blocks
   * the popped entry itself put in the blocks map. A field written into a
   * block that already existed — a turn-into's `level`, an alignment, a
   * language switch — is not in it, so undoing your OWN change to a block a
   * peer writes in still removes exactly that change.
   * @param item - the item yjs is about to delete
   */
  private isInsideBlockBornInPoppedEntry(item: Y.Item): boolean {
    if (this.blocksBornInPoppedEntry.size === 0) {
      return false;
    }

    // The one thing an UNDO still takes out of a block it spares: the
    // characters this editor typed into it. A Y.Text merges per character, so
    // removing them is a true undo of this editor's typing and leaves the
    // peer's words untouched — see the last paragraph of `mayUndoDelete`. A
    // REDO has no such reading (see {@link sparesTextOfBornBlocks}).
    if (!this.sparesTextOfBornBlocks && item.parent instanceof Y.Text) {
      return false;
    }

    const owner = this.blockOwningNestedItem(item);

    return owner !== null && this.blocksBornInPoppedEntry.has(owner) && this.blockHoldsPeerContent(owner);
  }

  /**
   * The id of the block whose subtree holds this item BELOW the block's own
   * Y.Map (`data.url`, a list item, a character of a text). Null for a direct
   * block key — that is {@link blockOwningKey}'s answer — and for anything
   * outside a block.
   */
  private blockOwningNestedItem(item: Y.Item): string | null {
    if (!(item.parent instanceof Y.AbstractType)) {
      return null;
    }

    return this.blockOfOwningItem(item.parent._item, 0);
  }

  /**
   * Walk the chain of owning items up to the blocks map and name the block it
   * arrives at. `depth` counts the types crossed on the way, so a direct block
   * key (depth 0) answers null — see {@link blockOwningNestedItem}.
   * @param owner - the item holding the type the walk is currently inside
   * @param depth - how many types have been crossed so far
   */
  private blockOfOwningItem(owner: Y.Item | null, depth: number): string | null {
    if (owner === null || this.blocksScope === null) {
      return null;
    }

    if (owner.parent === this.blocksScope) {
      return depth > 0 ? owner.parentSub : null;
    }

    const next = owner.parent instanceof Y.AbstractType ? owner.parent._item : null;

    return this.blockOfOwningItem(next, depth + 1);
  }

  /**
   * The ids of the blocks the newest entry of `stack` BROUGHT INTO BEING —
   * the entry holds the item that put each of them in the blocks map.
   *
   * This is the context `mayUndoDelete` cannot see on its own: it is handed
   * one item at a time and has no way to tell a field written into a block
   * that already existed (a turn-into's `level`, an alignment the person set)
   * from a field that only exists because this very entry created the block
   * around it. The first must go when the entry is unwound; the second is part
   * of a block the filter is about to spare, so it has to stay.
   *
   * Read-only: the transaction exists because `iterateDeletedStructs` splits
   * items to address them, and it writes nothing, so yjs emits no update.
   */
  private scanTopEntry(stack: readonly StackItem[]): PoppedEntryScan {
    const top = stack[stack.length - 1];
    const blocks = this.blocksScope;
    const scan: PoppedEntryScan = { born: new Set<string>(),
      resurrected: new Set<string>(),
      replaced: new Set<string>(),
      touched: new Set<string>(),
      dataWritten: new Set<string>(),
      dataRestored: new Set<string>() };

    if (top === undefined || blocks === null || blocks.doc === null) {
      return scan;
    }

    // A block's OWN entry in the blocks map is the only item that makes it
    // exist, so an item with that parent names a block the entry created
    // (insertions) or removed (deletions).
    const collect = (into: Set<string>) => (struct: Y.AbstractStruct): void => {
      if (!(struct instanceof Y.Item)) {
        return;
      }
      if (struct.parent === blocks && struct.parentSub !== null) {
        into.add(struct.parentSub);
      }

      const owner = this.blockOwningKey(struct) ?? this.blockOwningNestedItem(struct);

      if (owner !== null) {
        scan.touched.add(owner);
      }

      const dataOwner = this.blockOwningDataItem(struct);

      if (dataOwner !== null) {
        scan.dataWritten.add(dataOwner);
      }
    };

    // A move takes a block's id out of one order array and puts it in another.
    // Replaying it swaps them back, so the block stays listed exactly once.
    // A listing a peer already removed (the peer moved it again) does not count.
    const listedNow = new Set<string>();
    const unlisted = new Set<string>();
    const collectListing = (into: Set<string>, liveOnly: boolean) => (struct: Y.AbstractStruct): void => {
      if (struct instanceof Y.Item && this.isOrderArray(struct.parent) && !(liveOnly && struct.deleted)) {
        struct.content.getContent().forEach((id) => typeof id === 'string' && into.add(id));
      }
    };

    blocks.doc.transact((transaction) => {
      Y.iterateDeletedStructs(transaction, top.insertions, collect(scan.born));
      Y.iterateDeletedStructs(transaction, top.deletions, collect(scan.resurrected));
      Y.iterateDeletedStructs(transaction, top.deletions, (struct) => {
        const owner = struct instanceof Y.Item ? this.blockOwningDataItem(struct) : null;

        if (owner !== null) {
          scan.dataRestored.add(owner);
        }
      });
      Y.iterateDeletedStructs(transaction, top.insertions, collectListing(listedNow, true));
      Y.iterateDeletedStructs(transaction, top.deletions, collectListing(unlisted, false));
    });

    unlisted.forEach((id) => {
      if (listedNow.has(id) && !scan.born.has(id) && !scan.resurrected.has(id)) {
        scan.replaced.add(id);
      }
    });

    return scan;
  }

  /**
   * Whether the entry must wait on its stack: it would resurrect a block beside
   * a spared one, or it writes a block that acts read-only now.
   * @param scan - the blocks the entry creates, removes and writes
   */
  private isRefused(scan: PoppedEntryScan): boolean {
    return this.wouldResurrectBesideASparedBlock(scan) || this.writesReadOnly(scan);
  }

  /**
   * Whether the entry writes a read-only block, or the data of a block whose
   * data is frozen. A block the entry created does not count: undoing it is a
   * delete, which frozen data allows.
   */
  private writesReadOnly(scan: PoppedEntryScan): boolean {
    const manager = this.blok?.BlockManager;

    return [...scan.touched].some((id) => this.isReadOnlyNow(id))
      || [...scan.dataWritten].some((id) => !scan.born.has(id) && manager?.getBlockById(id)?.toolDataReadOnly === true);
  }

  /**
   * The block whose `data` or `type` key holds this item, else null. Its
   * contentIds and parentId do not count: a frozen database still takes rows.
   * @param item - an item of the entry
   */
  private blockOwningDataItem(item: Y.Item): string | null {
    const blocks = this.blocksScope;
    const step = (cursor: Y.Item, seen: Set<Y.Item>): string | null => {
      const { parent } = cursor;

      if (!(parent instanceof Y.AbstractType) || parent === blocks || parent._item === null || seen.has(cursor)) {
        return null;
      }
      if (parent._item.parent === blocks) {
        return cursor.parentSub === 'data' || cursor.parentSub === 'type' ? parent._item.parentSub : null;
      }

      return step(parent._item, seen.add(cursor));
    };

    return blocks === null ? null : step(item, new Set());
  }

  /**
   * Whether a block acts read-only now (BlockTool.isReadOnly, here or above).
   * History recorded before the host denied an edit must not replay it, so such
   * an entry waits on its stack until the block opens again.
   * @param blockId - the block to check
   */
  private isReadOnlyNow(blockId: string | null): boolean {
    const manager = this.blok?.BlockManager;

    if (blockId === null || manager === undefined) {
      return false;
    }

    return isBlockReadOnly(manager.getBlockById(blockId), (id) => manager.getBlockById(id));
  }

  /**
   * Whether replaying a move group would place a block in or out of a
   * read-only block, or reparent one. A reorder beside one stays open, as a
   * drag past it does. A member whose placement does not change (a child
   * riding along with its parent) moves nothing.
   * @param group - the move group
   */
  private movesReadOnly(group: MoveHistoryEntry): boolean {
    const manager = this.blok?.BlockManager;
    const carries = (blockId: string): boolean =>
      manager !== undefined && carriesReadOnly(manager.getBlockById(blockId), (id) => manager.getBlockById(id));

    return group.some((move) => {
      const reparents = move.from.parentId !== move.to.parentId;

      if (!reparents && move.from.afterId === move.to.afterId) {
        return false;
      }

      return this.isReadOnlyNow(move.from.parentId) || this.isReadOnlyNow(move.to.parentId) || (reparents && carries(move.blockId));
    });
  }

  /** Whether an undo step waits only because it writes a block that is read-only now. */
  private holdsReadOnlyStep(): boolean {
    return this.walkOrder('undo').some(({ group, item }) => group !== undefined
      ? this.movesReadOnly(group)
      : item !== undefined && this.writesReadOnly(this.scanTopEntry([item])));
  }

  /**
   * Whether unwinding this entry would BRING A BLOCK BACK while leaving the
   * block that displaced it in place.
   *
   * An undo that only fails to remove things is survivable: the person sees
   * less of their action undone than they asked for, and every block on screen
   * is one that was already there. A replace gesture is one entry holding a
   * delete AND an insert, and when the peer writes into the inserted block the
   * insert half cannot be unwound — so the delete half alone resurrects the
   * block the gesture removed and the document ends up holding TWO copies of
   * the same idea, one of which nobody has seen since the gesture. That is
   * content APPEARING, which no undo should ever produce.
   *
   * So the line is not "all or nothing". Two spared inserts may still partly
   * apply (the block the peer never touched is still removed). Resurrection
   * and sparing are what must not co-occur, and when they would, the entry is
   * left alone — still on the stack, still undoable once the peer's content
   * is gone.
   * @param scan - the blocks the newest entry created and removed
   */
  private wouldResurrectBesideASparedBlock(scan: PoppedEntryScan): boolean {
    if (scan.resurrected.size === 0) {
      return false;
    }

    // A born block is spared for exactly one reason: a peer's content lives in
    // it (see `mayUndoDelete` via `blockOwningKey`).
    return [...scan.born].some((blockId) => this.blockHoldsPeerContent(blockId));
  }

  /**
   * Put back the stack item this press popped without applying, when it is
   * still waiting for its turn rather than spent.
   *
   * `Y.UndoManager.popStackItem` DISCARDS an item that applies nothing. Two
   * kinds of such item must survive, or an action is gone from the history
   * for good:
   * - one THE FILTER held back (see {@link wasBlockedBySparing}): it applies
   *   once the peer's content is gone;
   * - one this editor's own history shadows (see {@link isShadowed}): it
   *   applies once the entry that removed its content is replayed.
   *
   * Anything else is spent: a peer deleted everything it touched, and putting
   * it back would leave an entry no press can ever replay.
   *
   * Called BEFORE `settleReplayedEntries`, whose job is to shed the caret
   * entries of items that left the stack: an item put back keeps its caret
   * entry, because it is still an action awaiting its replay.
   * @param item - the one item the press showed yjs
   * @param stack - the live stack it was popped from
   * @param shadowers - entries set aside above it, off every stack for now
   */
  private keepIfWaiting(item: StackItem | undefined, stack: StackItem[], shadowers: readonly StackItem[]): void {
    if (item === undefined || item === this.poppedStackItem || stack.includes(item)) {
      return;
    }
    if (this.wasBlockedBySparing(item) || this.isShadowed(item, shadowers)) {
      stack.push(item);
    }
  }

  /**
   * Whether something this item inserted is gone because an entry of this
   * editor's own history removed it (a replace that deleted the block it
   * typed in). Replaying that entry brings the content back.
   * @param stackItem - an item that applied nothing
   * @param shadowers - history entries off the stacks for now
   */
  private isShadowed(stackItem: StackItem, shadowers: readonly StackItem[]): boolean {
    const doc = this.blocksScope?.doc ?? null;

    if (doc === null) {
      return false;
    }

    const history = [...shadowers, ...this.undoManager.undoStack, ...this.undoManager.redoStack];
    const removed: Y.Item[] = [];

    doc.transact((transaction) => {
      Y.iterateDeletedStructs(transaction, stackItem.insertions, (struct) => {
        if (struct instanceof Y.Item && struct.deleted) {
          removed.push(struct);
        }
      });
    });

    return removed.some((struct) =>
      history.some((other) => other !== stackItem && Y.isDeleted(other.deletions, struct.id)));
  }

  /**
   * Whether this stack item performed nothing because THE FILTER held it back,
   * rather than because there was nothing left to hold back.
   *
   * The two look identical from outside `popStackItem` — both simply perform
   * no change — and they need opposite treatment, so they are told apart at
   * the source: an entry is blocked when it still has a LIVE item that
   * `mayUndoDelete` refuses. When every item it inserted is already deleted,
   * the peer took the content away and the entry is spent.
   * @param stackItem - an item this press popped without applying
   */
  private wasBlockedBySparing(stackItem: StackItem): boolean {
    const doc = this.blocksScope?.doc ?? null;

    if (doc === null) {
      return false;
    }

    const candidates: Y.Item[] = [];

    doc.transact((transaction) => {
      Y.iterateDeletedStructs(transaction, stackItem.insertions, (struct) => {
        // A redone item is addressed through its redo chain, which only yjs
        // can follow; leave it out rather than guess wrong.
        if (struct instanceof Y.Item && !struct.deleted && struct.redone === null) {
          candidates.push(struct);
        }
      });
    });

    return candidates.some((item) => !this.mayUndoDelete(item));
  }

  /**
   * Whether any block in a recorded move group has been moved AGAIN since the
   * group was recorded.
   *
   * A move entry records where the block was (`from`) and where this editor
   * put it (`to`). Replaying `from` is only "undo" while `to` is still true:
   * once the peer has moved that block somewhere else, `to` is stale and
   * replaying `from` does not reverse this editor's move — it overrules the
   * peer's, yanking a block out from under them.
   *
   * Checked for the WHOLE group before anything is replayed, not per entry as
   * the replay walks: a group's own replays shift the siblings of the entries
   * still to come, which would read as displacement and half-apply the group.
   *
   * Only a `to` whose anchors are both still in the doc can say anything. When
   * the recorded parent or sibling has since been DELETED, the block's
   * placement differs for a reason that is not a move, and the existing
   * degradation laws (append to the parent, keep the orphan) own that case.
   *
   * Blocks that did not exist when the group was recorded are INVISIBLE to the
   * comparison (see {@link replayAnchors}). A peer merely inserting a block
   * in front of the moved one changes which sibling it follows without moving
   * it; reading that as displacement refused a move-undo that was still this
   * editor's to reverse — and, because the refusal returns before the yjs
   * branch, wedged every earlier action behind it for the rest of the session.
   *
   * The anchor is where the block ACTUALLY landed ({@link stampReplayAnchor}),
   * not the recorded `from`/`to`. Inside a group of two or more moves each
   * entry's `from` is read just before its own write, so it describes the
   * half-applied document, not the one the group's undo restores: adopting
   * `p1` and `p2` under a heading records `p2` as following the heading,
   * because `p1` had already left. Comparing the redo against that read the
   * group's own undo as a peer move and refused every redo of it.
   * @param group - the move group about to be replayed
   * @param expected - the recorded placement to fall back on when the block
   *   was outside the document at the last stamp: `to` for an undo (where this
   *   editor put it), `from` for a redo (where the undo put it back)
   */
  private groupWasDisplacedSince(group: MoveHistoryEntry, expected: 'from' | 'to'): boolean {
    const placementOf = this.placementReader();

    return group.some((move) => {
      const stamped = this.replayAnchors.get(move);
      const anchor = stamped?.placement ?? move[expected];
      const placement = placementOf(move.blockId, stamped?.known ?? null);

      // Gone from the doc: nothing to reverse, and nothing to overrule.
      if (placement === null || !this.placementAnchorsExist(anchor)) {
        return false;
      }

      return placement.parentId !== anchor.parentId || placement.afterId !== anchor.afterId;
    });
  }

  /**
   * Record where every entry of a move group has just left its block, and
   * which blocks exist around it, so a later displacement test can tell "the
   * peer moved my block" from "the peer inserted one next to it".
   *
   * MUST run after the writes it describes — the original recording, an undo
   * replay and a redo replay all call it once the document already carries
   * their result.
   * @param group - the group whose entries to stamp
   */
  private stampReplayAnchor(group: MoveHistoryEntry): void {
    const known = new Set<string>(this.blocksScope === null ? [] : this.blocksScope.keys());
    const placementOf = this.placementReader();

    group.forEach((move) => this.replayAnchors.set(move, {
      placement: placementOf(move.blockId),
      known,
    }));
  }

  /**
   * Whether both anchors of a recorded placement are still in the doc. A null
   * anchor is the root / the first slot, which always is.
   */
  private placementAnchorsExist(placement: BlockPlacement): boolean {
    return [placement.parentId, placement.afterId].every(
      (id) => id === null || this.blocksScope?.get(id) instanceof Y.Map
    );
  }

  /**
   * Where a block sits right now: its parent and the sibling it follows.
   * Mirrors `DocumentStore.getPlacement` over the tracked scope, which is all
   * UndoHistory holds.
   * @param blockId - the block to locate
   * @param known - when given, only these ids may be reported as the preceding
   *   sibling; anything else in front of the block is skipped over as a block
   *   that did not exist when the caller's reference placement was recorded
   */
  private currentPlacement(blockId: string, known: Set<string> | null = null): BlockPlacement | null {
    return this.placementReader()(blockId, known);
  }

  /**
   * {@link currentPlacement} for many blocks: reads the order once. Valid until
   * the document changes.
   */
  private placementReader(): (blockId: string, known?: Set<string> | null) => BlockPlacement | null {
    const slots = new Map<string, { ids: string[]; index: number }>();

    this.orderArrays().forEach((order) => {
      const ids = order.toArray();

      ids.forEach((id, index) => {
        if (!slots.has(id)) {
          slots.set(id, { ids, index });
        }
      });
    });

    return (blockId, known = null) => {
      const block = this.blocksScope?.get(blockId);

      if (!(block instanceof Y.Map)) {
        return null;
      }

      const rawParentId = block.get('parentId');
      const parentId = typeof rawParentId === 'string' ? rawParentId : null;
      const slot = slots.get(blockId);

      if (slot === undefined || slot.index === 0) {
        return { parentId, afterId: null };
      }

      const before = slot.ids[slot.index - 1];
      const afterId = known === null || known.has(before)
        ? before
        : slot.ids.slice(0, slot.index).filter((id) => known.has(id)).at(-1) ?? null;

      return { parentId, afterId };
    };
  }

  /**
   * Every order array in the tracked scope: the root order plus each block's
   * `contentIds`.
   */
  private orderArrays(): Y.Array<string>[] {
    const arrays: Y.Array<string>[] = this.rootOrderScope === null ? [] : [this.rootOrderScope];

    this.blocksScope?.forEach((block) => {
      const contentIds = block instanceof Y.Map ? block.get('contentIds') : null;

      if (contentIds instanceof Y.Array) {
        arrays.push(contentIds as Y.Array<string>);
      }
    });

    return arrays;
  }

  /**
   * The id of the block whose own Y.Map holds this item as a direct key — the
   * block's entry in the blocks map counts as its own key. Null for anything
   * deeper (a `data` key, a character in a text) or outside a block.
   */
  private blockOwningKey(item: Y.Item): string | null {
    const blocks = this.blocksScope;
    const { parent } = item;

    if (parent === blocks) {
      return item.parentSub;
    }

    const owner = parent instanceof Y.Map ? parent._item : null;

    return owner !== null && owner.parent === blocks ? owner.parentSub : null;
  }

  /**
   * Whether `parent` is one of the arrays that carry block ids: the root order,
   * or a block's `contentIds`.
   */
  private isOrderArray(parent: Y.AbstractType<unknown> | Y.ID | null): boolean {
    if (!(parent instanceof Y.Array)) {
      return false;
    }

    const owner = parent._item;

    return owner === null || owner.parentSub === 'contentIds';
  }

  /**
   * Whether the block (or, through `contentIds`, one of its descendants) holds
   * live content authored by a client other than this document's own.
   * @param blockId - id of the block to inspect
   * @param visited - ids already inspected, so a cyclic contentIds cannot loop
   */
  private blockHoldsPeerContent(blockId: string, visited = new Set<string>()): boolean {
    const blocks = this.blocksScope;

    if (blocks === null || visited.has(blockId) || this.isAllOurs(blocks.doc)) {
      return false;
    }
    visited.add(blockId);

    const block = blocks.get(blockId);

    return block instanceof Y.Map && this.holdsPeerItem(block, visited);
  }

  /**
   * Whether this client wrote the whole document and it has no comment thread.
   * Then no block holds peer content, and a big block need not be searched once
   * for each item a replay takes out of it.
   */
  private isAllOurs(doc: Y.Doc | null): boolean {
    if (doc === null || Array.from(doc.store.clients.keys()).some((client) => client !== doc.clientID)) {
      return false;
    }

    const memory = this.blok?.BlockManager?.blocks ?? [];
    const stamp = structureStamp(memory);

    // An unregistered list reports no change, so it is read each time.
    if (stamp === null || this.annotationsSeen?.stamp !== stamp) {
      this.annotationsSeen = { stamp, hasAny: memory.some((block) => block.isAnnotation) };
    }

    return !this.annotationsSeen.hasAny;
  }

  /**
   * A comment thread (an `isAnnotation` block) this undo did not create. Its
   * writes are never captured, so undo could not bring it back: it counts as
   * content the undo must not take, the way a peer's does.
   * @param blockId - a child id from a `contentIds` array
   */
  private isUncapturedAnnotation(blockId: string): boolean {
    return !this.blocksBornInPoppedEntry.has(blockId)
      && this.blok?.BlockManager?.getBlockById(blockId)?.isAnnotation === true;
  }

  /**
   * Every item a shared type holds: its sequence chain (array elements, text
   * characters) plus its map entries, deleted ones included.
   */
  private itemsOf<T>(type: Y.AbstractType<T>): Y.Item[] {
    const items: Y.Item[] = [];
    const chain: Array<Y.Item | null> = [type._start];

    while (chain.length > 0) {
      const node = chain.pop() ?? null;

      if (node !== null) {
        items.push(node);
        chain.push(node.right);
      }
    }

    type._map.forEach((node) => items.push(node));

    return items;
  }

  /**
   * Walk one shared type's live items looking for a foreign author, following
   * nested types and the child blocks a `contentIds` array names.
   */
  private holdsPeerItem<T>(type: Y.AbstractType<T>, visited: Set<string>): boolean {
    const local = type.doc?.clientID;

    if (local === undefined) {
      return false;
    }

    // Child blocks live in the blocks map, not below this type: the ids in a
    // `contentIds` array are the only link, so they are followed.
    const namesChildBlocks = type instanceof Y.Array && (type._item?.parentSub === 'contentIds' || isCellBlockList(type));

    return this.itemsOf(type).some((node) => {
      // A deleted item's children are deleted with it, so nothing below it is
      // live content worth protecting.
      if (node.deleted) {
        return false;
      }

      if (node.id.client !== local) {
        return !isPaddingCell((node.content as { type?: unknown }).type, this.isFiller)
          && !namesOnlyPaddingCells(node, this.isFiller)
          && !this.isCellIdentity(node)
          // It stays after the peer took back what they typed.
          && !isEditMetadata(node);
      }

      const value = (node.content as { type?: unknown }).type;

      if (value instanceof Y.AbstractType) {
        return this.holdsPeerItem(value, visited);
      }

      if (namesChildBlocks) {
        return node.content
          .getContent()
          .some((childId) => typeof childId === 'string'
            // A moved child leaves this subtree in the same replay.
            && !this.blocksReplacedInPoppedEntry.has(childId)
            && (this.isUncapturedAnnotation(childId) || this.blockHoldsPeerContent(childId, visited)));
      }

      return false;
    });
  }

  /**
   * Rebuild the undo manager over a NEW document's roots (lineage reset).
   *
   * Deliberately does NOT call `clear()`: `Y.UndoManager.clear` transacts on its
   * document, and by the time this runs the old document is already destroyed.
   * The caller clears the history BEFORE the swap — see
   * `YjsManager.resetForRelineage`, whose step order this method depends on.
   *
   * Caret tracking is re-armed here because its listeners live on the manager
   * instance that is being replaced.
   * @param scope - the fresh document's shared types
   */
  public rebindScope(scope: UndoScopeType[]): void {
    this.currentUndoManager.destroy();
    this.currentUndoManager = this.createUndoManager(scope);

    this.setupCaretTracking();
    this.setupDeletedPlacementTracking();
  }

  /**
   * Set the placement callback used by move-undo/move-redo to replay
   * recorded moves. See `placementCallback`.
   */
  public setPlacementCallback(callback: MoveReplayCallback): void {
    this.placementCallback = callback;
  }

  /**
   * Set the callback that replays several moves of a group in one write.
   * @param callback - see {@link RunReplayCallback}
   */
  public setRunCallback(callback: RunReplayCallback): void {
    this.runCallback = callback;
  }

  /**
   * Set what runs after a replay and before its selection is restored, to put
   * the holders of the moves it replayed at their places.
   */
  public setMoveSettler(settle: () => void): void {
    this.settleReplayedMoves = settle;
  }

  /**
   * Set the Blok modules. Called when Blok modules are initialized.
   */
  public setBlok(blok: BlokModules): void {
    this.blok = blok;
  }

  /**
   * Set the flush barrier for coalesced typing writes.
   * See `flushPendingWritesHook`.
   */
  public setFlushPendingWritesHook(hook: () => void): void {
    this.flushPendingWritesHook = hook;
  }

  public setBeforeGestureHook(hook: () => void): void {
    this.beforeGestureHook = hook;
  }

  /**
   * Set up caret tracking via Yjs UndoManager events.
   * Captures caret position after each undoable change.
   */
  private setupCaretTracking(): void {
    this.undoManager.on('stack-item-added', (event: StackItemEvent) => {
      // Skip if we're in the middle of an explicit undo/redo operation.
      // During redo, Yjs fires stack-item-added with type='undo' which would
      // incorrectly add entries to our caret stack.
      if (this.isPerformingUndoRedo) {
        this.replayStackItem = event.stackItem;

        return;
      }

      if (event.type === 'undo') {
        // New undo entry was created - record caret positions
        const entry: CaretHistoryEntry = {
          before: this.pendingCaretBefore,
          after: this.captureCaretSnapshot(),
          kind: 'edit',
        };

        if (this.pendingValueWrite && this.liveCaretSnapshot() === null) {
          entry.outsideEditor = true;
        }

        if (this.focusedBlockControl() !== null) {
          this.controlSteps.add(entry);
        }

        this.entryByStackItem.set(event.stackItem, entry);
        this.caretUndoStack.push(entry);
        this.openEntry = entry;
        // Clear redo stack on new action (standard undo/redo behavior).
        // BOTH redo stacks, in lockstep: `redo()` reads the CARET stack to
        // decide whether the next redo is a move, so a move group left behind
        // here is unreachable — while `canRedo()` answers from the MOVE stack
        // and keeps saying yes. Only a new move ever cleared it, so the UI
        // advertised a redo that did nothing, indefinitely.
        this.caretRedoStack = [];
        this.moveRedoStack = [];

        // Defense-in-depth backstop for "redo caret does not catch up to the new
        // block". This listener runs mid-transaction, BEFORE a structural handler
        // (Enter split, paste, tool insert) calls Caret.setToBlock on the newly
        // created block — so `after` above still points at the original block.
        // Re-capture once the synchronous gesture has settled focus, making redo
        // land on the right block AUTOMATICALLY for every tool, instead of relying
        // on each handler to remember updateLastCaretAfterPosition() by hand.
        this.scheduleAfterSnapshotRefresh(entry);
      }
      this.resetPendingCaretState();
    });

    this.undoManager.on('stack-item-popped', (event: StackItemEvent) => {
      this.poppedStackItem = event.stackItem;
    });

    // Listen for stack-item-updated to update the 'after' position when changes
    // are merged into an existing stack item (due to captureTimeout batching).
    this.undoManager.on('stack-item-updated', (event: StackItemEvent) => {
      if (this.isPerformingUndoRedo) {
        return;
      }

      if (event.type === 'undo' && this.caretUndoStack.length > 0) {
        const lastEntry = this.caretUndoStack[this.caretUndoStack.length - 1];

        // Backfill the 'before' position if the initial capture failed
        // (e.g., for table cell paragraphs where the debounced selectionchange
        // hadn't set currentBlock yet when the first character was typed)
        if (lastEntry.before === null && this.pendingCaretBefore !== null) {
          lastEntry.before = this.pendingCaretBefore;
        }

        // Update the 'after' position of the most recent undo entry
        if (this.captureHolds > 0) {
          this.deferHeldAfter(lastEntry);
        } else {
          lastEntry.after = this.captureCaretSnapshot();
        }
        this.openEntry = lastEntry;
      }

      this.resetPendingCaretState();
    });
  }

  /**
   * Record, for every stack item, where the blocks it deleted sat. Runs for
   * the items a replay creates too: a redo deletes blocks as well.
   */
  private setupDeletedPlacementTracking(): void {
    const record = (event: StackItemEvent): void => {
      // A block delete always writes an order array. Typing never does, so
      // a keystroke costs no scan and no extra transaction.
      if ([...event.changedParentTypes.keys()].some((type) => type instanceof Y.AbstractType && this.isOrderArray(type))) {
        const transaction = this.observedTransaction;

        // Only this transaction's deletes: earlier ones of the step are recorded already,
        // and rescanning them made a long drag quadratic.
        this.recordDeletedPlacements(
          event.stackItem,
          transaction?.changedParentTypes === event.changedParentTypes ? transaction.deleteSet : event.stackItem.deletions
        );
      }
    };

    this.undoManager.on('stack-item-added', record);
    this.undoManager.on('stack-item-updated', record);
  }

  /**
   * Read each deleted block's parent and preceding sibling off its deleted
   * order-array item. Must run right after the delete: later moves insert new
   * items next to the tombstone and change what sits left of it.
   * @param stackItem - the item that just recorded a delete
   * @param deletes - the deletes to read: the ones the latest transaction added to the item
   */
  private recordDeletedPlacements(stackItem: StackItem, deletes: StackItem['deletions']): void {
    const blocks = this.blocksScope;

    if (blocks === null || blocks.doc === null) {
      return;
    }

    const deletedBlocks = new Set<string>();
    const orderItems: Y.Item[] = [];

    blocks.doc.transact((transaction) => {
      Y.iterateDeletedStructs(transaction, deletes, (struct) => {
        if (!(struct instanceof Y.Item)) {
          return;
        }
        if (struct.parent === blocks && struct.parentSub !== null) {
          deletedBlocks.add(struct.parentSub);
        } else if (this.isOrderArray(struct.parent)) {
          orderItems.push(struct);
        }
      });
    });

    const placements = this.deletedPlacements.get(stackItem) ?? new Map<string, BlockPlacement>();

    for (const item of orderItems) {
      const ids: unknown[] = item.content.getContent();
      const parentId = this.parentOfOrderArray(item.parent);

      ids.forEach((id, index) => {
        if (typeof id === 'string' && deletedBlocks.has(id) && !placements.has(id)) {
          const previous = ids[index - 1];

          placements.set(id, { parentId,
            afterId: typeof previous === 'string' ? previous : this.idLeftOf(item, stackItem) });
        }
      });
    }

    this.deletedPlacements.set(stackItem, placements);
  }

  /**
   * The block id right before a deleted order item: the nearest live item, or
   * one deleted by the same stack item (blocks deleted together keep their
   * order). Tombstones of earlier moves and deletes are skipped, and so are
   * items the same stack item inserted (a child lifted into the deleted
   * block's place): undo removes them again, so they cannot be an anchor.
   */
  private idLeftOf(item: Y.Item, stackItem: StackItem): string | null {
    const isSkipped = (left: Y.Item): boolean => Y.isDeleted(stackItem.insertions, left.id)
      || (left.deleted && !Y.isDeleted(stackItem.deletions, left.id));
    const cursor = { left: item.left };

    while (cursor.left !== null && isSkipped(cursor.left)) {
      cursor.left = cursor.left.left;
    }

    const last: unknown = cursor.left?.content.getContent().at(-1);

    return typeof last === 'string' ? last : null;
  }

  /**
   * The block whose `contentIds` is this order array, or null for the root.
   */
  private parentOfOrderArray(order: Y.AbstractType<unknown> | Y.ID | null): string | null {
    const owner = order instanceof Y.Array ? order._item : null;
    const block = owner?.parent instanceof Y.Map ? owner.parent._item : null;

    return block?.parentSub ?? null;
  }

  /**
   * Re-place one restored block, see {@link putBackRestoredBlocks}.
   * @returns whether the document changed
   */
  private putBackRestoredBlock(
    id: string,
    current: BlockPlacement | null,
    target: BlockPlacement | undefined,
    direction: 'undo' | 'redo'
  ): boolean {
    if (
      target !== undefined
      && current !== null
      && current.parentId === target.parentId
      && current.afterId !== target.afterId
      && this.placementAnchorsExist(target)
    ) {
      this.placementCallback(id, target, direction === 'undo' ? 'move-undo' : 'move-redo');

      return true;
    }

    return false;
  }

  /**
   * Put each block the replay brought back where it sat when it was deleted.
   *
   * Yjs restores a deleted id after its CURRENT left neighbour. A move writes
   * the moved id as a new item, and a move back to its old slot puts that new
   * item left of the tombstone, so the restored block lands after the moved
   * block instead of where it was. No insert index avoids this, so the block
   * is placed again from the placement read at delete time.
   *
   * The correction's items are merged into the stack item the replay just
   * created. Otherwise the opposite replay would delete the block but leave
   * the corrected id in the order array, and peers would receive it.
   *
   * Anchor law: acts only when the observed placement differs and both
   * recorded anchors still exist. Never changes the parent.
   * @param direction - the replay that just ran
   */
  private putBackRestoredBlocks(direction: 'undo' | 'redo'): void {
    const recorded = this.poppedStackItem === null ? undefined : this.deletedPlacements.get(this.poppedStackItem);
    const replayItem = this.replayStackItem;
    const doc = this.blocksScope?.doc ?? null;

    if (recorded === undefined || replayItem === null || doc === null) {
      return;
    }

    const transactions: Y.Transaction[] = [];
    const collect = (transaction: Y.Transaction): void => {
      transactions.push(transaction);
    };

    const reader = { placementOf: this.placementReader() };

    doc.on('afterTransaction', collect);
    try {
      for (const id of putBackOrder(recorded)) {
        const moved = this.putBackRestoredBlock(id, reader.placementOf(id), recorded.get(id), direction);

        reader.placementOf = moved ? this.placementReader() : reader.placementOf;
      }
    } finally {
      doc.off('afterTransaction', collect);
    }

    for (const transaction of transactions) {
      const insertions = Y.createDeleteSet();

      transaction.afterState.forEach((end, client) => {
        const start = transaction.beforeState.get(client) ?? 0;

        if (end > start) {
          insertions.clients.set(client, [{ clock: start,
            len: end - start }]);
        }
      });

      replayItem.insertions = Y.mergeDeleteSets([replayItem.insertions, insertions]);
      replayItem.deletions = Y.mergeDeleteSets([replayItem.deletions, transaction.deleteSet]);
    }
  }

  /**
   * Re-capture the "after" snapshot of a freshly recorded undo entry once the
   * current synchronous gesture has settled focus.
   *
   * Yjs fires `stack-item-added` mid-transaction, before control returns to the
   * handler that created the block and moved the caret into it. A microtask
   * drains after that handler completes (still before any user interaction or
   * undo/redo), so by then `Caret.setToBlock` has run and the live selection
   * reflects where the caret truly ended up. Updating the captured entry there
   * is what makes redo restore the caret to the new block for ANY tool — the
   * generalized form of the per-handler updateLastCaretAfterPosition() calls.
   *
   * The scheduled entry's identity is checked against the current top of the
   * stack so a later unrelated entry can't be clobbered if more changes land
   * before the drain.
   */
  private scheduleAfterSnapshotRefresh(entry: CaretHistoryEntry): void {
    queueMicrotask(() => {
      // Never fight an in-flight undo/redo (it owns caret restoration).
      if (this.isPerformingUndoRedo) {
        return;
      }

      // Only refresh while the scheduled entry is still the most recent one — if
      // another change (or a clear) landed before this microtask drained, leave
      // it alone rather than rewriting an unrelated entry.
      const lastIndex = this.caretUndoStack.length - 1;

      if (lastIndex < 0 || this.caretUndoStack[lastIndex] !== entry) {
        return;
      }

      const settled = this.captureCaretSnapshot();

      // Never downgrade a good snapshot to null if focus has since left every
      // block (e.g. moved to a toolbar control) by the time the microtask runs.
      if (settled !== null) {
        this.caretUndoStack[lastIndex].after = settled;
      }
    });
  }

  /**
   * Take a held step's caret-after once, when the task's writes are done.
   * Reading the selection right after a DOM change makes the browser lay out
   * the page again, so per-write reads made a "+" drag add each row of cells
   * dozens of layouts deep.
   * @param entry - the held step's entry
   */
  private deferHeldAfter(entry: CaretHistoryEntry): void {
    if (this.heldAfterEntry === entry) {
      return;
    }

    this.applyHeldAfter();
    this.heldAfterEntry = entry;
    queueMicrotask(() => this.applyHeldAfter());
  }

  /** Write the deferred caret-after now, before anything reads or replaces it. */
  private applyHeldAfter(): void {
    const entry = this.heldAfterEntry;

    if (entry === null) {
      return;
    }

    this.heldAfterEntry = null;

    if (!this.isPerformingUndoRedo) {
      entry.after = this.captureCaretSnapshot();
    }
  }

  /**
   * Run `fn` without leaving a caret mark behind. Writes mark the caret lazily
   * and only a new undo entry clears the mark, so a mark taken by an untracked
   * write would become the caret-before of the user's next, unrelated edit.
   * @param fn - untracked work
   */
  public withoutCaretMark(fn: () => void): void {
    const pending = this.pendingCaretBefore;
    const hasPending = this.hasPendingCaret;

    try {
      fn();
    } finally {
      this.pendingCaretBefore = pending;
      this.hasPendingCaret = hasPending;
    }
  }

  /**
   * Reset pending caret capture state.
   * Called after caret positions are recorded or when batching completes.
   */
  private resetPendingCaretState(): void {
    this.hasPendingCaret = false;
    this.pendingCaretBefore = null;
    this.pendingValueWrite = false;
  }

  public get gestureCount(): number {
    return this.gestures;
  }

  /**
   * Ties a step to an effect in another document. Undo and redo run that
   * effect first, then walk this document:
   * - `applied`: the walk follows. When it then cannot apply, the other effect
   *   puts the other document back.
   * - `gone` on undo: the other document no longer exists, so the walk
   *   follows alone; the blocks come back here.
   * - Otherwise the step leaves the stack unapplied, so the history moves on.
   *   Each document then holds the blocks once: an undo that cannot write the
   *   other page leaves them there, a redo that cannot leaves them here.
   * @param token - the step
   * @param effects - the other document's undo and redo
   */
  public bindOutsideStep(token: CaretHistoryEntry, effects: OutsideStepEffects): void {
    this.outsideSteps.set(token, effects);
  }

  /**
   * Runs the other document's half of a step, then this one's.
   * @param token - the step on top
   * @param direction - undo or redo
   * @param keyPress - the user pressed the undo key
   */
  private runOutside(token: CaretHistoryEntry, direction: 'undo' | 'redo', keyPress: boolean): void {
    const effects = this.outsideSteps.get(token);

    if (effects === undefined || this.outsideBusy) {
      return;
    }
    this.outsideBusy = true;
    void effects[direction]().catch((): OutsideResult => 'failed').then((result) => {
      this.outsideBusy = false;
      const walks = result === 'applied' || (direction === 'undo' && result === 'gone');

      if (!walks) {
        logLabeled(`The other page could not take the ${direction} (${result}); the step was dropped.`, 'warn');
        if (direction === 'undo') {
          this.discardUndoTop(token);
        } else {
          this.discardRedoTop(token);
        }

        return;
      }
      this.passOutside = true;
      const applied = ((): boolean => {
        try {
          return direction === 'undo' ? this.undoStep(token, keyPress) : this.redoStep(token);
        } finally {
          this.passOutside = false;
        }
      })();

      // No state may hold the blocks twice or nowhere.
      if (!applied && result === 'applied') {
        void (direction === 'undo' ? effects.redo() : effects.undo()).catch(() => 'failed');
      }
    });
  }

  /**
   * Forget a step on top of the undo stack without undoing it.
   * @param token - the step, only while it is on top
   */
  private discardUndoTop(token: CaretHistoryEntry): void {
    if (this.caretUndoStack.at(-1) !== token) {
      return;
    }
    if (token.kind === 'move') {
      this.caretUndoStack.pop();
      this.moveUndoStack.pop();

      return;
    }

    const item = this.undoManager.undoStack.at(-1);

    // Both go or neither, as in discardRedoTop.
    if (item === undefined || this.entryByStackItem.get(item) !== token) {
      return;
    }
    this.undoManager.undoStack.pop();
    this.caretUndoStack.pop();
  }

  public topUndoToken(): CaretHistoryEntry | undefined {
    return this.caretUndoStack.at(-1);
  }

  public topRedoToken(): CaretHistoryEntry | undefined {
    return this.caretRedoStack.at(-1);
  }

  public hasUndoToken(token: CaretHistoryEntry): boolean {
    return this.caretUndoStack.includes(token);
  }

  public tagTopUndo(tag: { actorId: string; sessionId: string }): void {
    const token = this.topUndoToken();

    if (token !== undefined) {
      this.stepTags.set(token, tag);
    }
  }

  public tagOf(token: CaretHistoryEntry | undefined): { actorId: string; sessionId: string } | undefined {
    return token === undefined ? undefined : this.stepTags.get(token);
  }

  public mergeTopUndoSteps(
    previous: CaretHistoryEntry,
    current: CaretHistoryEntry,
    expected: { actorId: string; sessionId: string; gestureCount: number }
  ): boolean {
    const { undoManager } = this;
    const olderItem = undoManager.undoStack.at(-2);
    const newerItem = undoManager.undoStack.at(-1);
    const olderEntry = this.caretUndoStack.at(-2);

    if (previous === current || previous.kind !== 'edit' || current.kind !== 'edit'
      || olderEntry !== previous || this.caretUndoStack.at(-1) !== current
      || olderItem === undefined || newerItem === undefined
      || this.entryByStackItem.get(olderItem) !== previous || this.entryByStackItem.get(newerItem) !== current
      || this.gestures !== expected.gestureCount
      || this.isPerformingUndoRedo || undoManager.undoing || undoManager.redoing
      || this.captureHolds > 0 || this.joiningDepth > 0 || this.pendingMoveGroup !== null
      || undoManager.doc._transaction !== null) {
      return false;
    }

    if ([previous, current].some(entry => {
      const tag = this.stepTags.get(entry);

      return tag?.actorId !== expected.actorId || tag.sessionId !== expected.sessionId;
    })) {
      return false;
    }

    const insertions = Y.mergeDeleteSets([olderItem.insertions, newerItem.insertions]);
    const deletions = Y.mergeDeleteSets([olderItem.deletions, newerItem.deletions]);
    const placements = new Map(this.deletedPlacements.get(olderItem));

    for (const [id, placement] of this.deletedPlacements.get(newerItem) ?? []) {
      if (!placements.has(id)) {
        placements.set(id, placement);
      }
    }

    olderItem.insertions = insertions;
    olderItem.deletions = deletions;
    this.applyHeldAfter();
    olderEntry.after = current.after;
    this.deletedPlacements.set(olderItem, placements);
    // Clearing the retired item would free deletions the survivor still needs.
    undoManager.undoStack.pop();
    this.caretUndoStack.pop();
    this.entryByStackItem.delete(newerItem);
    this.deletedPlacements.delete(newerItem);
    this.stepTags.delete(current);
    this.reachedPast.delete(current);
    if (this.openEntry === current) {
      this.openEntry = previous;
    }
    undoManager.stopCapturing();

    return true;
  }

  /**
   * @param token - the step to undo, only while it is on top
   * @param userPress - the user's own undo control (the Trash toast's Restore), so its redo treats it like the key
   */
  public undoStep(token: CaretHistoryEntry, userPress = false): boolean {
    const wasUndone = this.caretRedoStack.includes(token);

    this.undo(token, userPress);

    return !wasUndone && this.caretRedoStack.includes(token);
  }

  /**
   * Forget a step that was just undone and must not come back by redo (an
   * agent batch rolled back after a failure).
   * @param token - the step, only while it is on top of the redo stack
   */
  public discardRedoTop(token: CaretHistoryEntry): void {
    if (this.caretRedoStack.at(-1) !== token) {
      return;
    }
    if (token.kind === 'move') {
      this.caretRedoStack.pop();
      this.moveRedoStack.pop();

      return;
    }

    const item = this.undoManager.redoStack.at(-1);

    // Both go or neither: a yjs redo item left without its caret entry is
    // replayed by the next redo as if it were not a step of ours.
    if (item === undefined || this.entryByStackItem.get(item) !== token) {
      return;
    }
    this.undoManager.redoStack.pop();
    this.caretRedoStack.pop();
  }

  public redoStep(token: CaretHistoryEntry): boolean {
    const wasRedone = this.caretUndoStack.includes(token);

    this.redo(token);

    return !wasRedone && this.caretUndoStack.includes(token);
  }

  private isTopStep(direction: 'undo' | 'redo', token: CaretHistoryEntry): boolean {
    const carets = direction === 'undo' ? this.caretUndoStack : this.caretRedoStack;
    const items = direction === 'undo' ? this.undoManager.undoStack : this.undoManager.redoStack;
    const item = items.at(-1);

    return carets.at(-1) === token &&
      (token.kind === 'move' || (item !== undefined && this.entryByStackItem.get(item) === token));
  }

  /**
   * Undo the newest action that can apply.
   *
   * Blok walks the history itself, one entry at a time, in the order of the
   * caret stack (so moves and yjs edits unwind reverse-chronologically). yjs
   * only ever sees the one item Blok has checked (see `replayTrackedEntry`):
   * its own walk would pass over entries Blok must keep or refuse.
   *
   * Each entry that cannot apply is handled so no press loses, reorders or
   * half-applies history:
   * - a move the peer overruled, a refused yjs item (see
   *   {@link wouldResurrectBesideASparedBlock}) and an item that is waiting
   *   (see {@link keepIfWaiting}) are set aside, and go back in their order
   *   with their caret entries once the press is over;
   * - a spent item leaves the history.
   *
   * When nothing applies, `canUndo()` says so until the doc changes.
   * @param expectedToken - undo only this step, when it is on top
   * @param keyPress - the user pressed the undo key
   * @returns whether a step applied
   */
  public undo(expectedToken?: CaretHistoryEntry, keyPress = false): boolean {
    // Land buffered typing writes first so they are part of the group we pop.
    this.flushPendingWritesHook();
    this.applyHeldAfter();
    if (expectedToken !== undefined && !this.isTopStep('undo', expectedToken)) {
      return false;
    }

    const outsideTop = expectedToken ?? this.caretUndoStack.at(-1);

    if (!this.passOutside && outsideTop !== undefined && this.outsideSteps.has(outsideTop)) {
      this.runOutside(outsideTop, 'undo', keyPress);

      return true;
    }

    this.replayedBlocks = null;
    // Before the replay moves it.
    this.selectionAtUndoPress = this.liveCaretSnapshot();
    this.undoIsKeyPress = keyPress;
    this.scrollMayWait = keyPress;
    this.controlAtPress = this.focusedBlockControl();

    // Save scroll position before DOM manipulation. Removing focused elements
    // from the DOM (e.g., undoing an Enter in a table cell removes cell paragraph
    // blocks) can cause the browser to scroll to the top. We restore scroll after
    // caret restoration to catch cases where the referenced block no longer exists.
    const savedScrollY = scrollPlace();
    const setAside: CaretStackTop[] = [];
    const carriedBefore = this.caretRedoStack.at(-1);
    const applied = ((): boolean => {
      try {
        return expectedToken === undefined
          ? this.undoFirstThatApplies(setAside)
          : this.undoTopIfItApplies(setAside);
      } finally {
        [...setAside].reverse().forEach((top) => this.putUndoTopBack(top));
      }
    })();
    const carried = this.caretRedoStack.at(-1);

    if (applied && setAside.length > 0 && carried !== undefined && carried !== carriedBefore) {
      this.noteReachedPast(carried, setAside);
    }
    // A step held back by a read-only block can apply once the host opens it,
    // which is no doc change, so it must not mark the history as stuck.
    if (!applied && expectedToken === undefined && !this.holdsReadOnlyStep()) {
      this.nothingUndoable = true;
    }
    this.selectionAtUndoPress = null;
    this.undoIsKeyPress = false;
    this.leaveSelection();
    this.restoreScrollIfJumped(savedScrollY);

    return applied;
  }

  /**
   * Before a replay that ends with blocks selected: drops the browser selection
   * while the page is still laid out.
   * @param entry - the step to replay
   * @param position - the end of the step it goes to
   */
  private putSelectionAside(entry: CaretHistoryEntry | undefined, position: 'before' | 'after'): void {
    if (entry === undefined || entry.outsideEditor === true || this.controlAtPress !== null || this.bringSelectionBack !== null) {
      return;
    }
    const target = position === 'before'
      ? UndoHistory.undoSelection(entry)
      : this.selectionAtUndo.get(entry) ?? entry.after ?? entry.before;

    // One block keeps the range: selecting it saves the caret to come back to.
    if (target?.blocks !== undefined && target.blocks.length > 1) {
      this.bringSelectionBack = setSelectionAside();
    }
  }

  /** The press is over. The host may select something right after it, and ask in the same task. */
  private leaveSelection(): void {
    this.settleSelectionAside();
    forgetNoSelection();
  }

  /** After the replay: a step that selected no blocks after all leaves the browser selection as it was. */
  private settleSelectionAside(): void {
    const bringBack = this.bringSelectionBack;

    this.bringSelectionBack = null;
    if (bringBack !== null && !this.blok?.BlockSelection?.anyBlockSelected) {
      bringBack();
    }
  }

  /**
   * Undo the newest entry that applies, setting aside each one that must stay.
   * @param setAside - collects the entries set aside, newest first
   * @returns whether an entry applied
   */
  private undoFirstThatApplies(setAside: CaretStackTop[]): boolean {
    while (this.caretUndoStack.length > 0 || this.undoManager.undoStack.length > 0) {
      if (this.undoTopIfItApplies(setAside)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Undo the top entry if it applies. Otherwise set it aside, or let it leave
   * the history when it is spent.
   * @param setAside - collects the entries set aside, newest first
   * @returns whether it applied
   */
  private undoTopIfItApplies(setAside: CaretStackTop[]): boolean {
    if (this.caretUndoStack.at(-1)?.kind === 'move') {
      const group = this.moveUndoStack.at(-1);

      // A move the peer has since overruled is no longer ours to reverse —
      // see `groupWasDisplacedSince`.
      if (group !== undefined && group.length > 0 && !this.groupWasDisplacedSince(group, 'to') && !this.movesReadOnly(group)) {
        this.undoMoveGroup();

        return true;
      }
      setAside.push(this.takeUndoTop());

      return false;
    }

    const item = this.undoManager.undoStack.at(-1);

    if (item !== undefined && this.topStackItemIsRefused('undo')) {
      setAside.push(this.takeUndoTop());

      return false;
    }

    this.putSelectionAside(this.caretUndoStack.at(-1), 'before');
    const caretEntry = this.replayTrackedEntry('undo', setAside.flatMap((top) => top.item ?? []));

    // No item: the caret entries left have none either. The replay shed them
    // and carries the newest, whose caret the press still restores. Counted
    // as applied so the press does not mark the history as stuck.
    if (this.poppedStackItem !== null || item === undefined) {
      this.pushCaretAndRestore(caretEntry, this.caretRedoStack, 'before');
      this.putBackUnderReachedPast(caretEntry, this.caretRedoStack, this.undoManager.redoStack, this.moveRedoStack);

      return true;
    }
    // Waiting: it is back on top. Spent: it left the history.
    if (this.undoManager.undoStack.at(-1) === item) {
      setAside.push(this.takeUndoTop());
    }

    return false;
  }

  /**
   * Replays a move group: each run of neighbors in one write when it can be,
   * else each move by its full placement through the one placement callback.
   * @param group - the recorded moves
   * @param origin - the direction
   */
  private replayMoveGroup(group: MoveHistoryEntry, origin: 'move-undo' | 'move-redo'): void {
    moveRuns(group, origin === 'move-undo' ? 'from' : 'to').forEach(({ moves, ids, placement }) => {
      if (group.length === 1 || !this.runCallback(ids, placement, origin)) {
        moves.forEach((move) => this.placementCallback(move.blockId, move.placement, origin));
      }
    });
  }

  /** Reverse the top move group, newest move first. */
  private undoMoveGroup(): void {
    const group = this.moveUndoStack.pop() ?? [];

    this.moveRedoStack.push(group);

    this.putSelectionAside(this.caretUndoStack.at(-1), 'before');
    this.replayMoveGroup(group, 'move-undo');
    this.replayedBlocks = new Set(group.map((move) => move.blockId));
    this.replayCarriers = this.replayedBlocks;

    // The group now waits on the redo stack: its next displacement test reads
    // placement over the blocks that exist AFTER this replay.
    this.stampReplayAnchor(group);

    const caretEntry = this.caretUndoStack.pop();

    this.pushCaretAndRestore(caretEntry, this.caretRedoStack, 'before');
    this.putBackUnderReachedPast(caretEntry, this.caretRedoStack, this.undoManager.redoStack, this.moveRedoStack);
  }

  /**
   * Replay the top yjs stack item in either direction, with the peer-safety
   * guards BOTH directions need.
   *
   * yjs sees that one item only: `popStackItem` pops until one item applies
   * and drops every item it passes, so with more in view it would replay an
   * entry Blok never checked — half-apply a refused replace, undo an older
   * step and lose the one between, redo a later step first.
   *
   * Redo is the undo of an undo: the item it pops carries the same insertions
   * and deletions, so a peer writing into a block the redo would remove blocks
   * it exactly as it blocks an undo. Every guard therefore lives here:
   * - `blocksBornInPoppedEntry`, so a spared block keeps its own fields;
   * - `keepIfWaiting`, so an action that applied nothing and may apply later
   *   stays on the stack instead of being thrown away.
   *
   * The resurrection scan (so a replace is never half-applied) is the
   * caller's: it decides whether to replay at all.
   * @param direction - which stack to pop from
   * @param shadowers - entries set aside above the item, off every stack for now
   * @returns the caret entry to carry to the opposite stack: the replayed
   *   item's, or when nothing applied the newest one shed
   */
  private replayTrackedEntry(direction: 'undo' | 'redo', shadowers: readonly StackItem[] = []): CaretHistoryEntry | undefined {
    const stackOf = (): StackItem[] =>
      direction === 'undo' ? this.undoManager.undoStack : this.undoManager.redoStack;
    const scan = this.scanTopEntry(stackOf());
    const hidden = stackOf().splice(0, stackOf().length - 1);
    const item = stackOf().at(-1);

    this.blocksBornInPoppedEntry = scan.born;
    this.blocksReplacedInPoppedEntry = scan.replaced;
    this.replayedBlocks = new Set([...scan.dataWritten, ...scan.replaced].filter((id) => !scan.born.has(id) && !scan.resurrected.has(id)));
    this.replayCarriers = new Set([...scan.replaced, ...scan.resurrected]);
    this.poppedInsertions = item?.insertions ?? null;
    this.sparesTextOfBornBlocks = direction === 'redo';
    const insertions = item?.insertions;
    // As insertions, yjs deletes the live ones in this same replay, so the opposite step
    // brings them back, and lets the deleted ones not stand in the way of what it brings back.
    const joined = item === undefined ? [] : [...this.pageKeysToEmpty(item), ...this.inTheWayOf(item)];

    if (item !== undefined && joined.length > 0) {
      item.insertions = Y.mergeDeleteSets([item.insertions, deleteSetOf(joined)]);
    }
    try {
      this.performYjsUndoRedo(() => {
        if (direction === 'undo') {
          this.undoManager.undo();
        } else {
          this.undoManager.redo();
        }
      });
    } finally {
      // Still on a stack: the replay did not take it.
      if (item !== undefined && insertions !== undefined && stackOf().includes(item)) {
        item.insertions = insertions;
      }
      stackOf().unshift(...hidden);
      this.blocksBornInPoppedEntry = new Set();
      this.blocksReplacedInPoppedEntry = new Set();
      this.poppedInsertions = null;
      this.columnsLeft = new Map();
      this.sparesTextOfBornBlocks = false;
    }

    this.putBackRestoredBlocks(direction);
    // Before `settleReplayedEntries`: an item put back keeps its caret entry.
    this.keepIfWaiting(item, stackOf(), shadowers);

    return this.settleReplayedEntries(
      direction === 'undo' ? this.caretUndoStack : this.caretRedoStack,
      stackOf()
    );
  }

  /**
   * Replay the entry under a refused move group, then put the group back on
   * top. The refusal is by design, but an entry that stays on top and is
   * refused on every press would block every older action for good.
   * @param carets - the caret stack whose top is the refused group's entry
   * @param moves - the move stack whose top is the refused group
   * @param replay - replays the next entry down
   * @returns what the replay returned
   */
  private reachPastRefusedMove(
    carets: CaretHistoryEntry[],
    moves: MoveHistoryEntry[],
    replay: () => boolean
  ): boolean {
    const caret = carets.pop();
    const group = moves.pop();
    const opposite = carets === this.caretUndoStack ? this.caretRedoStack : this.caretUndoStack;
    const carriedBefore = opposite.at(-1);

    const applied = ((): boolean => {
      try {
        return replay();
      } finally {
        if (caret !== undefined) {
          carets.push(caret);
        }
        if (group !== undefined) {
          moves.push(group);
        }
      }
    })();

    const carried = opposite.at(-1);

    if (carried !== undefined && carried !== carriedBefore) {
      this.noteReachedPast(carried, [{ entry: caret }]);
    }

    return applied;
  }

  /**
   * Whether the top yjs item of this direction's stack must be refused: see
   * {@link wouldResurrectBesideASparedBlock} and {@link wouldWriteBesideASparedBlock}.
   * @param direction - which stack to read
   */
  private topStackItemIsRefused(direction: 'undo' | 'redo'): boolean {
    const stack = direction === 'undo' ? this.undoManager.undoStack : this.undoManager.redoStack;

    const scan = this.scanTopEntry(stack);

    return this.isRefused(scan) || (direction === 'redo' && this.wouldWriteBesideASparedBlock(scan));
  }

  /**
   * Whether redoing this entry would write into one block and leave another
   * that it should delete, because a peer typed there since the undo. A merge
   * does both: its text would show twice.
   * @param scan - what the entry deletes and brings back
   */
  private wouldWriteBesideASparedBlock(scan: PoppedEntryScan): boolean {
    return [...scan.dataRestored].some((id) => !scan.born.has(id))
      && [...scan.born].some((id) => this.blockHoldsPeerContent(id));
  }

  /**
   * Take the newest undo entry off its stack and its caret entry off the
   * caret stack, whichever timeline it belongs to.
   */
  private takeUndoTop(): CaretStackTop {
    const carets = this.caretUndoStack;

    if (carets.at(-1)?.kind === 'move') {
      return { entry: carets.pop(),
        group: this.moveUndoStack.pop() };
    }

    const item = this.undoManager.undoStack.pop();

    if (item === undefined) {
      return { entry: carets.pop() };
    }

    const entry = this.entryByStackItem.get(item);
    const index = entry === undefined ? -1 : carets.lastIndexOf(entry);

    if (index !== -1) {
      carets.splice(index, 1);
    }

    return { entry: index === -1 ? undefined : entry,
      item };
  }

  /**
   * Undo {@link takeUndoTop}.
   * @param top - what it took
   */
  private putUndoTopBack(top: CaretStackTop): void {
    if (top.item !== undefined) {
      this.undoManager.undoStack.push(top.item);
    }
    if (top.group !== undefined) {
      this.moveUndoStack.push(top.group);
    }
    if (top.entry !== undefined) {
      this.caretUndoStack.push(top.entry);
    }
  }

  /**
   * Remember that `entry` was replayed from under `tops`.
   * @param entry - the caret entry the replay carried to the other stack
   * @param tops - what stayed on the stack it left, above it
   */
  private noteReachedPast(entry: CaretHistoryEntry, tops: readonly CaretStackTop[]): void {
    const above = this.reachedPast.get(entry) ?? new Set<CaretHistoryEntry>();

    tops.forEach((top) => {
      if (top.entry !== undefined) {
        above.add(top.entry);
      }
    });
    this.reachedPast.set(entry, above);
  }

  /**
   * An entry replayed from under other entries is newer on the stack it
   * returns to than it should be: the replay pushed it on top. Put it, and
   * its yjs item or move group, under the lowest entry it reached past that
   * is still there, so the stack is in its original order again.
   * @param entry - the caret entry just pushed on `carets`
   * @param carets - the caret stack it returned to
   * @param items - the yjs stack of the same direction
   * @param moves - the move stack of the same direction
   */
  private putBackUnderReachedPast(
    entry: CaretHistoryEntry | undefined,
    carets: CaretHistoryEntry[],
    items: StackItem[],
    moves: MoveHistoryEntry[]
  ): void {
    const above = entry === undefined ? undefined : this.reachedPast.get(entry);

    if (entry === undefined || above === undefined) {
      return;
    }
    this.reachedPast.delete(entry);

    const at = carets.findIndex((candidate) => above.has(candidate));
    const group = entry.kind === 'move' ? moves.at(-1) : undefined;
    const item = entry.kind === 'move' ? undefined : items.at(-1);
    // Only a stack whose top is this entry's own replay can be reordered.
    const ownsTop = group !== undefined || (item !== undefined && this.entryByStackItem.get(item) === entry);

    if (at === -1 || carets.at(-1) !== entry || !ownsTop) {
      return;
    }

    const below = carets.slice(0, at);

    carets.pop();
    carets.splice(at, 0, entry);

    if (group !== undefined) {
      moves.pop();
      moves.splice(below.filter((candidate) => candidate.kind === 'move').length, 0, group);
    }
    if (item === undefined) {
      return;
    }

    const itemAt = items.findIndex((candidate) => {
      const candidateEntry = this.entryByStackItem.get(candidate);

      return candidateEntry !== undefined && above.has(candidateEntry);
    });
    items.pop();
    // Reached past moves only: count the yjs entries under it instead.
    items.splice(itemAt !== -1 ? itemAt : below.filter((candidate) => candidate.kind !== 'move').length, 0, item);
  }

  /**
   * Redo the last undone operation.
   * Checks move stack first since moves are handled separately from Yjs UndoManager.
   * Restores caret position after the redo operation.
   * @param expectedToken - redo only this step, only while it is on top
   * @param keyPress - the user pressed the redo key
   * @returns whether a step applied
   */
  public redo(expectedToken?: CaretHistoryEntry, keyPress = false): boolean {
    // Same barrier as undo: buffered writes must not outlive the replay.
    this.flushPendingWritesHook();
    this.applyHeldAfter();
    if (expectedToken !== undefined && !this.isTopStep('redo', expectedToken)) {
      return false;
    }

    const outsideTop = expectedToken ?? this.caretRedoStack.at(-1);

    if (!this.passOutside && outsideTop !== undefined && this.outsideSteps.has(outsideTop)) {
      this.runOutside(outsideTop, 'redo', false);

      return true;
    }

    this.replayedBlocks = null;
    // Before the replay: a text rewrite moves the caret.
    const live = this.liveCaretSnapshot();

    this.caretAtRedoPress = live !== null && live.blocks === undefined;

    this.scrollMayWait = keyPress;
    // Save scroll position before DOM manipulation (same rationale as undo).
    const savedScrollY = scrollPlace();

    this.controlAtPress = this.focusedBlockControl();

    // Mirror undo(): the caret redo stack's top entry tells us whether the next
    // redo is a move or a Yjs edit, so they replay in the same chronological order
    // they were undone.
    const nextIsMove = this.caretRedoStack[this.caretRedoStack.length - 1]?.kind === 'move';

    // Never reach past on redo: every item under the top is LATER and may
    // depend on it (typing in the block the refused replace creates). The
    // refused item and everything after it wait on the stack.
    if (!nextIsMove && this.topStackItemIsRefused('redo')) {
      return false;
    }

    if (nextIsMove) {
      const pending = this.moveRedoStack[this.moveRedoStack.length - 1];

      if (expectedToken !== undefined && (pending === undefined || pending.length === 0)) {
        return false;
      }
      // Same law as undo, read against `from`: the undo put the block back
      // there, and once the peer has moved it somewhere else replaying `to`
      // overrules them rather than repeating this editor's move.
      const displaced = pending !== undefined && pending.length > 0
        && (this.groupWasDisplacedSince(pending, 'from') || this.movesReadOnly(pending));

      if (displaced && expectedToken !== undefined) {
        return false;
      }
      if (displaced) {
        return this.reachPastRefusedMove(this.caretRedoStack, this.moveRedoStack, () => this.redo(undefined, keyPress));
      }
    }

    const lastMoveGroup = nextIsMove ? this.moveRedoStack.pop() : undefined;

    if (lastMoveGroup !== undefined && lastMoveGroup.length > 0) {
      // Push back to undo stack
      this.moveUndoStack.push(lastMoveGroup);

      this.putSelectionAside(this.caretRedoStack.at(-1), 'after');
      this.replayMoveGroup(lastMoveGroup, 'move-redo');
      const landedHidden = this.landedHidden.get(lastMoveGroup);

      this.replayCarriers = new Set(lastMoveGroup.map((move) => move.blockId));
      this.replayedBlocks = new Set([...this.replayCarriers].filter(id => landedHidden?.has(id) !== true));

      this.stampReplayAnchor(lastMoveGroup);

      // Pop caret entry only after move succeeds
      const caretEntry = this.caretRedoStack.pop();

      this.pushCaretAndRestore(caretEntry, this.caretUndoStack, 'after');
      this.putBackUnderReachedPast(caretEntry, this.caretUndoStack, this.undoManager.undoStack, this.moveUndoStack);
      this.leaveSelection();
      this.restoreScrollIfJumped(savedScrollY);

      return true;
    }

    const item = this.undoManager.redoStack.at(-1);

    this.putSelectionAside(this.caretRedoStack.at(-1), 'after');
    const caretEntry = this.replayTrackedEntry('redo');

    if (this.poppedStackItem !== null || item === undefined) {
      const applied = this.poppedStackItem !== null || caretEntry !== undefined;

      this.pushCaretAndRestore(caretEntry, this.caretUndoStack, 'after');
      this.putBackUnderReachedPast(caretEntry, this.caretUndoStack, this.undoManager.undoStack, this.moveUndoStack);
      this.leaveSelection();
      this.restoreScrollIfJumped(savedScrollY);

      return applied;
    }
    this.leaveSelection();

    // A spent item left the history and nothing later can depend on it: try
    // the next. One that is waiting stays on top and, like a refused one,
    // holds every later step back.
    if (expectedToken === undefined && !this.undoManager.redoStack.includes(item)) {
      return this.redo(undefined, keyPress);
    }

    return false;
  }

  /**
   * After a yjs undo/redo: drop every non-move entry whose stack item is no
   * longer on `live` (move entries belong to the move stacks and stay), and
   * return the entry to carry to the opposite caret stack — the popped
   * item's own when one performed a change, else the newest shed entry.
   * That entry is keyed to the item the replay added, so the next press in
   * the other direction can settle it the same way.
   * @param entries - the caret stack that was just unwound
   * @param live - the yjs stack it mirrors, after the replay
   */
  private settleReplayedEntries(entries: CaretHistoryEntry[], live: readonly StackItem[]): CaretHistoryEntry | undefined {
    const liveEntries = new Set(live.map((item) => this.entryByStackItem.get(item)));
    const shed = new Set(entries.filter((entry) => entry.kind !== 'move' && !liveEntries.has(entry)));

    replaceAll(entries, entries.filter((entry) => !shed.has(entry)));

    const performed = this.poppedStackItem === null ? undefined : this.entryByStackItem.get(this.poppedStackItem);
    const carried = performed ?? [...shed].at(-1);

    if (carried !== undefined && this.replayStackItem !== null) {
      this.entryByStackItem.set(this.replayStackItem, carried);
    }

    return carried;
  }

  /**
   * Helper to push caret entry to a stack and restore caret position.
   */
  private pushCaretAndRestore(
    entry: CaretHistoryEntry | undefined,
    stack: CaretHistoryEntry[],
    position: 'before' | 'after'
  ): void {
    // The pending snapshot of the undo key press must not outlive the replay.
    this.resetPendingCaretState();
    this.openEntry = null;
    // Opening a tab hides its siblings: the caret must not switch away from the changed block's tab.
    const revealed = this.revealReplayedBlocks();

    if (entry === undefined) {
      return;
    }

    stack.push(entry);

    if (position === 'before') {
      this.selectionAtUndo.set(entry, this.selectionAtUndoPress);
      if (this.undoIsKeyPress) {
        this.undoneByKeyPress.add(entry);
      } else {
        this.undoneByKeyPress.delete(entry);
      }
    }

    if (entry.outsideEditor === true) {
      this.caretJustRestored = false;

      return;
    }

    // A replayed move's holder is not at its place until the move sync runs,
    // and restoring a block selection scrolls to the holder.
    this.settleReplayedMoves();

    // Redo lands where the selection was at the matching undo press. With
    // none (an API undo) or one that is gone, it lands at the step's own end.
    const atUndo = position === 'after' ? this.selectionAtUndo.get(entry) ?? null : null;
    const target = atUndo ?? (position === 'before' ? entry.before ?? entry.after : entry.after ?? entry.before);
    const pressed = this.controlAtPress;

    // A step undone from a block's own control keeps focus there.
    if (pressed !== null && this.controlSteps.has(entry) && target !== null && target.blockId === pressed.blockId && pressed.control.isConnected) {
      pressed.control.focus({ preventScroll: true });
      this.caretJustRestored = false;

      return;
    }

    if (atUndo !== null && this.restoreCaretSnapshot(atUndo, !revealed)) {
      this.caretJustRestored = true;
      this.restoredCaret = atUndo;

      return;
    }

    // The undo key was pressed with nothing live, or with blocks the redo removed: leave nothing live (Notion U047, U048).
    // A caret the undo itself gave stays live, and a replay moves it, so it goes to the step end.
    if (position === 'after' && !this.caretAtRedoPress && this.undoneByKeyPress.has(entry) && (atUndo === null || atUndo.blocks !== undefined)) {
      // A block selection the undo gave goes too: the redo may hide it in a
      // closed toggle (Notion r14: a redone drop onto one selects nothing).
      const selection = this.blok?.BlockSelection;

      if (selection?.anyBlockSelected) {
        selection.clearSelection();
      }
      this.caretJustRestored = false;
      this.restoredCaret = null;

      return;
    }

    // Use the requested position, falling back to the other one when the
    // requested snapshot wasn't captured (e.g., the debounced selectionchange
    // hadn't set currentBlock for table cell paragraphs).
    // The fallback offset will be clamped to the actual text length by the
    // caret restore logic, so the caret ends up at a reasonable position.
    const snapshot = position === 'before'
      ? UndoHistory.undoSelection(entry)
      : entry.after ?? entry.before;
    // The other end was never the user's place: a closed toggle or tab must not open for it.
    const guessed = (position === 'before' ? entry.before : entry.after) === null;

    this.caretJustRestored = this.restoreCaretSnapshot(snapshot, !guessed && !revealed);
    this.restoredCaret = this.caretJustRestored ? snapshot : null;
  }

  /**
   * Open the collapsed toggles and inactive tabs that hide a block the last
   * replay changed, so the user sees what undo or redo did (lab 3 answer 4).
   * Open state is view state: this writes no history.
   * @returns whether a changed block now shows inside a tab, which the caret must not switch away from
   */
  private revealReplayedBlocks(): boolean {
    const replayed = this.replayedBlocks;
    const BlockManager = this.blok?.BlockManager;

    this.replayedBlocks = null;
    if (replayed === null || replayed.size === 0 || BlockManager === undefined) {
      return false;
    }

    // Holders of replayed moves must sit at their places before ancestors are read.
    this.settleReplayedMoves();

    const getBlock = (id: string): Block | undefined => BlockManager.getBlockById(id);
    const search = { hiddenAbove: hiddenAncestorsOnce(getBlock) };

    [...replayed].forEach((id) => {
      const block = getBlock(id);
      const hidden = block === undefined ? [] : search.hiddenAbove(block);

      // A closed parent that moved or came back with the block carried it along: inside it nothing changed (sweep G5-19).
      if (hidden.some((parent) => this.replayCarriers.has(parent.id))) {
        return;
      }

      // Only toggles and tabs open. A closed row page stays closed: opening it writes to the doc.
      if (hidden.length > 0 && hidden.every((parent) => isCollapsedContainer(parent) || parent.name === 'tab')) {
        [...hidden].reverse().forEach((parent) => parent.call('expand'));
        // Opening one tab hides another.
        search.hiddenAbove = hiddenAncestorsOnce(getBlock);
      }
    });

    const isHidden = hiddenBlockCheck(getBlock);
    const inTab = (block: Block | undefined, seen: Set<string>): boolean => {
      const parent = block === undefined || block.parentId === null || seen.has(block.parentId) ? undefined : BlockManager.getBlockById(block.parentId);

      return parent !== undefined && (parent.name === 'tab' || inTab(parent, seen.add(parent.id)));
    };

    return [...replayed].some((id) => {
      const block = BlockManager.getBlockById(id);

      return block !== undefined && inTab(block, new Set()) && !isHidden(block);
    });
  }

  /**
   * A tool's own selection comes back on undo only when the step kept it
   * (a cell-range Delete, Notion U162). A step that ended it (a merge) puts
   * the caret back instead.
   * @param entry - the step being undone
   */
  private static toolSelectionKept(entry: CaretHistoryEntry): CaretSnapshot | null {
    const { before, after } = entry;

    if (before?.toolSelection === undefined || after?.toolSelection !== undefined) {
      return before;
    }

    const { toolSelection: _ended, ...caret } = before;

    return caret;
  }

  /**
   * Where undo puts the selection. An undo that puts back a one-block range's
   * text re-selects it forward (Notion U038). A step that left that same range
   * selected only changed its marks, so its direction stays (Notion RM2 item 5).
   * @param entry - the step being undone
   */
  private static undoSelection(entry: CaretHistoryEntry): CaretSnapshot | null {
    const { after } = entry;
    const before = UndoHistory.toolSelectionKept(entry);

    if (before === null || before.backward !== true || before.end === undefined) {
      return before ?? after;
    }

    const formatOnly = after !== null
      && after.blockId === before.blockId
      && after.inputIndex === before.inputIndex
      && after.offset === before.offset
      && after.end === before.end;

    if (formatOnly) {
      return before;
    }

    const { backward: _dropped, ...forward } = before;

    return forward;
  }

  /**
   * Put back the caret or block selection the last undo or redo restored,
   * when it was in `blockId` or inside it. A replay can rebuild that block after the restore
   * (a tool that cannot take the data in place), and the rebuild drops focus
   * to the body.
   * @param blockId - the rebuilt block
   * @param moreFollow - the same replay still rebuilds others, and calls again after the last one
   * @returns whether the block is only marked: the last call settles the selection
   */
  public reapplyCaretAfterRebuild(blockId: string, moreFollow = false): boolean {
    const snapshot = this.restoredCaret;

    if (snapshot === null || snapshot.title === true) {
      return false;
    }

    if (snapshot.blocks !== undefined && moreFollow && this.markRebuilt(snapshot.blocks, blockId)) {
      return true;
    }

    const restored = snapshot.blocks ?? [snapshot.blockId];

    if (snapshot.blocks !== undefined && this.reselectRebuilt(snapshot.blocks, snapshot.shown ?? [], blockId)) {
      return false;
    }

    if (restored.some((id) => this.isSelfOrInside(id, blockId))) {
      this.restoreCaretSnapshot(snapshot);
    }

    return false;
  }

  /**
   * Marks one rebuilt block of the restored selection as selected. Does not look
   * at the other blocks: a replay can rebuild thousands.
   * @param ids - the restored selection
   * @param blockId - the rebuilt block
   * @returns false when only the whole selection can be restored
   */
  private markRebuilt(ids: readonly string[], blockId: string): boolean {
    const left = this.rebuiltSelection;

    // Somebody selected or deselected a block since: the next rebuild brings the whole selection back.
    if (left?.ids !== ids || left.changes !== selectedChanges() || !left.wanted.has(blockId)) {
      return false;
    }
    const { BlockManager } = this.blok;
    const block = BlockManager.getBlockById(blockId);
    const first = ids.find((id) => BlockManager.getBlockById(id) !== undefined);

    if (block === undefined || first === undefined) {
      return false;
    }
    BlockManager.currentBlock = BlockManager.getBlockById(first);
    // As selecting it alone does: a caret set since the last rebuild goes.
    pageSelection()?.removeAllRanges();
    selectOnly([block], new Set([block]));
    left.changes = selectedChanges();
    this.blok.BlockSelection.clearCache();
    this.blurFocusedBlock();

    return true;
  }

  /**
   * Selects a rebuilt block again and leaves the rest of the restored selection as it is.
   * One replay can rebuild many blocks, and selecting all of them each time is quadratic.
   * @param ids - the restored selection
   * @param shown - see {@link CaretSnapshot.shown}
   * @param blockId - the rebuilt block
   * @returns false when the whole selection has to be restored instead
   */
  private reselectRebuilt(ids: readonly string[], shown: readonly string[], blockId: string): boolean {
    const { BlockManager, BlockSelection } = this.blok;
    const wanted = new Set(ids);

    // A single block also takes navigation mode, which only the whole restore sets.
    if (wanted.size < 2 || !wanted.has(blockId) || BlockSelection.selectedBlocks.some(block => !wanted.has(block.id))) {
      return false;
    }

    const found = ids.flatMap((id) => BlockManager.getBlockById(id) ?? []);

    if (found.length < 2) {
      return false;
    }

    this.reopenShown(shown);
    BlockManager.currentBlock = found[0];
    found.filter(block => block.id === blockId || !block.selected).forEach(block => BlockSelection.selectBlock(block));
    this.blurFocusedBlock();
    this.rebuiltSelection = { ids, wanted, changes: selectedChanges() };

    return true;
  }

  /**
   * @param id - the block to look up
   * @param ancestorId - the block it may be or sit inside
   */
  private isSelfOrInside(id: string, ancestorId: string, seen = new Set<string>()): boolean {
    if (id === ancestorId) {
      return true;
    }

    const parentId = this.blok.BlockManager.getBlockById(id)?.parentId ?? null;

    return parentId !== null && !seen.has(id) && this.isSelfOrInside(parentId, ancestorId, seen.add(id));
  }

  /**
   * Execute a Yjs UndoManager operation with the isPerformingUndoRedo flag set.
   * This prevents the stack-item-added listener from modifying caret stacks during
   * explicit undo/redo operations.
   */
  private performYjsUndoRedo(operation: () => void): void {
    this.isPerformingUndoRedo = true;
    this.replayStackItem = null;
    this.poppedStackItem = null;
    try {
      operation();
    } finally {
      this.isPerformingUndoRedo = false;
    }
  }

  /**
   * Re-anchor the capture-merge clock to when the change actually happened.
   *
   * A coalesced trailing flush transacts up to 400ms after the typing it
   * carries; Y.UndoManager stamps `lastChange` with the FLUSH time, so the
   * captureTimeout would measure the next action's gap from the flush and
   * merge actions the user separated by more than the capture window (two
   * typing pauses, or typing followed by a tune change). Rewind only —
   * never push the clock forward, and never touch the `0` sentinel a
   * stopCapturing leaves (`0` means "always split next"; every real
   * timestamp exceeds a rewind target).
   * @param toTime - the wall-clock time of the flushed writes' last enqueue
   */
  public rewindCaptureClock(toTime: number): void {
    if (this.undoManager.lastChange > toTime) {
      this.undoManager.lastChange = toTime;
    }
  }

  /**
   * Re-open the newest undo entry when the block about to be replaced is one
   * that very entry created.
   *
   * A replace-insert removes the block it replaces (see `BlockInsertion`), and
   * Y.UndoManager only skips resurrecting a deleted item when the SAME stack
   * item also holds its insertion. A scaffold slot — the empty paragraph the
   * plus button builds before the toolbox opens — is created in one entry and
   * replaced in the next as soon as the user takes longer than `captureTimeout`
   * to pick a tool, so undoing the pick brought the scaffold back and the
   * gesture needed two presses. Merging the two makes it one press again, and
   * redo then restores only the chosen block.
   *
   * The check is exact, not a heuristic: only a block whose creation is still
   * the newest entry never existed as a state of its own. A slot the user made
   * earlier (their own Enter, then typing) or one that came from the loaded
   * document is buried under later entries — no merge, and undo restores it.
   * @param creationId - id of the Y item holding the block, or null when the
   *   block is not in the doc
   */
  public continueEntryThatCreated(creationId: Y.ID | null): void {
    const { undoStack } = this.undoManager;
    const newestEntry = undoStack[undoStack.length - 1];

    if (creationId === null || newestEntry === undefined || this.joiningDepth > 0) {
      return;
    }

    if (!Y.isDeleted(newestEntry.insertions, creationId)) {
      return;
    }

    // The entry was already on the stack when the current gesture began, so the
    // block was a state of its own (a paste, then a toast's Convert).
    if (newestEntry === this.lastClosedStep?.top) {
      return;
    }

    this.undoManager.lastChange = Date.now();
  }

  /**
   * Run the untracked write `fn` as part of the undo step that wrote the
   * current value of one of `from`'s keys in `data` (the edit the write was
   * worked out from), so undoing that step removes the write and redo brings
   * it back. It stays out of the history (redo is kept, no new step). When no
   * step on the undo stack wrote those values (none named, or that edit was
   * undone), the write is just untracked.
   *
   * Only `fn`'s first transaction joins the step; call it outside any
   * transaction and after the write buffer is flushed.
   * @param data - the block's data map (anything else means no step)
   * @param fn - the untracked write
   * @param from - the keys of `data` the write was worked out from
   */
  public addToStepThatWrote(data: unknown, fn: () => void, from: readonly string[] = []): void {
    this.joiningDepth += 1;
    try {
      this.joinStepThatWrote(data instanceof Y.Map ? this.stepThatWrote(data, from) : undefined, fn);
    } finally {
      this.joiningDepth -= 1;
    }
  }

  /**
   * The undo step a derived write is joining right now, if any. A later write
   * it sets off (a container's save-back) passes it to {@link addToStep}.
   */
  public get joiningStep(): StackItem | undefined {
    return this.stepBeingJoined;
  }

  /**
   * Run the untracked write `fn` as part of `step`, as {@link addToStepThatWrote}
   * does. Untracked when `step` has left the undo stack (it was undone).
   * @param step - a step {@link joiningStep} gave
   * @param fn - the untracked write
   */
  public addToStep(step: StackItem, fn: () => void): void {
    this.joiningDepth += 1;
    try {
      this.joinStepThatWrote(this.undoManager.undoStack.includes(step) ? step : undefined, fn);
    } finally {
      this.joiningDepth -= 1;
    }
  }

  /**
   * Run the untracked write `fn` as part of the step that inserted the item
   * at `id` (text this person typed, now carried to another block). Untracked
   * when no step on the undo stack did.
   * @param id - an inserted item
   * @param fn - the untracked write
   */
  public addToStepThatInserted(id: { client: number; clock: number }, fn: () => void): void {
    const step = this.undoManager.undoStack.find(({ insertions }) => Y.isDeleted(insertions, Y.createID(id.client, id.clock)));

    this.joiningDepth += 1;
    try {
      this.joinStepThatWrote(step, fn);
    } finally {
      this.joiningDepth -= 1;
    }
  }

  /**
   * Leave these items out of every step's deletions, so undo does not bring
   * them back: a peer deleted them too, and the peer's copy stands for them.
   * @param deleted - the items
   */
  public forgetDeletions(deleted: StackItem['deletions']): void {
    this.undoManager.undoStack.forEach((step) => {
      // eslint-disable-next-line no-param-reassign -- the step is edited in place
      step.deletions = withoutRanges(step.deletions, deleted);
    });
  }

  /**
   * Like {@link addToStepThatWrote} for the `type` key of `yblock`, except a
   * write that puts back a key an undo step just deleted joins that step.
   * Otherwise undo cannot bring the deleted value back: yjs skips restoring a
   * map key a later untracked write has overwritten.
   * @param yblock - the block's map (anything else means no step)
   * @param fn - the untracked write
   * @param keys - data keys the write may put back
   */
  public addToStepThatDeletedOrSetType(yblock: unknown, fn: () => void, keys: readonly string[]): void {
    const data: unknown = yblock instanceof Y.Map ? yblock.get('data') : undefined;
    const deleted = data instanceof Y.Map ? this.stepThatDeleted(data, keys) : undefined;

    if (deleted === undefined) {
      this.addToStepThatWrote(yblock, fn, ['type']);

      return;
    }
    this.joiningDepth += 1;
    try {
      this.joinStepThatWrote(deleted, fn);
    } finally {
      this.joiningDepth -= 1;
    }
  }

  /**
   * See {@link addToStepThatWrote}.
   * @param step - the step to join, if any
   * @param fn - the untracked write
   */
  private joinStepThatWrote(step: StackItem | undefined, fn: () => void): void {
    const doc = this.undoManager.doc;

    if (step === undefined || doc._transaction !== null) {
      fn();

      return;
    }

    const join = (transaction: Y.Transaction): void => {
      doc.off('afterTransaction', join);

      const insertions = Y.createDeleteSet();

      transaction.afterState.forEach((end, client) => {
        const start = transaction.beforeState.get(client) ?? 0;

        if (end > start) {
          insertions.clients.set(client, [{ clock: start, len: end - start }]);
        }
      });
      // Yjs frees deleted content when the transaction ends; undo needs it back.
      Y.iterateDeletedStructs(transaction, transaction.deleteSet, (struct) => {
        if (struct instanceof Y.Item) {
          keepWithParents(struct);
        }
      });
      /* eslint-disable no-param-reassign -- the write joins the step in place */
      step.insertions = Y.mergeDeleteSets([step.insertions, insertions]);
      step.deletions = Y.mergeDeleteSets([step.deletions, transaction.deleteSet]);
      /* eslint-enable no-param-reassign */
    };

    const outer = this.stepBeingJoined;

    doc.on('afterTransaction', join);
    this.stepBeingJoined = step;
    try {
      fn();
    } finally {
      this.stepBeingJoined = outer;
      doc.off('afterTransaction', join);
    }
    if (this.changesNothing(step)) {
      this.foldIntoStepThatWroteReplaced(step);
      this.dropStep(step);
    }
  }

  /**
   * Hand a no-op step's writes to the step that wrote the values it put back.
   * The put-back stays live, and yjs restores an older map value only when
   * every later write to that key is deleted by the step being undone. So
   * without this, undoing that step leaves the put-back value in place.
   * @param step - a step that changes nothing, about to be dropped
   */
  private foldIntoStepThatWroteReplaced(step: StackItem): void {
    const written = new Set(this.itemsIn(step.insertions));
    const replaced = this.itemsIn(step.deletions)
      .filter((item) => !written.has(item) && !isEditMetadata(item))
      .map((item) => item.id);
    const target = [...this.undoManager.undoStack].reverse().find((other) =>
      other !== step && replaced.some((id) => Y.isDeleted(other.insertions, id)));

    if (target === undefined) {
      return;
    }
    target.insertions = Y.mergeDeleteSets([target.insertions, step.insertions]);
    target.deletions = Y.mergeDeleteSets([target.deletions, step.deletions]);
  }

  /**
   * @param step - an undo step
   * @returns whether undoing it would change nothing but edit metadata: every
   *   value it wrote is gone again or equals the value it replaced (a failed
   *   upload putting back the link it was started from)
   */
  private changesNothing(step: StackItem): boolean {
    const proof = this.liveWriteOf.get(step);

    if (proof !== undefined && this.isLive(proof)) {
      return false;
    }

    const inserted = this.itemsIn(step.insertions);
    const live = inserted.filter((item) => !item.deleted && !isEditMetadata(item));

    // Text, list or block content: checked first, it keeps a large step cheap.
    const content = live.find((item) => item.parentSub === null);

    if (content !== undefined) {
      this.liveWriteOf.set(step, content.id);

      return false;
    }

    const written = new Set(inserted);
    const replaced = this.itemsIn(step.deletions).filter((item) => !written.has(item) && !isEditMetadata(item));
    const sameEntry = (a: Y.Item, b: Y.Item): boolean => a.parent === b.parent && a.parentSub === b.parentSub;

    const changed = live.find((item) => !replaced.some((old) => sameEntry(old, item) && sameValue(old, item)));

    if (changed !== undefined) {
      this.liveWriteOf.set(step, changed.id);

      return false;
    }

    return replaced.every((old) => live.some((item) => sameEntry(old, item)));
  }

  /** Whether the write at `id` is still in the document. Looked up again: yjs merges items. */
  private isLive(id: Y.ID): boolean {
    const { store } = this.undoManager.doc;
    const structs = store.clients.get(id.client) ?? [];
    const last = structs.at(-1);

    if (last === undefined || id.clock >= last.id.clock + last.length) {
      return false;
    }

    const item = structs[Y.findIndexSS(structs, id.clock)];

    return item instanceof Y.Item && !item.deleted;
  }

  /**
   * @param set - insertions or deletions of a step
   * @returns the items it covers
   */
  private itemsIn(set: StackItem['insertions']): Y.Item[] {
    const { store } = this.undoManager.doc;
    const items: Y.Item[] = [];

    set.clients.forEach((ranges, client) => {
      const structs = store.clients.get(client) ?? [];

      ranges.forEach(({ clock, len }) => {
        if (structs.length === 0) {
          return;
        }
        const range = structs.slice(Y.findIndexSS(structs, clock), Y.findIndexSS(structs, clock + len - 1) + 1);

        range.forEach((struct) => {
          if (struct instanceof Y.Item) {
            items.push(struct);
          }
        });
      });
    });

    return items;
  }

  /**
   * Take a step off the undo stack with its caret entry. Redo is untouched.
   * @param step - a step on the undo stack
   */
  private dropStep(step: StackItem): void {
    const { undoStack } = this.undoManager;
    const index = undoStack.indexOf(step);

    if (index === -1) {
      return;
    }
    undoStack.splice(index, 1);
    // Nothing may merge into the step below: it closed before this one opened.
    if (index === undoStack.length) {
      this.undoManager.stopCapturing();
    }

    const entry = this.entryByStackItem.get(step);

    if (entry === undefined) {
      return;
    }
    this.caretUndoStack = this.caretUndoStack.filter((candidate) => candidate !== entry);
    if (this.openEntry === entry) {
      this.openEntry = null;
    }
  }

  /**
   * @param data - a block's data map
   * @param keys - keys of `data`
   * @returns the newest undo step that deleted one of `keys` (the key's
   *   current entry is a deleted one), if any
   */
  private stepThatDeleted(data: Y.Map<unknown>, keys: readonly string[]): StackItem | undefined {
    const gone = keys.flatMap((key) => {
      const item = data._map.get(key);

      return item !== undefined && item.deleted ? [item.id] : [];
    });

    if (gone.length === 0) {
      return undefined;
    }

    return [...this.undoManager.undoStack].reverse().find((step) =>
      gone.some((id) => Y.isDeleted(step.deletions, id)));
  }

  /**
   * @param data - a block's data map
   * @param keys - keys of `data`
   * @returns the undo step that wrote the current value of one of `keys`:
   *   inserted it, or, for a text edited in place (rich `text` is a
   *   Y.XmlText that is never re-set), inserted or deleted its characters
   */
  private stepThatWrote(data: Y.Map<unknown>, keys: readonly string[]): StackItem | undefined {
    const current = keys.flatMap((key) => {
      const item = data._map.get(key);

      return item === undefined || item.deleted ? [] : [item.id];
    });
    const inner = keys.flatMap((key) => {
      const value = data.get(key);

      return value instanceof Y.AbstractType ? contentSpans(value) : [];
    });

    return [...this.undoManager.undoStack].reverse().find((step) =>
      current.some((id) => Y.isDeleted(step.insertions, id))
      || inner.some((span) => overlaps(step.insertions, span) || overlaps(step.deletions, span)));
  }

  /**
   * The implicit step boundary many write paths call. Once gestures drive the
   * steps it only flushes: a write a gesture causes (its deferred save-back,
   * its second half) then stays in that gesture's step. Use
   * {@link startSubStep} for a split the user must see.
   */
  public stopCapturing(): void {
    if (this.gesturesDriveSteps) {
      this.flushPendingWritesHook();

      return;
    }

    this.splitStep();
  }

  /**
   * Close the open step for real.
   */
  public splitStep(): void {
    // Flush BEFORE closing the group: the closed step must carry the
    // buffered tail of the typing it ends (the trailing flush waits 400ms).
    this.flushPendingWritesHook();

    this.undoManager.stopCapturing();
  }

  /**
   * A user gesture starts (a key, a pointer press, a paste, an API call).
   * Only here does a step close, and here the step's caret-before is taken,
   * before any handler moves the caret.
   * @param kind - 'typing' continues a typing run in the same input, 'split'
   *   (Enter) a run of splits and 'merge' (Backspace at an input's start) a
   *   typing run; all only within the window. 'discrete' always closes the step
   * @returns whether the open step was closed
   */
  public beginGesture(kind: GestureKind): boolean {
    return this.startGesture(kind, false);
  }

  /**
   * A public API call that writes. Outside a gesture it is a gesture of its
   * own (host code driving the editor). Inside one, it is part of that
   * gesture: a tool calling the API from its key handler, or the block menu
   * inserting the picked tool while its session holds the step.
   */
  public beginApiCall(): void {
    if (this.gestureTaskOpen || this.joiningDepth > 0) {
      return;
    }

    // A call under a hold joins the held step, and so does the rest of its
    // task: the holder can let go mid-call (the block menu closes while the
    // picked column_list still seeds its columns).
    if (this.captureHolds > 0) {
      this.openGestureTask();

      return;
    }

    this.startGesture('discrete', true);
  }

  /**
   * A tool's typed write to its own data (`dispatchChange({ typing: true })`).
   * Like an API call, but a key within the typing window of the run in the
   * same value continues its step.
   * @param key - the typed value
   */
  public beginApiTyping(key: string): void {
    if (this.gestureTaskOpen || this.joiningDepth > 0) {
      return;
    }

    if (this.captureHolds > 0) {
      this.openGestureTask();

      return;
    }

    this.startGesture('typing', true, `api:${key}`);
  }

  /**
   * A host write to a tracked value (`history.track`). Like an API call, but
   * typing into the same key continues the open step, as typing in one block
   * input does.
   * @param key - the tracked value's key
   * @param typing - whether the write is typing
   */
  public beginValueEdit(key: string, typing: boolean): void {
    if (this.gestureTaskOpen || this.joiningDepth > 0) {
      // It joins that gesture, but the next keystroke must still see the run:
      // the first keystroke often lands while the click's gesture is open.
      if (typing) {
        this.typingInputKey = `value:${key}`;
      }
      this.pendingValueWrite = true;

      return;
    }

    if (this.captureHolds > 0) {
      this.openGestureTask();
      this.pendingValueWrite = true;

      return;
    }

    this.startGesture(typing ? 'typing' : 'discrete', true, `value:${key}`);
    // After the gesture's split: its flush may record the closing step.
    this.pendingValueWrite = true;
  }

  /**
   * What a typing run at this caret continues in. The title's key must equal
   * the one its write passes to {@link beginValueEdit} (`YjsManager.setPageField`).
   */
  private static typingKeyOf(caret: CaretSnapshot): string {
    return caret.title === true ? 'value:page:title' : `${caret.blockId}#${caret.inputIndex}`;
  }

  /**
   * Whether a gesture of this kind joins the open step, as in Notion: typing
   * joins typing in the same input or a merge; a merge joins typing in its
   * input or a merge; an Enter joins only Enters (typing, Enter, typing stays
   * three steps, U033).
   * @param kind - the gesture's kind
   * @param liveKey - the input the caret is in
   */
  private continuesOpenRun(kind: GestureKind, liveKey: string | null): boolean {
    const open = this.typingInputKey;

    switch (kind) {
      case 'typing':
        return liveKey !== null && (liveKey === open || open === MERGE_RUN);
      case 'merge':
        return open !== null && open !== SPLIT_RUN && (open === MERGE_RUN || open === liveKey);
      case 'split':
        return open === SPLIT_RUN;
      case 'discrete':
        return false;
    }
  }

  /**
   * What the step a gesture of this kind opens continues in.
   * @param kind - the gesture's kind
   * @param liveKey - the input the caret is in
   */
  private static runKeyOf(kind: GestureKind, liveKey: string | null): string | null {
    switch (kind) {
      case 'typing':
        return liveKey;
      case 'split':
        return SPLIT_RUN;
      case 'merge':
        // The caret lands in the block above, not known at the keydown.
        return MERGE_RUN;
      case 'discrete':
        return null;
    }
  }

  /** Marks the current task as a gesture's, until the task ends. */
  private openGestureTask(): void {
    if (this.gestureTaskOpen) {
      return;
    }

    this.gestureTaskOpen = true;
    setTimeout(() => {
      this.gestureTaskOpen = false;
    }, 0);
  }

  /**
   * @param kind - see {@link beginGesture}
   * @param keepPending - keep a caret-before that is still pending instead of
   *   taking the live caret
   * @param typingKey - what a typing run continues in, when it is not a block
   *   input (a tracked value)
   */
  private startGesture(kind: GestureKind, keepPending: boolean, typingKey?: string): boolean {
    if (this.isPerformingUndoRedo) {
      return false;
    }

    this.beforeGestureHook();
    this.restoredCaret = null;
    this.gestures++;
    this.gesturesDriveSteps = true;
    this.openGestureTask();
    // The finished step's caret-after is where its own writes left the caret.
    this.applyHeldAfter();

    const live = this.liveCaretSnapshot();

    if (live !== null && this.openEntry !== null && this.openEntry === this.caretUndoStack.at(-1)) {
      this.openEntry.after = live;
    }
    this.openEntry = null;

    const liveKey = typingKey ?? (live === null ? null : UndoHistory.typingKeyOf(live));
    const now = Date.now();
    const inWindow = this.captureHolds > 0 || now - this.typingRunStart <= TYPING_WINDOW_MS;
    const continuesTyping = inWindow && this.continuesOpenRun(kind, liveKey);

    if (!continuesTyping) {
      this.closeStepForGesture();
      this.typingRunStart = now;
    }
    this.typingInputKey = UndoHistory.runKeyOf(kind, liveKey);

    // After the split: its flush can consume (and reset) the pending snapshot.
    // A continued step keeps its own: a split's write can land after the next Enter.
    if (live !== null && !((keepPending || continuesTyping) && this.hasPendingCaret)) {
      this.pendingCaretBefore = live;
      this.hasPendingCaret = true;
    }

    return !continuesTyping;
  }

  /**
   * Split, and remember where the closed step ends. The step counts as open
   * when yjs would still have merged a write into it, or when the split's own
   * flush just created it.
   */
  private closeStepForGesture(): void {
    const { undoManager } = this;
    const lengthBefore = undoManager.undoStack.length;
    // yjs stamps `lastChange` with the Date.now lib0 saved at import. Fake
    // timers swap only the global one, so there the two clocks can differ.
    const wasOpen = undoManager.lastChange !== 0 && Date.now() - undoManager.lastChange < undoManager.captureTimeout;

    this.splitStep();

    const stack = undoManager.undoStack;
    const top = stack.at(-1) ?? null;

    this.lastClosedStep = {
      open: wasOpen || stack.length > lengthBefore ? top : null,
      top,
      undoLength: stack.length,
      caretLength: this.caretUndoStack.length,
    };
  }

  /**
   * The step the last gesture start closed. Read it right after
   * {@link beginGesture} returns true.
   */
  public get closedStep(): ClosedStep | null {
    return this.lastClosedStep;
  }

  /**
   * Land a write that belongs to the step `closed` ended (a save that was in
   * flight when the gesture started) without joining the gesture's step.
   *
   * - The gesture has not written yet: `tracked` lands as usual. The caller
   *   closes the step after it.
   * - The closed step was open: `untracked` joins it.
   * - It was not: `tracked` becomes a step of its own, under the gesture's.
   * - History moved under the gesture (an undo): the write is not landed.
   * @param closed - from {@link closedStep}
   * @param tracked - the write
   * @param untracked - the same write, run without capture
   * @returns false when the caller must land the write as usual
   */
  public landLateWrite(closed: ClosedStep, tracked: () => void, untracked: () => void): boolean {
    if (!this.gestureWroteSince(closed)) {
      return false;
    }

    if (closed.open !== null || this.stepUnderGesture.has(closed)) {
      this.addToClosedStep(closed, untracked);
    } else {
      this.insertStepUnder(closed, tracked);
    }

    return true;
  }

  /**
   * Whether the gesture that closed `closed` has written its own step, with
   * the history under it untouched since.
   * @param closed - from {@link closedStep}
   */
  public gestureWroteSince(closed: ClosedStep): boolean {
    const stack = this.undoManager.undoStack;
    const intact = stack.length >= closed.undoLength && (closed.top === null || stack[closed.undoLength - 1] === closed.top);

    return intact && (stack.length > closed.undoLength || this.caretUndoStack.length > closed.caretLength);
  }

  /**
   * Run the tracked write `fn` as a step of its own at `closed`'s end, under
   * the steps written since. The step on top stays open.
   * @param closed - where the step goes
   * @param fn - the tracked write
   */
  private insertStepUnder(closed: ClosedStep, fn: () => void): void {
    const { undoManager } = this;
    const stack = undoManager.undoStack;
    const lastChange = undoManager.lastChange;
    const openEntry = this.openEntry;
    const gestureEntry = this.caretUndoStack[closed.caretLength];
    const lengthBefore = stack.length;

    undoManager.stopCapturing();
    this.withoutCaretMark(fn);
    undoManager.lastChange = lastChange;
    this.openEntry = openEntry;

    if (stack.length === lengthBefore) {
      return;
    }

    const item = stack.pop();

    if (item === undefined) {
      return;
    }

    stack.splice(closed.undoLength, 0, item);
    // More late writes of the same typing join it.
    this.stepUnderGesture.set(closed, item);

    const entry = this.entryByStackItem.get(item);

    if (entry === undefined) {
      return;
    }

    this.caretUndoStack.splice(this.caretUndoStack.lastIndexOf(entry), 1);
    this.caretUndoStack.splice(closed.caretLength, 0, entry);
    // The caret the gesture started from is where this write's typing ended.
    entry.before = gestureEntry?.before ?? entry.before;
    entry.after = gestureEntry?.before ?? entry.after;
  }

  /**
   * Run the untracked write `fn` as part of the step `closed` ended.
   *
   * Only `fn`'s first transaction joins the step; call it outside any
   * transaction and after the write buffer is flushed.
   * @param closed - the closed step
   * @param fn - the untracked write
   */
  private addToClosedStep(closed: ClosedStep, fn: () => void): void {
    const step = this.stepUnderGesture.get(closed) ?? closed.open;
    const doc = this.undoManager.doc;

    if (step === null || doc._transaction !== null) {
      fn();

      return;
    }

    const join = (transaction: Y.Transaction): void => {
      doc.off('afterTransaction', join);

      const written = writtenBy(transaction);

      step.insertions = Y.mergeDeleteSets([step.insertions, written.insertions]);
      step.deletions = Y.mergeDeleteSets([step.deletions, written.deletions]);
    };

    doc.on('afterTransaction', join);
    try {
      fn();
    } finally {
      doc.off('afterTransaction', join);
    }
  }

  /**
   * A split inside one gesture, for a conversion the user undoes on its own
   * (a markdown shortcut, an emoji). Its caret-before is the caret from before
   * the flush: the handler moves the caret before its write marks one. It
   * also ends the typing run, so the next keystroke starts a new step.
   */
  public startSubStep(): void {
    const caret = this.captureCaretSnapshot();

    this.splitStep();
    this.typingInputKey = null;

    if (!this.hasPendingCaret) {
      this.pendingCaretBefore = caret;
      this.hasPendingCaret = true;
    }
  }

  /**
   * The step about to be written starts from these blocks selected, not from
   * the caret its gesture began with: a drag picks its blocks up.
   * @param ids - the picked-up blocks
   * @param shown - blocks shown beside a hidden sibling at pickup; see {@link CaretSnapshot.shown}
   */
  public markBlocksBefore(ids: readonly string[], shown: readonly string[] = []): void {
    const [first] = ids;

    if (first === undefined) {
      return;
    }

    // Called at drop time: only what the drag itself hid is kept, so undo
    // never switches a tab the user changes later somewhere else.
    const switched = shown.filter(id => this.blok.BlockManager.getBlockById(id)?.holder.classList.contains('hidden') === true);

    this.pendingCaretBefore = {
      blockId: first,
      inputIndex: 0,
      offset: 0,
      blocks: [...ids],
      ...(switched.length > 0 ? { shown: switched } : {}),
    };
    this.hasPendingCaret = true;
  }

  /**
   * Keep the open step open past the capture timeout, for a gesture the user
   * can pause in the middle of (a pointer drag, an IME composition). Every
   * hold must be released.
   */
  public holdCapture(): void {
    this.captureHolds++;
    this.undoManager.captureTimeout = Infinity;
  }

  /**
   * Release one {@link holdCapture}.
   */
  public releaseCapture(): void {
    this.captureHolds = Math.max(0, this.captureHolds - 1);

    if (this.captureHolds === 0) {
      this.undoManager.captureTimeout = CAPTURE_TIMEOUT_MS;
    }
  }

  /**
   * The caret snapshot, only when the live selection is in one of this
   * editor's blocks. The `currentBlock` fallback of {@link captureCaretSnapshot}
   * would invent an offset from a selection that lives elsewhere.
   */
  private liveCaretSnapshot(): CaretSnapshot | null {
    const selected = this.blockSelectionSnapshot();

    if (selected !== null) {
      return selected;
    }

    const anchorNode = window.getSelection()?.anchorNode ?? null;

    if (anchorNode === null) {
      return null;
    }
    if (this.blok?.BlockManager?.getBlockByChildNode(anchorNode) === undefined) {
      return this.blok === undefined ? null : this.titleCaretSnapshot();
    }

    return this.captureCaretSnapshot();
  }

  /**
   * The focused element, when it is a control of one of this editor's blocks
   * and not a place to type: a checkbox or a button.
   */
  private focusedBlockControl(): { control: HTMLElement; blockId: string } | null {
    const control = document.activeElement;
    const holder = control instanceof HTMLElement ? control.closest('[data-blok-id]') : null;
    const blockId = holder?.getAttribute('data-blok-id') ?? null;
    const isControl = control instanceof HTMLButtonElement
      || (control instanceof HTMLInputElement && (control.type === 'checkbox' || control.type === 'radio'));

    if (!isControl || blockId === null || this.blok?.BlockManager?.getBlockById(blockId)?.holder !== holder) {
      return null;
    }

    return { control, blockId };
  }

  /**
   * The block selection, when blocks are selected. Kept out of
   * {@link captureCaretSnapshot}: that also reads a step's caret-after in the
   * middle of the step's writes, while the selection is still being cleared.
   */
  private blockSelectionSnapshot(): CaretSnapshot | null {
    const selection = this.blok?.BlockSelection;

    // Asked on every key and caret move: `selectedBlocks` walks the whole document.
    if (selection === undefined || !selection.anyBlockSelected) {
      return null;
    }

    const ids = selection.selectedBlocks.map((block) => block.id);
    const [first] = ids;

    return first === undefined ? null : { blockId: first, inputIndex: 0, offset: 0, blocks: ids };
  }

  /**
   * A pending caret-before belongs to the caret it was taken from. Once the
   * caret is in another block or input, a later write with no gesture of its
   * own (an API call) must not inherit it.
   */
  private dropPendingCaretIfMoved(): void {
    const pending = this.pendingCaretBefore;

    if (!this.hasPendingCaret || pending === null) {
      return;
    }

    const live = this.liveCaretSnapshot();

    if (live !== null && (live.blockId !== pending.blockId || live.inputIndex !== pending.inputIndex)) {
      this.resetPendingCaretState();
    }
  }

  /**
   * Whether `undo()` would apply something: the same walk, read without
   * changing the doc. The entries it sets aside are skipped here.
   */
  public canUndo(): boolean {
    if (this.nothingUndoable) {
      return false;
    }

    return this.walkOrder('undo').some(({ group, item }) => group !== undefined
      ? group.length > 0 && !this.groupWasDisplacedSince(group, 'to') && !this.movesReadOnly(group)
      : item !== undefined && this.itemWouldApply(item, 'undo'));
  }

  /**
   * The entries of one direction newest first, the way `undo()`/`redo()`
   * reach them: in caret stack order, then any yjs item left without one.
   * @param direction - which stacks to read
   */
  private walkOrder(direction: 'undo' | 'redo'): Array<{ group?: MoveHistoryEntry; item?: StackItem }> {
    const undo = direction === 'undo';
    const groups = [...(undo ? this.moveUndoStack : this.moveRedoStack)].reverse();
    const items = [...(undo ? this.undoManager.undoStack : this.undoManager.redoStack)].reverse();
    const carets = [...(undo ? this.caretUndoStack : this.caretRedoStack)].reverse();
    const inOrder = carets.map((entry) => entry.kind === 'move' ? { group: groups.shift() } : { item: items.shift() });

    return [...inOrder, ...items.map((item) => ({ item }))];
  }

  /**
   * Whether replaying this yjs item on its own would change the doc and is
   * not refused.
   * @param stackItem - an undo or redo stack item
   * @param direction - which stack it is on
   */
  private itemWouldApply(stackItem: StackItem, direction: 'undo' | 'redo'): boolean {
    return !this.isRefused(this.scanTopEntry([stackItem])) &&
      this.undoWouldApply(stackItem, direction);
  }

  /**
   * Whether undoing `stackItem` would change the doc, read without changing
   * it. Mirrors `popStackItem` and `redoItem` of yjs 13.6: an item it
   * inserted that is live and the filter lets go, or an item it deleted that
   * yjs can bring back (its parent is live or comes back too, and no other
   * client wrote the same map key since). Where yjs follows a redo chain this
   * answers yes, so a mismatch errs toward "can undo"; the press then
   * measures the truth (see {@link nothingUndoable}).
   * @param stackItem - an undo or redo stack item
   * @param direction - which stack it is on
   */
  private undoWouldApply(stackItem: StackItem, direction: 'undo' | 'redo'): boolean {
    const doc = this.blocksScope?.doc ?? null;

    if (doc === null) {
      return true;
    }

    const { scope, undoStack, redoStack } = this.undoManager;
    const inScope = (item: Y.Item): boolean =>
      scope.some((type) => (type as unknown) === doc || Y.isParentOf(type as Y.AbstractType<unknown>, item));
    const inTheWay = deleteSetOf(this.inTheWayOf(stackItem));
    const deletedByStacks = (id: Y.ID): boolean => Y.isDeleted(inTheWay, id) ||
      [...undoStack, ...redoStack].some((other) => Y.isDeleted(other.deletions, id));
    // yjs gives up on a map key another client wrote after this item, unless
    // that write is one undo/redo would remove anyway.
    const keyIsFree = (item: Y.Item): boolean => {
      const cursor = { right: item.right };

      while (cursor.right !== null && cursor.right.redone === null) {
        if (!Y.isDeleted(stackItem.insertions, cursor.right.id) && !deletedByStacks(cursor.right.id)) {
          return false;
        }
        cursor.right = cursor.right.right;
      }

      return true;
    };
    const born = this.blocksBornInPoppedEntry;
    const replaced = this.blocksReplacedInPoppedEntry;
    const spares = this.sparesTextOfBornBlocks;
    const deletable: Y.Item[] = [];
    const toRedo = new Set<Y.Item>();
    const canBringBack = (item: Y.Item): boolean => {
      const parentItem = item.parent instanceof Y.AbstractType ? item.parent._item : null;
      const parentStaysDeleted = parentItem !== null && parentItem.deleted && parentItem.redone === null &&
        (!toRedo.has(parentItem) || !canBringBack(parentItem));

      return item.redone !== null || (!parentStaysDeleted && (item.parentSub === null || keyIsFree(item)));
    };

    const probeScan = this.scanTopEntry([stackItem]);

    this.blocksBornInPoppedEntry = probeScan.born;
    this.blocksReplacedInPoppedEntry = probeScan.replaced;
    this.sparesTextOfBornBlocks = direction === 'redo';
    try {
      doc.transact((transaction) => {
        Y.iterateDeletedStructs(transaction, stackItem.insertions, (struct) => {
          if (struct instanceof Y.Item && (struct.redone !== null || (!struct.deleted && inScope(struct) && this.mayUndoDelete(struct)))) {
            deletable.push(struct);
          }
        });
        Y.iterateDeletedStructs(transaction, stackItem.deletions, (struct) => {
          if (struct instanceof Y.Item && inScope(struct) && !Y.isDeleted(stackItem.insertions, struct.id)) {
            toRedo.add(struct);
          }
        });
      });
    } finally {
      this.blocksBornInPoppedEntry = born;
      this.blocksReplacedInPoppedEntry = replaced;
      this.sparesTextOfBornBlocks = spares;
    }

    return deletable.length > 0 || [...toRedo].some(canBringBack) || this.pageKeysToEmpty(stackItem).length > 0;
  }

  /**
   * Deleted items yjs would take for another client's write, and so leave out
   * what `stackItem` brings back under the same key:
   *
   * - blocks of this editor under the same ids. A paste after a cut makes them.
   *   Once that paste is undone and a new action drops its redo step, no stack
   *   names them;
   * - values anyone wrote into a block after this step deleted it. They are gone
   *   with the block, so without the old value the key would stay empty. A
   *   parent that is live, or back already, keeps the newer value.
   * @param stackItem - the undo or redo stack item about to be replayed
   */
  private inTheWayOf(stackItem: StackItem): Y.Item[] {
    const blocks = this.blocksScope;
    const doc = blocks?.doc ?? null;

    if (doc === null) {
      return [];
    }

    const found: Y.Item[] = [];

    doc.transact((transaction) => {
      Y.iterateDeletedStructs(transaction, stackItem.deletions, (struct) => {
        if (!(struct instanceof Y.Item) || struct.parentSub === null || struct.right === null) {
          return;
        }
        const isBlock = struct.parent === blocks;
        const parentItem = struct.parent instanceof Y.AbstractType ? struct.parent._item : null;

        if (!isBlock && (parentItem === null || !parentItem.deleted || parentItem.redone !== null)) {
          return;
        }
        const cursor: { item: Y.Item | null } = { item: struct.right };

        while (cursor.item !== null) {
          if (cursor.item.deleted && cursor.item.redone === null && (!isBlock || cursor.item.id.client === doc.clientID)) {
            found.push(cursor.item);
          }
          cursor.item = cursor.item.right;
        }
      });
    });

    return found;
  }

  /**
   * The live page values replaying `stackItem` must also remove. A page field
   * written into an empty key undoes by deleting the item that write made, but
   * a `record: false` write replaced that item, so yjs finds nothing to delete
   * and the key keeps the host value. The gate is yjs's own rule for bringing
   * back a map value (`redoItem`): every later value at the key is one the
   * history removes or redid. So right after the host write nothing applies,
   * and once a recorded change on top is undone, the key empties.
   * @param stackItem - the undo or redo stack item about to be replayed
   */
  private pageKeysToEmpty(stackItem: StackItem): Y.Item[] {
    const doc = this.blocksScope?.doc ?? null;

    if (doc === null) {
      return [];
    }

    const { undoStack, redoStack } = this.undoManager;
    const removedByHistory = (id: Y.ID): boolean => Y.isDeleted(stackItem.insertions, id) ||
      [...undoStack, ...redoStack].some((other) => Y.isDeleted(other.deletions, id));
    const latest = (item: Y.Item): Y.Item | null => {
      const cursor: { item: Y.Item | null } = { item };

      while (cursor.item !== null && cursor.item.redone !== null) {
        const next = Y.getItem(doc.store, cursor.item.redone);

        cursor.item = next instanceof Y.Item ? next : null;
      }

      return cursor.item;
    };
    // The last value right of `item`, or null when a value the history keeps is in the way.
    const tailFrom = (item: Y.Item): Y.Item | null => {
      const cursor: { item: Y.Item | null } = { item };

      while (cursor.item !== null && cursor.item.right !== null) {
        const right: Y.Item = cursor.item.right;

        cursor.item = right.redone !== null || removedByHistory(right.id) ? latest(right) : null;
      }

      return cursor.item;
    };

    return [...doc.getMap('page')._map.values()].flatMap((head) => {
      const values: Y.Item[] = [];
      const cursor: { item: Y.Item | null } = { item: head };

      while (cursor.item !== null) {
        values.push(cursor.item);
        cursor.item = cursor.item.left;
      }

      const written = values.find((item) => Y.isDeleted(stackItem.insertions, item.id));
      // A step that replaced a value brings it back through yjs itself.
      const replaced = values.some((item) => Y.isDeleted(stackItem.deletions, item.id));

      if (written === undefined || replaced || !written.deleted || written.redone !== null) {
        return [];
      }

      const tail = tailFrom(written);

      return tail !== null && tail !== written && !tail.deleted ? [tail] : [];
    });
  }


  /**
   * Whether `redo()` would apply something: the same walk, read without
   * changing the doc. Redo reaches past an overruled move and a spent item
   * only; a refused or waiting item holds every later step back.
   */
  public canRedo(): boolean {
    for (const { group, item } of this.walkOrder('redo')) {
      const verdict = this.redoVerdict(group, item);

      if (verdict !== null) {
        return verdict;
      }
    }

    return false;
  }

  /**
   * What a redo walk decides at one entry: true when it applies, false when
   * it stops the walk, null when the walk goes on past it.
   * @param group - the entry's move group, if it is a move
   * @param item - the entry's yjs item, if it is an edit
   */
  private redoVerdict(group: MoveHistoryEntry | undefined, item: StackItem | undefined): boolean | null {
    if (group !== undefined) {
      return group.length > 0 && !this.groupWasDisplacedSince(group, 'from') && !this.movesReadOnly(group) ? true : null;
    }
    if (item === undefined) {
      return null;
    }
    if (this.itemWouldApply(item, 'redo')) {
      return true;
    }

    const waits = this.isRefused(this.scanTopEntry([item])) ||
      this.wasBlockedBySparing(item) || this.isShadowed(item, []);

    return waits ? false : null;
  }

  /**
   * Record a move entry for undo and clear the redo stack.
   * This is the standard undo/redo behavior: new actions invalidate the redo stack.
   * Also records caret position before/after the move(s).
   * @param entry - Move history entry to record
   * @param skipCaretCapture - If true, skip caret capture (used by endMoveGroup which handles it separately)
   */
  private recordMoveForUndo(entry: MoveHistoryEntry, skipCaretCapture = false): void {
    this.moveUndoStack.push(entry);
    this.moveRedoStack = [];
    this.stampReplayAnchor(entry);

    // The yjs redo branch has to die with it. A move's own transaction uses the
    // UNTRACKED 'move' origin (the placement stacks own its history, and a
    // tracked one would record every move twice), so yjs bails out of
    // `addStackItem` before the `else if (!redoing) this.clear(false, true)`
    // that normally drops its redoStack on a new action. Left alone, the next
    // `redo()` sees an empty caret redo stack, concludes "not a move", and
    // delegates to `undoManager.redo()` — replaying an edit the user already
    // undid. Inert when there is nothing to clear, and its transaction is
    // origin-less + touches no shared type, so no observer event escapes.
    this.undoManager.clear(false, true);

    // And a capture boundary. Without it the next tracked write merges into the
    // stack item recorded BEFORE the move ('stack-item-updated', so no new
    // caret entry), leaving the caret stack's top the move — one undo then
    // reverses the move instead of the edit typed after it.
    this.undoManager.stopCapturing();

    // Record caret positions for this move entry (single moves only)
    // Grouped moves handle caret tracking via startMoveGroup/endMoveGroup
    if (!skipCaretCapture) {
      this.noteLandedHidden(entry);
      this.finalizeCaretEntry();
    }
  }

  /**
   * Remember which moved blocks now sit inside a closed container.
   * @param entry - the move group just recorded
   */
  private noteLandedHidden(entry: MoveHistoryEntry): void {
    const BlockManager = this.blok?.BlockManager;

    if (BlockManager === undefined) {
      return;
    }

    const isHidden = hiddenBlockCheck(parentId => BlockManager.getBlockById(parentId));
    const hidden = entry
      .map(move => move.blockId)
      .filter((id) => {
        const block = BlockManager.getBlockById(id);

        return block !== undefined && isHidden(block);
      });

    if (hidden.length > 0) {
      this.landedHidden.set(entry, new Set(hidden));
    }
  }

  /**
   * Finalize and record a caret history entry.
   * Captures the current caret position as the "after" state,
   * pushes the entry to the undo stack, clears redo stack, and resets pending state.
   */
  private finalizeCaretEntry(): void {
    this.caretUndoStack.push({
      before: this.pendingCaretBefore,
      after: this.captureCaretSnapshot(),
      kind: 'move',
    });
    this.caretRedoStack = [];
    this.resetPendingCaretState();
  }

  /**
   * Start collecting move operations into a single undo group.
   * All moveBlock calls after this will be collected until endMoveGroup() is called.
   * Also captures caret position before the group starts.
   */
  public startMoveGroup(): void {
    this.markCaretBeforeChange();
    this.pendingMoveGroup = [];
  }

  /**
   * End the current move group and push all collected moves as a single undo entry.
   * If no moves were collected, nothing is added to the undo stack.
   * Also captures caret position after the group completes.
   */
  public endMoveGroup(): void {
    if (this.pendingMoveGroup !== null && this.pendingMoveGroup.length > 0) {
      // Record moves without auto-caret capture (we handle it here)
      this.recordMoveForUndo(this.pendingMoveGroup, true);
      this.noteLandedHidden(this.pendingMoveGroup);
      this.finalizeCaretEntry();
    }
    this.pendingMoveGroup = null;
  }

  /**
   * Execute multiple move operations as a single atomic undo group.
   * Provides exception safety: endMoveGroup is always called even if fn throws.
   * @param fn - Function containing move operations to execute atomically
   */
  public transactMoves(fn: () => void): void {
    // A nested call rides the open group; starting another would discard
    // the moves collected so far.
    if (this.pendingMoveGroup !== null) {
      fn();

      return;
    }

    this.startMoveGroup();
    try {
      fn();
    } finally {
      this.endMoveGroup();
    }
  }

  /**
   * Record a move operation. Called by YjsManager during moveBlock.
   * The entry's `from` placement must be captured from the doc BEFORE the
   * mutation and `to` after it.
   * @param entry - Move entry carrying both placements
   * @param isGrouped - Whether this is part of a grouped move operation
   */
  public recordMove(entry: SingleMoveEntry, isGrouped: boolean): void {
    if (isGrouped && this.pendingMoveGroup !== null) {
      // Grouped move: collect into pending group
      this.pendingMoveGroup.push(entry);
    } else {
      // Single move: record immediately
      this.markCaretBeforeChange();
      this.recordMoveForUndo([entry]);
    }
  }

  /**
   * Add a reparent to the in-flight move group as its own entry.
   *
   * Used by drag-reparent so that `undo` restores the parent relationship
   * atomically with the position. The caller (`BlockManager.setBlockParent`
   * when `YjsManager.isInMoveGroup` is true) is responsible for writing the
   * placement to Yjs through the no-capture flavor so the Y.UndoManager
   * does not also record the change.
   *
   * Never merged into an earlier entry of the same block: the group replays
   * its entries in reverse, and each `from` is only true while every later
   * entry is already undone. A merged entry jumps over the moves recorded
   * between its two writes, so its replay reads anchors that are not there.
   * @param blockId - id of the reparented block
   * @param from - the block's doc placement BEFORE the reparent write
   * @param to - the placement the reparent wrote
   */
  public recordParentChangeForPendingMove(
    blockId: string,
    from: BlockPlacement,
    to: BlockPlacement
  ): void {
    // Not inside a move group — nothing to attach to. Drop the hint.
    this.pendingMoveGroup?.push({ blockId, from, to });
  }

  /**
   * Capture the current caret position as a snapshot.
   * @returns CaretSnapshot or null if no block is focused
   */
  public captureCaretSnapshot(): CaretSnapshot | null {
    // Guard against being called before Blok is fully initialized
    if (this.blok === undefined || this.blok.BlockManager === undefined) {
      return null;
    }

    const titleCaret = this.titleCaretSnapshot();

    if (titleCaret !== null) {
      return titleCaret;
    }

    const toolSelection = this.liveToolSelection();
    const caret = this.liveCaretOrCurrentBlock();

    if (toolSelection === null) {
      return caret;
    }

    return { ...(caret ?? { blockId: toolSelection.blockId, inputIndex: 0, offset: 0 }), toolSelection };
  }

  /** The caret half of {@link captureCaretSnapshot}. */
  private liveCaretOrCurrentBlock(): CaretSnapshot | null {
    const { BlockManager } = this.blok;

    // Prefer the block the caret is *actually* in (the live DOM selection) over
    // `BlockManager.currentBlock`. The latter is updated by a debounced (180ms)
    // selectionchange handler, so it can lag behind the real caret — e.g. when
    // the caret just moved into another block and an undoable change fires before
    // the debounce. Trusting the stale block records a snapshot whose blockId
    // belongs to one block while the offset is read from another, sending the
    // caret to the wrong block on undo/redo.
    //
    // Resolution must stay side-effect free: this runs inside the Yjs
    // `stack-item-added` / `stack-item-updated` listeners (mid-transaction), so
    // it uses the read-only `getBlockByChildNode` rather than
    // `setCurrentBlockByChildNode`, which would mutate `currentBlockIndex` and
    // corrupt in-flight merge/undo operations.
    //
    // Fall back to currentBlock when there is no in-block selection (e.g. focus
    // is on a toolbar control, or selectionchange hasn't set it yet for nested
    // blocks like table cell paragraphs).
    // The range start, not the anchor: a backward range is recorded from its
    // start, so offset/end/endIn mean the same both ways, and marked `backward`.
    const liveSelection = pageSelection();
    const startNode = liveSelection?.getRangeAt(0).startContainer ?? null;
    const selectionBlock = startNode !== null
      ? BlockManager.getBlockByChildNode(startNode)
      : undefined;

    const currentBlock = selectionBlock ?? BlockManager.currentBlock;

    if (currentBlock === undefined) {
      return null;
    }

    // When the snapshot comes from the live selection, derive the input + offset
    // from that same selection so the inputIndex/offset stay consistent with the
    // block id (a multi-input block records the input the caret is actually in).
    // Otherwise fall back to the block's tracked current input.
    const selectedIndex = selectionBlock !== undefined && startNode !== null
      ? currentBlock.inputs.findIndex(
        candidate => candidate === startNode || candidate.contains(startNode)
      )
      : -1;

    // Focus in a tool's own keyboard (a grid, a popover field) is no caret: the
    // currentBlock fallback would make undo focus that block's first input.
    if (selectedIndex === -1 && document.activeElement?.closest(`[${DATA_ATTR.keyboardOwner}]`) != null) {
      return null;
    }

    const inputIndex = selectedIndex !== -1 ? selectedIndex : currentBlock.currentInputIndex;
    const input = selectedIndex !== -1 ? currentBlock.inputs[selectedIndex] : currentBlock.currentInput;

    const offset = input !== undefined ? getCaretOffset(input) : 0;
    const end = input !== undefined ? UndoHistory.selectionEndIn(input) : null;
    const endIn = input !== undefined && end === null ? this.selectionEndInOtherBlock(input) : null;
    const backward = (end !== null || endIn !== null) && UndoHistory.isBackward(liveSelection);

    return {
      blockId: currentBlock.id,
      inputIndex,
      offset,
      ...(end === null ? {} : { end }),
      ...(endIn === null ? {} : { endIn }),
      ...(backward ? { backward: true as const } : {}),
    };
  }

  /** Searches the page for `toolSelection` marks before the first key asks. A key that comes earlier does it itself. */
  public watchToolMarks(): void {
    const { redactor } = this.blok.UI.nodes;

    if (!this.blok.ReadOnly.isEnabled) {
      this.hasToolSelectionMark(redactor);
    }
  }

  /** Whether any element under `root` carries a `toolSelection` mark. Every keystroke asks. */
  private hasToolSelectionMark(root: HTMLElement | Document): boolean {
    if (this.toolMarks?.root !== root) {
      this.toolMarks?.disconnect();
      this.toolMarks = new AttributeWatch(root, DATA_ATTR.toolSelection);
    }

    return this.toolMarks.hasMatch;
  }

  /** A selection one of this editor's tools holds itself, read from its `toolSelection` mark. */
  private liveToolSelection(): NonNullable<CaretSnapshot['toolSelection']> | null {
    const root = this.blok.UI?.nodes?.redactor ?? document;

    if (!this.hasToolSelectionMark(root)) {
      return null;
    }

    for (const element of Array.from(root.querySelectorAll(`[${DATA_ATTR.toolSelection}]`))) {
      const block = this.blok.BlockManager.getBlockByChildNode(element);

      if (block === undefined) {
        continue;
      }

      const state = UndoHistory.parseToolSelection(element.getAttribute(DATA_ATTR.toolSelection));

      if (state !== null) {
        return { blockId: block.id, state };
      }
    }

    return null;
  }

  /** @param value - a `toolSelection` mark's JSON */
  private static parseToolSelection(value: string | null): Record<string, unknown> | null {
    try {
      const state: unknown = JSON.parse(value ?? '');

      return typeof state === 'object' && state !== null && !Array.isArray(state) ? state as Record<string, unknown> : null;
    } catch {
      return null;
    }
  }

  /** Whether a selection's anchor sits at its range's end. */
  private static isBackward(selection: Selection | null): boolean {
    if (selection === null || selection.rangeCount === 0 || selection.isCollapsed) {
      return false;
    }
    const range = selection.getRangeAt(0);

    return selection.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset;
  }

  /** The caret in the page title, or null when it is elsewhere. */
  private titleCaretSnapshot(): CaretSnapshot | null {
    const title = this.blok.PageTitle?.titleElement ?? null;
    // Loading a document asks once per block.
    const anchorNode = title === null ? null : pageSelection()?.anchorNode ?? null;

    if (title === null || anchorNode === null || !title.contains(anchorNode)) {
      return null;
    }
    const end = UndoHistory.selectionEndIn(title);

    return { blockId: '', inputIndex: 0, offset: getCaretOffset(title), title: true, ...(end === null ? {} : { end }) };
  }

  /**
   * Where a range that starts in `input` ends, when that is another block's input
   * @param input - the input the range starts in
   */
  private selectionEndInOtherBlock(input: HTMLElement): CaretSnapshot['endIn'] | null {
    const range = pageSelection()?.getRangeAt(0) ?? null;

    if (range === null || range.collapsed || !input.contains(range.startContainer) || input.contains(range.endContainer)) {
      return null;
    }

    const block = this.blok.BlockManager.getBlockByChildNode(range.endContainer);
    const inputIndex = block?.inputs.findIndex(candidate => candidate.contains(range.endContainer)) ?? -1;

    if (block === undefined || inputIndex === -1) {
      return null;
    }

    return { blockId: block.id, inputIndex, offset: textOffsetOf(block.inputs[inputIndex], range.endContainer, range.endOffset) };
  }

  /**
   * Text offset of the selection's end, when the selection is a range that
   * starts and ends inside `input`
   * @param input - the input the snapshot is taken in
   */
  private static selectionEndIn(input: HTMLElement): number | null {
    const range = pageSelection()?.getRangeAt(0) ?? null;

    if (range === null || range.collapsed || !input.contains(range.startContainer) || !input.contains(range.endContainer)) {
      return null;
    }

    return textOffsetOf(input, range.endContainer, range.endOffset);
  }

  /**
   * Mark the caret position before a change starts.
   * Call this before any operation that might be undoable.
   *
   * By default only the first call captures; subsequent calls are ignored until
   * the pending state is reset (when a change is recorded). This dedupes the
   * keydown + beforeinput pair for one keystroke and, crucially, prevents a
   * change's own follow-up writes (e.g. the deferred `syncBlockDataToYjs` after
   * an Enter split) from overwriting the genuine pre-change caret with the
   * post-change one.
   *
   * @param force - When true, always (re)capture, discarding any existing
   *   pending snapshot. Pass this from keyboard gesture handlers (keydown /
   *   beforeinput): a new gesture means the caret-before is the caret *now*, so
   *   a stale pending left dangling by a prior operation's no-op follow-up write
   *   must not survive into this one. Without it, the caret would restore to that
   *   stale position (e.g. the start of the wrong block) on undo.
   */
  public markCaretBeforeChange(force = false): void {
    if ((this.hasPendingCaret || this.nextWriteJoinsHeldStep()) && !force) {
      return;
    }

    this.pendingCaretBefore = this.captureCaretSnapshot();
    this.hasPendingCaret = true;
  }

  /**
   * Under a hold, yjs merges every write into the open step until a split
   * zeroes `lastChange`, so that step already has its caret-before.
   */
  private nextWriteJoinsHeldStep(): boolean {
    return this.captureHolds > 0
      && this.undoManager.lastChange !== 0
      && this.openEntry !== null
      && this.openEntry === this.caretUndoStack.at(-1);
  }

  /**
   * Map every stored caret snapshot of one block, after a peer rewrote its text.
   * @param blockId - the rewritten block
   * @param rebase - maps a snapshot taken against the old text
   */
  public rebaseCaretSnapshots(blockId: string, rebase: (snapshot: CaretSnapshot) => CaretSnapshot): void {
    const apply = (snapshot: CaretSnapshot | null): CaretSnapshot | null =>
      snapshot !== null && snapshot.blockId === blockId ? rebase(snapshot) : snapshot;

    for (const entry of [...this.caretUndoStack, ...this.caretRedoStack]) {
      entry.before = apply(entry.before);
      entry.after = apply(entry.after);
      if (this.selectionAtUndo.has(entry)) {
        this.selectionAtUndo.set(entry, apply(this.selectionAtUndo.get(entry) ?? null));
      }
    }
    this.pendingCaretBefore = apply(this.pendingCaretBefore);
  }

  /**
   * Update the "after" position of the most recent caret undo entry.
   * This is used when the caret is moved asynchronously (e.g., via requestAnimationFrame)
   * after a Yjs transaction has already captured the initial "after" position.
   */
  public updateLastCaretAfterPosition(): void {
    if (this.caretUndoStack.length === 0) {
      return;
    }

    const lastEntry = this.caretUndoStack[this.caretUndoStack.length - 1];
    lastEntry.after = this.captureCaretSnapshot();
  }

  /**
   * Restore scroll position if it jumped far from the original position.
   * This catches cases where caret restoration focused a distant block
   * (e.g., the referenced block was removed during undo and the fallback
   * set focus to the first block at the top of the article).
   */
  private restoreScrollIfJumped(savedScrollY: number): void {
    const placed = this.caretJustRestored && this.restoredCaret?.blocks === undefined;

    this.caretJustRestored = false;
    if (!placed && this.scrollMayWait) {
      restoreScrollBeforePaint(savedScrollY, () => window.innerHeight);

      return;
    }
    restoreScroll(savedScrollY, window.innerHeight);
    if (placed) {
      UndoHistory.revealCaret();
    }
  }

  /** A host callback ran during this undo or redo and may scroll: the scroll place goes back in the call itself. */
  public noteHostHeard(): void {
    this.scrollMayWait = false;
  }

  /**
   * Restore caret position from a snapshot.
   * Handles edge cases: null snapshot, deleted block, invalid input index,
   * and disconnected inputs (e.g., after table DOM rebuild during undo).
   * @param snapshot - where to put the caret
   * @param openHidden - open a closed toggle or tab around it; false restores nothing there instead
   */
  private restoreCaretSnapshot(snapshot: CaretSnapshot | null, openHidden = true): boolean {
    if (snapshot === null) {
      // No snapshot available — preserve whatever focus state exists after the
      // DOM update rather than actively destroying the selection.
      return false;
    }

    if (snapshot.blocks !== undefined) {
      this.reopenShown(snapshot.shown ?? []);

      return this.selectBlocks(snapshot.blocks);
    }

    if (snapshot.toolSelection !== undefined) {
      return this.restoreToolSelection(snapshot.toolSelection.blockId, snapshot.toolSelection.state);
    }

    if (snapshot.title === true) {
      return this.blok.PageTitle.focusAt(snapshot.offset, snapshot.end);
    }

    const { BlockManager, Caret } = this.blok;
    const block = BlockManager.getBlockById(snapshot.blockId);

    // Block no longer exists. Do NOT yank the caret to the first block at the
    // document START — that is the user-visible "caret jumps to the very
    // beginning on undo/redo" bug. The snapshot recorded a position deep in the
    // document; teleporting to the top is never the right recovery and loses the
    // user's place. Preserve whatever focus state exists after the DOM update
    // instead (same philosophy as the null-snapshot branch above).
    if (block === undefined) {
      return false;
    }

    // The caret cannot land in hidden content. Closed tabs and closed toggles
    // both open: neither open state is in history, so this undoes no replay.
    const hidden = hiddenAncestors(block, id => BlockManager.getBlockById(id));

    if (!openHidden && hidden.length > 0) {
      // A caret left in hidden text would edit what nobody sees.
      const selection = window.getSelection();
      const anchor = selection?.anchorNode ?? null;

      if (anchor !== null && hidden.some(parent => parent.holder.contains(anchor))) {
        selection?.removeAllRanges();
      }

      return false;
    }
    hidden.reverse().forEach(parent => parent.call('expand'));

    // No caret can go into a block with no text (a callout's own colour): select it.
    if (block.inputs.length === 0 && block.holder.isConnected) {
      return this.selectBlocks([block.id]);
    }

    // Get the specific input within the block
    const input = block.inputs[snapshot.inputIndex];

    // A native field keeps its own undo history: the next redo key would go
    // there and never reach this one. Leave the focus where the undo found it.
    if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) {
      return false;
    }

    if (input !== undefined && input.isConnected) {
      // A block selection left from before would take the next key, and a
      // stale current block the next edit.
      this.blok.BlockSelection.clearSelection();
      BlockManager.setCurrentBlockByChildNode(input);
      Caret.setToInput(input, Caret.positions.DEFAULT, snapshot.offset);
      this.selectRange(input, snapshot);

      return true;
    }

    // Input is disconnected or doesn't exist (e.g., the block was removed from
    // a table cell during undo but still exists in BlockManager). Try to find
    // a connected sibling block in the same parent context.
    if (block.parentId != null) {
      const lastConnectedSibling = BlockManager.blocks
        .filter(b => b.parentId === block.parentId && b.id !== block.id && b.inputs.length > 0 && b.inputs[0].isConnected)
        .at(-1);

      if (lastConnectedSibling !== undefined) {
        Caret.setToBlock(lastConnectedSibling, Caret.positions.END);

        return true;
      }

      // No connected siblings — try the parent block itself
      const parentBlock = BlockManager.getBlockById(block.parentId);

      if (parentBlock !== undefined) {
        Caret.setToBlock(parentBlock, Caret.positions.START);

        return true;
      }
    }

    // Fall back to block start
    Caret.setToBlock(block, Caret.positions.START);

    return true;
  }


  /**
   * Show again each block that was shown when the step began and is hidden now.
   * @param ids - see {@link CaretSnapshot.shown}
   */
  private reopenShown(ids: readonly string[]): void {
    ids.forEach((id) => {
      const block = this.blok.BlockManager.getBlockById(id);

      if (block?.holder.classList.contains('hidden') === true) {
        block.call('expand');
      }
    });
  }

  /**
   * Select the blocks that still exist, with no caret: the state Escape
   * leaves. One block also takes the arrow keys, as after Escape.
   * @param ids - the blocks to select
   * @returns false when none of them exists
   */
  private selectBlocks(ids: readonly string[]): boolean {
    const { BlockManager, BlockSelection } = this.blok;
    const found = ids.flatMap((id) => BlockManager.getBlockById(id) ?? []);

    if (found.length === 0) {
      return false;
    }

    // The other blocks of the selection are gone: one block saves the caret, see putSelectionAside.
    if (found.length === 1) {
      this.settleSelectionAside();
    }

    // One focusable block takes navigation mode back below, so leaving it is
    // not announced. Same condition as adoptSelectionIntoNavigationMode.
    BlockSelection.disableNavigationMode(false, !(found.length === 1 && found[0].focusable));
    BlockSelection.clearSelectionExcept(new Set(found));
    // The next edit and the toolbar follow the current block.
    BlockManager.currentBlock = found[0];
    const foundIds = new Set(found.map(block => block.id));
    const hasAncestorIn = (block: Block): boolean => {
      const parent = block.parentId === null ? undefined : BlockManager.getBlockById(block.parentId);

      return parent !== undefined && (foundIds.has(parent.id) || hasAncestorIn(parent));
    };

    const opened = new Set<string | null>();

    found.forEach((block) => {
      // Inside another found block it opens nothing: a collapsed toggle in the selection stays collapsed.
      // Every ancestor counts, not only the hidden ones: a selected database shows, its closed row does not.
      if (!opened.has(block.parentId) && !hasAncestorIn(block)) {
        opened.add(block.parentId);
        hiddenAncestors(block, id => BlockManager.getBlockById(id))
          .reverse()
          .forEach(parent => parent.call('expand'));
      }
    });
    BlockSelection.selectBlocks(found);

    // A focused input gets its caret back after the replay's DOM writes.
    // Focus goes to the body, as after Escape: that is Blok's block-selection
    // focus model. "Never drop focus to the body" (FR4) is for caret steps.
    this.blurFocusedBlock();
    BlockSelection.adoptSelectionIntoNavigationMode();

    return true;
  }

  /** Takes the focus out of a block, so a block selection holds the keys. */
  private blurFocusedBlock(): void {
    const active = document.activeElement;

    if (active instanceof HTMLElement && this.blok.BlockManager.getBlockByChildNode(active) !== undefined) {
      active.blur();
    }
  }

  /**
   * Hand a recorded tool selection back to its block, with no caret and no
   * block selection (Notion U162).
   * @param blockId - the tool's block
   * @param state - the selection it recorded
   */
  private restoreToolSelection(blockId: string, state: Record<string, unknown>): boolean {
    const block = this.blok.BlockManager.getBlockById(blockId);

    if (block === undefined) {
      return false;
    }

    this.blok.BlockSelection.clearSelection();
    const active = document.activeElement;

    if (active instanceof HTMLElement && active !== document.body) {
      active.blur();
    }
    window.getSelection()?.removeAllRanges();
    block.call('restoreHistorySelection', state);

    return true;
  }

  /**
   * Re-select a range the snapshot recorded (collapsed carets have no `end`)
   * @param input - the restored input
   * @param snapshot - the snapshot being restored
   */
  private selectRange(input: HTMLElement, snapshot: CaretSnapshot): void {
    if (snapshot.endIn !== undefined) {
      this.selectRangeAcrossBlocks(input, snapshot, snapshot.endIn);

      return;
    }

    if (snapshot.end === undefined) {
      return;
    }

    const start = UndoHistory.rangeStart(input, snapshot.offset);
    const end = resolveCaretRange(input, snapshot.end);

    if (start !== null && end !== null) {
      const [base, extent] = snapshot.backward === true ? [end, start] : [start, end];

      window.getSelection()?.setBaseAndExtent(base.startContainer, base.startOffset, extent.startContainer, extent.startOffset);
      this.showToolbarForRange();
    }
  }

  /**
   * Where a range starting at `offset` starts. At the end of a text node it
   * starts in the next one instead, so a range over a marked word sits inside
   * the mark and the toolbar shows that mark pressed.
   * @param input - the input the range starts in
   * @param offset - the text offset
   */
  private static rangeStart(input: HTMLElement, offset: number): Range | null {
    const range = resolveCaretRange(input, offset);
    const node = range?.startContainer;

    if (range === null || !(node instanceof Text) || range.startOffset < node.length) {
      return range;
    }

    const walker = document.createTreeWalker(input, NodeFilter.SHOW_TEXT);

    walker.currentNode = node;

    const cursor = { next: walker.nextNode() };

    while (cursor.next !== null && !(cursor.next instanceof Text && cursor.next.length > 0)) {
      cursor.next = walker.nextNode();
    }
    const { next } = cursor;

    if (next !== null) {
      range.setStart(next, 0);
      range.collapse(true);
    }

    return range;
  }

  /**
   * Show the inline toolbar over a restored range. An open one stays open,
   * with its sub-menu, but its pressed states still show the marks from
   * before the replay, so they are read again.
   */
  private showToolbarForRange(): void {
    const { InlineToolbar } = this.blok;

    if (InlineToolbar.opened) {
      InlineToolbar.followRestoredRange();
    } else {
      void InlineToolbar.tryToShow();
    }
  }

  /**
   * Re-select a range that ended in another block's input
   * @param input - the restored input, where the range starts
   * @param snapshot - the snapshot being restored
   * @param endIn - where the range ends
   */
  private selectRangeAcrossBlocks(input: HTMLElement, snapshot: CaretSnapshot, endIn: NonNullable<CaretSnapshot['endIn']>): void {
    const endInput = this.blok.BlockManager.getBlockById(endIn.blockId)?.inputs[endIn.inputIndex];

    if (endInput === undefined || !endInput.isConnected) {
      return;
    }

    const start = UndoHistory.rangeStart(input, snapshot.offset);
    const end = resolveCaretRange(endInput, endIn.offset);

    if (start !== null && end !== null) {
      const from = { node: start.startContainer, offset: start.startOffset };
      const to = { node: end.startContainer, offset: end.startOffset };

      if (snapshot.backward === true) {
        applyDirectedSpanningSelection(to, from);
      } else {
        applyDirectedSpanningSelection(from, to);
      }
      this.showToolbarForRange();
    }
  }

  /**
   * Scroll just enough to show a restored caret. Runs after
   * {@link restoreScrollIfJumped}, which can throw the page back past it.
   */
  private static revealCaret(): void {
    const selection = window.getSelection();

    if (selection !== null && selection.rangeCount > 0) {
      showCaret(selection.getRangeAt(0).getBoundingClientRect());
    }
  }

  /**
   * Clear all history stacks (move, caret, and Yjs UndoManager) and pending state.
   * Used when loading new data or destroying the manager.
   */
  public clear(): void {
    this.moveUndoStack = [];
    this.moveRedoStack = [];
    this.pendingMoveGroup = null;
    this.caretUndoStack = [];
    this.caretRedoStack = [];
    this.pendingCaretBefore = null;
    this.hasPendingCaret = false;
    this.isPerformingUndoRedo = false;
    this.replayStackItem = null;
    this.poppedStackItem = null;
    this.openEntry = null;
    this.restoredCaret = null;
    this.typingInputKey = null;
    this.nothingUndoable = false;
    this.outsideSteps = new WeakMap();
    // Holds are left alone: each holder still owns its release.
    this.undoManager.clear();
  }

  /**
   * Cleanup on destroy.
   */
  public destroy(): void {
    document.removeEventListener('selectionchange', this.selectionChangeHandler);
    this.toolMarks?.disconnect();
    this.toolMarks = null;
    this.stopDocWatch?.();
    this.stopDocWatch = null;
    this.clear();
    this.undoManager.destroy();
  }
}
