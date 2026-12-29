import type { BlockOrigin } from '../../../../types';
import type { AgentActor, Edit, PlannedBlock } from '../../../../types/agent';
import { isPageCover } from '../../../shared/page-cover';
import { AgentFailure, failure } from '../../../shared/agent/errors';
import type { AgentApplier, HistoryBound, StepUnlocks } from '../../../shared/agent/executor';
import type { ShareStep } from '../../../shared/agent/approval';
import { joinShares } from '../../../shared/agent/approval';
import type { DocSnapshot } from '../../../shared/agent/snapshot';
import type { HostEffect, Plan } from '../../../shared/agent/types';
import { appendAll } from '../../../shared/large-arrays';
import { textLivesInFirstChild } from '../../../shared/turn-into';
import type { BlokModules } from '../../../types-internal/blok-modules';
import type { Block } from '../../block';
import { asChangeBatch, inOneGo } from '../../events/ChangeBatch';
import { ConvertConflictError } from '../../errors/convert-conflict';
import { assertCanMoveUnder, resolvePlacement, type BlockTree } from '../api/block-placement';
import { collectDescendants } from '../blockManager/block-removal';
import type { ComposeBlockOptions } from '../blockManager/types';
import { isSelfPlacedParent } from '../blockManager/new-block-placement';
import { adjustCaretOffset, captureCaretAcrossRewrite } from '../blockManager/remote-edit-caret';
import { readCaretPosition, resolveCaretRange } from '../collaboration/caret-position';
import type { CaretHistoryEntry } from '../yjs/types';
import { createRevisionCounter, KeptSnapshot } from './editor-snapshot';
import { withoutRepeatedWrites } from './repeated-writes';
import { pageSelection } from '../../utils/page-selection';
import { isBlockReadOnly, carriesReadOnly } from '../../utils/read-only-blocks';
import { unconvertibleTools } from '../../utils/tools';
import { dfsOrder } from '../../utils/tree-order';

// A peer edit can make the rollback refuse. Partial writes stay, so the
// error must not promise an unchanged document (no retryable code).
/**
 * A planned block whose children the plan supplies (nested, or by a later
 * insert or move in the same plan) is not a fresh creation: the plan already
 * says what its children are. 'paste' is the restore origin for
 * exactly that, so container tools (tabs, column_list, callout) do not seed
 * defaults beside them. See BlockOrigin in types/tools/block-tool.d.ts.
 */
const originOf = (block: PlannedBlock, filled: ReadonlySet<string>): BlockOrigin =>
  (block.children.length > 0 || filled.has(block.id) ? 'paste' : 'api');

/** What the comment panel changes on a comment: its text, when, and resolved (DatabaseCommentTool.updateComment). */
const COMMENT_FIELDS: ReadonlySet<string> = new Set(['text', 'editedAt', 'resolved']);

const rollbackRefused = (error: unknown): Error => {
  const cause = error instanceof AgentFailure ? error.error : undefined;
  const reason = cause?.message ?? (error instanceof Error ? error.message : String(error));

  return failure('APPLY_FAILED', `${reason} The rollback was refused after a concurrent edit. The document may be partly changed; read it again.`, {
    ...(cause !== undefined && { details: { cause } }),
  });
};

export class EditorApplier implements AgentApplier {
  public readonly runtime: 'editor' = 'editor';
  private readonly counter: ReturnType<typeof createRevisionCounter>;
  private readonly kept: KeptSnapshot;
  /**
   * mergeSteps 'turn': this turn's batch steps, oldest first, still separate so history.undo
   * takes back one batch, as in MCP. seal() joins them into one native step.
   */
  private run: CaretHistoryEntry[] = [];
  /** Steps of the run that history.undo took back, newest last, for history.redo. */
  private undone: CaretHistoryEntry[] = [];
  private lastToken: CaretHistoryEntry | undefined;
  /** What each of this session's native steps unlocks, keyed by the step itself so merges and the person's Cmd+Z cannot shift it. */
  private readonly unlocks = new WeakMap<CaretHistoryEntry, StepUnlocks>();
  private gesturesAtClose = -1;
  /** True while a batch applies, so its own writes do not seal the run. */
  private applying = false;
  private readonly stopListening: () => void;

