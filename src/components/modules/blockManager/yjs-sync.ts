/**
 * @class BlockYjsSync
 * @classdesc Handles Yjs synchronization for blocks
 * @module BlockYjsSync
 */
import { Array as YArray, Map as YMap, XmlText as YXmlText } from 'yjs';

import type { BlockToolData, SanitizerConfig } from '../../../../types';
import { BlockToolAPI } from '../../block';
import { REPLAYED_DEPTH, REPLAYED_ORDER } from '../../utils/index-move-neighbours';
import type { Block } from '../../block';
import { modificationsObserverBatchTimeout } from '../../constants';
import { DATA_ATTR } from '../../constants/data-attributes';
import { logLabeled } from '../../utils';
import { childrenIn, indexIn, orderStamp } from '../../utils/block-structure';
import { acceptsChildren, isChildToolAllowed } from '../../utils/child-tools';
import { listWithout } from '../../utils/child-list';
import { delayTogether } from '../../utils/delay-together';
import { moveElementAfter, moveElementBefore } from '../../utils/html';
import { longestRun } from '../../utils/longest-run';
import { composeOldShapeData, holdsWordsOfOthers } from '../../utils/old-shape';
import { equals } from '../../utils/object';
import { forgetNoSelection, holdNoSelection, pageSelection } from '../../utils/page-selection';
import { sanitizeBlocks, stripUnsafeUrlsDeep } from '../../utils/sanitizer';
import { dfsOrder, flatIndexForPlacement, isRunInPlace, subtreeEnd, type TreePlacement } from '../../utils/tree-order';
import type { YjsManager } from '../yjs';
import type { BlockChangeEvent, BlockReplayCapture, TransactionOrigin } from '../yjs/types';

import type { BlockFactory } from './factory';
import { findOwn } from '../../utils/own-element';
import { hiddenAncestors, hideUnderCollapsedParent, isCollapsedContainer, isSelfPlacedParent, slotlessRun } from './new-block-placement';
import { adjustCaretOffset, captureCaretAcrossMove, captureCaretAcrossRebuild, captureCaretAcrossRewrite, putCaretInto } from './remote-edit-caret';
import { readCaretPosition } from '../collaboration/caret-position';
import type { MovedCaret, TextPlace } from '../yjs/moved-text';
import type { BlockOperations } from './operations';
import type { BlockRepository } from './repository';
import type { BlocksStore, ComposeBlockOptions } from './types';
import { appendAll, insertAll } from '../../../shared/large-arrays';
import { RestoredOrders } from './restored-orders';


/**
 * Dependencies needed by BlockYjsSync
 */
export interface BlockYjsSyncDependencies {
  /** YjsManager instance */
  YjsManager: YjsManager;
  /** BlockOperations instance for suppressing stopCapturing during atomic operations */
  operations?: BlockOperations;
  /** Editor-level sanitizer config (`config.sanitizer`), applied to remote block data */
  sanitizer?: SanitizerConfig;
  /**
   * Effective read-only state of the editor, read lazily at the moment it
   * matters. Read-only is the ARBITRATED answer — the host's own wish OR
   * collaboration's veto (unsynced, write-denied, terminally disconnected) —
   * so this one lever also covers a write-denied collaboration member.
   * Omitted in harnesses; absent means "writable".
   */
  isReadOnly?: () => boolean;
  /** Whether other people share the document. Read lazily, like `isReadOnly`. */
  isShared?: () => boolean;
}

/**
 * A block record narrowed off the doc. Peers are untrusted: handing a
 * non-Y.Map `data` to `yMapToObject` throws inside the observer and takes
 * every other block in the same dispatch down with it.
 */
interface BlockRecord {
  type: string;
  data: YMap<unknown>;
  tunes: YMap<unknown> | undefined;
  parentId: string | undefined;
  lastEditedAt: number | undefined;
  lastEditedBy: string | null;
  lastEditedWith: string | null;
}

interface AtomicOperationOptions {
  /** Keep the sync window open through the next animation frame */
  extendThroughRAF?: boolean;
  /**
   * Scope the window to this block's subtree (see `isReconciling`). Omit for
   * structural work, which suppresses every block's write-back.
   */
  blockId?: string;
  /**
   * A local insert's window. A block's own `dispatchChange` in its frame tail
   * is the caller's write, not this window's echo (see
   * `isOwnWriteInLocalWindow`). Ignored while an undo, redo or peer event is
   * being applied.
   */
  ownWritesPass?: boolean;
}

/**
 * Sync handler callbacks for DOM updates
 */
export interface SyncHandlers {
  /** Called to get current block index */
  getBlockIndex: (block: Block) => number;
  /**
   * Called to insert a default block. `id` pins the new block's id — the
   * remove-the-last-block auto-repair derives a deterministic one so two peers
   * reacting to the same removal converge on ONE block.
   */
  insertDefaultBlock: (skipYjsSync: boolean, id?: string) => Block;
  /** Called to set the parent of a block, updating contentIds and DOM placement */
  setBlockParent: (block: Block, parentId: string | null) => void;
  /** Whether {@link setBlockParent} would change nothing but the child order. */
  isAlreadyPlaced?: (block: Block, parentId: string) => boolean;
  /** {@link setBlockParent} for siblings next to each other. False, with nothing changed, when they must go one by one. */
  setParentOfRun?: (run: readonly Block[], parentId: string | null) => boolean;
  /**
   * Move a block and its subtree to a tree placement (model, holders,
   * visibility), without writing the document.
   */
  placeBlock: (block: Block, placement: TreePlacement) => void;
  /** Called to replace a block at a specific index with a new block instance */
  replaceBlock: (index: number, newBlock: Block) => void;
  /** Re-apply depth and indent to a block and its descendants, without moving them */
  reindentSubtree?: (block: Block) => void;
  /** Called when a block is removed during undo/redo (before DOM removal) */
  onBlockRemoved: (block: Block, index: number, replaySource?: 'history' | 'remote') => void;
  /** Called when a block is added during undo/redo (after insertion) */
  onBlockAdded: (block: Block, index: number, replaySource?: 'history' | 'remote') => void;
  /**
   * Called, inside the reconcile window, when undo/redo or a peer changed a
   * block's data. A tool with no editable DOM (a database row) makes no
   * mutation of its own, so without this nothing tells its parent to redraw.
   */
  onBlockChanged?: (block: Block, replaySource?: 'history' | 'remote') => void;
  /** Tell the host a block changed, without writing it to the document. */
  announceBlockChanged?: (block: Block) => void;
  onBlockReplayed?: (capture: BlockReplayCapture) => void;
  /**
   * Write a block's current content back to the document, bypassing the echo
   * gate. Used to replay a mutation that was suppressed as a reconciler echo
   * but turned out to be the user's — see `noteSuppressedMutation`.
   */
  resyncBlockData: (block: Block, options?: { untracked?: boolean; heldUserEdit?: boolean; normalize?: 'all'; derivedFrom?: readonly string[] }) => void;
}

/** Up to this many moved blocks are checked one by one; past it, one read of the whole order costs less. */
const FEW_MOVED = 64;

/**
 * BlockYjsSync handles synchronization between DOM blocks and Yjs document
 */
/**
 * Whether an add event is the editor materialising a change it did not make.
 *
 * Only a REMOTE add opens a settling window. An undo/redo add is replaying the
 * user's own history, and a restored block normalises nothing — so opening a
 * window there bought nothing and left the caret inside it, which made the
 * first keystroke typed within 400ms of a Ctrl+Z land untracked and therefore
 * un-undoable.
 * @param origin - origin of the block change event, when the caller knows it
 */
const isMaterializingOrigin = (origin?: BlockChangeEvent['origin']): boolean => origin === 'remote';

/**
 * Who a replayed block is rebuilt for, handed to the tool as `replaySource`:
 * this client's own undo/redo, or a peer's change.
 * @param origin - origin of the block change event
 */
const replaySourceOf = (origin?: BlockChangeEvent['origin']): 'history' | 'remote' | undefined => {
  if (origin === 'remote') {
    return 'remote';
  }

  return origin === 'undo' || origin === 'redo' ? 'history' : undefined;
};

export class BlockYjsSync {
  private readonly dependencies: BlockYjsSyncDependencies;
  private readonly repository: BlockRepository;
  private readonly factory: BlockFactory;
  private readonly handlers: SyncHandlers;

  /**
   * Counter to track active Yjs sync operations (undo/redo) to prevent re-syncing back.
   * Uses a counter instead of boolean to handle overlapping async operations safely.
   */
  private yjsSyncCount = 0;

  /**
   * Operations not scoped to one block: structural batches, holder
   * reconciles, view rebuilds. While one is open EVERY block's write-back is
   * an echo.
   */
  private unscopedSyncCount = 0;

  /**
   * Blocks whose own update (remote or replayed) is in flight, counted per
   * id for overlapping windows. Only that block's subtree is an echo — a
   * peer typing in one block must not drop the local user's keystrokes in
   * another.
   */
  private readonly reconcilingBlocks = new Map<string, number>();

  /**
   * Blocks this client added to the document while a sync window was open (a
   * tool minting children in `rendered()` or in its read-only lift). They are
   * not replay, so their parent's data, which references them, must be written
   * too — or the doc keeps orphans and every boot mints another set.
   * Cleared when the window closes.
   */
  private readonly addedLocallyDuringSync = new Set<string>();

  /**
   * Blocks that mutated while their reconcile window was open, so the
   * write-back was dropped as the reconciler's own echo.
   *
   * The window covers `setData`'s await AND one animation frame, which is long
   * enough for the user to type into — and that keystroke looks exactly like
   * the echo. Dropping it lost the character for good: the next peer rewrite
   * replaces the block's DOM from the document, which never received it.
   *
   * So the drop is deferred, not final: when the window closes, the block is
   * saved once more. A real echo diffs to nothing and writes nothing, so this
   * costs one save and adds no undo step; a keystroke reaches the document.
   */
  private readonly suppressedMutations = new Set<string>();

  /** The order stamp at the last {@link drainSuppressedMutations}. */
  private drainedAtOrder: number | null = null;

  /**
   * Blocks the user typed into while their reconcile window was open.
   *
   * `beforeinput` is the provenance the DOM alone does not carry: only the
   * user produces one, so a mutation that follows it inside the window is a
   * keystroke and not the reconciler's rewrite. Without it a replay cannot
   * tell the two apart, and replaying the reconciler's own normalisation
   * (a convert to toggle rewrites the block's content) lands a second undo
   * step, so one CMD+Z no longer reverts the convert.
   */
  private readonly userTypedWhileReconciling = new Set<string>();

  /**
   * Blocks whose write-back was dropped inside a window that had already
   * finished its own work — the RAF/await TAIL, where nothing is rewriting
   * the DOM any more.
   *
   * Provenance the DOM does not carry cannot be had for these: a paste
   * (`Paste.processDataTransfer` preventDefaults the clipboard event) and an
   * inline tool (the mark engine rewrites nodes directly) fire no
   * `beforeinput`, so `userTypedWhileReconciling` can never see them. What IS
   * knowable is CAUSALITY: a mutation that arrives while no reconcile body is
   * on the stack was not produced by one. It is replayed, but UNTRACKED — a
   * true echo diffs to nothing and writes nothing, a tool's own late
   * normalisation lands without becoming an undo step (which is what kept a
   * convert to toggle at one CMD+Z), and a user edit reaches the document
   * instead of being lost.
   */
  private readonly deferredMutations = new Set<string>();

  /**
   * How many reconcile BODIES are executing right now.
   *
   * `yjsSyncCount` stays up through the RAF extension, so it cannot tell
   * "the reconciler is rewriting this block" from "the window is only still
   * open in case a tool echoes late". This counter can: it drops the moment
   * the operation's function returns (or its promise settles).
   */
  private activeOperationDepth = 0;

  /** Rewrites of undo and redo that wait for their tool, or whose answer is not worked in yet. */
  private readonly openHistoryRewrites = new Set<symbol>();

  /** Set while blocks they rebuilt are marked, but the selection as a whole is not settled. */
  private rebuiltByHistory: { blockId: string; endHold: () => void } | null = null;

  /**
   * Null until a person acts while a window is open. What changes after that,
   * outside of a body, is their edit. Only the blocks in this set stay the
   * document's: the ones rewritten since, and the ones a peer rewrote before.
   */
  private notTheActors: Set<string> | null = null;

  /** Blocks a peer's change rewrote, while a window still holds them. */
  private readonly rewrittenByPeer = new Set<string>();

  /** How many undo, redo or peer events are being applied right now. */
  private replayHandlerDepth = 0;

  /** Open sync windows marked `ownWritesPass`, frame tail included. */
  private passSyncCount = 0;

  /**
   * Blocks whose derived change (`dispatchChange({ derived: true })`) was held
   * in a window, with the keys it was worked out from. Its replay must still
   * join the step that wrote those keys.
   */
  private readonly heldDerivedChanges = new Map<string, readonly string[]>();

  /**
   * Blocks this reconciler has rewritten from the document during a window
   * that is still open.
   *
   * The echo is, by definition, the DOM reflecting what the reconciler just
   * wrote. For these blocks that baseline exists — the document itself — so a
   * dropped write-back can be replayed and let the diff decide: identical to
   * what was applied, it writes nothing; different, it is content the document
   * does not have and losing it is the data loss. That covers the edit paths
   * `beforeinput` provably cannot see (paste, inline tools), without guessing.
   *
   * A window nobody applied data through carries no such baseline (a convert's
   * structural window is one), and those keep the old, conservative drop.
   *
   * The value is the data that was APPLIED — the document's record after this
   * client's sanitizer ran, which is what the DOM is meant to end up holding.
   * Not the document's own value: the two differ for anything the sanitizer
   * strips (a peer's `sup` from a build that registers it) AND for anything it
   * merely normalises (`a & b` comes back `a &amp; b`, which is every
   * host-seeded block). Diffing the replay against the DOCUMENT would make
   * both of those look like user edits and write this client's view back over
   * the peer's content; diffing against what was applied tells them apart.
   */
  private readonly rewrittenFromDocument = new Map<string, BlockToolData>();

  /**
   * Blocks whose change the host was already told about in a window still
   * open. A rewrite reaches `blockDidMutated` twice: through the DOM echo and
   * through `onBlockChanged`, in either order. See `claimChangeAnnouncement`.
   * Holds the data a replay announced (null for a DOM mutation) and the task
   * it was announced in.
   */
  private readonly announcedChanges = new Map<string, { data: BlockToolData | null; task: number }>();

  /**
   * Counts tasks that announced a change. A later task is a new user action
   * (the next Mod+Z), even while the RAF-extended window is still open.
   * A key or pointer press also starts one: the browser can run input before
   * the timer that ends the task.
   */
  private announceTask = 0;
  private announceTaskEnding = false;
  private readonly startAnnounceTask = (event: Event): void => {
    if (event.isTrusted) {
      this.announceTask++;
    }
  };

  /**
   * The replay being announced right now and the data it applied. Not read
   * from `rewrittenFromDocument`: a later rewrite of the same block can
   * overwrite that before this one's setData resolves.
   */
  private replayAnnouncement: { blockId: string; data: BlockToolData } | null = null;

  /** Data a block's setData is still taking in: until it settles, `preservedData` is older than the screen. */
  private readonly applyingData = new Map<string, BlockToolData>();

  // Captured before setData awaits, not inferred from live block data.
  private readonly replayParticipation = new Map<string, 'history' | 'remote'>();

  /** How many peer changes are materialising blocks right now. */
  private peerMaterializeDepth = 0;

