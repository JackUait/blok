import type { BlockId, OutputData } from '../../../types';
import type { BlockMutationEvent, BlockMutationType } from '../../../types/events/block';
import { BlockAddedMutationType } from '../../../types/events/block/BlockAdded';
import { BlockChangedMutationType } from '../../../types/events/block/BlockChanged';
import type { ModuleConfig } from '../../types-internal/module-config';
import { Module } from '../__module';
import type { Block } from '../block';
import { modificationsObserverBatchTimeout } from '../constants';
import { BlockChanged, FakeCursorAboutToBeToggled, FakeCursorHaveBeenSet, RedactorDomChanged } from '../events';
import { isFunction } from '../utils';
import { registerUnsavedWork } from '../utils/persistence';

import type { TabRole } from './tabSync';

/**
 * We use map of block mutations to filter only unique events
 */
type UniqueBlockMutationKey = `block:${BlockId}:event:${BlockMutationType}`;

const OBSERVED: MutationObserverInit = {
  childList: true,
  subtree: true,
  characterData: true,
  attributes: true,
};

/**
 * Single entry point for Block mutation events
 */
export class ModificationsObserver extends Module {
  /**
   * Flag shows onChange event is disabled.
   *
   * Starts `true`: the observer is inert until the editor's boot sequence calls
   * `enable()` (see core.ts, right after the initial render). The `BlockChanged`
   * subscription below is live from construction, so any block mutation produced
   * by the editor's own mount-time bookkeeping (nested-block inserts during the
   * seed render, etc.) would otherwise be delivered as a spurious onChange/onSave
   * on a pristine document — arming a consumer's unsaved-changes guard before the
   * user has touched anything.
   */
  private disabled = true;

  /**
   * How many suspensions are outstanding.
   *
   * `disable()`/`enable()` nest: a host-driven rewrite takes the mutex and an
   * i18n repaint or a `blocks.render()` running inside it takes its own. Only
   * the outermost `enable()` may re-arm the observer.
   */
  private suspendDepth = 0;

  /**
   * Blocks a person touched while a render waits to be ready. Null outside that
   * time. Only these are watched then: a block that redraws itself while the
   * page opens must not be written.
   */
  private touchedBlocks: Set<Block> | null = null;

  /** Ids of the blocks above the touched ones: a container answers for its children. */
  private readonly aboveTouched = new Set<BlockId>();

  /** Whether a person did anything since {@link awaitTouches}. */
  private personActed = false;

  /** Whether the document changed after a person acted and before the observer was on. */
  private editedWhileAwaiting = false;

  private stopWatchingDocument: (() => void) | null = null;

  /**
   * Blocks wrapper mutation observer instance
   */
  private readonly mutationObserver: MutationObserver;

  /**
   * Holds the current batch window open. Non-null means "a window is open".
   *
   * It is nulled the instant it fires, so the next change opens a FRESH window
   * and leads it. A change arriving inside an open window never extends it:
   * extending (the classic `clearTimeout` + `setTimeout` debounce) starves the
   * callback outright during sustained typing, because every keystroke pushes
   * delivery another full window into the future.
   */
  private batchingTimeout: null | ReturnType<typeof setTimeout> = null;

  /**
   * True while a leading-edge delivery is already queued on the microtask queue.
   */
  private leadingFlushScheduled = false;

  /**
   * Whether the open window has had its leading-edge onChange. Only markDirty
   * opens an unled window: the tab change it marks fires its BlockChanged
   * later, and that event must still lead.
   */
  private windowLed = false;

  /**
   * Set when a change enters the open window, cleared once a serialization for
   * it has STARTED. onSave cannot key off the event queue like onChange does,
   * because the leading-edge delivery drains that queue before the window
   * closes.
   *
   * Restored by {@link emitOnSave} whenever the serialization never reached the
   * host, so the edit rides the next window instead of vanishing with it.
   */
  private pendingSave = false;

  /**
   * How many serializations have started and not yet settled. The host does not
   * have those documents yet, so they still count as unsaved.
   *
   * A count, not a flag: two windows overlap whenever a change lands while the
   * previous serialization is still running, and with a flag the FIRST one to
   * settle cleared it — reporting the document clean while a serialization the
   * host never received was still outstanding.
   */
  private savesInFlight = 0;