  public constructor(
    private readonly Blok: BlokModules,
    private readonly options: {
      actor: AgentActor;
      sessionId: string;
      turnId: string;
      attributeLastEditedBy?: boolean;
      mergeSteps?: 'batch' | 'turn';
      /** Data a tool's prepareInsert answered, such as the pageId a host's create gave. */
      onPrepared?(type: string, data: Record<string, unknown>): void;
      /** A pageId this session writes into a page block. */
      onPagePointed?(pageId: string): void;
    }
  ) {
    this.counter = createRevisionCounter(Blok);
    this.kept = new KeptSnapshot(Blok, () => this.revision());
    // Once the user acts or presses Cmd+Z, the turn so far is one step.
    this.stopListening = options.mergeSteps === 'turn'
      ? Blok.YjsManager.onBeforeUserStep(() => {
        if (!this.applying) {
          this.seal();
        }
      })
      : () => undefined;
  }

  /** Joins the run's batch steps into one native step. Undo and Discard then take the turn back at once. */
  public seal(): void {
    const { YjsManager } = this.Blok;
    const tag = { actorId: this.options.actor.id, sessionId: this.options.sessionId };

    while (this.run.length > 1) {
      const current = this.run[this.run.length - 1];
      const previous = this.run[this.run.length - 2];

      if (YjsManager.topUndoToken() !== current
        || !YjsManager.mergeTopUndoSteps(previous, current, { ...tag, gestureCount: YjsManager.gestureCount() })) {
        break;
      }
      this.joinUnlocks(previous, this.unlocks.get(current));
      this.run.pop();
      if (this.lastToken === current) {
        this.lastToken = previous;
      }
    }
    this.run = [];
    this.undone = [];
  }

  public recordUnlocks(unlocks: StepUnlocks): void {
    const { YjsManager } = this.Blok;
    const token = YjsManager.topUndoToken();

    if (token !== undefined && YjsManager.undoStepTag(token)?.sessionId === this.options.sessionId) {
      this.joinUnlocks(token, unlocks);
    }
  }

  public pendingUnlocks(name: 'history.undo' | 'history.redo'): readonly string[] | undefined {
    const { YjsManager } = this.Blok;
    const token = name === 'history.undo' ? YjsManager.topUndoToken() : YjsManager.topRedoToken();

    // undo() and redo() refuse these themselves.
    if (token === undefined || YjsManager.undoStepTag(token)?.sessionId !== this.options.sessionId) {
      return [];
    }
    const known = this.unlocks.get(token);

    if (known === undefined) {
      return undefined;
    }

    return name === 'history.undo' ? known.backward : known.forward;
  }

  public pendingShares(name: 'history.undo' | 'history.redo'): readonly ShareStep[] | undefined {
    const { YjsManager } = this.Blok;
    const token = name === 'history.undo' ? YjsManager.topUndoToken() : YjsManager.topRedoToken();

    // undo() and redo() refuse these themselves.
    if (token === undefined || YjsManager.undoStepTag(token)?.sessionId !== this.options.sessionId) {
      return [];
    }
    const shares = this.unlocks.get(token)?.shares;

    return name === 'history.undo' ? shares?.backward : shares?.forward;
  }

  /**
   * A step that absorbs another unlocks whatever either did. Its sharing changes are the later
   * step's when redone and the earlier step's when undone; a step without a record leaves them unknown.
   */
  private joinUnlocks(token: CaretHistoryEntry, added: StepUnlocks | undefined): void {
    const had = this.unlocks.get(token) ?? { forward: [], backward: [], shares: { forward: [], backward: [] } };
    const shares = had.shares === undefined || added?.shares === undefined
      ? undefined
      : { forward: joinShares(had.shares.forward, added.shares.forward), backward: joinShares(added.shares.backward, had.shares.backward) };

    this.unlocks.set(token, {
      forward: [...new Set([...had.forward, ...added?.forward ?? []])],
      backward: [...new Set([...had.backward, ...added?.backward ?? []])],
      ...(shares !== undefined && { shares }),
    });
  }

  public isReadOnly(): boolean {
    return this.Blok.ReadOnly.isEnabled;
  }

