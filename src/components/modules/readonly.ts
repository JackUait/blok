import { Module } from '../__module';
import { CriticalError } from '../errors/critical';
import { isFunction, log } from '../utils';
import { editingPartsOf } from '../utils/editing-parts';
import { downloadSheets, loadSheet, loadSheets, readySheets, sheetsForEditing } from '../utils/lazy-styles';
import { normalizeReadOnlyConfig } from '../utils/readonly-config';
import { whenIdle } from '../utils/slices';
import { restoreScroll } from '../utils/reveal-block';

import { editingKit } from './editing';
import { EarlyInput } from './editing/early-input';
import type { CaretSnapshot } from './yjs/types';

/** On an `onSave` an adapter wires though its host listens to nothing. Same key as in packages/svelte/src/keys.ts. */
const ADAPTER_SAVE = Symbol.for('blok.adapter-save');

/**
 * @module ReadOnly
 *
 * Has one important method:
 *    - {Function} toggleReadonly - Set read-only mode or toggle current state
 * @version 1.0.0
 * @typedef {ReadOnly} ReadOnly
 * @property {boolean} readOnlyEnabled - read-only state
 */
export class ReadOnly extends Module {
  /**
   * Array of tools name which don't support read-only mode
   */
  private toolsDontSupportReadOnly: string[] = [];

  /**
   * Array of tools name which don't support in-place read-only toggle via setReadOnly()
   */
  private toolsDontSupportInPlaceToggle: string[] = [];

  /**
   * Value to track read-only state
   * @type {boolean}
   */
  private readOnlyEnabled = false;

  /**
   * The HOST's own wish, remembered separately from the applied state.
   *
   * Collaboration can force read-only on (unsynced, write-denied, terminally
   * disconnected) without erasing what the host asked for — so when its veto
   * lifts, the editor returns to the host's answer rather than to "editable".
   */
  private hostRequestedReadOnly = false;

  /** True while a switch to editing waits for the editing kit. */
  private waitsForEditing = false;

  /** What a person does on the page during that wait. */
  private earlyInput: EarlyInput | null = null;

  /**
   * Where the caret stood when read-only turned on; restored on the way out.
   */
  private caretBeforeReadOnly: CaretSnapshot | null = null;

  /** The host itself asked for read-only, whatever collaboration says. */
  public get isRequestedByHost(): boolean {
    return this.hostRequestedReadOnly;
  }

  /**
   * Collaboration's half of the arbitration: true while editing is impossible
   * whatever the host wants. False (and free) in a single-player editor.
   */
  private get isEditingBlockedByCollaboration(): boolean {
    return this.Blok.Collaboration?.isEditingBlocked ?? false;
  }

  /**
   * Returns state of read only mode
   */
  public get isEnabled(): boolean {
    return this.readOnlyEnabled;
  }

  /**
   * True while read-only is active AND the config requested hiding all
   * editor controls (readOnly: { hideControls: true }). UI modules gate the
   * hover toolbar, block settings popover and inline toolbar on this.
   */
  public get isControlsHidden(): boolean {
    return this.readOnlyEnabled && normalizeReadOnlyConfig(this.config.readOnly).hideControls;
  }

  /**
   * Whether tool support for in-place toggle has been checked during prepare()
   */
  private inPlaceToggleChecked = false;

  /**
   * Whether all registered block tools support in-place read-only toggle.
   * Returns false until prepare() has run the check.
   */
  private get supportsInPlaceToggle(): boolean {
    return this.inPlaceToggleChecked && this.toolsDontSupportInPlaceToggle.length === 0;
  }