  /**
   * Open sync windows that a peer's change opened. Lives as long as the
   * window, setData's await and the RAF tail included.
   */
  private remoteSyncCount = 0;

  /**
   * Returns true if any Yjs sync operation is in progress
   */
  public get isSyncingFromYjs(): boolean {
    return this.yjsSyncCount > 0;
  }

  /**
   * Whether a sync window opened by a peer's change is still open.
   */
  public get isApplyingRemote(): boolean {
    return this.remoteSyncCount > 0;
  }

  /**
   * Records a block this client just added to the document inside a sync
   * window. See `addedLocallyDuringSync`.
   * @param blockId - the added block
   */
  public noteLocalAddDuringSync(blockId: string): void {
    if (this.isSyncingFromYjs) {
      this.addedLocallyDuringSync.add(blockId);
    }
  }

  /**
   * Whether any of `childIds` was added by this client inside the open sync
   * window. Their parent's data then has to reach the document.
   * @param childIds - the parent's children
   */
  public hasLocalAddDuringSync(childIds: readonly string[]): boolean {
    return this.addedLocallyDuringSync.size > 0 && childIds.some((id) => this.addedLocallyDuringSync.has(id));
  }

  /**
   * Whether an atomic operation's body is running now. False in the RAF tail
   * that `extendThroughRAF` keeps open after the body, where
   * `isSyncingFromYjs` is still true.
   */
  public get isRunningOperationBody(): boolean {
    return this.activeOperationDepth > 0;
  }

  /**
   * Whether a block's own `dispatchChange` right now is the caller's write and
   * not an echo: only the frame tails of local insert windows are open,
   * nothing is rewriting the block, and the window did not add it.
   * @param block - the block that dispatched the change
   */
  public isOwnWriteInLocalWindow(block: Block): boolean {
    return this.activeOperationDepth === 0
      && this.passSyncCount === this.yjsSyncCount
      && !this.addedLocallyDuringSync.has(block.id)
      && !this.isRewritingFromDocument(block)
      && !this.isMaterializing(block)
      && this.dependencies.YjsManager.getBlockById(block.id) !== undefined;
  }

  /**
   * Whether a mutation of `block` right now is the reconciler's own echo:
   * a structural batch is open, or the block or one of its ancestors is
   * being updated from the doc. Gates the write-back in
   * `BlockManager.blockDidMutated`.
   * @param block - the block that mutated
   */
  public isReconciling(block: Block): boolean {
    if (this.unscopedSyncCount > 0) {
      return true;
    }

    return this.reconcilingBlocks.size > 0 && this.isInReconciledSubtree(block, new Set());
  }

  /**
   * Whether the document is rewriting `block`'s content in a window still
   * open. Narrower than `isReconciling`: an unscoped window only adds, moves
   * or removes blocks, so it never makes a save of an existing block stale.
   * @param block - the block whose save is about to be written
   */
  public isRewritingFromDocument(block: Block): boolean {
    return (this.reconcilingBlocks.size > 0 && this.isInReconciledSubtree(block, new Set()))
      || this.wasRewrittenFromDocument(block, new Set());
  }

  /**
   * Whether the blocks rendering right now come from a peer's change. Only
   * the client that authored a block may normalise it into the shared
   * document: a receiver's write of a default races the author's own choice
   * of that key, and Y.Map picks the winner by client id.
   */
  public get isMaterializingFromPeer(): boolean {
    return this.peerMaterializeDepth > 0;
  }

  /**
   * Run `fn` marked as a peer's materialisation when `origin` is remote.
   * @param origin - who made the change
   * @param fn - the work that renders blocks
   */
  private asPeerChange(origin: TransactionOrigin | undefined, fn: () => void): void {
    if (origin !== 'remote') {
      fn();

      return;
    }

    this.peerMaterializeDepth++;

    try {
      fn();
    } finally {
      this.peerMaterializeDepth--;
    }
  }

  /**
   * Whether a change of `block` should be announced to the host now. Inside a
   * reconcile window only the first announcement per block and task goes out,
   * so one undo or one remote update is one onChange, and so is an undo and a
   * peer update landing in the same task. A rewrite with other data in a LATER
   * task (a second Mod+Z before the window's frame) goes out too: a parent
   * that redraws from the first one would never see it. A keystroke in the
   * window is the user's own change and always goes out.
   *
   * A block rewritten from the document is announced by the reconciler
   * alone. Its DOM mutations stay silent here, because a paste or a tool's
   * change looks just like the echo; the replay on close announces the ones
   * that differ from what was applied.
   * @param block - the block that changed
   * @param source - 'replay' when the reconciler reports the change it applied
   */
  public claimChangeAnnouncement(block: Block, source: 'mutation' | 'replay'): boolean {
    if (!this.isReconciling(block) || this.userTypedWhileReconciling.has(block.id)) {
      return true;
    }

    if (source === 'mutation' && this.rewrittenFromDocument.has(block.id)) {
      return false;
    }

    const applied = source === 'replay' && this.replayAnnouncement?.blockId === block.id ? this.replayAnnouncement.data : null;

    const announced = this.announcedChanges.get(block.id);

    if (announced !== undefined && (
      applied === null || announced.data === null || announced.task === this.announceTask || equals(applied, announced.data)
    )) {
      return false;
    }

    this.announcedChanges.set(block.id, { data: applied, task: this.announceTask });
    this.endAnnounceTaskLater();

    return true;
  }

  private endAnnounceTaskLater(): void {
    if (this.announceTaskEnding) {
      return;
    }
    this.announceTaskEnding = true;
    // A macrotask: every microtask of this task (setData's awaits, onChange) still counts as this task.
    setTimeout(() => {
      this.announceTaskEnding = false;
      this.announceTask++;
    }, 0);
  }

  /**
   * Record that `block` mutated while it was being reconciled, so the drop can
   * be re-checked once the window closes. See `suppressedMutations`.
   * @param block - the block whose mutation was dropped as an echo
   */
  public noteSuppressedMutation(block: Block): void {
    if (this.userTypedWhileReconciling.has(block.id)) {
      this.suppressedMutations.add(block.id);

      // Written now, not on close: the next peer update of this block rewrites
      // its DOM from the document, and the held key is only in the DOM. The
      // write must reach the buffer before that update, whose
      // `applyRemoteUpdate` flushes it first so Yjs merges the two. Inside a
      // body the DOM is still being rewritten, so that key waits for the drain.
      if (this.activeOperationDepth === 0 && !this.destroyed) {
        this.handlers.resyncBlockData(block, { heldUserEdit: true });
      }

      return;
    }

    // Recorded when nothing here could have produced this mutation (no
    // reconcile body is running), or when a baseline to diff against exists
    // because this block WAS rewritten from the document. Both replay
    // untracked — see `deferredMutations` and `rewrittenFromDocument`.
    if (this.activeOperationDepth === 0 || this.wasRewrittenFromDocument(block, new Set())) {
      this.deferredMutations.add(block.id);
      if (block.isDerivedChange) {
        this.heldDerivedChanges.set(block.id, [...block.derivedFrom]);
      }
    }
  }

  /**
   * Record that the reconciler is applying the document's data to `block`'s
   * DOM, so a write-back dropped inside that window has a baseline to be
   * diffed against on replay. Cleared when the block leaves every window.
   * @param blockId - id of the block being rewritten from the document
   * @param appliedData - the sanitized record the block's DOM is being set to
   */
  private markRewrittenFromDocument(blockId: string, appliedData: BlockToolData): void {
    this.rewrittenFromDocument.set(blockId, appliedData);
    this.notTheActors?.add(blockId);
    if (this.peerMaterializeDepth > 0) {
      this.rewrittenByPeer.add(blockId);
    } else {
      this.rewrittenByPeer.delete(blockId);
    }
  }

  /**
   * Whether `block` or one of its ancestors was rewritten from the document
   * in a still-open window — a container's rewrite re-renders its children.
   * @param block - the block whose mutation is being classified
   * @param visited - ids already walked, guarding a cyclic parent chain
   */
  private wasRewrittenFromDocument(block: Block | undefined, visited: Set<string>): boolean {
    if (block === undefined || visited.has(block.id)) {
      return false;
    }

    if (this.rewrittenFromDocument.has(block.id)) {
      return true;
    }

    visited.add(block.id);

    const parent = block.parentId === null ? undefined : this.repository.getBlockById(block.parentId);

    return this.wasRewrittenFromDocument(parent, visited);
  }

  /**
   * Whether the user typed into `block` in a reconcile window still open.
   * @param block - the block to check
   */
  public hasUserTypedWhileReconciling(block: Block): boolean {
    return this.userTypedWhileReconciling.has(block.id);
  }

  /** Where the local caret goes once the block a peer moved its text to has redrawn. */
  private caretToFollow: { anchor: MovedCaret; head: MovedCaret } | null = null;

  /** The local caret when it is in a block's own text, counted from both ends of that text. */
  public localCaret(): { blockId: string; anchor: TextPlace; head: TextPlace } | null {
    // Asked anew for each message. An older "none" misses a caret put in a block
    // since then without its focus, and the peer's text would drop that caret.
    forgetNoSelection();

    const selection = pageSelection();
    const node = selection?.focusNode ?? null;
    const block = node === null ? undefined : this.repository.getBlockByChildNode(node);
    const position = block === undefined ? null : readCaretPosition(block.id, block.inputs, selection);

    if (block === undefined || position === null || position.inputIndex !== 0) {
      return null;
    }

    const length = (block.inputs[0].textContent ?? '').length;
    const place = (offset: number): TextPlace => ({ before: offset, after: length - offset });

    return { blockId: block.id, anchor: place(position.anchor), head: place(position.head) };
  }

