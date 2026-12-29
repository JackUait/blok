/**
 * @module HistoryAPI
 * @copyright <CodeX> 2018
 *
 * Provides public methods for undo/redo operations
 */
import type { History, HistoryDraft, HistoryStep, HistoryValue, HistoryValueChange, HistoryValueData } from '../../../../types/api';
import { Module } from '../../__module';
import { HistoryDraftsCommit } from '../../events/HistoryDraftsCommit';
import { announceHistoryPress } from '../../utils/history-announcement';
import type { CaretHistoryEntry } from '../yjs/types';

/**
 * @class HistoryAPI
 */
export class HistoryAPI extends Module {
  /** One handle per entry, so a step taken twice compares equal. */
  private readonly handles = new WeakMap<CaretHistoryEntry, HistoryStep>();
  private readonly entries = new WeakMap<HistoryStep, CaretHistoryEntry>();
  /** The step each draft began on; null when nothing was undoable then. */
  private readonly drafts = new WeakMap<HistoryDraft, CaretHistoryEntry | null>();
  /** Walks waiting for a committed draft's save to land, oldest first. */
  private readonly waitingWalks: Array<'undo' | 'redo'> = [];

  /**
   * Available methods
   * @returns {History}
   */
  public get methods(): History {
    return {
      undo: (): void => this.undo(),
      redo: (): void => this.redo(),
      canUndo: (): boolean => this.canUndo(),
      canRedo: (): boolean => this.canRedo(),
      clear: (): void => this.clear(),
      latestStep: (): HistoryStep | undefined => this.latestStep(),
      undoStep: (step: HistoryStep): boolean => this.undoStep(step),
      beginDraft: (): HistoryDraft => this.beginDraft(),
      discardDraft: (draft: HistoryDraft): void => this.discardDraft(draft),
      track: <T extends HistoryValueData>(key: string, onChange: (value: T | undefined, change: HistoryValueChange) => void): HistoryValue<T> =>
        this.track(key, onChange),
    };
  }

  /**
   * Keep a value the host owns, like a page title outside the editor, in the
   * editor's undo history.
   * @param key - names the value; tracking a key again replaces its callback
   * @param onChange - called when undo, redo or a peer changes the value
   * @returns a handle to read and write the value
   */
  public track<T extends HistoryValueData>(key: string, onChange: (value: T | undefined, change: HistoryValueChange) => void): HistoryValue<T> {
    const { YjsManager } = this.Blok;

    // Yjs stores what the host wrote, so a value it hands back is a T.
    YjsManager.trackValue(key, (value, source) => onChange(value as T | undefined, { source }));

    return {
      get: (): T | undefined => YjsManager.getValue(key) as T | undefined,
      set: (value, options): void => YjsManager.setValue(key, value, options),
    };
  }

  /**
   * A key press in the page title: one undo or redo, then say what it did.
   * @param direction - which history to walk
   */
  public press(direction: 'undo' | 'redo'): void {
    if (this.Blok.ReadOnly.isEnabled) {
      return;
    }

    const { YjsManager, I18n, Toolbar } = this.Blok;
    const applied = direction === 'undo' ? YjsManager.undo(true) : YjsManager.redo(true);

    if (applied) {
      Toolbar.hideUntilPointerMoves();
    }

    announceHistoryPress((key) => I18n.t(key), direction, applied);
  }

  /**
   * Undo the last operation. Does nothing while read-only, like Cmd+Z.
   */
  public undo(): void {
    this.walk('undo');
  }

  /**
   * Redo the last undone operation. Does nothing while read-only, like Cmd+Shift+Z.
   */
  public redo(): void {
    this.walk('redo');
  }

  /**
   * Open drafts are written first, as their own step. Their saves land
   * later, so the walk waits for them; a call made meanwhile queues behind
   * it, or it would walk past the draft before the draft is a step.
   * @param direction - which history to walk
   */
  private walk(direction: 'undo' | 'redo'): void {
    if (this.Blok.ReadOnly.isEnabled) {
      return;
    }
    if (this.waitingWalks.length > 0) {
      this.waitingWalks.push(direction);

      return;
    }
    const { YjsManager } = this.Blok;

    // A block save still in flight (a dispatchChange in this same task) is
    // part of the newest step: walking before it lands would leave it behind.
    if (!this.commitDrafts(direction) && !YjsManager.hasPendingBlockWrites()) {
      this.step(direction);

      return;
    }
    this.waitingWalks.push(direction);
    YjsManager.onPendingBlockWritesSettled(() => {
      this.waitingWalks.splice(0).forEach((waiting) => {
        if (!this.Blok.ReadOnly.isEnabled && !YjsManager.isDestroying) {
          this.step(waiting);
        }
      });
    });
  }