  /**
   * Set initial state
   */
  public async prepare(): Promise<void> {
    const { Tools } = this.Blok;
    const { blockTools } = Tools;
    const toolsDontSupportReadOnly: string[] = [];

    Array
      .from(blockTools.entries())
      .forEach(([name, tool]) => {
        if (!tool.isReadOnlySupported) {
          toolsDontSupportReadOnly.push(name);
        }
        if (!tool.supportsInPlaceReadOnly) {
          this.toolsDontSupportInPlaceToggle.push(name);
        }
      });

    this.toolsDontSupportReadOnly = toolsDontSupportReadOnly;

    // After a failed download: editing turns on once the network is back.
    this.listeners.on(window, 'online', () => {
      if (editingKit.loaded === null && this.readOnlyEnabled && !this.wantedReadOnly) {
        void this.applyWanted(false);
      }
    });
    this.inPlaceToggleChecked = true;

    const { enabled: readOnlyRequested } = normalizeReadOnlyConfig(this.config.readOnly);

    // Against the state that will be APPLIED, not the one that was asked for:
    // a collaboration session boots read-only whatever the host wrote, and a
    // tool that cannot render read-only must still fail the contract loudly.
    if ((readOnlyRequested || this.isEditingBlockedByCollaboration) && toolsDontSupportReadOnly.length > 0) {
      this.throwCriticalError();
    }

    await this.toggle(readOnlyRequested, true);
  }

  /**
   * Set read-only mode or toggle current state
   * Call all Modules `toggleReadOnly` method and re-render Blok
   *
   * Effective read-only is the host's wish OR collaboration's veto. Turning it
   * OFF while collaboration blocks editing is refused outright rather than
   * silently ignored: an editor that reports itself editable while nothing it
   * accepts can be saved is the worse lie. The wish is kept, and editing opens
   * by itself once collaboration allows it.
   * @param state - (optional) read-only state or toggle
   * @param isInitial - (optional) true when blok is initializing
   */
  public async toggle(state = this.waitsForEditing || !this.readOnlyEnabled, isInitial = false): Promise<boolean> {
    // `isInitial` is the boot call, which is the module APPLYING the arbitrated
    // state, not a host asking for one — refusing it would leave boot unapplied.
    if (!state && !isInitial && this.isEditingBlockedByCollaboration) {
      // Kept, though refused now: the host asks once, and may ask before the
      // grant arrives. Without it the editor would stay read-only for good.
      this.hostRequestedReadOnly = false;
      log('Read-only cannot be turned off yet: the collaboration session is not synced, or grants no write access.', 'warn');

      return this.readOnlyEnabled;
    }

    this.hostRequestedReadOnly = state;

    return this.applyWanted(isInitial);
  }

  /** What the host and collaboration ask for together. */
  private get wantedReadOnly(): boolean {
    return this.hostRequestedReadOnly || this.isEditingBlockedByCollaboration;
  }

  /**
   * Applies what the host and collaboration want. Editing turns on only with
   * its code in, so a key never lands before it. Runs in the caller's task when the code is in already.
   * @param isInitial - true when blok is initializing
   */
  private async applyWanted(isInitial: boolean): Promise<boolean> {
    // An editor made for editing is ready only with its code in, also in a room: its text must not show before it can be edited.
    const needsKit = isInitial ? !this.hostRequestedReadOnly : !this.wantedReadOnly;

    if (!needsKit || editingKit.loaded !== null) {
      const state = this.wantedReadOnly;
      const held = !state && this.earlyInput?.isHeld === true;

      if (state) {
        this.stopEarlyInput();
      } else {
        this.earlyInput?.resume();
      }
      const applied = await this.applyReadOnly(state, isInitial);

      return held ? this.replayEarlyInput() : applied;
    }

    this.waitsForEditing = true;
    if (!isInitial) {
      this.earlyInput ??= new EarlyInput(this.Blok);
      this.earlyInput.resume();
    }
    await Promise.all([
      editingKit.load().catch((error: unknown) => {
        log('The editing code did not load, so the page stays read-only. It is tried again when the network is back.', 'warn', error);
      }),
      readySheets(sheetsForEditing(this.config.tools)),
    ]);
    this.waitsForEditing = false;

    if (this.isDestroyed) {
      return this.readOnlyEnabled;
    }

    const state = this.wantedReadOnly || editingKit.loaded === null;

    if (state) {
      this.stopEarlyInput();
    }

    // A later call may have asked for reading meanwhile: the last one wins, and it has already run.
    if (isInitial || state !== this.readOnlyEnabled) {
      this.earlyInput?.keepSelection();
      await this.applyReadOnly(state, isInitial);
    }

    return this.replayEarlyInput();
  }