  /** Waiting for {@link savesInFlight} to reach zero. */
  private savesSettledWaiters: Array<() => void> = [];

  /**
   * Set when this tab turned read-only as leader. Its unsaved edit is its own,
   * so as a follower it keeps it until it saves again as leader or solo.
   */
  private keepsOwnEdit = false;

  /**
   * Set while this follower's takeover waits for the old leader: nobody saves
   * meanwhile, so its own typing is its to save once it leads.
   */
  private keepsLocalEdits = false;

  /** The role onRoleChanged last gave; null until it is called. */
  private toldRole: TabRole | null = null;

  /**
   * The newest save started by {@link flushBeforeTeardown} that has not settled.
   */
  private teardownSafeSave: Promise<void> | null = null;

  /**
   * Array of onChange events used to batch them
   *
   * Map is used to filter duplicated events related to the same block
   */
  private batchingOnChangeQueue = new Map<UniqueBlockMutationKey, BlockMutationEvent>();

  /**
   * Fired onChange events will be batched by this time
   */
  private readonly batchTime = modificationsObserverBatchTimeout;

  /**
   * Set once the module is destroyed so an in-flight serialization (onSave)
   * doesn't call back into a torn-down editor after its promise resolves.
   */
  private destroyed = false;

  /**
   * Re-evaluates the tab's unload prompt. Registered with the save queue, which
   * arms that prompt only once it holds a payload — so an edit still inside its
   * batch window, or a serialization still running, is invisible to it without
   * this. A no-op for an editor configured without `persistence`.
   */
  private readonly syncUnloadGuard: () => void;

  /**
   * Prepare the module
   * @param options - options used by the modification observer module
   * @param options.config - Blok configuration object
   * @param options.eventsDispatcher - common Blok event bus
   */
  constructor({ config, eventsDispatcher }: ModuleConfig) {
    super({
      config,
      eventsDispatcher,
    });

    this.syncUnloadGuard = registerUnsavedWork(this.config.persistence, () => this.hasUnsavedChanges);

    this.mutationObserver = new MutationObserver((mutations) => {
      this.redactorChanged(mutations);
    });

    this.eventsDispatcher.on(BlockChanged, (payload) => {
      this.particularBlockChanged(payload.event);
    });

    /**
     * Mutex for fake cursor setting/removing operation
     */
    this.eventsDispatcher.on(FakeCursorAboutToBeToggled, () => {
      this.disable();
    });

    this.eventsDispatcher.on(FakeCursorHaveBeenSet, () => {
      this.enable();
    });
  }

  /**
   * Whether the document holds an edit the host has not received yet: a batch
   * still waiting for its window to close, a serialization still in flight, or
   * one that never reached `onSave` — rejected, suppressed by a read-only flip,
   * or cut short by teardown.
   *
   * This is what the tab's unload guard reads to decide whether leaving loses
   * work — see the {@link registerUnsavedWork} call in the constructor, which is
   * what actually wires it to the guard.
   */
  public get hasUnsavedChanges(): boolean {
    return this.pendingSave || this.savesInFlight > 0;
  }

  /**
   * Whether an edit waits for a save that has not started yet.
   */
  public get hasPendingSave(): boolean {
    return this.pendingSave;
  }

  /**
   * Whether a serialization for onSave is running.
   */
  public get isSaving(): boolean {
    return this.savesInFlight > 0;
  }