  /**
   * Asks open drafts to write themselves as one new step.
   * @param direction - the walk that asks
   * @returns true when a tool wrote, so a new step may now sit on top
   */
  private commitDrafts(direction: 'undo' | 'redo'): boolean {
    const { YjsManager } = this.Blok;
    const drafts = { written: false };

    this.eventsDispatcher.emit(HistoryDraftsCommit, {
      direction,
      commit: (write) => {
        if (!drafts.written) {
          YjsManager.beginGesture('discrete');
          drafts.written = true;
        }
        write();
      },
    });

    return drafts.written;
  }

  private step(direction: 'undo' | 'redo'): void {
    if (direction === 'undo') {
      this.Blok.YjsManager.undo();
    } else {
      this.Blok.YjsManager.redo();
    }
  }

  /**
   * Check if undo is available
   * @returns {boolean} true if undo is available
   */
  public canUndo(): boolean {
    return this.Blok.YjsManager.canUndo();
  }

  /**
   * Check if redo is available
   * @returns {boolean} true if redo is available
   */
  public canRedo(): boolean {
    return this.Blok.YjsManager.canRedo();
  }

  /**
   * Clear all history
   */
  public clear(): void {
    this.Blok.YjsManager.clear();
  }

  /**
   * @returns a handle on the newest undo step, or undefined when there is none
   */
  public latestStep(): HistoryStep | undefined {
    const { YjsManager } = this.Blok;

    // Buffered typing joins the step it belongs to before we look.
    YjsManager.flushPendingBlockWrites();
    const entry = YjsManager.topUndoToken();

    if (entry === undefined) {
      return undefined;
    }
    const known = this.handles.get(entry);

    if (known !== undefined) {
      return known;
    }
    // The brand exists only in the published type; the handle is an empty object.
    const handle = Object.freeze({}) as HistoryStep;

    this.handles.set(entry, handle);
    this.entries.set(handle, entry);

    return handle;
  }

  /**
   * @param step - a handle from {@link latestStep}
   * @returns true when the step is the next redo: it was just undone
   */
  public isStepUndone(step: HistoryStep): boolean {
    const entry = this.entries.get(step);

    return entry !== undefined && this.Blok.YjsManager.topRedoToken() === entry;
  }

  /**
   * Undo this step only while it is still the newest. Does nothing while read-only.
   * @param step - a handle from {@link latestStep}
   * @param userPress - Blok's own undo control pressed it, like the undo key (the public method never passes it)
   * @returns true when the step was undone
   */
  public undoStep(step: HistoryStep, userPress = false): boolean {
    const entry = this.entries.get(step);

    if (entry === undefined || this.Blok.ReadOnly.isEnabled) {
      return false;
    }
    // A draft's save lands after this undo, as the newest step: the undo cannot drop it.
    this.commitDrafts('undo');
    this.Blok.YjsManager.flushPendingBlockWrites();

    return this.Blok.YjsManager.undoStep(entry, userPress);
  }
  /**
   * @returns a handle on the draft; later changes open their own steps
   */
  public beginDraft(): HistoryDraft {
    const { YjsManager } = this.Blok;

    YjsManager.flushPendingBlockWrites();
    // Nothing made in the draft may merge into the step it began on, not even
    // in the same gesture: `stopCapturing` would keep that step open.
    YjsManager.startSubStep();
    // The brand exists only in the published type; the handle is an empty object.
    const draft = Object.freeze({}) as HistoryDraft;

    this.drafts.set(draft, YjsManager.topUndoToken() ?? null);

    return draft;
  }

  /**
   * Undoes and forgets every step made since the draft began.
   * @param draft - a handle from {@link beginDraft}
   */
  public discardDraft(draft: HistoryDraft): void {
    const { YjsManager } = this.Blok;
    const base = this.drafts.get(draft);

    this.drafts.delete(draft);
    if (base === undefined || this.Blok.ReadOnly.isEnabled || (base !== null && !YjsManager.hasUndoToken(base))) {
      return;
    }
    this.commitDrafts('undo');
    YjsManager.flushPendingBlockWrites();
    const takeBackTop = (): boolean => {
      const top = YjsManager.topUndoToken();

      if (top === undefined || top === base || !YjsManager.undoStep(top)) return false;
      YjsManager.discardRedoTop(top);

      return true;
    };

    while (takeBackTop()) {
      // Each pass takes back the newest step of the draft.
    }
  }
}