  private async replayEarlyInput(): Promise<boolean> {
    const early = this.earlyInput;

    if (early !== null && editingKit.loaded !== null && !this.readOnlyEnabled) {
      await early.replay(editingKit.loaded);
      this.earlyInput = this.earlyInput === early && !early.isHeld ? null : this.earlyInput;
    }

    return this.readOnlyEnabled;
  }

  /** A room can give the right to write back, so what was typed before it was taken away waits for that. */
  private stopEarlyInput(): void {
    if (!this.hostRequestedReadOnly && this.isEditingBlockedByCollaboration) {
      this.earlyInput?.hold();
    } else {
      this.dropEarlyInput();
    }
  }

  private get hostListensForEdits(): boolean {
    const { onChange, onSave } = this.config;

    return isFunction(onChange) || (isFunction(onSave) && Reflect.get(onSave, ADAPTER_SAVE) !== true);
  }

  private dropEarlyInput(): void {
    this.earlyInput?.drop();
    this.earlyInput = null;
  }

  public markDestroyed(): void {
    super.markDestroyed();
    this.dropEarlyInput();
  }

  /**
   * Loads, when the browser is idle, what the first edits need. A page that can only be read never pays for it.
   */
  public warmEditing(): void {
    if (this.readOnlyEnabled) {
      // A host that listens for edits can turn editing on. Without that sign, the first switch loads the code.
      if (this.hostListensForEdits) {
        whenIdle(() => {
          editingKit.load().catch(() => undefined);
          // Not written yet: that would restyle the page while someone scrolls it.
          downloadSheets(sheetsForEditing(this.config.tools));
        });
      }

      return;
    }

    // Before the first toolbox hover, so the card does not wait for its styles.
    whenIdle(() => void loadSheet('block-preview'));
    // So the first paste rarely waits for the paste code. Optional: unit fixtures build modules without it.
    whenIdle(() => this.Blok.Paste?.warm());
    // So the first click on them opens at once.
    editingPartsOf(this.config.tools).forEach((part) => whenIdle(() => void part.load().catch(() => undefined)));
  }

  /**
   * Re-derives the effective state after collaboration's veto changed — the
   * first sync landing, or a ticket refresh flipping the write grant. The
   * host's own wish is untouched, so `set(true)` before a sync still wins after
   * it. Called by the Collaboration module; nothing else should.
   */
  public async reapplyCollaborationArbitration(): Promise<boolean> {
    // A status blip with no state change (an offline flicker while editable)
    // must not run the cascade — BlockSelection would kill a live caret.
    if (this.wantedReadOnly === this.readOnlyEnabled) {
      if (this.wantedReadOnly) {
        this.stopEarlyInput();
      }

      return this.readOnlyEnabled;
    }

    return this.applyWanted(false);
  }