  public async settle(): Promise<void> {
    for (;;) {
      await new Promise<void>(resolve => {
        this.Blok.YjsManager.onPendingBlockWritesSettled(resolve);
      });
      if (!this.Blok.BlockManager.isSyncingFromYjs) {
        return;
      }
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
  }

  public snapshot(): DocSnapshot {
    return this.kept.read();
  }

  /** See `KeptSnapshot.forget`. */
  public forgetSnapshot(): void {
    this.kept.forget();
  }

  public revision(): string {
    return this.counter.value();
  }

  /** The same host hook a toolbox insert waits for, e.g. a page's `create`. */
  public async prepareInsert(type: string, planned?: Record<string, unknown>): Promise<Record<string, unknown> | undefined> {
    const data = await this.Blok.Tools.blockTools.get(type)?.prepareInsert(planned);

    if (data !== undefined) {
      this.options.onPrepared?.(type, data);
    }

    return data;
  }

  public historyStepId(name: 'history.undo' | 'history.redo'): unknown {
    return name === 'history.undo' ? this.Blok.YjsManager.topUndoToken() : this.Blok.YjsManager.topRedoToken();
  }

  public async undo(bound?: HistoryBound): Promise<void> {
    const { YjsManager } = this.Blok;

    await this.settle();
    YjsManager.flushPendingBlockWrites();
    const token = YjsManager.topUndoToken();

    // settle() yields: the person's Cmd+Z or a peer can change the top step meanwhile.
    if (bound !== undefined && token !== bound.expected) {
      throw failure('STALE', 'Another step is the last one now, so nothing was undone. Read the document again, then retry.');
    }

    if (token === undefined) {
      throw failure('NOTHING_TO_UNDO', 'There is nothing to undo.');
    }
    if (YjsManager.undoStepTag(token)?.sessionId !== this.options.sessionId) {
      throw failure('UNDO_NOT_OWN', 'The last step is not this session\'s.');
    }
    if (!YjsManager.undoStep(token)) {
      throw failure('CONFLICT', 'The last step can no longer be undone. Re-read the document before retrying.');
    }
    if (this.run.at(-1) === token) {
      this.run.pop();
      this.undone.push(token);
    }
    await this.settle();
  }

  public async redo(bound?: HistoryBound): Promise<void> {
    const { YjsManager } = this.Blok;

    await this.settle();
    YjsManager.flushPendingBlockWrites();
    const token = YjsManager.topRedoToken();

    if (bound !== undefined && token !== bound.expected) {
      throw failure('STALE', 'Another step is next now, so nothing was redone. Read the document again, then retry.');
    }

    if (token === undefined) {
      throw failure('NOTHING_TO_REDO', 'There is nothing to redo.');
    }
    if (YjsManager.undoStepTag(token)?.sessionId !== this.options.sessionId) {
      throw failure('UNDO_NOT_OWN', 'The next redo step is not this session\'s.');
    }
    const top = YjsManager.topUndoToken();

    if (!YjsManager.redoStep(token)) {
      throw failure('CONFLICT', 'The next step can no longer be redone. Re-read the document before retrying.');
    }
    if (this.undone.at(-1) === token) {
      this.undone.pop();
      this.run = top !== undefined && this.run.at(-1) === top ? [...this.run, token] : [token];
    }
    await this.settle();
  }

  public async apply(plan: Plan, _draft: DocSnapshot): Promise<void> {
    if (plan.edits.length === 0) {
      return;
    }
    if (plan.commentsOnly === true) {
      await this.applyComments(plan);

      return;
    }
    const { BlockManager, YjsManager } = this.Blok;
    const tag = { actorId: this.options.actor.id, sessionId: this.options.sessionId };
    const previous = YjsManager.topUndoToken();
    const previousTag = YjsManager.undoStepTag(previous);
    const joins = this.options.mergeSteps === 'turn'
      && previous !== undefined && previous === this.run.at(-1)
      && previousTag?.actorId === tag.actorId && previousTag.sessionId === tag.sessionId
      && YjsManager.gestureCount() === this.gesturesAtClose;

    if (!joins) {
      // The user acted since the last batch: that batch's run is a closed step now.
      this.seal();
    }

    this.applying = true;
    try {
      YjsManager.beginApiCall();
    } finally {
      this.applying = false;
    }
    // Consecutive batches can start in the same gesture task.
    YjsManager.startSubStep();
    BlockManager.beginToolTransaction();

    const before = YjsManager.topUndoToken();
    const pageIdsBefore = new Map([...plan.touched].map((id) => [id, this.pageIdOf(id)]));
    const gesturesAtOpen = YjsManager.gestureCount();
    const release = BlockManager.attributeTo({
      ids: plan.touched, actor: this.options.actor, turnId: this.options.turnId,
      stampLastEditedBy: this.options.attributeLastEditedBy !== false,
      movingTo: this.movesOut(plan),
    });

    try {
      await this.applyInTransaction(plan);
    } catch (error) {
      const token = YjsManager.topUndoToken();

      release();
      if (token !== undefined && token !== before && !await this.rollBack(token, tag)) {
        // Part of the batch stays, so any pageId it wrote stays untrusted.
        this.reportPagePointers(plan.touched, pageIdsBefore);
        throw rollbackRefused(error);
      }
      throw error;
    } finally {
      release();
    }
    this.reportPagePointers(plan.touched, pageIdsBefore);

    const token = YjsManager.topUndoToken();

    if (token !== undefined && token !== before) {
      YjsManager.tagTopUndoStep(tag);
      this.undone = [];
      // A gesture during the batch leaves what came before as its own step.
      const stillJoins = joins && before === previous && YjsManager.gestureCount() === gesturesAtOpen;

      this.run = stillJoins ? [...this.run, token] : [token];
      this.lastToken = token;
      this.gesturesAtClose = YjsManager.gestureCount();
    }
  }

  /**
   * Agent writes stop at a block that acts read-only (BlockTool.isReadOnly).
   * A delete, a type change or a move also stops when it would carry one along.
   * A block whose own data is frozen (BlockTool.isDataReadOnly) takes no data or type write.
   */
  /** Where the batch moves each block that ends under another parent: a write before its move belongs to the move. */
  private movesOut(plan: Plan): ReadonlyMap<string, string | null> {
    const last = new Map<string, string | null>();

    for (const edit of plan.edits) {
      if (edit.op === 'move') last.set(edit.id, edit.parentId);
    }

    return new Map([...last].filter(([id, parentId]) => (this.Blok.BlockManager.getBlockById(id)?.parentId ?? null) !== parentId));
  }

  /** The planned convert skips blocks.convert, so it repeats that method's convertibility check. */
  private refuseUnconvertible(block: Block, type: string): void {
    const { blockTools } = this.Blok.Tools;
    const target = blockTools.get(type);
    const missing = target === undefined ? [type] : unconvertibleTools(block.name, blockTools.get(block.name), type, target);

    if (missing.length > 0) {
      throw failure('CONVERSION_UNSUPPORTED', `Conversion from "${block.name}" to "${type}" is not possible: ${missing.join(' and ')} cannot convert here.`, { details: { missing } });
    }
  }

  /**
   * Comment writes the way the person's comment panel makes them (database-comments-store.ts):
   * outside undo, so neither history.undo nor the person's Cmd+Z takes one back, or strips a
   * thread someone else has replied under.
   */
  private async applyComments(plan: Plan): Promise<void> {
    const { BlockManager } = this.Blok;
    const release = BlockManager.attributeTo({
      ids: plan.touched, actor: this.options.actor, turnId: this.options.turnId,
      stampLastEditedBy: this.options.attributeLastEditedBy !== false,
    });

    try {
      for (const edit of plan.edits) {
        this.refuseReadOnlyTarget(edit);
        this.applyComment(edit);
      }
    } finally {
      release();
    }
    await this.settle();
  }

  private applyComment(edit: Edit): void {
    const { YjsManager } = this.Blok;
    const blocks = this.Blok.API.methods.blocks;

    if (edit.op === 'insert' && edit.parentId !== null && edit.block.children.length === 0) {
      const { block, parentId } = edit;

      YjsManager.transactWithoutCapture(() => {
        blocks.insertAt(block.type, this.Blok.BlocksAPI.hostDataForTool(block.type, block.data), { parentId, position: 'end', id: block.id });
      });

      return;
    }
    if (edit.op === 'setData' && Object.entries(edit.patch).every(([key, value]) => COMMENT_FIELDS.has(key) && value !== null)) {
      const block = blocks.getById(edit.id);

      block?.call('updateComment', edit.patch);
      block?.dispatchChange({ derived: true });

      return;
    }
    const index = edit.op === 'remove' ? blocks.getBlockIndex(edit.id) : undefined;

    if (index === undefined) {
      throw failure('PRECONDITION_FAILED', 'This is not a comment write a person can make. Nothing more was changed.');
    }
    YjsManager.transactWithoutCapture(() => {
      void blocks.delete(index, false);
    });
  }

  /** The comment block an edit writes, or undefined when it writes page content. */
  private commentTarget(edit: Edit): Block | undefined {
    const { BlockManager, Tools } = this.Blok;

    if (edit.op === 'insert') {
      return Tools.blockTools.get(edit.block.type)?.isAnnotation === true && edit.parentId !== null
        ? BlockManager.getBlockById(edit.parentId)
        : undefined;
    }
    const block = edit.op === 'setPageField' ? undefined : BlockManager.getBlockById(edit.id);

    return block?.isAnnotation === true ? block : undefined;
  }

  /**
   * A comment write passes where the person could comment, as the thread panel
   * decides (Database.commentsWritable), and nowhere else: not under host
   * comments, a denied `comment`, or a database that cannot say.
   */
  private refuseClosedComments(edit: Edit, near: Block): void {
    const { BlockManager } = this.Blok;
    const seen = new Set<string>();
    const cursor: { block: Block | undefined } = { block: near };

    while (cursor.block !== undefined && cursor.block.name !== 'database' && !seen.has(cursor.block.id)) {
      seen.add(cursor.block.id);
      cursor.block = typeof cursor.block.parentId === 'string' ? BlockManager.getBlockById(cursor.block.parentId) : undefined;
    }
    const answer = { writable: false };

    cursor.block?.call('commentsWritable', { receive: (writable: boolean) => { answer.writable = writable; } });
    // A comment is only ever inserted, rewritten or removed; anything else is not a comment edit a person makes.
    const kind = edit.op === 'insert' || edit.op === 'setData' || edit.op === 'remove';

    if (!answer.writable || !kind) {
      throw failure('PRECONDITION_FAILED', 'Comments are closed here: the person you act for may not comment on this database. Nothing was changed.');
    }
  }

  private refuseReadOnlyTarget(edit: Edit): void {
    if (edit.op === 'setPageField') {
      return;
    }
    const comment = this.commentTarget(edit);

    if (comment !== undefined) {
      this.refuseClosedComments(edit, comment);

      return;
    }
    const getById = (id: string): Block | undefined => this.Blok.BlockManager.getBlockById(id);
    const inside = (id: string | null): boolean => id !== null && isBlockReadOnly(getById(id), getById);
    const carried = (id: string): boolean => carriesReadOnly(getById(id), getById);
    const locked = ((): string | null | undefined => {
      switch (edit.op) {
        case 'insert':
          return inside(edit.parentId) ? edit.parentId : undefined;
        case 'move':
          if (carried(edit.id)) return edit.id;

          return inside(edit.parentId) ? edit.parentId : undefined;
        case 'remove':
          return carried(edit.id) ? edit.id : undefined;
        case 'replaceType':
          return carried(edit.id) || getById(edit.id)?.toolDataReadOnly === true ? edit.id : undefined;
        case 'setData':
        case 'setRichText':
          return inside(edit.id) || getById(edit.id)?.toolDataReadOnly === true ? edit.id : undefined;
        case 'setTunes':
          return inside(edit.id) ? edit.id : undefined;
      }
    })();

    if (locked !== undefined && locked !== null) {
      throw failure('PRECONDITION_FAILED', `Block "${locked}" is read-only here: the host does not allow editing it. Other blocks can still change.`);
    }
  }

  private async rollBack(token: CaretHistoryEntry, tag: { actorId: string; sessionId: string }): Promise<boolean> {
    this.Blok.YjsManager.tagTopUndoStep(tag);
    const rolledBack = this.Blok.YjsManager.undoStep(token);

    if (rolledBack) {
      this.Blok.YjsManager.discardRedoTop(token);
    }
    await this.settle();

    return rolledBack;
  }

  private pageIdOf(id: string): unknown {
    const block = this.Blok.BlockManager.getBlockById(id);

    return block?.name === 'page' ? block.preservedData.pageId : undefined;
  }

  /**
   * Reports each pageId the batch left that the block did not have before.
   * Read after the batch, so a type change earlier in it cannot hide a page.
   */
  private reportPagePointers(ids: ReadonlySet<string>, before: ReadonlyMap<string, unknown>): void {
    const report = this.options.onPagePointed;

    for (const id of ids) {
      const pageId = this.pageIdOf(id);

      if (typeof pageId === 'string' && before.get(id) !== pageId) {
        report?.(pageId);
      }
    }
  }

  /** Each block's tool runs its own hook; one that throws does not stop the rest. */
  public runHostEffects(effects: readonly HostEffect[]): void {
    for (const { blockId, effect } of effects) {
      try {
        this.Blok.BlockManager.getBlockById(blockId)?.call('runAgentHostEffect', { effect });
      } catch {
        // The writes already landed; a failing host hook must not undo them.
      }
    }
  }

  public lastStepToken(): CaretHistoryEntry | undefined {
    return this.lastToken;
  }

  public dispose(): void {
    this.seal();
    this.stopListening();
    this.kept.stop();
    this.counter.dispose();
  }

  private async applyInTransaction(plan: Plan): Promise<void> {
    const { BlockManager } = this.Blok;

    try {
      const filled = new Set(plan.edits.flatMap(edit =>
        (edit.op === 'insert' || edit.op === 'move') && edit.parentId !== null ? [edit.parentId] : []));

      const edits = withoutRepeatedWrites(plan.edits, id => this.Blok.BlockManager.getBlockById(id)?.parentId);

      await asChangeBatch(this.Blok.API.methods.events, () => this.applyEdits(edits, filled));

      this.Blok.YjsManager.transact(() => {
        const at = Date.now();

        for (const id of plan.touched) {
          const block = BlockManager.getBlockById(id);

          if (block !== undefined) {
            BlockManager.stampBlockEdit(block, at);
          }
        }
      });
    } finally {
      await new Promise<void>(resolve => {
        BlockManager.endToolTransaction(resolve);
      });
    }
  }

  /**
   * Inserts, moves and whole removals have no pause between them: in a pause
   * the parent is saved whole, a table once per cell.
   * @param edits - the plan's edits
   * @param filled - parents that get children from the plan
   */
  private async applyEdits(edits: readonly Edit[], filled: ReadonlySet<string>): Promise<void> {
    const done = { count: 0 };

    while (done.count < edits.length) {
      const removals: Promise<void>[] = [];

      try {
        inOneGo(() => {
          done.count = this.applyWithoutPause(edits, done.count, filled, removals);
        });
      } finally {
        await Promise.all(removals);
      }
      const edit = edits.at(done.count);

      if (edit !== undefined && edit.op !== 'insert' && edit.op !== 'move') {
        this.refuseReadOnlyTarget(edit);
        await this.applyOne(edit);
        done.count++;
      }
    }
  }

  /**
   * Applies the edits from `start` up to the first one that has to be waited for.
   * @param edits - the plan's edits
   * @param start - index of the first edit
   * @param filled - parents that get children from the plan
   * @param removals - takes what the removals still have to finish
   * @returns the index of the edit it stopped at
   */
  private applyWithoutPause(edits: readonly Edit[], start: number, filled: ReadonlySet<string>, removals: Promise<void>[]): number {
    // Removed in a row, they leave the document in one write.
    const leaving: Block[] = [];

    try {
      return this.applyUntilPause(edits, start, filled, { leaving, removals });
    } finally {
      this.removeLeaving(leaving, removals);
    }
  }

  private applyUntilPause(
    edits: readonly Edit[],
    start: number,
    filled: ReadonlySet<string>,
    { leaving, removals }: { leaving: Block[]; removals: Promise<void>[] }
  ): number {
    for (const [offset, edit] of edits.slice(start).entries()) {
      const removed = edit.op === 'remove' ? this.wholeRemoval(edit) : undefined;

      // The next edit is no removal: what was collected goes now.
      if (removed === undefined && this.removeLeaving(leaving, removals)) {
        return start + offset;
      }
      if (removed === undefined && edit.op !== 'insert' && edit.op !== 'move') {
        return start + offset;
      }
      // Checked live, edit by edit: an earlier edit can move a block into or out of a read-only subtree.
      this.refuseReadOnlyTarget(edit);
      appendAll(leaving, removed ?? []);
      if (edit.op === 'insert') {
        this.applyInsert(edit, filled);
      }
      if (edit.op === 'move' && this.applyMoveInLayout(edit)) {
        return start + offset + 1;
      }
    }

    return edits.length;
  }

  /** Removes the collected blocks. True when one stood in a layout, which has to settle before the next edit. */
  private removeLeaving(leaving: Block[], removals: Promise<void>[]): boolean {
    const blocks = leaving.splice(0);

    if (blocks.length === 0) {
      return false;
    }
    const inLayout = blocks.some(block => this.isInLayout(block));

    removals.push(this.Blok.BlockManager.removeTogether(blocks, { addLastBlock: false }));

    return inLayout;
  }

  /** Moves the block. True when it stood in a layout. */
  private applyMoveInLayout(edit: Extract<Edit, { op: 'move' }>): boolean {
    const moved = this.Blok.BlockManager.getBlockById(edit.id);
    const inLayout = moved !== undefined && this.isInLayout(moved);

    this.applyMove(edit);

    return inLayout;
  }

  private get tree(): BlockTree {
    const { BlockManager } = this.Blok;

    return { blocks: BlockManager.blocks, getBlockById: id => BlockManager.getBlockById(id) };
  }

  private flattenTree(block: PlannedBlock, parentId: string | null, filled: ReadonlySet<string>): ComposeBlockOptions[] {
    return [
      {
        id: block.id, tool: block.type,
        data: this.Blok.BlocksAPI.hostDataForTool(block.type, block.data),
        tunes: block.tunes,
        parentId: parentId ?? undefined,
        contentIds: block.children.map(child => child.id),
        origin: originOf(block, filled),
      },
      ...block.children.flatMap(child => this.flattenTree(child, block.id, filled)),
    ];
  }

  private insertSelfPlacedTree(block: PlannedBlock, parentId: string, afterId: string | null, filled: ReadonlySet<string>): void {
    const { BlockManager, YjsManager } = this.Blok;
    const placement = resolvePlacement(this.tree, parentId, afterId === null ? 'start' : { after: afterId });
    const inserted = BlockManager.insertInsideParent(
      parentId, placement.index,
      this.Blok.BlocksAPI.hostDataForTool(block.type, block.data),
      block.type, { id: block.id, tunes: block.tunes, contentIds: block.children.map(child => child.id), origin: originOf(block, filled) }
    );

    for (const [name, value] of Object.entries(block.tunes ?? {})) {
      YjsManager.updateBlockTune(inserted.id, name, value);
    }

    block.children.reduce<string | null>((previous, child) => {
      this.insertSelfPlacedTree(child, inserted.id, previous, filled);

      return child.id;
    }, null);
  }

  private async keepingCaret(block: Block, write: () => Promise<unknown>): Promise<void> {
    const selection = pageSelection();
    const restore = captureCaretAcrossRewrite(block, selection);
    const position = readCaretPosition(block.id, block.inputs, selection);
    const input = position === null ? undefined : block.inputs[position.inputIndex];
    const before = input?.textContent ?? '';
    const parent = block.holder.parentNode;
    const focused = document.activeElement === input;

    await write();

    const liveBlock = this.Blok.BlockManager.getBlockById(block.id);

    if (liveBlock === undefined) {
      return;
    }
    if (liveBlock.holder === block.holder) {
      restore?.();

      return;
    }
    if (position === null || input === undefined || input.isConnected) {
      return;
    }

    const liveSelection = document.getSelection();
    const focus = liveSelection?.focusNode ?? null;

    // Removing the old holder collapses its range onto the parent.
    if (liveSelection === null || (focus !== null && focus !== parent && !liveBlock.holder.contains(focus))) {
      return;
    }

    const newInput = liveBlock.inputs[position.inputIndex];

    if (newInput === undefined) {
      return;
    }
    const after = newInput.textContent ?? '';
    const anchor = resolveCaretRange(newInput, adjustCaretOffset(before, after, position.anchor));
    const head = resolveCaretRange(newInput, adjustCaretOffset(before, after, position.head));

    if (anchor === null || head === null) {
      return;
    }
    if (focused && document.activeElement === document.body) {
      newInput.focus({ preventScroll: true });
    }
    liveSelection.setBaseAndExtent(
      anchor.startContainer, anchor.startOffset,
      head.startContainer, head.startOffset
    );
  }

  private applyInsert(edit: Extract<Edit, { op: 'insert' }>, filled: ReadonlySet<string>): void {
    const { BlockManager } = this.Blok;
    const parent = edit.parentId === null ? undefined : BlockManager.getBlockById(edit.parentId);

    // insertMany drops a parentId it may not place itself: self-placing parents, and parents
    // whose tool ownsChildren (column_list, tabs). Those children are placed explicitly.
    if (parent !== undefined && (parent.tool.ownsChildren || isSelfPlacedParent(parent, id => BlockManager.getBlockById(id)))) {
      this.insertSelfPlacedTree(edit.block, parent.id, edit.afterId, filled);
    } else {
      const placement = resolvePlacement(this.tree, edit.parentId, edit.afterId === null ? 'start' : { after: edit.afterId });
      const blocks = this.flattenTree(edit.block, edit.parentId, filled).map(options => BlockManager.composeBlock(options));

      BlockManager.insertMany(blocks, placement.index, { notify: true, yjsSync: 'add' });
    }
  }

  /** The blocks that go, children before their parent. Undefined when children of the block stay behind. */
  private wholeRemoval(edit: Extract<Edit, { op: 'remove' }>): Block[] | undefined {
    const { BlockManager } = this.Blok;
    const block = BlockManager.getBlockById(edit.id);

    if (block === undefined || block.contentIds.length === 0) {
      return block === undefined ? [] : [block];
    }

    // From the live blocks: a snapshot reads the whole document, once per deleted row.
    return edit.withChildren
      ? dfsOrder({ blocks: [block, ...collectDescendants(block, BlockManager)], getById: id => BlockManager.getBlockById(id) }).reverse()
      : undefined;
  }

  /** Columns and tabs left by a block tidy up in the next pause, before the next edit. */
  private isInLayout(block: Block): boolean {
    const parent = block.parentId === null ? undefined : this.Blok.BlockManager.getBlockById(block.parentId);

    return block.tool.isLayout || parent?.tool.isLayout === true;
  }

  private applyMove(edit: Extract<Edit, { op: 'move' }>): void {
    const { BlockManager, YjsManager } = this.Blok;
    const block = BlockManager.getBlockById(edit.id);

    if (block !== undefined) {
      assertCanMoveUnder(this.tree, block, edit.parentId, edit.afterId ?? undefined, { allowColumnMoves: true });
      YjsManager.joinMovesToStep(() => BlockManager.moveTo(block, { parentId: edit.parentId, afterId: edit.afterId }));
    }
  }

  private async applyOne(edit: Exclude<Edit, { op: 'insert' | 'move' }>): Promise<void> {
    const { BlockManager, YjsManager } = this.Blok;
    const block = 'id' in edit ? BlockManager.getBlockById(edit.id) : undefined;

    switch (edit.op) {
      case 'remove':
        // Its children stay: wholeRemoval takes the rest.
        await (block === undefined ? undefined : BlockManager.removeBlock(block, false));
        break;
      case 'setData':
        if (block !== undefined) {
          const kept = Object.fromEntries(Object.entries(edit.patch).filter(([, value]) => value !== null));
          const deleted = Object.entries(edit.patch).filter(([, value]) => value === null).map(([key]) => key);
          const data = this.Blok.BlocksAPI.hostDataForTool(block.name, kept);

          await this.keepingCaret(block, () => BlockManager.update(block, data, undefined, undefined, deleted));
        }
        break;
      case 'setRichText':
        if (block !== undefined) {
          const data = this.Blok.BlocksAPI.hostDataForTool(block.name, { [edit.field]: edit.value });

          await this.keepingCaret(block, () => BlockManager.update(block, data));
        }
        break;
      case 'setTunes':
        if (block !== undefined) {
          await this.keepingCaret(block, () => BlockManager.update(block, undefined, edit.tunes));
        }
        break;
      case 'replaceType':
        if (block === undefined) {
          break;
        }
        this.refuseUnconvertible(block, edit.type);
        try {
          // The plan already did the structural part (src/shared/turn-into.ts). A target whose
          // text lives in its first child gets that child from the plan, so it must not seed one.
          const planned = { origin: textLivesInFirstChild(edit.type) ? 'paste' as const : 'convert' as const };

          YjsManager.beginApiCall();
          await this.keepingCaret(block, () => BlockManager.convert(block, edit.type, this.Blok.BlocksAPI.hostDataForTool(edit.type, edit.data), { planned }));
        } catch (error) {
          throw error instanceof ConvertConflictError
            ? failure('CONFLICT', `Block «${error.blockId}» is being edited by someone else. Re-read the document before retrying.`, {
              details: { blockId: error.blockId },
            })
            : error;
        }
        break;
      // Through PageTitle: a local Yjs write does not redraw the header or fire the host callbacks.
      case 'setPageField':
        if (edit.key === 'title') {
          this.Blok.PageTitle.setText(typeof edit.value === 'string' ? edit.value : '', 'api');
        } else if (edit.key === 'cover') {
          this.Blok.PageTitle.setCover(isPageCover(edit.value) ? edit.value : null, 'api');
        } else {
          this.Blok.PageTitle.setIcon(typeof edit.value === 'string' || edit.value?.type === 'gallery' ? null : edit.value, 'api');
        }
        break;
    }
  }
}