  /**
   * Resolves once no serialization runs. TabSync waits on it to report a
   * save it dropped when it stopped leading.
   */
  public whenSavesSettled(): Promise<void> {
    if (this.savesInFlight === 0) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      this.savesSettledWaiters.push(resolve);
    });
  }

  private endSave(): void {
    this.savesInFlight = Math.max(0, this.savesInFlight - 1);
    if (this.savesInFlight > 0) {
      return;
    }
    const waiters = this.savesSettledWaiters;

    this.savesSettledWaiters = [];
    waiters.forEach((resolve) => resolve());
  }

  /**
   * Only `solo` and `leader` save: a tab demoted mid-serialization must not
   * write with its successor's version. The role onRoleChanged last gave wins
   * over TabSync's field, which may not be updated yet.
   */
  private get savesHere(): boolean {
    const role = this.toldRole ?? this.tabRole;

    return role === 'solo' || role === 'leader';
  }

  /**
   * Whether onChange/onSave may reach the host right now.
   *
   * Read at DELIVERY time, never at enqueue time: a batch window and a
   * serialization both outlive the moment the edit was made, and the host can
   * freeze the document, take the observer out of service for a DOM rewrite, or
   * tear the editor down in between.
   */
  private get isDeliverySuppressed(): boolean {
    return this.destroyed || this.disabled || this.Blok.ReadOnly.isEnabled;
  }

  /**
   * An editor without a TabSync module (unit fixtures) is `solo`, which saves as before.
   */
  private get tabRole(): TabRole {
    return this.Blok.TabSync?.role ?? 'solo';
  }

  /**
   * Puts an undelivered save back, unless the leader saves for this tab.
   */
  private rearmSave(): void {
    if (this.tabRole !== 'follower' || this.keepsOwnEdit) {
      this.pendingSave = true;
    }
    this.syncUnloadGuard();
  }

  /**
   * Called by TabSync when this tab's role changes. Acts on `role`, not on
   * TabSync's own field, so it works whichever is updated first.
   * @param role - the role this tab now has
   * @param options - role change details
   * @param options.keepPendingSave - true when a leader turned read-only: its
   * edit cannot be saved now and nobody is known to have saved it
   * @returns whether this call started a save
   */
  public onRoleChanged(role: TabRole, { keepPendingSave = false }: { keepPendingSave?: boolean } = {}): boolean {
    this.toldRole = role;
    this.keepsOwnEdit = role === 'follower' && keepPendingSave;
    this.keepsLocalEdits = false;

    if (role === 'follower') {
      if (!this.keepsOwnEdit) {
        this.discardPendingSave();
      }

      return false;
    }

    return (role === 'solo' || role === 'leader') && this.saveIfPending();
  }

  /**
   * TabSync calls it while a takeover waits for the old leader's last save.
   * Turned off with the wait cancelled, it drops what it kept: the leader saves it.
   * @param keep - whether this follower keeps its own typing
   */
  public keepLocalEdits(keep: boolean): void {
    const dropping = this.keepsLocalEdits && !keep;

    this.keepsLocalEdits = keep;
    if (dropping && !this.keepsOwnEdit) {
      this.discardPendingSave();
    }
  }

  /**
   * Puts back an edit whose save never landed: TabSync dropped that save when
   * this tab stopped leading. It stays unsaved until this tab saves again.
   */
  public keepUnsavedEdit(): void {
    this.pendingSave = true;
    if (this.savesHere) {
      this.saveIfPending();
    } else {
      this.keepsOwnEdit = true;
    }
    this.syncUnloadGuard();
  }

  /**
   * Saves now, edit or not. TabSync calls it when this tab takes over saving
   * (or unloads as leader) while the document may hold edits nobody saved.
   * Does nothing in a follower or a joining tab: they do not save, and a set
   * `pendingSave` would arm their close prompt.
   */
  public flushNow(): void {
    const role = this.tabRole;

    if (role === 'follower' || role === 'joining') {
      return;
    }

    this.pendingSave = true;
    this.saveIfPending();
    this.syncUnloadGuard();
  }

  /**
   * Marks the document unsaved and saves it when the batch window closes.
   * TabSync calls it for a change from another tab: a move emits no
   * BlockChanged, so nothing else would save it. No onChange: the block
   * events that do fire already carry it.
   */
  public markDirty(): void {
    const role = this.tabRole;

    if (role === 'follower' || role === 'joining') {
      return;
    }

    this.pendingSave = true;
    this.syncUnloadGuard();
    // A disabled observer opens the window in enable().
    if (!this.disabled && this.batchingTimeout === null) {
      this.openBatchWindow({ led: false });
    }
  }

  /**
   * Marks the document unsaved for a local title or icon write (typing, API,
   * undo, redo). A page field is not a block, so no BlockChanged carries it.
   * Gated like a local block edit in {@link particularBlockChanged}, but it
   * fires no onChange: that callback takes block mutation events only, and
   * `pageTitle.onChange` / `onIconChange` report these writes. The window it
   * opens stays unled, so a block change in it still leads with onChange.
   */
  public markPageEdited(): void {
    if (
      (this.disabled && !this.personActed) ||
      this.Blok.ReadOnly.isEnabled ||
      (!isFunction(this.config.onChange) && !isFunction(this.config.onSave))
    ) {
      return;
    }
    if (this.tabRole !== 'follower' || this.keepsLocalEdits) {
      this.pendingSave = true;
      this.syncUnloadGuard();
    }
    if (!this.disabled && this.batchingTimeout === null) {
      this.openBatchWindow({ led: false });
    }
  }

  /**
   * Forgets the unsaved edit without touching queued onChange events: the
   * leader saves it, and onChange fires in every role.
   */
  private discardPendingSave(): void {
    this.pendingSave = false;
    this.syncUnloadGuard();
  }

  /**
   * The drawn blocks can be edited from now on, but the observer stays off until
   * {@link enable}. Watches what a person touches until then.
   */
  public awaitTouches(): void {
    if (this.disabled) {
      this.endTouches();
      this.touchedBlocks = new Set();
    }
  }

  /** Whether {@link noteTouch} still has something to do. */
  public get awaitsTouches(): boolean {
    return this.touchedBlocks !== null;
  }

  /** For TabSync: it starts after such an edit and must not replace it with another tab's document. */
  public get wasEditedBeforeReady(): boolean {
    return this.editedWhileAwaiting;
  }

  /**
   * A person's event is on its way to `target`. Must run before the change it makes.
   * @param target - the event's target
   * @param options - what is known about the event
   * @param options.changed - the text has changed already, so watching comes too late for it
   */
  public noteTouch(target: Node, { changed = false }: { changed?: boolean } = {}): void {
    const { BlockManager, BlockSelection, ReadOnly, YjsManager } = this.Blok;

    if (this.touchedBlocks === null || ReadOnly.isEnabled) {
      return;
    }

    this.personActed = true;
    this.stopWatchingDocument ??= YjsManager.onDocUpdate(() => {
      this.editedWhileAwaiting = true;
    });

    const selection = window.getSelection();
    const own = BlockManager.getBlockByChildNode(target);
    const wasWatched = own === undefined || this.touchedBlocks.has(own);

    // A menu outside the blocks acts on the current or the selected ones.
    const acted = own === undefined ? [BlockManager.currentBlock, ...BlockSelection.selectedBlocks] : [ own ];
    const ends = [selection?.anchorNode, selection?.focusNode].map((node) => node ? BlockManager.getBlockByChildNode(node) : undefined);

    [...acted, ...ends].forEach((block) => this.watchTouched(block));

    if (changed && !wasWatched) {
      own?.dispatchChange();
    }
  }

  private watchTouched(block: Block | undefined): void {
    if (block === undefined || this.touchedBlocks === null || this.touchedBlocks.has(block)) {
      return;
    }

    // First, or the marks it writes would look like an edit.
    block.finishSetup();
    this.touchedBlocks.add(block);
    this.blocksAbove(block).forEach(({ id }) => this.aboveTouched.add(id));
    this.mutationObserver.observe(block.holder, OBSERVED);
  }

  /** Forgets the touched blocks. What the observer has not delivered yet goes out first. */
  private endTouches(): void {
    if (this.touchedBlocks !== null && this.touchedBlocks.size > 0) {
      this.deliverSeenRecords();
      this.mutationObserver.disconnect();
    }

    this.touchedBlocks = null;
    this.aboveTouched.clear();
    this.personActed = false;
    this.stopWatchingDocument?.();
    this.stopWatchingDocument = null;
  }

  /**
   * Whether a change made while the observer is off is a person's, so the host
   * must hear of it once the observer is on.
   * @param event - the block event
   */
  private isPersonsEdit(event: BlockMutationEvent): boolean {
    if (!this.personActed || event.detail.origin !== 'local') {
      return false;
    }

    const block = this.Blok.BlockManager.getBlockById(event.detail.target.id);

    // A new block (Enter, paste) may still get its content.
    if (event.type === BlockAddedMutationType) {
      this.watchTouched(block);
    }

    if (event.type !== BlockChangedMutationType) {
      return true;
    }

    if (block === undefined || block.isDerivedChange) {
      return false;
    }

    return this.aboveTouched.has(block.id) || [block, ...this.blocksAbove(block)].some((near) => this.touchedBlocks?.has(near));
  }

  private blocksAbove(block: Block): Set<Block> {
    const above = new Set<Block>();
    const step = { parentId: block.parentId };

    while (step.parentId !== null) {
      const parent = this.Blok.BlockManager.getBlockById(step.parentId);

      if (parent === undefined || above.has(parent)) {
        break;
      }
      above.add(parent);
      step.parentId = parent.parentId;
    }

    return above;
  }

  /**
   * Releases one suspension, re-arming onChange/onSave only once the last one is
   * gone — see {@link suspendDepth}.
   */
  public enable(): void {
    this.suspendDepth = Math.max(0, this.suspendDepth - 1);

    if (this.suspendDepth > 0) {
      // The inner disable() disconnected them.
      this.touchedBlocks?.forEach((block) => this.mutationObserver.observe(block.holder, OBSERVED));

      return;
    }

    // Before `disabled` goes off: its changes wait for the window opened below.
    this.endTouches();
    this.mutationObserver.observe(this.Blok.UI.nodes.redactor, OBSERVED);
    this.disabled = false;

    /**
     * The edit that opened the window before the suspension is still
     * undelivered: `disable()` cancelled its timer and nothing else arms one.
     * Without a fresh window it waits for the user's NEXT edit — and when none
     * comes, the host never receives it at all.
     */
    if ((this.pendingSave || this.batchingOnChangeQueue.size > 0) && this.batchingTimeout === null) {
      this.openBatchWindow();
    }
  }

  /**
   * Throws away every undelivered change: the queued onChange events, the open
   * window and the dirty bit `enable()` would otherwise re-arm a window for.
   *
   * For a caller that REPLACES the document — `blocks.render()`. An edit still
   * waiting out its window was made against the document being replaced, so
   * saving it hands the host its own pushed document back to its save endpoint.
   * A caller that keeps the same document (the read-only toggle, an i18n
   * repaint) must NOT call this: the pending edit there is still the user's, and
   * still has to be delivered.
   */
  public discardPendingChanges(): void {
    this.pendingSave = false;
    this.keepsOwnEdit = false;
    this.batchingOnChangeQueue.clear();

    if (this.batchingTimeout !== null) {
      clearTimeout(this.batchingTimeout);
      this.batchingTimeout = null;
    }

    this.syncUnloadGuard();
  }

  /**
   * Takes onChange/onSave out of service for the caller's DOM rewrite. Nests:
   * see {@link suspendDepth}.
   */
  public disable(): void {
    this.suspendDepth += 1;
    this.mutationObserver.disconnect();
    this.disabled = true;

    /**
     * The open window has to close with the observer. `disable()` is the mutex
     * every host-driven rewrite takes (blocks.render, the read-only toggle, a
     * repaint), and a surviving timer fires INSIDE that rewrite — serializing a
     * document that is mid-clear, which is how an empty save reaches the host.
     *
     * `pendingSave` deliberately survives: the edit that opened the window was
     * made while the document was still editable, so it stays dirty and rides
     * the fresh window the outermost `enable()` opens for it.
     */
    if (this.batchingTimeout !== null) {
      clearTimeout(this.batchingTimeout);
      this.batchingTimeout = null;
    }
  }

  /**
   * Call onChange event passed to Blok configuration
   * @param event - some of our custom change events
   */
  private particularBlockChanged(event: BlockMutationEvent): void {
    if (
      (this.disabled && !this.isPersonsEdit(event)) ||
      this.Blok.ReadOnly.isEnabled ||
      (!isFunction(this.config.onChange) && !isFunction(this.config.onSave))
    ) {
      return;
    }

    const key: UniqueBlockMutationKey = `block:${event.detail.target.id}:event:${event.type as BlockMutationType}`;
    const queued = this.batchingOnChangeQueue.get(key);

    // One event per key, so a later tab or peer change must not hide a
    // queued local one from the host.
    if (queued?.detail.origin !== 'local' || event.detail.origin === 'local') {
      this.batchingOnChangeQueue.set(key, event);
    }

    // The leader saves for a follower, so a follower is dirty only with an
    // edit of its own it saves once it leads.
    if (this.tabRole !== 'follower' || (this.keepsLocalEdits && event.detail.origin === 'local')) {
      this.pendingSave = true;
      this.syncUnloadGuard();
    }

    // enable() opens the window for it.
    if (this.disabled) {
      return;
    }

    /**
     * A window already led by a change — this one rides its trailing edge.
     * Leaving the timer alone is what bounds latency at one window: hosts drive
     * UI off onChange ("document is dirty" -> reveal the Save button), and a
     * change still sitting in the queue is indistinguishable from no change at
     * all. Never a second timer: that would save twice per window.
     */
    if (this.batchingTimeout === null) {
      this.openBatchWindow();
    } else if (this.windowLed) {
      return;
    }

    this.windowLed = true;
    this.scheduleLeadingFlush();
  }

  /**
   * Arms the trailing edge of a batch window.
   * @param options - window options
   * @param options.led - false lets the next change lead the window
   */
  private openBatchWindow({ led = true }: { led?: boolean } = {}): void {
    this.windowLed = led;
    this.batchingTimeout = setTimeout(() => {
      this.batchingTimeout = null;
      this.flushTrailing();
    }, this.batchTime);
  }

  /**
   * Queues the leading-edge onChange delivery for the window just opened.
   *
   * A microtask rather than a synchronous call, for two reasons: onChange must
   * not run re-entrantly inside the MutationObserver/input dispatch that
   * produced the mutation, and one tick of deferral coalesces every mutation of
   * the same task (a paste touching ten blocks) into a single delivery. It still
   * runs before the next paint, so a host revealing UI on change does it in the
   * same frame the user typed in.
   */
  private scheduleLeadingFlush(): void {
    if (this.leadingFlushScheduled) {
      return;
    }

    this.leadingFlushScheduled = true;

    void Promise.resolve().then(() => {
      this.leadingFlushScheduled = false;
      this.deliverQueuedChanges();
    });
  }

  /**
   * Closes the batch window: delivers whatever accumulated after the leading
   * edge, then serializes once for onSave.
   *
   * onSave deliberately has no leading edge — it serializes the whole document,
   * so it stays at most one serialization per window.
   */
  private flushTrailing(): void {
    this.deliverQueuedChanges();
    this.flushPendingSave();
  }

  /**
   * Serializes once for the batch that just closed, if this tab saves and the
   * host can still receive it.
   */
  private flushPendingSave(): void {
    const role = this.tabRole;

    // A joining tab keeps its edit: onRoleChanged saves or drops it.
    if (role === 'joining' || role === 'follower') {
      return;
    }

    this.saveIfPending();
  }

  /**
   * Serializes once if an edit is waiting and the host can still receive it.
   * @returns whether a serialization started
   */
  private saveIfPending(): boolean {
    if (!this.pendingSave || this.isDeliverySuppressed) {
      return false;
    }

    if (!isFunction(this.config.onSave)) {
      this.pendingSave = false;
      this.syncUnloadGuard();

      return false;
    }

    /**
     * Cleared as the serialization STARTS, not when it succeeds: a change
     * arriving while it is in flight re-arms the flag for its own window, and
     * clearing on success would wipe that newer edit's dirty bit. emitOnSave
     * puts the flag back whenever the data never reached the host.
     */
    this.pendingSave = false;
    void this.emitOnSave();

    return true;
  }

  /**
   * Hands the queued mutations to onChange and empties the queue, so a change
   * delivered on the leading edge is never redelivered when the window closes.
   */
  private deliverQueuedChanges(): void {
    /**
     * Read-only is honored at DELIVERY time, not just at enqueue: a change can
     * be queued while editable and read-only toggled on before this batch
     * fires. Consumers can therefore rely on onChange never firing in
     * read-only mode. onSave has one exception: the save started by
     * `flushBeforeReadOnly` for an edit made while editable.
     *
     * `destroyed` and `disabled` are checked here too because a queued
     * microtask, unlike the batching timeout, cannot be cancelled.
     *
     * The queue goes, but `pendingSave` stays: suppressing the NOTIFICATION is
     * the contract, discarding the fact that the document holds an unsaved edit
     * is not — that edit was made while the document was still editable.
     */
    if (this.isDeliverySuppressed) {
      this.batchingOnChangeQueue.clear();

      return;
    }

    const queuedEvents = Array.from(this.batchingOnChangeQueue.values());

    if (queuedEvents.length === 0) {
      return;
    }

    this.batchingOnChangeQueue.clear();

    const { onChange } = this.config;

    if (isFunction(onChange)) {
      /**
       * If we have only 1 event in a queue, unwrap it
       */
      onChange(this.Blok.API.methods, queuedEvents.length === 1 ? queuedEvents[0] : queuedEvents);
    }
  }

  /**
   * Serializes the editor and delivers the full OutputData to the consumer's
   * `onSave` callback. Invoked once per batched change window, so a burst of
   * edits results in a single serialization. Skips delivery if the editor was
   * frozen, paused or destroyed while the (async) serialization was in flight,
   * and puts the document back to dirty when it does.
   */
  private emitOnSave(outlivesTeardown = false, outlivesReadOnly = false): Promise<void> {
    this.savesInFlight += 1;

    const startedHere = this.savesHere;
    const serialization = outlivesTeardown ? this.Blok.Saver.saveBeforeTeardown() : this.Blok.Saver.save();

    return serialization
      .then((data) => {
        this.deliverSave(data, outlivesTeardown, outlivesReadOnly, startedHere);
      })
      .catch(() => {
        /**
         * Serialization failed — the Saver already surfaces the error via its
         * own channel, so swallow here to avoid an unhandled rejection. The
         * batch is not swallowed with it.
         */
        this.markUndelivered();
      });
  }

  /**
   * Hands a finished serialization to onSave, or puts the document back to
   * dirty when it cannot. Ends one of the {@link savesInFlight}.
   * @param data - the serialization, undefined when the Saver failed
   * @param outlivesTeardown - see {@link emitOnSave}
   * @param outlivesReadOnly - see {@link flushBeforeTeardown}
   * @param startedHere - whether this tab saved when the serialization started
   */
  private deliverSave(data: OutputData | undefined, outlivesTeardown: boolean, outlivesReadOnly: boolean, startedHere: boolean): void {
    this.endSave();

    /**
     * Re-checked after the await: the host can freeze or tear down the
     * document while the serialization runs. `data` is undefined when the
     * Saver swallowed a failure of its own.
     *
     * Either way the host never saw this batch, so the document goes back
     * to dirty and the next window retries it.
     */
    // This save must outlive `destroyed` and the render's `disable()`, but
    // read-only still blocks it — unless the document was read before
    // read-only engaged. That save also lands in a leader that stepped down
    // on read-only: TabSync holds the lock until the write settles.
    const suppressed = outlivesTeardown
      ? !outlivesReadOnly && this.Blok.ReadOnly.isEnabled
      : this.isDeliverySuppressed;

    const mayDeliver = this.savesHere || (outlivesReadOnly && startedHere);

    if (suppressed || data === undefined || !mayDeliver) {
      this.rearmSave();

      return;
    }

    const { onSave } = this.config;

    if (isFunction(onSave)) {
      onSave(data, this.Blok.API.methods);
    }

    // After onSave, never before: the queue's pump IS an onSave, so syncing
    // first would drop the guard for an instant and re-attach it — and a
    // browser that unloads in that gap asks nothing.
    this.syncUnloadGuard();
  }

  /**
   * A started save never reached the host: the document is dirty again.
   */
  private markUndelivered(): void {
    this.endSave();
    this.rearmSave();
  }

  /**
   * Whether an edit is waiting for onSave, this tab saves, and the host can
   * still receive it. A follower never starts a teardown save: the leader saves.
   */
  private get hasFlushableSave(): boolean {
    return this.pendingSave && this.savesHere && !this.isDeliverySuppressed && isFunction(this.config.onSave);
  }

  /**
   * Starts the save for an edit still inside its batch window. Teardown calls
   * this before marking any module destroyed, because the Saver must read the
   * blocks while they are still mounted.
   * @param outlivesReadOnly - deliver even if read-only engages before it lands
   * @returns the delivery still to land, or null when there is none
   */
  public flushBeforeTeardown(outlivesReadOnly = false): Promise<void> | null {
    // An early save from flushPendingBeforeRender may still be running: hand it
    // back so teardown keeps the persistence queue until it lands.
    if (!this.hasFlushableSave) {
      return this.teardownSafeSave;
    }

    this.pendingSave = false;

    const delivery = this.emitOnSave(true, outlivesReadOnly).finally(() => {
      if (this.teardownSafeSave === delivery) {
        this.teardownSafeSave = null;
      }
    });

    this.teardownSafeSave = delivery;

    return delivery;
  }

  /**
   * The flush `destroy()` runs. When every block saves synchronously, onSave
   * gets the data before this returns: a host's own teardown may drop its
   * listeners right after it, as Angular does for `[(ngModel)]`. Otherwise
   * it falls back to {@link flushBeforeTeardown}. Either way the edit is
   * delivered once.
   * @returns the delivery still to land, or null when there is none
   */
  public flushOnDestroy(): Promise<void> | null {
    const data = this.hasFlushableSave ? this.Blok.Saver.saveSyncBeforeTeardown() : undefined;

    if (data === undefined) {
      return this.flushBeforeTeardown();
    }

    this.pendingSave = false;
    this.savesInFlight += 1;

    // A throwing onSave must not abort the teardown that called this.
    try {
      this.deliverSave(data, true, false, true);
    } catch {
      this.markUndelivered();
    }

    return this.teardownSafeSave;
  }

  /**
   * Closes the open batch window early, before a same-document re-render (i18n
   * repaint, full read-only flip). Call it BEFORE `disable()`: a disabled
   * observer is skipped by the teardown flush, so a destroy landing mid-render
   * would drop the edit. Clears `pendingSave`, so the window `enable()` opens
   * after the render does not deliver it again — which is also why the queued
   * onChange events go now: no later window would carry them.
   */
  public flushPendingBeforeRender(): void {
    this.deliverSeenRecords();
    this.deliverQueuedChanges();
    void this.flushBeforeTeardown();
  }

  /**
   * Starts the save for an edit made while editable, right before read-only
   * engages. Read-only suppresses every later delivery, so without this a
   * destroy inside the window drops the edit. Call it while
   * `ReadOnly.isEnabled` is still false. With no render pending the Saver reads
   * the blocks inside this call, so nothing made in read-only reaches onSave;
   * the onSave call itself lands after read-only is on.
   *
   * Only the save: queued onChange events are still dropped, as documented.
   */
  public flushBeforeReadOnly(): void {
    this.deliverSeenRecords();
    void this.flushBeforeTeardown(true);
  }

  /**
   * Cleans up the module: disconnects the MutationObserver and cancels any
   * pending batching timeout.  Called by the editor's destroy() chain so that
   * webkit (and other browsers) can close the page cleanly without the
   * MutationObserver firing on an already-destroyed instance or the pending
   * setTimeout keeping the JS engine alive.
   */
  public destroy(): void {
    if (this.batchingTimeout !== null) {
      clearTimeout(this.batchingTimeout);
      this.batchingTimeout = null;
    }

    /**
     * Before the flags below gate delivery: an edit made inside the last batch
     * window is real, and tearing the editor down must not be the thing that
     * loses it. Only the save half — the queued onChange events are dropped, as
     * they always were.
     *
     * A joining tab saves too: TabSync is destroyed after this module, so its
     * switch to solo comes too late.
     */
    if (this.tabRole === 'joining') {
      this.saveIfPending();
    } else {
      this.flushPendingSave();
    }

    this.disabled = true;
    this.destroyed = true;
    this.touchedBlocks = null;
    this.stopWatchingDocument?.();
    this.stopWatchingDocument = null;
    this.mutationObserver.disconnect();

    this.batchingOnChangeQueue.clear();
  }

  /**
   * Delivers the changes the browser has not reported yet: `disconnect()` drops
   * them. Firefox still holds a typed letter while the host's input handlers run.
   */
  private deliverSeenRecords(): void {
    const records = this.mutationObserver.takeRecords();

    if (records.length > 0) {
      this.redactorChanged(records);
    }
  }

  /**
   * Fired on every blocks wrapper dom change
   * @param mutations - mutations happened
   */
  private redactorChanged(mutations: MutationRecord[]): void {
    this.eventsDispatcher.emit(RedactorDomChanged, {
      mutations,
    });
  }
}