  /**
   * Applies an already-arbitrated read-only state.
   * @param state - the state to apply
   * @param isInitial - true when blok is initializing
   */
  private async applyReadOnly(state: boolean, isInitial: boolean): Promise<boolean> {
    if (state && this.toolsDontSupportReadOnly.length > 0) {
      this.throwCriticalError();
    }

    const oldState = this.readOnlyEnabled;

    // Editable to editable changes nothing. The cascade would still wipe the
    // live selection and re-bind listeners. true -> true still runs: it re-applies hideControls.
    if (!state && !oldState && !isInitial) {
      return this.readOnlyEnabled;
    }

    // Before the cascade: BlockSelection.toggleReadOnly removes all ranges,
    // destroying the selection this reads.
    if (state && !oldState) {
      this.captureCaretBeforeReadOnly();
      // Before the flip: once read-only is on, the pending save is suppressed.
      this.Blok.ModificationsObserver.flushBeforeReadOnly();
    }

    if (state && !oldState && !isInitial && this.supportsInPlaceToggle) {
      // A block finds only fields that can be edited, and the UI module turns
      // that off first. Found now, the list lasts through read-only, and other
      // people's carets have a field to stand in.
      const blocks = (this.Blok.BlockManager as { blocks?: Array<{ inputs: HTMLElement[] }> }).blocks ?? [];

      blocks.map((block) => block.inputs);
    }

    this.readOnlyEnabled = state;

    for (const module of Object.values(this.Blok)) {
      /**
       * Verify module has method `toggleReadOnly` method
       */
      if (module === null || module === undefined) {
        continue;
      }

      if (typeof (module as { toggleReadOnly?: unknown }).toggleReadOnly !== 'function') {
        continue;
      }

      /**
       * set or toggle read-only state
       */
      (module as { toggleReadOnly: (state: boolean) => void }).toggleReadOnly(state);
    }

    /**
     * If new state equals old one, do not re-render blocks
     */
    if (oldState === state) {
      return this.readOnlyEnabled;
    }

    /**
     * Do not re-render blocks if it's initial call
     */
    if (isInitial) {
      return this.readOnlyEnabled;
    }

    if (!state) {
      this.earlyInput?.commitTyped();
      // Reading loaded only the sheets its document used.
      void loadSheets(sheetsForEditing(this.config.tools));
    }
    this.warmEditing();

    /**
     * If all tools support in-place toggle, call setReadOnly on each block
     * instead of the full save/clear/render cycle
     */
    if (this.supportsInPlaceToggle) {
      this.Blok.ModificationsObserver.disable();

      // In a finally, because a tool's setReadOnly can throw: an enable() the
      // throw skips kills onChange/onSave for the rest of the editor's life.
      try {
        const blocks = (this.Blok.BlockManager as { blocks?: Array<{ setReadOnly: (s: boolean) => void }> }).blocks ?? [];

        // Like a document render: what tools write while switching mode (a
        // table converting legacy cell text into blocks) is not an edit, so
        // it must not become an undo step.
        this.Blok.YjsManager.transactWithoutCapture(() => blocks.forEach((block) => {
          block.setReadOnly(state);
        }));
      } finally {
        this.Blok.ModificationsObserver.enable();
      }

      if (!state) {
        this.Blok.BlockManager.normalizeBlocksRenderedReadOnly();
        this.restoreCaretAfterReadOnly();
      }

      return this.readOnlyEnabled;
    }

    // No-op when entering read-only: read-only already suppresses delivery.
    this.Blok.ModificationsObserver.flushPendingBeforeRender();

    /**
     * Mutex for modifications observer to prevent onChange call when read-only mode is enabled
     */
    this.Blok.ModificationsObserver.disable();

    // Everything up to the matching enable() sits in the try, because both the
    // serialization and the re-render can throw. An enable() a throw skips
    // kills onChange/onSave for the rest of the editor's life.
    try {
      /**
       * Save current Blok Blocks and render again.
       *
       * In the editor's own dialect: the reload is a round-trip on itself, and
       * the host-facing legacy collapse can only express nesting as nested
       * `items[]`, so it would drop every list item nested by the flat
       * `data.depth` carrier — a read-only toggle would flatten the document.
       */
      const savedBlocks = await this.Blok.Saver.save({ dialect: 'internal' });

      if (savedBlocks === undefined) {
        return this.readOnlyEnabled;
      }

      const savedScrollY = window.scrollY;

      this.Blok.Renderer.markRenderStart();

      try {
        /*
         * View-only: the blocks keep their ids and their data is unchanged, so
         * the Yjs document already describes exactly what is being rendered.
         * Writing to it would clear the undo history — looking at a document in
         * read-only mode must not cost the user their undo steps.
         */
        await this.Blok.BlockManager.withViewRebuild(async () => {
          await this.Blok.BlockManager.clear(false, { skipYjsSync: true });
          await this.Blok.Renderer.render(savedBlocks.blocks, { skipYjsSync: true });
        });
      } finally {
        this.Blok.Renderer.markRenderEnd();
      }

      /*
       * After the render, which can move the viewport on its own: a browser
       * follows focus as the old DOM goes away. Nothing here restores a caret,
       * so this is the last thing that can move the reader.
       */
      restoreScroll(savedScrollY);

      if (!state) {
        this.restoreCaretAfterReadOnly();
      }

      return this.readOnlyEnabled;
    } finally {
      this.Blok.ModificationsObserver.enable();
    }
  }