  /**
   * A peer's merge or split moved the text the caret was in: put the caret at
   * the same character in its new block, now and again after each redraw the
   * update still has under way. The next key ends it.
   * @param anchor - where the selection starts
   * @param head - where the caret is
   */
  public followCaret(anchor: MovedCaret, head: MovedCaret): void {
    const following = { anchor, head };

    this.caretToFollow = following;
    this.placeFollowedCaret(head.blockId);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (this.caretToFollow === following) {
        this.caretToFollow = null;
      }
    }));
  }

  /**
   * @param blockId - a block that was just redrawn
   */
  private placeFollowedCaret(blockId: string): void {
    const following = this.caretToFollow;
    const input = following?.head.blockId === blockId ? this.repository.getBlockById(blockId)?.inputs[0] : undefined;

    if (following === null || input === undefined) {
      return;
    }

    const length = (input.textContent ?? '').length;
    const offsetOf = ({ place, fromEnd }: MovedCaret): number => (fromEnd ? length - place.after : place.before);

    putCaretInto(input, offsetOf(following.anchor), offsetOf(following.head));
  }

  /**
   * Record that the user typed into `block`. Only meaningful while the block
   * is reconciling — that is the window whose mutations are otherwise dropped.
   * @param block - the block the input event targeted
   */
  public noteUserInput(block: Block): void {
    this.caretToFollow = null;
    if (this.isReconciling(block)) {
      this.userTypedWhileReconciling.add(block.id);
    }
  }

  /**
   * A person starts to do something. Only counts while a window is open: what
   * they change from now on is not the rewrite that opened it. A tool may
   * still finish a peer's rewrite late, so of those blocks only the ones they
   * act in become theirs.
   * @param blocks - the blocks they act in
   */
  public noteUserAct(blocks: ReadonlyArray<Block | undefined>): void {
    if (this.yjsSyncCount === 0) {
      return;
    }
    this.notTheActors = new Set(Array.from(this.rewrittenByPeer).filter((id) => {
      const only = new Set([id]);

      return !blocks.some((block) => this.isInOrUnder(block, only));
    }));
  }

  /** Whether a person acted while a window was open, and it is still open. */
  public get isUserActing(): boolean {
    return this.notTheActors !== null;
  }

  /**
   * Take a change inside an open window for the user's, when they acted after
   * the window opened and nothing else could have made it.
   * @param block - the block that changed
   */
  public claimForUser(block: Block): void {
    const { notTheActors } = this;

    if (notTheActors === null || this.activeOperationDepth > 0 || block.isDerivedChange || this.isInOrUnder(block, notTheActors)) {
      return;
    }
    this.userTypedWhileReconciling.add(block.id);
  }

  private isInOrUnder(block: Block | undefined, ids: ReadonlySet<string>, visited = new Set<string>()): boolean {
    if (block === undefined || visited.has(block.id)) {
      return false;
    }
    visited.add(block.id);

    return ids.has(block.id) || (block.parentId !== null && this.isInOrUnder(this.repository.getBlockById(block.parentId), ids, visited));
  }

  /**
   * Write now, as user edits, the mutations held because the user typed into a
   * block inside an open window. The drain writes them only when the window
   * closes, so two keys in one window became one step. The record stays: the
   * drain's replay diffs to nothing once this write has landed.
   */
  public landHeldUserEdits(): void {
    if (this.destroyed || this.activeOperationDepth > 0) {
      return;
    }

    this.suppressedMutations.forEach((blockId) => {
      const block = this.repository.getBlockById(blockId);

      if (block !== undefined) {
        this.handlers.resyncBlockData(block, { heldUserEdit: true });
      }
    });
  }

  /**
   * Re-save every block whose suppressed mutation has left ALL open windows.
   *
   * Driven by `isReconciling`, never by the id the closing window carried.
   * The window is SUBTREE-scoped, so a container's window suppresses its
   * children too; keying the replay on the window's own id left every nested
   * block's keystroke stranded — which is most of Blok, since a table cell, a
   * toggle child and a column child are all children of a container that
   * reconciles as a whole.
   *
   * The same check covers an unscoped (structural) window, which suppresses
   * every block: while one is open `isReconciling` is true for everything, so
   * nothing is consumed and the record survives to be replayed when it closes.
   */
  private drainSuppressedMutations(closed?: string): void {
    const order = orderStamp();

    // Only the last window to close looks at every record. One before it can free no block but its own.
    if (order === this.drainedAtOrder && this.unscopedSyncCount === 0 && this.reconcilingBlocks.size > 0 && this.drainLeaf(closed)) {
      return;
    }

    // A block with a window of its own, or any block under a window over the page, is still held.
    // That holds only while no block came or went: the record of a removed block goes at once.
    const isSettled = order === this.drainedAtOrder;
    const isHeld = (blockId: string): boolean => isSettled && (this.unscopedSyncCount > 0 || this.reconcilingBlocks.has(blockId));

    this.drainedAtOrder = order;

    this.announcedChanges.forEach((_data, blockId) => {
      if (isHeld(blockId)) {
        return;
      }

      const block = this.repository.getBlockById(blockId);

      if (block === undefined || !this.isReconciling(block)) {
        this.announcedChanges.delete(blockId);
      }
    });

    const pending = new Set<string>();
    const collect = (blockId: string): void => {
      if (!isHeld(blockId)) {
        pending.add(blockId);
      }
    };

    this.suppressedMutations.forEach(collect);
    this.deferredMutations.forEach(collect);
    this.userTypedWhileReconciling.forEach(collect);
    this.rewrittenFromDocument.forEach((_data, blockId) => collect(blockId));

    pending.forEach((blockId) => this.drainRecordOf(blockId));
  }

  /**
   * {@link drainSuppressedMutations} for one block with nothing under it.
   * @param blockId - the block whose window closed, if it has one
   * @returns false when other blocks may be free too
   */
  private drainLeaf(blockId: string | undefined): boolean {
    const block = blockId === undefined ? undefined : this.repository.getBlockById(blockId);

    if (blockId === undefined || block?.contentIds.length !== 0) {
      return false;
    }
    if (!this.isReconciling(block)) {
      this.announcedChanges.delete(blockId);
    }

    const holds = [this.suppressedMutations, this.deferredMutations, this.userTypedWhileReconciling, this.rewrittenFromDocument];

    if (holds.some((held) => held.has(blockId))) {
      this.drainRecordOf(blockId);
    }

    return true;
  }

  /**
   * Settle what is held for one block, if no window holds it any more.
   * @param blockId - the block
   */
  private drainRecordOf(blockId: string): void {
    // Looked up fresh: a rematerialise replaces the instance that mutated,
    // and saving the dead one would write a block the document no longer has.
    const block = this.repository.getBlockById(blockId);

    if (block !== undefined && this.isReconciling(block)) {
      return;
    }

    const suppressed = this.suppressedMutations.delete(blockId);
    const deferred = this.deferredMutations.delete(blockId);
    const appliedFromDocument = this.rewrittenFromDocument.get(blockId);
    const derivedFrom = this.heldDerivedChanges.get(blockId);

    this.heldDerivedChanges.delete(blockId);

    // The baseline belongs to the window that just closed; a later window
    // must arm itself.
    this.rewrittenFromDocument.delete(blockId);
    this.replayParticipation.delete(blockId);

    // Cleared together with the record, or a stale "the user typed here"
    // flag would make this block's every later reconciler rewrite replay.
    this.userTypedWhileReconciling.delete(blockId);

    if ((suppressed || deferred) && block !== undefined && !this.destroyed) {
      // No user provenance, but a baseline to diff against: the block may be
      // holding nothing but the reconciler's own rewrite, and writing that
      // back would push this client's sanitized view over the peer's
      // content. Let the applied value decide.
      const derived = derivedFrom === undefined ? {} : { normalize: 'all' as const, derivedFrom };

      if (!suppressed && appliedFromDocument !== undefined) {
        void this.replayUnlessItIsTheRewrite(block, appliedFromDocument, derived);

        return;
      }

      // A record with no user provenance goes back untracked: it may still
      // be the editor's own late rewrite, and that must not become an undo
      // step of its own. A held derived change still joins its source's step.
      this.handlers.resyncBlockData(block, suppressed ? { untracked: false } : { untracked: true, ...derived });
    }
  }

  /**
   * Replay a dropped write-back, unless what the block holds is exactly what
   * the reconciler put there.
   *
   * The baseline is the data that was applied, so this is the diff the replay
   * always meant to take: identical means the DOM is still showing the
   * reconciler's own rewrite and writing it back could only overwrite the
   * document with this client's reading of it — the sanitize-write-back data
   * loss. Different means content arrived that the rewrite did not put there
   * (a paste, an inline tool), and dropping it would lose it for good.
   *
   * Failure mode: a user edit that really does land here is still written as a
   * whole save, so a peer's markup this client strips is lost with it. That is
   * the same trade every ordinary user edit on such a block makes — `save()`
   * reads the DOM, and the DOM never had it — and it is bounded to the block
   * the user actually edited.
   *
   * @param block - the block whose dropped write-back is being re-checked
   * @param appliedFromDocument - the sanitized record the reconciler applied
   * @param derived - a held derived change's sync options
   */
  private async replayUnlessItIsTheRewrite(
    block: Block,
    appliedFromDocument: BlockToolData,
    derived: { normalize?: 'all'; derivedFrom?: readonly string[] }
  ): Promise<void> {
    // The only caller voids this promise, so a tool whose `save()` throws has
    // no catcher anywhere and surfaces as an unhandled rejection the host reads
    // as an unattributed page error. Reported, not swallowed — the same
    // treatment `syncBlockDataToYjs` gives the resync path it hands off to.
    // `null` only ever comes from the catch — `save()` itself returns a record
    // or `undefined`, and both mean "carry on".
    const saved = await block.save().catch((error: unknown): null => {
      logLabeled(`Blok: saving block «${block.id}» to replay its write-back failed`, 'error', error);

      return null;
    });

    if (saved === null) {
      return;
    }

    // A rematerialise can land while the save is in flight, and the instance
    // that mutated is then no longer the document's.
    if (this.destroyed || this.repository.getBlockById(block.id) !== block) {
      return;
    }

    const ydata = this.dependencies.YjsManager.getBlockById(block.id)?.get('data');

    // save() leaves out a key at its default (depth: 0, isToggleable: false).
    // That is not new content, and the write's prune would delete the key the
    // replay just put back.
    const applied = saved === undefined
      ? appliedFromDocument
      : Object.fromEntries(Object.entries(appliedFromDocument).filter(([key]) => key in saved.data));

    if (saved !== undefined && this.holdsSameContent(ydata, applied, saved.data)) {
      return;
    }

    this.handlers.resyncBlockData(block, { untracked: true, ...derived });
    this.handlers.announceBlockChanged?.(block);
  }

  private isInReconciledSubtree(block: Block | undefined, visited: Set<string>): boolean {
    if (block === undefined || visited.has(block.id)) {
      return false;
    }

    if (this.reconcilingBlocks.has(block.id)) {
      return true;
    }

    visited.add(block.id);

    const parent = block.parentId === null ? undefined : this.repository.getBlockById(block.parentId);

    return this.isInReconciledSubtree(parent, visited);
  }

  /**
   * Blocks materialised from the document whose tool has not finished
   * normalising them yet, each with the timer that ends its window.
   *
   * `isReconciling` closes at the animation frame after the render, but a
   * tool's own normalisation — stamping a default, rewriting legacy rows into
   * block references — lands AFTER it, and the resulting write-back is the
   * EDITOR's, not the user's. Undoing it replays the editor's materialisation
   * against the document, which is not a state the user was ever in.
   *
   * Deliberately NARROWER and WEAKER than `isReconciling`: narrower because it
   * is scoped to the materialised subtree instead of suppressing every block,
   * weaker because it does not DROP the write — the value still reaches the
   * document, it just does not become an undo step.
   */
  private readonly settlingBlocks = new Map<string, () => void>();

  private readonly afterSettling = delayTogether(modificationsObserverBatchTimeout);

  /**
   * Whether a write-back for `block` right now belongs to the editor's own
   * materialisation of it (or of one of its ancestors) rather than to the user.
   * Gates the capture flavour in `BlockManager.flushBlockDataWrites`.
   * @param block - the block whose write-back is being classified
   */
  public isMaterializing(block: Block): boolean {
    return this.settlingBlocks.size > 0 && this.isInSettlingSubtree(block, new Set());
  }

  private isInSettlingSubtree(block: Block | undefined, visited: Set<string>): boolean {
    if (block === undefined || visited.has(block.id)) {
      return false;
    }

    if (this.settlingBlocks.has(block.id)) {
      return true;
    }

    visited.add(block.id);

    const parent = block.parentId === null ? undefined : this.repository.getBlockById(block.parentId);

    return this.isInSettlingSubtree(parent, visited);
  }

  /**
   * Open the settling window for a block the reconciler just materialised.
   * The window is bounded by the same 400ms mutation batch the write buffer
   * uses, so a block whose tool normalises nothing still settles — and the
   * first flushed write-back closes it earlier (see `settleMaterialization`),
   * keeping the window off a user edit that follows.
   * @param blockId - id of the block being materialised
   */
  private markMaterializing(blockId: string): void {
    this.settlingBlocks.get(blockId)?.();
    this.settlingBlocks.set(blockId, this.afterSettling(() => this.settleMaterialization(blockId)));
  }

  /**
   * Close one block's settling window.
   *
   * When the last one closes, capture is stopped: that is the SEAL. Y.UndoManager
   * merges anything that lands within its captureTimeout into the newest
   * entry, and the measured gap between the last hydration write and the user's
   * first keystroke was 11ms — so without the boundary one Ctrl+Z reverted the
   * user's word AND the editor's materialisation together. The boundary makes
   * the user's edit its own entry even if a hydration entry somehow exists.
   *
   * The delete precedes `stopCapturing` on purpose: `stopCapturing` drains the
   * write buffer, whose flush bodies call back into here.
   * @param blockId - id of the block that has settled
   */
  public settleMaterialization(blockId: string): void {
    const cancel = this.settlingBlocks.get(blockId);

    if (cancel === undefined) {
      return;
    }

    cancel();
    this.settlingBlocks.delete(blockId);

    if (this.settlingBlocks.size === 0) {
      this.dependencies.YjsManager.stopCapturing();
    }
  }

  /**
   * Flag to prevent multiple move syncs in the same event batch
   */
  private moveSyncScheduled = false;

  /**
   * Ids the current batch's 'move' events named, drained by the scheduled
   * move sync so it can mirror each one's parent contentIds (see
   * {@link handleYjsMove}).
   */
  private readonly pendingMovedBlockIds = new Set<string>();

  /**
   * Flag to prevent multiple holder-order reconciles in the same event batch
   */
  private orderReconcileScheduled = false;

  /**
   * Whether the current event batch removed a block. Only a removal can promote
   * a surviving descendant back to root and strand its holder, so the holder
   * auto-fix runs ONLY for remove-driven batches. Reconstruction batches
   * (add/batch-add during redo) settle their own DOM across a RAF; reordering
   * holders mid-rebuild corrupts the layout, so they are never auto-moved here.
   */
  private batchHadRemove = false;

  /**
   * Parents a replay reparent moved a block into during the current event
   * batch (null = root). `setBlockParent` APPENDS the holder, so a replay that
   * restores a block to a mid-container slot lands it visually last while the
   * flat array (already re-ordered from the doc) says otherwise. Only these
   * groups get the holder fix — a reconstruction batch's other containers are
   * still settling their own DOM and must not be touched (see batchHadRemove).
   */
  private readonly batchReparentedInto = new Set<string | null>();

  /**
   * Unsubscribe handle for the Yjs change subscription, released on destroy.
   */
  private unsubscribeFromYjs: (() => void) | null = null;

  /**
   * Set once the owning BlockManager is torn down.
   */
  private destroyed = false;

  /**
   * Blocks store access
   */
  private blocksStore: BlocksStore;

  /**
   * @param dependencies - YjsManager and other dependencies
   * @param repository - BlockRepository for block lookups
   * @param factory - BlockFactory for creating blocks
   * @param handlers - Callbacks for DOM updates
   * @param blocksStore - The blocks store
   */
  constructor(
    dependencies: BlockYjsSyncDependencies,
    repository: BlockRepository,
    factory: BlockFactory,
    handlers: SyncHandlers,
    blocksStore: BlocksStore
  ) {
    this.dependencies = dependencies;
    this.repository = repository;
    this.factory = factory;
    this.handlers = handlers;
    this.blocksStore = blocksStore;
  }

  /**
   * Begin an atomic operation by incrementing sync count and suppressing stop capturing.
   *
   * @returns cleanup function to call when operation completes
   */
  private beginAtomicOperation(blockId?: string, ownWritesPass = false): () => void {
    // Read at begin: a window that outlives the dispatch (setData's await, the
    // RAF tail) is still the peer's.
    const remote = this.peerMaterializeDepth > 0;
    const passes = ownWritesPass && this.replayHandlerDepth === 0 && !remote;

    this.yjsSyncCount++;
    this.activeOperationDepth++;
    if (remote) {
      this.remoteSyncCount++;
    }
    if (passes) {
      this.passSyncCount++;
    }
    this.trackScope(blockId, 1);
    const releaseHold = this.dependencies.operations?.holdStopCapturing();

    return (): void => {
      this.yjsSyncCount--;
      if (remote) {
        this.remoteSyncCount--;
      }
      if (passes) {
        this.passSyncCount--;
      }
      this.trackScope(blockId, -1);
      if (this.yjsSyncCount === 0) {
        this.notTheActors = null;
        this.rewrittenByPeer.clear();
        this.addedLocallyDuringSync.clear();
      }
      releaseHold?.();
    };
  }

  private trackScope(blockId: string | undefined, delta: 1 | -1): void {
    if (blockId === undefined) {
      this.unscopedSyncCount += delta;
    } else {
      const count = (this.reconcilingBlocks.get(blockId) ?? 0) + delta;

      if (count > 0) {
        this.reconcilingBlocks.set(blockId, count);
      } else {
        this.reconcilingBlocks.delete(blockId);
      }
    }

    // Any close can be the one that frees a block — including a container's,
    // which is the only window a nested block's record ever sits under.
    if (delta === -1) {
      this.drainSuppressedMutations(blockId);
    }
  }

  /**
   * End an atomic operation, optionally deferring cleanup through RAF.
   *
   * @param cleanup - function to call to decrement sync count
   * @param extendThroughRAF - if true, defer cleanup until after next animation frame
   */
  private endAtomicOperation(cleanup: () => void, extendThroughRAF: boolean): void {
    // The body is done here, whether or not the window stays open for a frame.
    this.activeOperationDepth--;

    if (extendThroughRAF) {
      requestAnimationFrame(cleanup);
    } else {
      cleanup();
    }
  }

  /**
   * Run `fn` with the write-back to Yjs and `stopCapturing` both suppressed,
   * for work that updates Yjs and the DOM together.
   * @param fn - Function to execute
   * @param options - Scope and RAF extension of the sync window
   */
  public withAtomicOperation<T>(fn: () => T, options?: AtomicOperationOptions): T {
    const cleanup = this.beginAtomicOperation(options?.blockId, options?.ownWritesPass);

    try {
      const result = fn();

      // If extendThroughRAF is true, delay decrementing yjsSyncCount until after requestAnimationFrame callbacks
      // This ensures that DOM updates scheduled by rendered() hooks don't trigger
      // block data sync to Yjs, which would create new undo entries and clear the redo stack
      this.endAtomicOperation(cleanup, options?.extendThroughRAF === true);

      return result;
    } catch (error) {
      this.endAtomicOperation(cleanup, false);
      throw error;
    }
  }

  /**
   * Async version of withAtomicOperation for operations that return promises.
   * Keeps yjsSyncCount elevated until the async work completes, then optionally
   * extends through RAF to cover deferred DOM callbacks.
   *
   * @param fn - Async function to execute
   * @param options - Options for controlling the atomic operation behavior
   */
  public async withAtomicOperationAsync(
    fn: () => Promise<void>,
    options?: AtomicOperationOptions
  ): Promise<void> {
    const cleanup = this.beginAtomicOperation(options?.blockId, options?.ownWritesPass);

    try {
      await fn();
      this.endAtomicOperation(cleanup, options?.extendThroughRAF === true);
    } catch (error) {
      this.endAtomicOperation(cleanup, false);
      throw error;
    }
  }

  /**
   * Subscribe to Yjs changes for undo/redo and remote DOM synchronization.
   *
   * Accepts undo/redo (local-history replay) AND remote origins (changes
   * from other clients). Local-origin events are filtered because the
   * in-memory state was already mutated before the Yjs write landed —
   * re-applying would thrash DOM and undo stacks.
   *
   * @returns unsubscribe function
   */
  public subscribe(): () => void {
    window.addEventListener('keydown', this.startAnnounceTask, true);
    window.addEventListener('pointerdown', this.startAnnounceTask, true);
    this.unsubscribeFromYjs = this.dependencies.YjsManager.onBlocksChanged((event: BlockChangeEvent) => {
      if (
        event.origin === 'undo' ||
        event.origin === 'redo' ||
        event.origin === 'remote'
      ) {
        const captures = event.type === 'move' ? [] : event.captures ?? [];

        for (const capture of captures) {
          this.handlers.onBlockReplayed?.(capture);
        }
        if (event.origin !== 'remote') {
          // The act was the undo itself.
          this.notTheActors = null;
        }
        this.replayHandlerDepth++;
        try {
          this.syncBlockFromYjs(event);
        } finally {
          this.replayHandlerDepth--;
        }
      }
    });

    return this.unsubscribeFromYjs;
  }

  /**
   * Release the Yjs subscription and disarm any reconcile still queued for the
   * current batch. A torn-down editor has nothing to reconcile, and its dev
   * tripwire would read a half-dismantled DOM and throw with no test owning it.
   */
  public destroy(): void {
    this.destroyed = true;
    window.removeEventListener('keydown', this.startAnnounceTask, true);
    window.removeEventListener('pointerdown', this.startAnnounceTask, true);
    this.unsubscribeFromYjs?.();
    this.unsubscribeFromYjs = null;

    // Drop the settling timers WITHOUT sealing: a torn-down editor must not
    // reach back into the Yjs manager it no longer owns.
    this.settlingBlocks.forEach((cancel) => cancel());
    this.settlingBlocks.clear();
  }

  /**
   * Sync a block from Yjs data after undo/redo (or a remote change).
   *
   * Every event type ends by scheduling a holder-order reconcile: any undo,
   * redo, or remote teardown/rebuild can leave a block's holder at a DOM
   * position that no longer matches the (authoritative) block array — and
   * blocksStore.move() can't catch it because it keys on the array index, which
   * is already correct. The reconcile is the single chokepoint that re-asserts
   * DOM order against the array, then asserts the invariant in dev/test.
   *
   * @param event - the block change event from YjsManager
   */
  private syncBlockFromYjs(event: BlockChangeEvent): void {
    this.asPeerChange(event.origin, () => {
      if (event.type === 'update') {
        this.handleYjsUpdate(event.blockId, event.origin);
      } else if (event.type === 'move') {
        this.handleYjsMove(event.blockId);
      } else if (event.type === 'add') {
        this.handleYjsAdd(event.blockId, event.origin);
      } else if (event.type === 'batch-add') {
        this.handleYjsBatchAdd(event.blockIds, event.origin);
      } else if (event.type === 'remove') {
        this.handleYjsRemove(event.blockId, event.origin);
        this.batchHadRemove = true;
      }
    });

    this.scheduleHolderReconcile();
  }

  /**
   * Schedule a single holder-order reconcile + invariant check for the current
   * event batch. Debounced via a microtask so a multi-event sync (e.g. a
   * column_list + its columns being torn down) settles exactly once, after the
   * block array and parent relationships have stabilised.
   *
   * The auto-fix only runs for remove-driven batches (see {@link batchHadRemove})
   * — the proven, safe case. The invariant check runs for EVERY batch: it never
   * touches the DOM, so it can't disturb a redo reconstruction, but it WILL trip
   * a test the instant any sync leaves the holder order diverged from the array.
   */
  private scheduleHolderReconcile(): void {
    if (this.orderReconcileScheduled) {
      return;
    }

    this.orderReconcileScheduled = true;

    queueMicrotask(() => {
      this.orderReconcileScheduled = false;

      if (this.destroyed) {
        return;
      }

      const shouldFix = this.batchHadRemove;
      const reparentedInto = [ ...this.batchReparentedInto ];

      this.batchHadRemove = false;
      this.batchReparentedInto.clear();

      // Run inside an atomic operation so the holder moves don't echo back to
      // Yjs as fresh local writes (which would pollute the undo/redo stacks).
      this.withAtomicOperation(() => {
        if (shouldFix) {
          this.reconcileHolderOrder();
        } else {
          reparentedInto.forEach((parentId) => this.reconcileHolderOrderForParent(parentId));
        }

        this.assertDomOrderInvariantInDev('yjs-sync reconcile');
      });
    });
  }

  /**
   * Re-assert that every block's holder sits in document order matching the
   * block array, scoped to true DOM siblings.
   *
   * Blocks are grouped by `parentId` (preserving array order); within each
   * group the holders must appear in document order. Any holder that drifted
   * is moved back into place. The `parentElement` guard means ONLY genuine DOM
   * siblings are ever reordered — a stray holder can never be yanked across a
   * container boundary here, so the pass is safe for every tool (columns,
   * toggles, tables, databases) regardless of how each manages its own subtree.
   *
   * This repairs the model-vs-DOM divergence left when an undo/redo/remote sync
   * promotes or relocates a block but leaves its holder at the position it held
   * in the now-changed structure: the array order is authoritative, the holder
   * position is not.
   */
  private reconcileHolderOrder(): void {
    for (const siblings of this.groupByParent().values()) {
      this.reconcileSiblingOrder(siblings);
    }
  }

  /**
   * The same re-assertion, scoped to ONE parent's children (null = root).
   *
   * @param parentId - the parent whose children just took a replay reparent
   */
  private reconcileHolderOrderForParent(parentId: string | null): void {
    this.reconcileSiblingOrder(childrenIn(this.repository.blocks, parentId));
  }

  /**
   * Re-assert document order within a single group of true DOM siblings,
   * moving any holder that drifted back after its array-order predecessor.
   */
  private reconcileSiblingOrder(siblings: readonly Block[]): void {
    siblings.slice(1).forEach((block, index) => {
      const prevHolder = siblings[index].holder;
      const currHolder = block.holder;

      if (prevHolder.parentElement === null || currHolder.parentElement !== prevHolder.parentElement) {
        return;
      }

      if ((prevHolder.compareDocumentPosition(currHolder) & Node.DOCUMENT_POSITION_FOLLOWING) === 0) {
        moveElementAfter(currHolder, prevHolder);
      }
    });
  }

  /**
   * Dev/test tripwire: throw if any block's holder is out of document order
   * relative to its array-order sibling. This is the DOM-order analogue of
   * assertHierarchyInvariantInDev — it catches a model-vs-DOM divergence at the
   * point of introduction (a failing test) instead of as a silent visual bug
   * the user only sees after an undo. No-op outside test/development.
   *
   * @param context - label of the sync that just ran (for error messages)
   */
  private assertDomOrderInvariantInDev(context: string): void {
    // The NODE_ENV test lets a production build fold this to undefined and drop the gate.
    const env = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production' ? process.env?.NODE_ENV : undefined;

    if (env !== 'test' && env !== 'development') {
      return;
    }

    const violations = this.repository.idIndexViolations().map(message => `  - ${message}`);

    for (const siblings of this.groupByParent().values()) {
      appendAll(violations, this.collectDomOrderViolations(siblings));
    }

    if (violations.length === 0) {
      return;
    }

    throw new Error(
      `Block DOM order diverged from the block array after ${context}:\n${violations.join('\n')}`
    );
  }

  /**
   * Collect DOM-order violations within a single group of array-order siblings.
   * Only genuine DOM siblings are compared — cross-container placement is a
   * hierarchy concern covered by assertHierarchyInvariantInDev, not a
   * sibling-order one.
   */
  private collectDomOrderViolations(siblings: Block[]): string[] {
    return siblings.slice(1).reduce<string[]>((violations, curr, index) => {
      const prev = siblings[index];
      const prevHolder = prev.holder;
      const currHolder = curr.holder;

      if (prevHolder.parentElement === null || prevHolder.parentElement !== currHolder.parentElement) {
        return violations;
      }

      if ((prevHolder.compareDocumentPosition(currHolder) & Node.DOCUMENT_POSITION_FOLLOWING) === 0) {
        violations.push(
          `  - "${prev.id}" must precede "${curr.id}" in the DOM ` +
          `(parent: ${curr.parentId ?? 'root'})`
        );
      }

      return violations;
    }, []);
  }

  /**
   * Group all blocks by `parentId` (null = root), preserving array order within
   * each group. Shared by the holder-order reconcile and its invariant check.
   */
  private groupByParent(): Map<string | null, Block[]> {
    const groups = new Map<string | null, Block[]>();

    for (const block of this.repository.blocks) {
      const key = block.parentId ?? null;
      const siblings = groups.get(key);

      if (siblings === undefined) {
        groups.set(key, [block]);
      } else {
        siblings.push(block);
      }
    }

    return groups;
  }

  /**
   * Gives `block` the parent the doc has, together with the siblings beside it
   * that the same undo or redo sends to the same parent: one by one, each of
   * them reads the order of the whole document. Their own update events then
   * find the parent in place. The move sync puts them in the doc's order.
   * @param block - the block whose parent the doc changed
   * @param parentId - its doc parent (null = root)
   * @param origin - who changed it; a peer's move keeps the caret block by block
   * @returns false, with nothing changed, when the block goes on its own
   */
  private replayParentOfRun(block: Block, parentId: string | null, origin: TransactionOrigin): boolean {
    if (origin === 'remote' || this.handlers.setParentOfRun === undefined || this.pendingMovedBlockIds.size < 2) {
      return false;
    }

    const siblings = childrenIn(this.repository.blocks, block.parentId);
    const docParentOf = (id: string): unknown => this.dependencies.YjsManager.getBlockById(id)?.get('parentId') ?? null;
    const goesAlong = (candidate: Block): boolean =>
      this.pendingMovedBlockIds.has(candidate.id) && docParentOf(candidate.id) === parentId;
    const at = siblings.indexOf(block);
    const before = siblings.slice(0, at).reverse().findIndex(candidate => !goesAlong(candidate));
    const after = siblings.slice(at).findIndex(candidate => !goesAlong(candidate));
    const run = siblings.slice(before === -1 ? 0 : at - before, after === -1 ? undefined : at + after).filter(goesAlong);
    const placed = { together: false };

    this.withAtomicOperation(() => {
      placed.together = run.length > 1 && this.handlers.setParentOfRun?.(run, parentId) === true;
      if (placed.together) {
        this.reconcileParentChildOrderFromDoc(parentId);
        run.forEach(moved => this.callStructuralMoved(moved));
      }
    });

    if (placed.together) {
      this.batchReparentedInto.add(parentId);
      run.forEach(moved => this.warnIfChildToolDenied(moved, parentId));
    }

    return placed.together;
  }

  /**
   * Handle block update from Yjs (undo/redo or a remote peer)
   * @param blockId - the block the doc changed
   * @param origin - who changed it, which decides whether the local caret is
   * preserved across the rewrite
   */
  private handleYjsUpdate(blockId: string, origin: TransactionOrigin): void {
    const block = this.repository.getBlockById(blockId);
    const yblock = this.dependencies.YjsManager.getBlockById(blockId);

    if (block === undefined || yblock === undefined) {
      return;
    }

    const record = this.readBlockRecord(blockId, yblock);

    if (record === null) {
      return;
    }

    const drawn = this.drawnAs(blockId, record);
    const yjsType = drawn.tool;
    const documentData = drawn.data;
    // What the DOM is about to hold — the document's record AFTER this client's
    // sanitizer. `markRewrittenFromDocument` is armed with this value, never
    // with `documentData`, so a replayed write-back that merely echoes the
    // rewrite diffs to nothing even when the sanitize was not a no-op.
    const data = this.sanitizeToolData(yjsType, documentData);
    const tunes = record.tunes !== undefined
      ? stripUnsafeUrlsDeep(this.dependencies.YjsManager.yMapToObject(record.tunes))
      : {};
    const { lastEditedAt, lastEditedBy, lastEditedWith } = record;

    // Mirror a parentId the doc changed BEFORE any recreate below, so a
    // replacement never carries a stale parent. A missing key is "no
    // authoritative value" (no-op); explicit null is "root". Runs inside the
    // sync window so the hierarchy's parent-change listener does not echo a
    // fresh doc write.
    if (yblock.has('parentId')) {
      const rawParentId = yblock.get('parentId');
      const remoteParentId = typeof rawParentId === 'string' ? rawParentId : null;

      if (remoteParentId !== block.parentId && !this.replayParentOfRun(block, remoteParentId, origin)) {
        const restoreCaret = origin === 'remote' ? captureCaretAcrossMove(block, pageSelection()) : null;

        this.withAtomicOperation(() => {
          this.placeOrReparent(block, this.docPlacementInMemory(blockId, remoteParentId), remoteParentId);
          this.reconcileParentChildOrderFromDoc(remoteParentId);
          this.callStructuralMoved(block);
        });
        this.batchReparentedInto.add(remoteParentId);
        this.warnIfChildToolDenied(block, remoteParentId);
        this.revealForMovedCaret(block, restoreCaret);
      }
    } else if (block.parentId !== null && this.replayParentOfRun(block, null, origin)) {
      // All of the run is in place.
    } else if (block.parentId !== null || block.holder.closest(`[${DATA_ATTR.nestedBlocks}]`) !== null) {
      // A root block whose holder still sits in a container slot takes this
      // branch too: a removed column promotes its children in memory but lifts
      // their holders only one level, into the columns row.
      //
      // A non-root → root move DELETES the parentId key (the serializer never
      // writes null for root), so the branch above cannot see it. Every replay
      // origin lands here: only DRAG moves restore the parent through
      // UndoHistory's placement callback; a reparent from the captured path
      // (blocks API, Tab nesting, toolbox insert) has no placement record.
      // Idempotent where the callback DID run — block.parentId is already null.
      this.withAtomicOperation(() => {
        // Only a block that really leaves a parent follows the doc's root
        // order; one already at root keeps its flat place and is re-seated.
        const placement = block.parentId === null ? undefined : this.docPlacementInMemory(blockId, null);

        this.placeOrReparent(block, placement, null);
        this.callStructuralMoved(block);
      });
      this.batchReparentedInto.add(null);
    }

    // Tool TYPE changed (a turn-into / markdown conversion being undone, redone,
    // or applied by a remote peer). The in-memory block is still the OLD tool
    // instance, so `setData` below can't accept the new tool's data — recreate
    // the block with the tool the Yjs record now names. This mirrors the tunes
    // recreate path and is the counterpart to `replaceBlockContent`, which
    // mutates a block's type in place rather than remove+add (the old approach
    // the observer misclassified as a no-op move, so undo never re-rendered).
    if (yjsType !== block.name) {
      // A recreate with an unregistered tool would throw out of composeBlock
      // and abort the rest of this dispatch. Keep the stale view instead —
      // the doc stays authoritative and heals on the next materialization.
      if (!this.canMaterializeTool(yjsType)) {
        return;
      }

      this.markRewrittenFromDocument(blockId, data);
      this.withAtomicOperation(() => {
        this.rematerialize(block, { tool: yjsType, data, tunes, lastEditedAt, lastEditedBy, lastEditedWith, replaySource: replaySourceOf(origin) });
        if (block.name === 'list') {
          this.giveItemsTheirOwnDepth(blockId);
        }
      }, { extendThroughRAF: true, blockId });

      return;
    }

    // Tunes are instantiated during block construction, so a tune change
    // means a recreate.
    if (!equals(tunes, block.preservedTunes)) {
      this.markRewrittenFromDocument(blockId, data);
      this.withAtomicOperation(() => {
        this.rematerialize(block, { tool: block.name, data, tunes, lastEditedAt, lastEditedBy, lastEditedWith, replaySource: replaySourceOf(origin) });
      }, { extendThroughRAF: true, blockId });

      return;
    }

    /**
     * Adopt who edited last. Only this branch needs it: both recreate paths
     * above hand the record to `composeBlock`, and everything that returned
     * earlier left the block's DATA untouched, so stamping it there would make
     * `Saver` — which reads these off the live block — persist an edit the
     * block never took. The data-identical return BELOW is stamped on purpose:
     * the block already holds the doc's data, so the stamp describes an edit
     * it really is showing.
     *
     * Gated on the time, and both fields move together: they describe ONE
     * edit. A record carrying no time carries no edit either (a peer's pure
     * reparent looks exactly like that), and wiping the block's stamps for it
     * would erase an author the document simply does not talk about.
     */
    if (lastEditedAt !== undefined) {
      block.lastEditedAt = lastEditedAt;
      block.lastEditedBy = lastEditedBy;
      block.lastEditedWith = lastEditedWith;
    }

    // Nothing in the data changed — a peer touching a record key outside
    // `data`, or a key this block already holds. setData rewrites the tool's
    // content wholesale, which throws away the local user's caret, so a
    // rewrite that would change nothing must not happen at all.
    //
    // Compared against `preservedData` — what the block was last rendered or
    // set with — not a live `save()`: save() is async and OVERWRITES that same
    // cache, so reading it here would make the baseline depend on how often
    // this ran. Stale it can only be when the user has typed since the last
    // save, and then skipping is what you want anyway: the local text is
    // newer than the doc, and its own write is already on its way.
    if (this.holdsSameContent(record.data, data, this.applyingData.get(blockId) ?? block.preservedData)) {
      // A container whose children moved in the doc while its own data did
      // not — a peer adding or removing a child block produces exactly that.
      // The only path that re-homes those children is `rematerialize`, which
      // this return would otherwise close off, so run the reconcile here. It
      // mirrors the doc's sibling order itself once it has re-homed anything;
      // RENDERED is re-fired for the same reason rematerialize re-fires it —
      // a container that saw no children still shows its empty-body state.
      this.withAtomicOperation(() => {
        if (this.reconcileOrphanedChildren(blockId)) {
          block.call(BlockToolAPI.RENDERED);
        }
      });

      return;
    }

    // Update data in-place; if the tool can't take it, recreate the block.
    // The window stays open through setData and one RAF so the DOM mutation
    // observers cannot write back to Yjs and clear the redo stack.
    this.markRewrittenFromDocument(blockId, data);
    this.applyingData.set(blockId, data);
    const rewrite = Symbol(blockId);

    if (replaySourceOf(origin) === 'history') {
      this.openHistoryRewrites.add(rewrite);
    }
    void this.withAtomicOperationAsync(async () => {
      const replaySource = replaySourceOf(origin);

      if (replaySource !== undefined && this.replayParticipation.get(blockId) !== 'history') {
        this.replayParticipation.set(blockId, replaySource);
      }

      // Only for a PEER's edit. Undo and redo carry a caret of their own —
      // `UndoHistory` restores the snapshot it captured, synchronously, while
      // this runs after `setData`'s await and would therefore win. It would
      // put the caret back where the text was BEFORE the redo, so redoing
      // typed text left the caret at the end of the old text.
      const restoreCaret = origin === 'remote'
        ? captureCaretAcrossRewrite(block, pageSelection())
        : null;
      const rebaseHistory = origin === 'remote' ? this.captureHistoryCaretsAcrossRewrite(block) : null;
      const success = await block.setData(data).finally(() => {
        // A later update may have started its own.
        if (this.applyingData.get(blockId) === data) this.applyingData.delete(blockId);
      });

      if (success) {
        restoreCaret?.();
        this.placeFollowedCaret(blockId);
        rebaseHistory?.();
        this.announceReplay(block, data, this.replayParticipation.get(blockId) ?? replaySource);
        this.openHistoryRewrites.delete(rewrite);
        this.settleRebuiltSelection();
      } else {
        // After an await, so outside `syncBlockFromYjs`'s mark.
        this.asPeerChange(origin, () => {
          this.rematerialize(block, {
            tool: block.name,
            data,
            tunes: block.preservedTunes,
            lastEditedAt,
            lastEditedBy,
            lastEditedWith,
            replaySource: replaySourceOf(origin),
          });
        });
        // Not before the rebuild: tools often answer all at once, and then the first rebuild would count as the last.
        this.openHistoryRewrites.delete(rewrite);
        // The undo history set its caret in the old block before the await.
        if (replaySource === 'history') {
          this.reselectAfterRebuild(blockId);
        }
      }
    }, { extendThroughRAF: true, blockId }).finally(() => {
      this.openHistoryRewrites.delete(rewrite);
      this.settleRebuiltSelection();
    });
  }

  /**
   * Gives a block that undo or redo rebuilt its caret or selection back. While
   * others still wait, a selected one is only marked: the last one settles all.
   * @param blockId - the rebuilt block
   */
  private reselectAfterRebuild(blockId: string): void {
    const isMarked = this.dependencies.YjsManager.reapplyCaretAfterRebuild(blockId, this.openHistoryRewrites.size > 0);

    if (!isMarked) {
      this.settleRebuiltSelection();

      return;
    }
    if (this.rebuiltByHistory !== null) {
      this.rebuiltByHistory.blockId = blockId;

      return;
    }
    // Blocks are selected, so there is no caret. Asking the page again after each rebuild would lay it out each time.
    void holdNoSelection(() => new Promise<void>((endHold) => {
      this.rebuiltByHistory = { blockId, endHold };
    }));
  }

  /** Settles the marked blocks once no rewrite waits, also when the last one rebuilt none of them. */
  private settleRebuiltSelection(): void {
    const blockId = this.rebuiltByHistory?.blockId;

    if (this.openHistoryRewrites.size > 0 || blockId === undefined) {
      return;
    }
    forgetNoSelection();
    // A caret set after the last rebuild stays, and so does a selection cleared after it.
    if (pageSelection() === null && this.repository.getBlockById(blockId)?.selected === true) {
      this.dependencies.YjsManager.reapplyCaretAfterRebuild(blockId);
    }
    this.rebuiltByHistory?.endHold();
    this.rebuiltByHistory = null;
  }

  /**
   * Whether `shown` already holds `data`. A rich field (a `Y.XmlText` in the
   * doc) is compared as canonical segments: readers spell it as canonical HTML
   * while a saved block keeps the tool's spelling (`<b>`), and a string compare
   * would rewrite the DOM, and lose the caret, for every peer change and every
   * yjs format cleanup.
   * @param ydata - the block's data map in the doc, which decides the rich keys
   * @param data - the doc's data as this client reads it
   * @param shown - what the block holds
   */
  private holdsSameContent(ydata: unknown, data: BlockToolData, shown: BlockToolData | undefined): boolean {
    if (!(ydata instanceof YMap) || shown === undefined) {
      return equals(data, shown);
    }

    const keys = new Set([...Object.keys(data), ...Object.keys(shown)]);
    const richKeys = [...keys].filter((key) => ydata.get(key) instanceof YXmlText);

    if (richKeys.length === 0) {
      return equals(data, shown);
    }

    const withoutRich = (record: BlockToolData): BlockToolData =>
      Object.fromEntries(Object.entries(record).filter(([key]) => !richKeys.includes(key)));

    if (!equals(withoutRich(data), withoutRich(shown))) {
      return false;
    }

    return richKeys.every((key) => {
      if ((key in data) !== (key in shown)) {
        return false;
      }

      if (typeof data[key] === 'string' && data[key] === shown[key]) {
        return true;
      }

      const mine = this.dependencies.YjsManager.richSegmentsOf(shown[key]);
      const theirs = this.dependencies.YjsManager.richSegmentsOf(data[key]);

      return mine === null || theirs === null
        ? equals(data[key], shown[key])
        : equals(mine, theirs);
    });
  }

  /**
   * The caret offsets the undo history stored for `block` count characters of
   * its text as it is now. Returns a callback that carries them across a
   * peer's rewrite the way the live caret is carried, so an undo lands past
   * the peer's text rather than inside it.
   * @param block - the block about to be rewritten
   */
  private captureHistoryCaretsAcrossRewrite(block: Block): () => void {
    // By element, not index, as in `captureCaretAcrossRewrite`.
    const inputs = [...block.inputs];
    const befores = inputs.map((input) => input.textContent ?? '');

    return (): void => {
      this.dependencies.YjsManager.rebaseCaretSnapshots(block.id, (snapshot) => {
        const input = inputs[snapshot.inputIndex];
        const inputIndex = input === undefined ? -1 : block.inputs.indexOf(input);

        if (input === undefined || inputIndex === -1) {
          return snapshot;
        }

        const before = befores[snapshot.inputIndex];
        const after = input.textContent ?? '';

        return {
          ...snapshot,
          inputIndex,
          offset: adjustCaretOffset(before, after, snapshot.offset),
          ...(snapshot.end === undefined ? {} : { end: adjustCaretOffset(before, after, snapshot.end) }),
        };
      });
    };
  }

  /**
   * Tell the host about a block the reconciler just rewrote.
   * @param block - the rewritten block
   * @param data - the data the rewrite applied
   * @param replaySource - whose change it was
   */
  private announceReplay(block: Block, data: BlockToolData, replaySource?: 'history' | 'remote'): void {
    this.replayAnnouncement = { blockId: block.id, data };

    try {
      this.handlers.onBlockChanged?.(block, replaySource);
    } finally {
      this.replayAnnouncement = null;
    }
  }

  /**
   * Replace `block` in place with a freshly composed one carrying the doc's
   * current record. Everything this reconciler builds is a RE-MATERIALISATION
   * — an undo/redo replay or a remote peer's change — never a creation: a
   * restored container's children arrive through their OWN add events, after
   * its rendered() hook runs, so without `origin: 'replay'` it would seed
   * phantom children beside the real ones ("2 columns became 4").
   *
   * A remove of the block can land while an awaited setData is pending; there
   * is then no slot to replace into, so nothing is composed.
   *
   * `block` is only an ID CARRIER, never the thing replaced: two remote
   * updates for one block in a single frame both reach `setData`'s await
   * holding the same instance, and the first one's fallback here already
   * swapped it out. Matching on instance identity dropped the second update,
   * and the DOM then showed the older text until some later update for that
   * block arrived — long enough for one keystroke to save the stale view back
   * over the peer's newer characters.
   */
  private rematerialize(
    block: Block,
    record: {
      tool: string;
      data: BlockToolData;
      tunes: Record<string, unknown>;
      lastEditedAt: number | undefined;
      lastEditedBy: string | null;
      lastEditedWith: string | null;
      replaySource: 'history' | 'remote' | undefined;
    }
  ): void {
    const target = this.repository.getBlockById(block.id);

    if (target === undefined) {
      return;
    }

    const blockIndex = this.handlers.getBlockIndex(target);

    if (blockIndex === -1) {
      return;
    }

    const newBlock = this.factory.composeBlock({
      id: target.id,
      tool: record.tool,
      data: record.data,
      tunes: record.tunes,
      contentIds: target.contentIds.length > 0 ? [...target.contentIds] : undefined,
      parentId: target.parentId ?? undefined,
      bindEventsImmediately: true,
      origin: 'replay',
      replaySource: record.replaySource,
      lastEditedAt: record.lastEditedAt,
      lastEditedBy: record.lastEditedBy,
      lastEditedWith: record.lastEditedWith,
    });

    const oldHolder = target.holder;
    const restoreCaret = record.replaySource === 'remote'
      ? captureCaretAcrossRebuild(target, pageSelection())
      : null;
    // A closed toggle hid its children with a class the new tool knows nothing about.
    const hidByClosedToggle = record.tool !== target.name && findOwn(oldHolder, '[data-blok-toggle-open="false"]') !== null;

    this.handlers.replaceBlock(blockIndex, newBlock);
    this.remountDescendantsLeftIn(oldHolder, target.id);

    if (hidByClosedToggle) {
      this.reshowChildren(newBlock);
    }
    // The fresh holder lacks the class a collapsed parent hid the old one with.
    hideUnderCollapsedParent(newBlock, id => this.repository.getBlockById(id));
    this.announceReplay(
      newBlock,
      record.data,
      record.replaySource === 'history'
        ? 'history'
        : this.replayParticipation.get(target.id) ?? record.replaySource,
    );

    // Children re-homed here were not there when the insert's rendered()
    // fired; a second call lets the container see them.
    if (this.reconcileOrphanedChildren(target.id)) {
      newBlock.call(BlockToolAPI.RENDERED);
    }

    // Every rebuild brings a fresh holder with no depth, even with the same
    // tool (a tool without setData). A new tool may also mount the children
    // in its own slot after they were indented for the old one.
    this.handlers.reindentSubtree?.(newBlock);
    restoreCaret?.(newBlock);
    this.placeFollowedCaret(newBlock.id);
  }

  /**
   * Show a rebuilt block's children again, then hide them only if the new
   * block is collapsed too.
   * @param parent - the rebuilt block
   */
  private reshowChildren(parent: Block): void {
    const getBlock = (id: string): Block | undefined => this.repository.getBlockById(id);
    const holders = parent.contentIds
      .map(getBlock)
      .flatMap((child) => (child === undefined ? [] : slotlessRun(child, getBlock)))
      .map((shown) => shown.holder);

    // Asked once: with all of them in view, only the parent's own marker can hide them.
    const isCollapsed = isCollapsedContainer(parent);

    holders.forEach((holder) => holder.classList.toggle('hidden', isCollapsed));
  }

  /**
   * Re-seat every descendant whose holder was left inside a replaced block's
   * old holder. The swap takes the child slot with it, and the children keep
   * the same parentId, so `reconcileOrphanedChildren` does not see them.
   * Depth-first, so a slotless child's own children follow it.
   * @param oldHolder - the replaced block's holder, now out of the DOM
   * @param blockId - the rebuilt block
   */
  private remountDescendantsLeftIn(oldHolder: HTMLElement, blockId: string): void {
    const visit = (parentId: string, visited: Set<string>): void => {
      const parent = this.repository.getBlockById(parentId);

      if (parent === undefined || visited.has(parentId)) {
        return;
      }
      visited.add(parentId);

      const leftBehind = parent.contentIds
        .map(id => this.repository.getBlockById(id))
        .filter((child): child is Block => child !== undefined && oldHolder.contains(child.holder));

      // Those it cannot take together stay in the old holder, for the loop.
      this.handlers.setParentOfRun?.(leftBehind, parentId);

      for (const childId of [...parent.contentIds]) {
        const child = this.repository.getBlockById(childId);

        if (child === undefined) {
          continue;
        }

        if (oldHolder.contains(child.holder)) {
          this.handlers.setBlockParent(child, parentId);
        }

        visit(childId, visited);
      }
    };

    visit(blockId, new Set<string>());
  }

  /**
   * The doc's flat order, filtered to the ids memory can actually hold, plus
   * the ids the current event is about to materialise.
   *
   * A doc index is NOT a memory index. The doc legally carries ids memory does
   * not: a peer's block whose parent has not arrived yet (`applyPlacement`'s
   * orphan tolerance), one a local replace dropped from memory while the doc
   * kept it, or one naming a tool this client's registry lacks (permanent —
   * nothing ever repairs it). Every such id BEFORE an insertion point shifts
   * everything after it, so handing a raw doc index to a memory insert
   * silently misplaces the block (memory [A,B] against a doc implying [B,A]),
   * and an adds-only flow runs no repair afterwards. With identical id sets
   * the filtered order is the doc order unchanged.
   *
   * @param materializing - ids being created right now, so not yet in memory
   */
  private docOrderKnownToMemory(materializing?: ReadonlySet<string>): string[] {
    return this.dependencies.YjsManager.orderedIds()
      .filter((id) => this.repository.getBlockById(id) !== undefined || materializing?.has(id) === true);
  }

  /**
   * The doc's placement of `blockId`, told in memory's terms: the doc parent,
   * after the nearest earlier doc sibling that memory already holds under
   * that parent (walking back past siblings memory has not placed yet: a redo
   * adds a column before the move that fills its left neighbour).
   *
   * Undefined when the table/database model decides instead (the block, its
   * memory parent or its doc parent is or sits under one), when memory lacks
   * the doc parent, or when the doc does not list the block.
   * @param blockId - the block to place
   * @param docParentId - its doc parent (null = root)
   * @param order - the doc order known to memory, including `blockId`; a
   *   batch computes it once
   * @param slot - where `blockId` is in `order`
   */
  private docPlacementInMemory(
    blockId: string,
    docParentId: string | null,
    order: string[] = this.docOrderKnownToMemory(new Set([blockId])),
    slot: number = order.indexOf(blockId)
  ): TreePlacement | undefined {
    const getBlock = (id: string): Block | undefined => this.repository.getBlockById(id);
    const parent = docParentId === null ? undefined : getBlock(docParentId);
    const block = getBlock(blockId);
    const oldParent = block === undefined || block.parentId === null ? undefined : getBlock(block.parentId);

    if (
      slot === -1
      || (docParentId !== null && parent === undefined)
      || (parent !== undefined && isSelfPlacedParent(parent, getBlock))
      || (oldParent !== undefined && isSelfPlacedParent(oldParent, getBlock))
      || (block !== undefined && isSelfPlacedParent(block, getBlock))
    ) {
      return undefined;
    }

    const isUnderBlock = (candidate: Block): boolean => {
      const walk = (cursor: string | null, seen: Set<string>): boolean =>
        cursor !== null && !seen.has(cursor)
        && (cursor === blockId || walk(getBlock(cursor)?.parentId ?? null, seen.add(cursor)));

      return walk(candidate.parentId, new Set<string>());
    };
    const isDocSibling = (id: string): boolean => {
      const sibling = getBlock(id);
      const raw = sibling?.parentId === docParentId
        ? this.dependencies.YjsManager.getBlockById(id)?.get('parentId')
        : undefined;

      return sibling !== undefined
        && sibling.parentId === docParentId
        && (typeof raw === 'string' ? raw : null) === docParentId
        && !isUnderBlock(sibling);
    };
    const cursor = { at: slot - 1 };

    while (cursor.at >= 0 && order[cursor.at] !== docParentId && !isDocSibling(order[cursor.at])) {
      cursor.at--;
    }

    const afterId = order[cursor.at];

    return { parentId: docParentId, afterId: afterId === undefined || afterId === docParentId ? null : afterId };
  }

  /**
   * The flat index `placement` means for a block not yet in the array.
   * @param placement - from docPlacementInMemory
   */
  private flatIndexFor(placement: TreePlacement): number {
    return flatIndexForPlacement(
      { blocks: this.repository.blocks, getById: (id) => this.repository.getBlockById(id) },
      placement
    );
  }

  /**
   * Place by the doc placement when there is one, else set the parent the
   * old way (tables and databases pick the slot themselves).
   * @param block - the block
   * @param placement - from docPlacementInMemory
   * @param parentId - the doc parent
   */
  private placeOrReparent(block: Block, placement: TreePlacement | undefined, parentId: string | null): void {
    if (placement !== undefined) {
      this.handlers.placeBlock(block, placement);
    } else {
      this.handlers.setBlockParent(block, parentId);
    }
  }

  /**
   * Put `block` where the doc has it now, by placement. For the parent half
   * of a move-undo/redo, which has already written the doc.
   * @param block - the block to place
   * @param parentId - the parent the replay restores
   * @returns false when the doc placement does not apply (see docPlacementInMemory)
   */
  public placeFromDocument(block: Block, parentId: string | null): boolean {
    const placement = this.docPlacementInMemory(block.id, parentId);

    if (placement === undefined) {
      return false;
    }

    this.handlers.placeBlock(block, placement);

    return true;
  }

  /**
   * Where a block the doc is adding goes in the flat array: right after its
   * doc predecessor's place in memory, never at the doc's raw index. Memory
   * and doc can disagree about where OTHER blocks sit (a delete lifts the
   * children in memory while the doc still names the removed parent, so they
   * sort to the doc's end), and every such block before the raw index shifts
   * the insert out of its parent's run.
   *
   * The predecessor is the parent (first child), or the block's previous
   * sibling or a descendant of it; the insert goes after that sibling's whole
   * run in memory. When memory and doc agree this is the raw index.
   * @param blockId - the block being added
   * @param parentId - its doc parent
   * @param order - the doc order known to memory, including `blockId`
   * @returns a flat index, or -1 when the doc does not list the block
   */
  private memoryIndexFromDocNeighbour(blockId: string, parentId: string | undefined, order: string[], docIndex: number = order.indexOf(blockId)): number {
    if (docIndex <= 0) {
      return docIndex;
    }

    const blocks = this.repository.blocks;
    const predecessor = this.repository.getBlockById(order[docIndex - 1]);

    if (predecessor === undefined) {
      return docIndex;
    }

    const ancestry = (block: Block | undefined, chain: Block[] = []): Block[] => {
      if (block === undefined || chain.includes(block)) {
        return chain;
      }

      return ancestry(block.parentId === null ? undefined : this.repository.getBlockById(block.parentId), [...chain, block]);
    };
    const afterRunOf = (sibling: Block): number => {
      const start = blocks.indexOf(sibling);

      return start === -1
        ? docIndex
        : subtreeEnd({ blocks, getById: id => this.repository.getBlockById(id) }, start);
    };

    // Walk back past doc predecessors memory has not put in the parent yet: a
    // redo adds a column before the move that fills its left neighbour.
    // By index: a copy of the order per block is a square for a pasted table.
    for (const cursor = { at: docIndex - 1 }; cursor.at >= 0; cursor.at--) {
      const candidate = this.repository.getBlockById(order[cursor.at]);

      if (candidate !== undefined && candidate.id === parentId) {
        return blocks.indexOf(candidate) + 1;
      }

      const sibling = ancestry(candidate).find(block => block.parentId === (parentId ?? null));

      if (sibling !== undefined) {
        return afterRunOf(sibling);
      }
    }

    return afterRunOf(predecessor);
  }

  /**
   * Whether this client can materialise `toolName`, warning (once per add) when
   * it cannot. A peer may insert a tool this registry lacks; composing it throws
   * ToolNotFoundError, which the observer's subscriber guard swallows — silently
   * for a single add, and for a BATCH taking every other block in the same
   * transaction down with it. Refusing up front keeps the rest of the batch and
   * names the tool, matching the renderer's load-path warning for the same
   * cause (the renderer can substitute a stub because it owns the render; this
   * reconciler leaves the id doc-only, which `docOrderKnownToMemory` handles).
   *
   * @param toolName - tool the doc names for the block being materialised
   */
  private canMaterializeTool(toolName: string): boolean {
    if (this.factory.hasTool(toolName)) {
      return true;
    }

    logLabeled(`Tool «${toolName}» is not found. Check 'tools' property at the Blok config.`, 'warn');

    return false;
  }

  /**
   * Narrow a block record off the doc, or refuse it the way an unknown tool
   * is refused: warn once naming the block, leave it doc-only. The blocks-map
   * KEY is the id the reconciler works with, so the record's own `id` only
   * has to be absent or a string.
   *
   * @param blockId - the blocks-map key of the record
   * @param yblock - the record to narrow
   */
  private readBlockRecord(blockId: string, yblock: YMap<unknown>): BlockRecord | null {
    const id = yblock.get('id');
    const type = yblock.get('type');
    const data = yblock.get('data');
    const tunes = yblock.get('tunes');
    const wellFormed =
      (id === undefined || typeof id === 'string') &&
      typeof type === 'string' &&
      data instanceof YMap &&
      (tunes === undefined || tunes instanceof YMap);

    if (!wellFormed) {
      logLabeled(`Block «${blockId}» carries a malformed record and was left out of the editor.`, 'warn');

      return null;
    }

    const parentId = yblock.get('parentId');
    const lastEditedAt = yblock.get('lastEditedAt');
    const lastEditedBy = yblock.get('lastEditedBy');
    const lastEditedWith = yblock.get('lastEditedWith');

    return {
      type,
      data,
      tunes,
      parentId: typeof parentId === 'string' ? parentId : undefined,
      lastEditedAt: typeof lastEditedAt === 'number' ? lastEditedAt : undefined,
      lastEditedBy: typeof lastEditedBy === 'string' ? lastEditedBy : null,
      lastEditedWith: typeof lastEditedWith === 'string' ? lastEditedWith : null,
    };
  }

  /**
   * The tool and data a record is drawn with. On a shared page an old shape is
   * only shown: blocks made from it here would not be in the document.
   * @param blockId - the block's id
   * @param record - the block's record in the document
   */
  private drawnAs(blockId: string, record: BlockRecord): { tool: string; data: BlockToolData } {
    const data = this.dependencies.YjsManager.yMapToObject(record.data);

    if (this.dependencies.isShared?.() !== true || !holdsWordsOfOthers({ type: record.type, data })) {
      return { tool: record.type, data };
    }

    // 'stub' is `Tools.stubTool`, read as a literal like Block does.
    return { tool: 'stub', data: composeOldShapeData(record.type, data, blockId) };
  }

  /**
   * `childTools` and `acceptsChildren` are enforced on the local insert and
   * move paths only. A child the container denies that arrives through the
   * doc is placed as the doc says — demoting it here would write back and loop against the
   * peer — so the host is told instead.
   */
  private warnIfChildToolDenied(child: Block, parentId: string | null | undefined): void {
    if (parentId === null || parentId === undefined) {
      return;
    }

    const parent = this.repository.getBlockById(parentId);

    if (parent === undefined || isChildToolAllowed(parent, child.name)) {
      return;
    }

    const reason = acceptsChildren(parent) ? 'that container\'s childTools does not allow it' : 'that block takes no children';

    logLabeled(
      `Block «${child.id}» (${child.name}) was placed under «${parentId}» by the document, but ${reason}.`,
      'warn'
    );
  }

  /**
   * A block the document hands over whose tool throws while building it
   * becomes a stub. In a batch, one throw would drop every block after it.
   * @param options - block creation options
   */
  private composeBlockOrStub(options: ComposeBlockOptions): Block {
    try {
      return this.factory.composeBlock(options);
    } catch (error) {
      return this.factory.composeStubFor(options, error);
    }
  }

  /**
   * Handle block add from Yjs (undo/redo - restoring a removed block, or a remote insert)
   */
  private handleYjsAdd(blockId: string, origin?: BlockChangeEvent['origin']): void {
    // Block already exists in DOM, no need to add
    if (this.repository.getBlockById(blockId) !== undefined) {
      return;
    }

    const yblock = this.dependencies.YjsManager.getBlockById(blockId);

    if (yblock === undefined) {
      return;
    }

    const record = this.readBlockRecord(blockId, yblock);

    if (record === null) {
      return;
    }

    const drawn = this.drawnAs(blockId, record);
    const toolName = drawn.tool;

    if (!this.canMaterializeTool(toolName)) {
      return;
    }

    const data = this.sanitizeToolData(toolName, drawn.data);
    const tunes = record.tunes !== undefined && record.tunes.size > 0
      ? stripUnsafeUrlsDeep(this.dependencies.YjsManager.yMapToObject(record.tunes))
      : undefined;
    const { parentId, lastEditedAt, lastEditedBy, lastEditedWith } = record;

    const order = this.docOrderKnownToMemory(new Set([blockId]));
    const placement = this.docPlacementInMemory(blockId, parentId ?? null, order);
    const targetIndex = placement !== undefined
      ? this.flatIndexFor(placement)
      : this.memoryIndexFromDocNeighbour(blockId, parentId, order);

    if (targetIndex === -1) {
      return;
    }

    // Wrap all operations in atomic context to prevent DOM updates from syncing back to Yjs
    // This is critical for preserving the redo stack during undo operations
    // Use extendThroughRAF to handle DOM updates scheduled by rendered() hooks
    this.withAtomicOperation(() => {
      // Create the block with immediate event binding for undo/redo responsiveness
      const block = this.composeBlockOrStub({
        id: blockId,
        tool: toolName,
        data,
        // A redo or a peer's new block keeps the tunes its record carries.
        ...(tunes !== undefined && { tunes }),
        parentId,
        bindEventsImmediately: true,
        origin: 'replay',
        replaySource: replaySourceOf(origin),
        lastEditedAt,
        lastEditedBy,
        lastEditedWith,
      });

      // A root block after a nested one would land in that block's slot (see
      // activateBlock). A peer's table child is placed by the table data, not
      // by where its holder lands.
      this.blocksStore.insert(targetIndex, block, false, false, parentId === undefined);

      // The tool's own normalisation of what the document handed us lands
      // after this window closes — see `settlingBlocks`.
      if (isMaterializingOrigin(origin)) {
        this.markMaterializing(blockId);
      }

      // Emit block-added event so listeners (e.g., TableCellBlocks) can
      // claim the block for the correct cell during undo/redo
      this.handlers.onBlockAdded(block, targetIndex, replaySourceOf(origin));

      // Set parent relationship if needed — this moves the block into the toggle's
      // DOM child container, updates parent's contentIds, and applies indentation.
      if (parentId !== undefined) {
        this.placeOrReparent(block, placement, parentId);
        this.reconcileParentChildOrderFromDoc(parentId);
        this.warnIfChildToolDenied(block, parentId);
      }

      // Reconcile orphaned children: when a parent block is restored via undo,
      // children may have stale in-memory parentId pointing to the block that
      // replaced it (e.g. after replace() mutated children's parentId outside
      // the Yjs transaction). Fix their in-memory parentId to match Yjs state.
      // Re-trigger rendered() if any children were reconciled, because the
      // initial rendered() during insert() fires BEFORE reconciliation — the
      // toggle sees 0 children and shows the body placeholder. The second
      // rendered() call lets the toggle update its visibility state.
      const hadOrphanedChildren = this.reconcileOrphanedChildren(blockId);

      // A table back after its cells: they were added before it could say their order.
      this.sortChildrenByParentTool(block);

      if (hadOrphanedChildren) {
        block.call(BlockToolAPI.RENDERED);
      }
    }, { extendThroughRAF: true });
  }

  /**
   * Mirror the DOC's child order onto the in-memory parent after a replay
   * reparent. `hierarchy.setBlockParent` derives the slot from the FLAT
   * array — right for a forward edit, which writes the doc FROM memory
   * afterwards — but during undo/redo/remote sync the DOC is authoritative
   * and the flat position may not agree yet (a re-homing loop runs in
   * repository-scan order; a remote parentId change carries no flat move at
   * all), and save() reads memory. Ids memory holds but the doc does not are
   * kept, after the doc-ordered ones: mid-dispatch a sibling's own remove
   * event may not have run yet.
   */
  private reconcileParentChildOrderFromDoc(parentId: string | null | undefined): void {
    if (parentId === null || parentId === undefined) {
      return;
    }

    const parentBlock = this.repository.getBlockById(parentId);
    const yParent = this.dependencies.YjsManager.getBlockById(parentId);

    if (parentBlock === undefined || yParent === undefined) {
      return;
    }

    const rawOrder = yParent.get('contentIds');

    if (!(rawOrder instanceof YArray) || rawOrder.length === 0) {
      this.sortChildrenByParentTool(parentBlock);
    }

    if (!(rawOrder instanceof YArray)) {
      return;
    }

    const inMemory = parentBlock.contentIds;
    const memberSet = new Set(inMemory);
    const ordered = rawOrder.toArray()
      .filter((id): id is string => typeof id === 'string' && memberSet.has(id));
    const orderedSet = new Set(ordered);
    const next = [...ordered, ...inMemory.filter((id) => !orderedSet.has(id))];

    if (next.length !== inMemory.length || next.some((id, index) => id !== inMemory[index])) {
      parentBlock.contentIds = next;
    }
  }

  private placesItsOwnChildren(parentId: string): boolean {
    const parent = this.repository.getBlockById(parentId);

    return parent !== undefined && isSelfPlacedParent(parent, (id) => this.repository.getBlockById(id));
  }

  /**
   * A parent that places its own children (a table) keeps no child order in
   * the doc, so replay adds them in an arbitrary order. The parent tool says
   * the order it shows them in; memory follows it: the parent's contentIds
   * and the children's flat slots. Memory only: the doc and DOM are untouched.
   * @param parentBlock - the parent, in memory
   */
  private sortChildrenByParentTool(parentBlock: Block): void {
    const parent = parentBlock;

    if (!isSelfPlacedParent(parent, (id) => this.repository.getBlockById(id))) {
      return;
    }

    const answer: { ids?: string[] } = {};

    parent.call('childOrder', { receive: (ids: string[]) => { answer.ids = ids; } });

    const rank = new Map((answer.ids ?? []).map((id, index) => [id, index]));
    const children = parent.contentIds.filter((id) => rank.has(id));

    if (children.length < 2) {
      return;
    }

    const sorted = [...children].sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));

    if (sorted.every((id, index) => id === children[index])) {
      return;
    }

    parent.contentIds = [...sorted, ...parent.contentIds.filter((id) => !rank.has(id))];

    // Flat slots: only when each child is a single block, so no subtree moves.
    const blocks = this.repository.blocks;
    const childBlocks = sorted.map((id) => this.repository.getBlockById(id));

    if (childBlocks.some((child) => child === undefined || child.contentIds.length > 0)) {
      return;
    }

    const slots = childBlocks.map((child) => blocks.indexOf(child as Block)).sort((a, b) => a - b);
    const next = [...blocks];

    slots.forEach((slot, index) => {
      next[slot] = childBlocks[index] as Block;
    });
    this.repository.reorderBlocks(next);
  }

  /**
   * Reconcile orphaned children after a parent block is restored via undo/redo.
   *
   * When replace() converts a block (e.g. toggle → paragraph), it updates
   * children's in-memory parentId to the new block ID OUTSIDE the Yjs transaction.
   * After undo, Yjs restores the original parent (this block) but children in
   * memory still reference the now-removed replacement block — they are orphaned.
   *
   * The doc names the restored block's children in its contentIds; each one
   * that exists in memory, says parentId = restored block in the doc, and says
   * otherwise in memory is re-homed.
   *
   * @param restoredBlockId - the ID of the block that was just re-added to the DOM
   */
  private reconcileOrphanedChildren(restoredBlockId: string): boolean {
    const contentIds = this.dependencies.YjsManager.getBlockById(restoredBlockId)?.get('contentIds');

    if (!(contentIds instanceof YArray)) {
      return false;
    }

    const orphanedChildren = contentIds.toArray()
      .map((childId) => (typeof childId === 'string' ? this.repository.getBlockById(childId) : undefined))
      .filter((child): child is Block => child !== undefined && child.parentId !== restoredBlockId)
      .filter((child) => this.dependencies.YjsManager.getBlockById(child.id)?.get('parentId') === restoredBlockId);

    // In-memory state is stale — use setBlockParent to fully restore:
    // moves DOM into toggle container, updates parent's contentIds,
    // adjusts visibility based on toggle state, and updates indentation.
    for (const child of orphanedChildren) {
      this.handlers.setBlockParent(child, restoredBlockId);
      // setBlockParent skips the hook inside a replay; a list item would keep
      // the glyph of the depth it had outside the restored parent.
      this.callStructuralMoved(child);
    }

    // The loop above re-homed children in repository-scan order, which the
    // flat array need not match — mirror the doc's sibling order (same law
    // as the add/batch-add reparents).
    if (orphanedChildren.length > 0) {
      this.reconcileParentChildOrderFromDoc(restoredBlockId);
    }

    return orphanedChildren.length > 0;
  }

  /**
   * Handle batch block add from Yjs (undo/redo).
   *
   * When multiple blocks are restored at once (e.g. a table + its cell
   * paragraphs), we use a two-pass approach:
   *   1. Create ALL blocks and insert them into the blocks array (no DOM).
   *   2. Activate each block (DOM insert + RENDERED lifecycle hook).
   *
   * This ensures that when a parent tool's `rendered()` hook fires (pass 2),
   * child blocks already exist in BlockManager, so helpers like
   * `mountBlocksInCell()` can find them by ID.
   */
  private handleYjsBatchAdd(blockIds: string[], origin?: BlockChangeEvent['origin']): void {
    // Collect blocks to create — skip any that already exist
    const candidates: Array<{ blockId: string; toolName: string; data: Record<string, unknown>; tunes: Record<string, unknown> | undefined; parentId: string | undefined; lastEditedAt: number | undefined; lastEditedBy: string | null; lastEditedWith: string | null }> = [];

    for (const blockId of blockIds) {
      if (this.repository.getBlockById(blockId) !== undefined) {
        continue;
      }

      const yblock = this.dependencies.YjsManager.getBlockById(blockId);

      if (yblock === undefined) {
        continue;
      }

      const record = this.readBlockRecord(blockId, yblock);

      if (record === null) {
        continue;
      }

      const drawn = this.drawnAs(blockId, record);
      const toolName = drawn.tool;

      if (!this.canMaterializeTool(toolName)) {
        continue;
      }

      const data = this.sanitizeToolData(toolName, drawn.data);
      const tunes = record.tunes !== undefined && record.tunes.size > 0
        ? stripUnsafeUrlsDeep(this.dependencies.YjsManager.yMapToObject(record.tunes))
        : undefined;
      const { parentId, lastEditedAt, lastEditedBy, lastEditedWith } = record;

      candidates.push({ blockId, toolName, data, tunes, parentId, lastEditedAt, lastEditedBy, lastEditedWith });
    }

    // ONE basis snapshot for the whole batch (see docOrderKnownToMemory): pass 1
    // inserts into the memory array as it goes, so a per-block recompute would
    // shift the indices of the blocks still to come.
    const order = this.docOrderKnownToMemory(new Set(candidates.map((entry) => entry.blockId)));
    const places = new Map(order.map((id, index) => [id, index]));
    const toCreate = candidates
      .map((entry) => ({ ...entry, docIndex: places.get(entry.blockId) ?? -1 }))
      .filter((entry) => entry.docIndex !== -1);

    if (toCreate.length === 0) {
      return;
    }

    // Restore DOCUMENT order: the observer lists a redo's adds in yjs's
    // re-application order (REVERSE insertion — children before their
    // container). Pass 1's positional array inserts need ascending indices
    // to land where targetIndex says, and pass 2's activation order is what
    // lets a container's rendered() hook ADOPT its children — activating a
    // child first mounts it via the generic hierarchy path, and the
    // container's own mount then sees a block "already claimed by a nested
    // container" and duplicates it (table cells minted fresh ids on redo).
    // Flat doc order is DFS parent-before-child, so sorting by targetIndex
    // restores both invariants.
    toCreate.sort((a, b) => a.docIndex - b.docIndex);

    this.withAtomicOperation(() => {
      // Pass 1 — create blocks and add to array (no DOM, no RENDERED)
      const created: Array<{ block: Block; targetIndex: number; parentId: string | undefined; placement: TreePlacement | undefined }> = [];

      for (const entry of toCreate) {
        // Against the live array: earlier entries of this batch are in it and
        // may be this entry's doc neighbour.
        const placement = this.docPlacementInMemory(entry.blockId, entry.parentId ?? null, order, entry.docIndex);
        const targetIndex = placement !== undefined
          ? this.flatIndexFor(placement)
          : this.memoryIndexFromDocNeighbour(entry.blockId, entry.parentId, order, entry.docIndex);
        const block = this.composeBlockOrStub({
          id: entry.blockId,
          tool: entry.toolName,
          data: entry.data,
          // A redo of a block tree keeps the tunes each record carries.
          ...(entry.tunes !== undefined && { tunes: entry.tunes }),
          parentId: entry.parentId,
          bindEventsImmediately: true,
          origin: 'replay',
          replaySource: replaySourceOf(origin),
          lastEditedAt: entry.lastEditedAt,
          lastEditedBy: entry.lastEditedBy,
          lastEditedWith: entry.lastEditedWith,
        });

        this.blocksStore.addToArray(targetIndex, block);

        // Same as the single add: the tool normalises after this window — see
        // `settlingBlocks`. Marked in pass 1 so a container's rendered() hook
        // in pass 2 is already inside every child's window.
        if (isMaterializingOrigin(origin)) {
          this.markMaterializing(entry.blockId);
        }

        created.push({ block, targetIndex, parentId: entry.parentId, placement });
      }

      // Every parent is sorted once more after its last child. One that places its
      // own children (a table) only then: each sort reads all of its cells.
      const sortedLast = new Set<string>();
      const childSets = new Map<string, ReadonlySet<string>>();
      const childrenOf = (parentId: string): ReadonlySet<string> => {
        const children = childSets.get(parentId) ?? new Set(this.repository.getBlockById(parentId)?.contentIds);

        childSets.set(parentId, children);

        return children;
      };
      const orders = new RestoredOrders();

      // Pass 2 — activate blocks (DOM insert + RENDERED), then emit events
      for (const { block, targetIndex, parentId, placement } of created) {
        this.blocksStore.activateBlock(block);
        this.handlers.onBlockAdded(block, targetIndex, replaySourceOf(origin));

        // Set parent relationship if needed — this moves the block into the toggle's
        // DOM child container, updates parent's contentIds, and applies indentation.
        if (parentId === undefined) {
          continue;
        }

        const sortsLast = this.placesItsOwnChildren(parentId);

        // The table placed its cells' blocks while it drew itself.
        if (!sortsLast || this.handlers.isAlreadyPlaced?.(block, parentId) !== true || !childrenOf(parentId).has(block.id)) {
          this.placeOrReparent(block, placement, parentId);
        }
        this.warnIfChildToolDenied(block, parentId);

        sortedLast.add(parentId);
        // The next block's event may ask for the order, so it is right after each child.
        if (!sortsLast && !orders.isInPlace(this.repository.getBlockById(parentId), block.id)) {
          this.reconcileParentChildOrderFromDoc(parentId);
          orders.remember(parentId, this.dependencies.YjsManager.getBlockById(parentId)?.get('contentIds'));
        }
      }

      orders.forget();
      sortedLast.forEach(parentId => this.reconcileParentChildOrderFromDoc(parentId));
    }, { extendThroughRAF: true });
  }

  /**
   * Handle block remove from Yjs (undo/redo - removing a previously added block)
   */
  private handleYjsRemove(blockId: string, origin: TransactionOrigin): void {
    const block = this.repository.getBlockById(blockId);

    if (block === undefined) {
      return;
    }

    // A peer deleted the block holding our caret. Removing the holder moves
    // the range without a selectionchange, so presence would keep publishing
    // a caret in a block that no longer exists.
    const selection = origin === 'remote' ? pageSelection() : null;
    const loseCaret = selection?.anchorNode != null && block.holder.contains(selection.anchorNode);

    const index = this.handlers.getBlockIndex(block);

    if (index === -1) {
      return;
    }

    // Keep Yjs sync state active for the full remove lifecycle so listeners
    // and block.destroy handlers can detect undo/redo-originated removals.
    // Use extendThroughRAF to keep isSyncingFromYjs true through deferred
    // DOM callbacks (e.g., toggle's updateBodyPlaceholderVisibility triggered
    // by the block-removed event). Without this, those callbacks trigger
    // syncBlockDataToYjs with 'local' origin, clearing the redo stack.
    this.withAtomicOperation(() => {
      // Emit block-removed event BEFORE removal so listeners can inspect
      // the block's DOM position (e.g., which table cell it's in)
      this.handlers.onBlockRemoved(block, index, replaySourceOf(origin));

      // Clean up parent's contentIds so the parent block reports
      // no children after undo removes a child block.
      const parentBlock = block.parentId !== null ? this.repository.getBlockById(block.parentId) : undefined;
      const indexInParent = parentBlock?.contentIds.indexOf(block.id) ?? -1;

      if (parentBlock !== undefined) {
        parentBlock.contentIds = listWithout(parentBlock.contentIds, block.id);
      }

      // Children move up ONE level, into the removed block's slot in its
      // parent, as the local delete does (block-removal
      // promoteChildrenToParent); otherwise a redo or a peer puts them at root.
      // A column parent is layout only, so they go to root there.
      const grandParent = parentBlock !== undefined && parentBlock.name !== 'column' && parentBlock.name !== 'column_list'
        ? parentBlock
        : undefined;
      const promoted = block.contentIds.filter(childId => this.repository.getBlockById(childId) !== undefined);

      if (grandParent !== undefined && indexInParent >= 0) {
        insertAll(grandParent.contentIds, indexInParent, promoted.filter(id => !grandParent.contentIds.includes(id)));
      }

      // Promote children before removing the parent block. Without this,
      // children whose DOM is inside the parent's container are destroyed
      // along with the parent, and children in the blocks array become
      // orphaned with a stale parentId pointing to a deleted block.
      //
      // Beyond the model promotion, the child's DOM holder
      // must be LIFTED out of the parent's subtree before blocksStore.remove()
      // calls parent.holder.remove() — that destroys EVERY descendant holder,
      // including children that survive at root (e.g. when undo tears down a
      // column_list and its columns, the leaf holders nested inside the doomed
      // column subtree would be wiped even though the model promotes them to
      // root, leaving model "at root" but the live holder gone).
      //
      // Scope the lift to children whose IMMEDIATE container is a preserve-body
      // container: a toggle-children container (toggle/callout/header) or a
      // columns structure (a column inside the columns row, or a leaf inside a
      // column's own container). Self-managing containers (table/database) keep
      // their children in their own cell containers and tear that subtree down
      // themselves — their cells must stay nested, so they are not lifted (a
      // table deleted inside a column would otherwise leak its cells to root).
      const parentHolderInDom = block.holder.parentElement !== null;

      for (const childId of block.contentIds) {
        const childBlock = this.repository.getBlockById(childId);

        if (childBlock === undefined) {
          continue;
        }

        childBlock.parentId = grandParent?.id ?? null;
        childBlock.holder.classList.remove('hidden');

        // Its slotless descendants go with it, or the stray lift below puts them after its siblings.
        slotlessRun(childBlock, id => this.repository.getBlockById(id)).forEach(member => {
          if (parentHolderInDom && this.isLiftableFromRemovedSubtree(member.holder) && block.holder.contains(member.holder)) {
            moveElementBefore(member.holder, block.holder);
          }
        });
      }

      // A collapsed grandparent keeps them hidden, as the local delete does.
      // Otherwise the descendants a collapsed block flagged show with them.
      promoted
        .map(childId => this.repository.getBlockById(childId))
        .filter((child): child is Block => child !== undefined)
        .forEach(child => {
          hideUnderCollapsedParent(child, id => this.repository.getBlockById(id));
          if (!child.holder.classList.contains('hidden')) {
            slotlessRun(child, id => this.repository.getBlockById(id)).forEach(member => member.holder.classList.remove('hidden'));
          }
        });

      // Removes within one batch arrive in ANY order — undo deletes a stack
      // item's insertions in REVERSE insertion order, so a container's remove
      // lands AFTER its children's (child-first). By then the children's own
      // removes lifted THEIR survivors only one level — into THIS subtree —
      // and no model link ties those survivors to this block anymore (their
      // parentId is already promoted past it, and this block's contentIds
      // names only the removed children). Lift every surviving stray holder
      // still inside this subtree, outermost only (a nested survivor rides
      // along inside its surviving container), same immediate-container guard.
      if (parentHolderInDom) {
        const nested = new Set<Element>(block.holder.querySelectorAll(`[${DATA_ATTR.element}]`));
        const strays = nested.size === 0 ? [] : this.repository.blocks.filter((candidate) =>
          nested.has(candidate.holder) && this.isLiftableFromRemovedSubtree(candidate.holder)
        );
        const outermost = strays.filter((candidate) =>
          !strays.some((other) => other !== candidate && other.holder.contains(candidate.holder))
        );

        for (const stray of outermost) {
          moveElementBefore(stray.holder, block.holder);
        }
      }

      // Remove from DOM
      this.blocksStore.remove(index);

      // The promotion above only set parentId, so the update event of each
      // child finds nothing to do. Re-indent them and fire MOVED here, as the
      // local delete does, or a list item keeps its nested depth.
      promoted
        .map(childId => this.repository.getBlockById(childId))
        .filter((child): child is Block => child !== undefined)
        .forEach(child => {
          this.handlers.reindentSubtree?.(child);
          this.callStructuralMoved(child);
        });

      if (loseCaret) {
        selection?.removeAllRanges();
      }

      // A column's children go to root, but the lift above left them in the
      // surviving columns row. Re-seat them in the root area.
      if (parentBlock !== undefined && grandParent === undefined) {
        promoted
          .map(childId => this.repository.getBlockById(childId))
          .filter((child): child is Block => child !== undefined && child.parentId === null)
          .forEach(child => this.handlers.setBlockParent(child, null));
      }

      this.restoreDefaultBlockIfDocEmptied();
    }, { extendThroughRAF: true });
  }

  /**
   * Re-establish the editor's "always at least one block" floor after a removal
   * emptied it — in the DOC as well as in memory.
   *
   * The auto-inserted paragraph MUST reach the doc. A memory-only one has no
   * Y.Map, so `updateBlockData` returns false and everything typed into it is
   * dropped from the doc, from the undo history and from every peer, with no
   * error anywhere.
   *
   * The gate is the DOC being empty, not memory: the doc legally carries ids
   * memory cannot hold (a tool this registry lacks), so memory can empty while
   * the doc has not — and a memory-only paragraph THERE would reproduce exactly
   * the silent drop this fixes. It is also what keeps two peers from stacking
   * repairs on each other's.
   *
   * The id is the block factory's ordinary fresh one, NOT one derived from the
   * removed block. A derived id is the same on every peer, and `addBlock` sets
   * the whole Y.Map key: two peers repairing the SAME removal (any room with
   * two receivers — the deleting peer never repairs, it filters its own local
   * removal out) each build their own Y.Map, last-writer-wins discards one
   * WHOLE map, and everything typed into the losing paragraph before the two
   * repairs met is gone with no error anywhere. The window is one network
   * round trip wide, and it is silent.
   *
   * The cost of a fresh id is that N receivers leave N empty paragraphs
   * instead of one. That is a visible, editable document — the deterministic
   * id bought one paragraph at the price of losing a peer's typing, and an
   * extra empty paragraph is the cheaper of the two by far. No local check can
   * collapse them: at the moment each peer repairs, its own doc IS still empty.
   *
   * The write is 'no-capture' because this is reactive infrastructure, not a
   * user edit — it must not become an undo step. It still broadcasts, which is
   * correct: peers materialise it through their ordinary remote-add path.
   *
   * A client that may not write authors NOTHING — not the doc entry, and not
   * the in-memory block either. This fires on REMOTE removals too, so without
   * the gate a read-only collaborator watching a peer empty the document would
   * broadcast a repair the server drops, diverging from the room forever; a
   * memory-only block would be just as invisible to the doc (see above).
   * Empty is a legal read-only state — the writable peer's repair materialises
   * here through the ordinary remote-add path.
   */
  private restoreDefaultBlockIfDocEmptied(): void {
    if (this.dependencies.isReadOnly?.() === true) {
      return;
    }

    if (this.blocksStore.length > 0 || this.dependencies.YjsManager.orderedIds().length > 0) {
      return;
    }

    const restored = this.handlers.insertDefaultBlock(true);

    this.dependencies.YjsManager.transactWithoutCapture(() => {
      this.dependencies.YjsManager.addBlockAt({
        id: restored.id,
        type: restored.name,
        data: restored.preservedData,
      }, { parentId: null, afterId: null });
    });
  }

  /**
   * Whether a holder may be lifted out of a removed block's subtree: its
   * IMMEDIATE container (never an ancestor) must be a preserve-body
   * container — a toggle-children container, the columns row, or a column's
   * own child container. A table/database cell sitting inside a toggle or
   * column has a preserve-body ANCESTOR but its immediate container is the
   * cell — lifting it would leak the self-managing container's cells to root.
   */
  private isLiftableFromRemovedSubtree(holder: HTMLElement): boolean {
    const immediateContainer = holder.parentElement;

    return (
      immediateContainer?.matches('[data-blok-toggle-children]') === true ||
      immediateContainer?.matches('[data-blok-columns]') === true ||
      immediateContainer?.parentElement?.matches('[data-blok-column]') === true
    );
  }

  /**
   * A peer moved the block holding my caret into collapsed toggles: open them
   * for me (open state is personal) and keep the caret (lab 2, card 17). An
   * inactive tab on the way is left alone: switching my tab is not decided.
   * @param block - the moved block
   * @param restoreCaret - puts the caret back where it was in the block; null when it was not there
   */
  private revealForMovedCaret(block: Block, restoreCaret: (() => void) | null): void {
    if (restoreCaret === null) {
      return;
    }

    const hidden = hiddenAncestors(block, id => this.repository.getBlockById(id));

    if (!hidden.every(isCollapsedContainer)) {
      return;
    }

    [...hidden].reverse().forEach(parent => parent.call('expand'));
    restoreCaret();
  }

  /**
   * Handle block move from Yjs (undo/redo - repositioning a moved block)
   * Uses microtask scheduling to batch multiple move events into a single sync
   *
   * Each moved block's doc parent first takes the doc's sibling order in
   * `contentIds`, then the flat array is re-derived from the tree. A replay's
   * second transaction is a PURE 'move' (parentId already agrees by design),
   * so nothing else mirrors that order back.
   * @param blockId - the block the move event named
   */
  private handleYjsMove(blockId: string): void {
    this.pendingMovedBlockIds.add(blockId);

    // Only schedule one sync per microtask to handle batched move events
    if (this.moveSyncScheduled) {
      return;
    }

    this.moveSyncScheduled = true;

    // Use queueMicrotask to defer sync until all move events are processed
    queueMicrotask(() => this.flushMoveSync());
  }

  /**
   * Runs the move sync {@link handleYjsMove} scheduled, now. Until it runs, a
   * replayed block's holder sits where the reparent left it (the end of its
   * new parent), not at its place. A history replay calls this before it
   * restores the selection, which scrolls to the block.
   */
  public flushMoveSync(): void {
    if (!this.moveSyncScheduled) {
      return;
    }
    this.moveSyncScheduled = false;

    const movedIds = [...this.pendingMovedBlockIds];

    this.pendingMovedBlockIds.clear();

    if (this.destroyed) {
      return;
    }

    const movedIntoParents = new Set(movedIds.map((movedId) => {
      const rawParentId = this.dependencies.YjsManager.getBlockById(movedId)?.get('parentId');

      return typeof rawParentId === 'string' ? rawParentId : null;
    }));

    // The flat order is derived from contentIds, so they take the doc's
    // sibling order first.
    this.withAtomicOperation(() => {
      movedIntoParents.forEach((parentId) => this.reconcileParentChildOrderFromDoc(parentId));
    });

    const reordered = this.isEachInDocPlace(movedIds) ? [] : this.syncBlockOrderFromYjs();

    // Holder moves must not echo back to Yjs as fresh local writes, which
    // would pollute the undo/redo stacks — same window the batch reconcile
    // uses.
    this.withAtomicOperation(() => {
      // The flat resync does not move nested holders. Re-assert the
      // parent's sibling order against the (now correct) array, exactly
      // as the batch reconcile does for a captured reparent.
      new Set([...movedIntoParents, ...reordered]).forEach((parentId) => this.reconcileHolderOrderForParent(parentId));
    });
  }

  /**
   * Whether a few moved blocks already sit where the doc puts them. The others
   * kept their order, so then all of it is right, and nobody has to read it.
   * @param movedIds - the blocks a replay moved in the doc
   */
  private isEachInDocPlace(movedIds: readonly string[]): boolean {
    const { blocks } = this.repository;
    const tree = { blocks, getById: (id: string) => this.repository.getBlockById(id) };

    return movedIds.length <= FEW_MOVED && movedIds.every((id) => {
      const block = this.repository.getBlockById(id);
      const placement = this.dependencies.YjsManager.getBlockPlacement(id);

      if (block === undefined || placement === null || block.parentId !== placement.parentId || isSelfPlacedParent(block, tree.getById)) {
        return false;
      }

      const index = indexIn(blocks, block);

      return isRunInPlace(tree, index, subtreeEnd(tree, index) - index, placement);
    });
  }

  /**
   * Re-syncs the flat order to the tree after a batch of moves: roots in doc
   * order, each parent's children in contentIds order (see dfsOrder). Blocks
   * the doc does not list go after the ones it does, in flat order.
   * @returns the parents (null = root) whose children changed order
   */
  private syncBlockOrderFromYjs(): Set<string | null> {
    // Doc order filtered to memory (see docOrderKnownToMemory): enumerating the
    // raw doc order would make every doc-only id shift the indices of
    // everything after it, so a move replay reorders blocks nobody touched (an
    // undo in one column rearranged the OTHER column's blocks).
    const docRank = new Map(this.docOrderKnownToMemory().map((id, rank) => [id, rank]));
    const unlisted = Number.MAX_SAFE_INTEGER;
    const inDocOrder = [...this.repository.blocks]
      .sort((a, b) => (docRank.get(a.id) ?? unlisted) - (docRank.get(b.id) ?? unlisted));
    const orderedBlocks = dfsOrder({ blocks: inDocOrder, getById: (id) => this.repository.getBlockById(id) });

    if (orderedBlocks.every((block, index) => this.repository.blocks[index] === block)) {
      return new Set();
    }

    const childOrder = (): Map<string | null, string> => {
      const children = new Map<string | null, string[]>();

      this.repository.blocks.forEach((block) => {
        const parentId = block.parentId ?? null;
        const ids = children.get(parentId);

        if (ids === undefined) {
          children.set(parentId, [ block.id ]);
        } else {
          ids.push(block.id);
        }
      });

      return new Map([...children].map(([parentId, ids]) => [parentId, ids.join(' ')]));
    };
    const before = childOrder();

    const previous = [...this.repository.blocks];

    this.moveMisplaced(orderedBlocks);

    // Puts right what a container carried along with it. In order already, it moves nothing.
    orderedBlocks.forEach((block, targetIndex) => {
      if (this.repository.blocks[targetIndex] !== block) {
        this.replayMove(block, targetIndex);
      }
    });

    this.tellFollowers(previous);

    const after = childOrder();

    return new Set([...after.keys()].filter(parentId => after.get(parentId) !== before.get(parentId)));
  }

  /**
   * Moves the fewest blocks that give `ordered`: one block dragged over the
   * whole page is one move back, not one for every block it passed.
   */
  private moveMisplaced(ordered: readonly Block[]): void {
    const { blocks } = this.repository;
    const places = new Map(blocks.map((block, index) => [block, index]));
    const kept = longestRun(ordered.flatMap((block) => places.get(block) ?? []));

    ordered.forEach((block, index) => {
      if (kept.has(places.get(block) ?? -1)) {
        return;
      }

      const from = indexIn(blocks, block);
      const above = index === 0 ? -1 : indexIn(blocks, ordered[index - 1]);
      const target = from < above ? above : above + 1;
      const next = blocks[from <= target ? target + 1 : target];

      // Next to a block inside another one, the holder would land in there too: leave it to the pass after this.
      if (from !== target && (next === undefined || next.holder.parentElement === block.holder.parentElement || next.parentId === null)) {
        this.replayMove(block, target);
      }
    });
  }

  /** Tells the blocks that got another block above them: a list counts on from the block above. */
  private tellFollowers(previous: readonly Block[]): void {
    const above = new Map(previous.map((block, index) => [block, previous[index - 1]]));

    this.repository.blocks
      .map((block, index, blocks) => ({ block, index, isNew: blocks[index - 1] !== above.get(block) }))
      .filter(({ isNew }) => isNew)
      .forEach(({ block, index }) => {
        block.call(BlockToolAPI.MOVED, { fromIndex: previous.indexOf(block), toIndex: index, [REPLAYED_ORDER]: true });
      });
  }

  private replayMove(block: Block, toIndex: number): void {
    const fromIndex = indexIn(this.repository.blocks, block);

    if (fromIndex === -1 || fromIndex === toIndex) {
      return;
    }

    // An unmounted holder stays unmounted: a peer's table child waits for its cell.
    this.blocksStore.move(toIndex, fromIndex, block.holder.parentElement === null, true);
  }

  /**
   * The items in a block that is no longer an item take the depth of their own
   * records again: they still hold the one they took from it.
   * @param parentId - the block that was an item
   */
  private giveItemsTheirOwnDepth(parentId: string): void {
    const { YjsManager } = this.dependencies;

    this.repository.getBlockById(parentId)?.contentIds.forEach((id) => {
      const child = this.repository.getBlockById(id);
      const data = child?.name === 'list' ? YjsManager.getBlockById(id)?.get('data') : undefined;

      if (child === undefined || !(data instanceof YMap)) {
        return;
      }

      const index = this.handlers.getBlockIndex(child);
      const depth: unknown = data.get('depth');

      child.call(BlockToolAPI.MOVED, { fromIndex: index, toIndex: index, structural: true, [REPLAYED_DEPTH]: typeof depth === 'number' ? depth : 0 });
    });
  }

  /**
   * Fires the MOVED hook after a replayed parent change. hierarchy.reindentSubtree
   * fires it only for descendants and leaves the root to its caller; a replay has
   * no other caller, so a list item would keep its old depth glyph.
   * @param block - the block whose parent the replay changed
   */
  private callStructuralMoved(block: Block): void {
    const index = this.handlers.getBlockIndex(block);

    block.call(BlockToolAPI.MOVED, { fromIndex: index, toIndex: index, structural: true });
  }

  /**
   * Clean block data coming off the shared doc — mirror of
   * `Renderer.sanitizeToolData` (tool sanitize config + global sanitizer,
   * then the unconditional URL-scheme pass). Applied to EVERY origin that
   * reaches these handlers, not just 'remote': a hostile peer's raw payload
   * lives in the Y.Doc, and a local undo restoring that prior state would
   * launder it past a remote-only gate. The renderer sanitizes all data on
   * load, so a replay cannot lose anything a reload would keep.
   * @param tool - tool name the block will be rendered with
   * @param data - block data read from the Y.Map
   */
  private sanitizeToolData(tool: string, data: BlockToolData): BlockToolData {
    // Holds the stored block as it is; its words are written as plain text.
    if (tool === 'stub') {
      return data;
    }

    const toolSanitizeConfig = this.factory.getTool(tool)?.sanitizeConfig;

    const [sanitized] = sanitizeBlocks(
      [{ tool, data }],
      () => toolSanitizeConfig,
      this.dependencies.sanitizer
    );

    return stripUnsafeUrlsDeep(sanitized.data, toolSanitizeConfig);
  }
}