  /**
   * Remembers the caret so leaving read-only can put it back. Only a caret
   * that lives inside this editor's wrapper is worth keeping — a selection
   * elsewhere on the page is not ours to restore.
   */
  private captureCaretBeforeReadOnly(): void {
    this.caretBeforeReadOnly = null;

    // Optional chains: boot applies read-only before UI builds its nodes.
    const wrapper = this.Blok.UI?.nodes.wrapper;
    const anchorNode = window.getSelection()?.anchorNode ?? null;

    if (wrapper === undefined || anchorNode === null || !wrapper.contains(anchorNode)) {
      return;
    }

    this.caretBeforeReadOnly = this.Blok.YjsManager?.captureCaretSnapshot() ?? null;
  }

  /**
   * Puts the caret back where capture left it. Block ids survive both toggle
   * paths (the renderer reuses incoming ids), so the snapshot resolves even
   * after the save/clear/render cycle.
   */
  private restoreCaretAfterReadOnly(): void {
    const snapshot = this.caretBeforeReadOnly;

    this.caretBeforeReadOnly = null;

    if (snapshot === null) {
      return;
    }

    // The user focused something else while read-only — don't steal it back.
    const wrapper = this.Blok.UI?.nodes.wrapper;
    const activeElement = document.activeElement;
    const focusMovedOutside = activeElement !== null
      && activeElement !== document.body
      && wrapper !== undefined
      && !wrapper.contains(activeElement);

    if (focusMovedOutside) {
      return;
    }

    const input: HTMLElement | undefined =
      this.Blok.BlockManager.getBlockById(snapshot.blockId)?.inputs[snapshot.inputIndex];

    if (input === undefined || !input.isConnected) {
      return;
    }

    // DEFAULT + offset clamps an overlong offset instead of throwing.
    this.Blok.Caret.setToInput(input, this.Blok.Caret.positions.DEFAULT, snapshot.offset);
  }

  /**
   * Set read-only mode to the specified boolean state
   * Unlike toggle(), this method requires a parameter and does not have default toggle behavior
   * Call all Modules `toggleReadOnly` method and re-render Blok
   *
   * When `options.hideControls` is provided, the normalized object form is
   * written into `config.readOnly` so the live `isControlsHidden` getter
   * (recomputed from config on every access) picks it up at runtime.
   * @param state - read-only state to set (required)
   * @param options - optional read-only mode options
   * @param options.hideControls - hide all editor controls while read-only is active
   * @returns the new read-only state
   */
  public async set(state: boolean, options?: { hideControls?: boolean }): Promise<boolean> {
    if (options !== undefined && typeof options.hideControls === 'boolean') {
      this.config.readOnly = { hideControls: options.hideControls };
    }

    return this.toggle(state);
  }

  /**
   * Throws an error about tools which don't support read-only mode
   */
  private throwCriticalError(): never {
    throw new CriticalError(
      `To enable read-only mode all connected tools should support it. Tools ${this.toolsDontSupportReadOnly.join(', ')} don't support read-only mode.`
    );
  }
}
