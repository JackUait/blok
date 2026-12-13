import type { Block } from '../../../block';
import { createSelector, DATA_ATTR } from '../../../constants';
import { SelectionUtils as Selection } from '../../../selection/index';
import { isIosDevice } from '../../../utils/browser';
import { deliverOnSubmit } from '../../../utils/on-submit';
import { getCaretOffset } from '../../../utils/caret/selection';
import { isEscapeConsumed, markEscapeConsumed } from '../../../utils/consumed-escape';
import { runConvert } from '../../../utils/convert-refusal';
import { hasEscapeLayer } from '../../../utils/dismissable-layer';
import { announceHistoryPress } from '../../../utils/history-announcement';
import { historyKeyOf, type HistoryKey } from '../../../utils/history-keys';
import { announceDeletedRoots, selectionRoots } from '../../../utils/selection-roots';
import { deleteWithTrashToast } from '../../../utils/trash-toast';
import { askBeforeDelete, deleteAsker, holdsLockedRoot, isAskingBeforeDelete } from '../../../utils/delete-confirm';
import { findCommonNestedContainer, scheduleCaretIntoNestedContainer } from '../../../utils/nested-container-caret';
import { PopoverRegistry } from '../../../utils/popover/popover-registry';
import { HEADER_TOOL_NAME, LIST_TOOL_NAME } from '../../blockEvents/constants';
import { isInsideKeyboardOwner } from '../../blockEvents/utils/keyboard';
import { noteDeleteForNbsp } from '../../../utils/delete-boundary-nbsp';
import { KEYS_REQUIRING_CARET_CAPTURE } from '../constants';

import { Controller } from './_base';

/**
 * Maps the "Turn into" shortcut digit (event.code) to the target heading level.
 * Mirrors Notion: Cmd+Opt+1…6 (Mac) or Ctrl+Shift+1…6 (Win/Linux) convert the
 * focused block to Heading 1–6 (Blok supports H1-H6), while 0 converts it back
 * to plain Text.
 */
const TURN_INTO_LEVEL_BY_CODE: Record<string, number> = {
  Digit0: 0,
  Digit1: 1,
  Digit2: 2,
  Digit3: 3,
  Digit4: 4,
  Digit5: 5,
  Digit6: 6,
};

/**
 * Maps the list-creation shortcut digit (event.code) to the target list style.
 * These are the combos advertised by the list toolbox (see
 * `src/tools/list/style-config.ts`): Cmd/Ctrl+Shift+5 → bulleted, +6 → numbered,
 * +7 → to-do. On Win/Linux Ctrl+Shift+5/6 would otherwise map to Heading 5/6,
 * so `handleListShortcut` runs BEFORE `handleTurnInto` to let the list win for
 * these exact combos.
 */
const LIST_STYLE_BY_CODE: Record<string, string> = {
  Digit5: 'unordered',
  Digit6: 'ordered',
  Digit7: 'checklist',
};

/**
 * Input types that have no text undo of their own.
 */
const NON_TEXT_INPUT_TYPES = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'range', 'color', 'file', 'hidden']);

const isTextEntry = (target: EventTarget | null): boolean =>
  target instanceof HTMLTextAreaElement
  || (target instanceof HTMLInputElement && !NON_TEXT_INPUT_TYPES.has(target.type));

/**
 * The letter a shortcut means. On a non-Latin layout `key` is the local letter
 * ("я"), so use the physical key. Only then: on Dvorak the physical Z key types
 * ";", and Cmd+; must not undo.
 */
const shortcutLetter = (event: KeyboardEvent): string => {
  const key = event.key ?? '';
  const isNonAsciiChar = key.length === 1 && !/^[\x20-\x7e]$/.test(key);

  if (!isNonAsciiChar || event.altKey) {
    return key;
  }

  if (event.code === 'KeyZ') {
    return 'z';
  }

  return event.code === 'KeyY' ? 'y' : key;
};

const isInsideEditable = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('[contenteditable]:not([contenteditable="false"])') !== null;

/**
 * KeyboardController handles all document-level keyboard events.
 *
 * Responsibilities:
 * - Route keypress to appropriate handler (Enter, Backspace, Escape, Tab, Z)
 * - Manage keyboard-specific state (lastHistoryEvent)
 * - Coordinate with BlockManager, BlockSelection, Caret, Toolbar
 */
export class KeyboardController extends Controller {
  /**
   * Every editor listens for keydown on `document`, so a history key whose target
   * is outside every editor reaches all of them. These pick the one that acts.
   */
  private static readonly enabled = new Set<KeyboardController>();
  private static lastActive: KeyboardController | null = null;

  /**
   * Reference to the UI module's someToolbarOpened getter
   * This is passed in during construction to avoid circular dependencies
   */
  private someToolbarOpened: () => boolean;

  /**
   * The last keydown that ran undo or redo. One event runs history once.
   * Not a time window: two presses close together are two steps.
   */
  private lastHistoryEvent: KeyboardEvent | null = null;

  /**
   * Timestamp and digit of the last "Turn into" conversion dispatched, used to
   * dedupe a single physical keypress that emits duplicate keydown events (same
   * 50ms window rationale as the undo/redo guard above). Without this, one
   * Cmd+Opt+1 press could fire two conversions and leave two undo entries.
   */
  private lastTurnIntoTime = 0;
  private lastTurnIntoCode: string | null = null;

  /**
   * The redactor element for keydown capture
   */
  private redactorElement: HTMLElement | null = null;

  /**
   * The editor wrapper element for editor boundary checks.
   * Stored directly because the keyboard controller's Blok reference
   * (created by getModulesDiff) does not include the UI module itself.
   */
  private wrapperElement: HTMLElement | null = null;

  /**
   * Flag set when the controller is disabled (editor destroyed or read-only).
   * Used instead of checking this.Blok.UI which is unavailable to controllers
   * owned by the UI module (getModulesDiff excludes the owning module).
   */
  private isDisabled = false;

  /**
   * Stable handler references for deduplication via Listeners.findOne.
   * Storing as class properties ensures the same function reference is passed
   * to addEventListener on every enable() call, so the Listeners utility can
   * detect and skip duplicate registrations (e.g. when toggleReadOnly calls
   * enable() more than once via requestIdleCallback).
   */
  private readonly documentKeydownHandler = (event: Event): void => {
    if (event instanceof KeyboardEvent) {
      this.handleKeydown(event);
    }
  };

  /**
   * A history key from inside a keyboard owner. It is decided after the event
   * bubbles, so the subtree can keep it by calling preventDefault.
   */
  private pendingOwnerHistoryKey: KeyboardEvent | null = null;

  private readonly ownerHistoryKeyHandler = (event: Event): void => {
    if (event !== this.pendingOwnerHistoryKey || !(event instanceof KeyboardEvent)) {
      return;
    }
    this.pendingOwnerHistoryKey = null;

    // An inert editor sits behind a modal dialog: undo would change a document the user cannot see.
    if (event.defaultPrevented || this.isDisabled || this.wrapperElement?.closest('[inert]') != null) {
      return;
    }

    const target = event.target;
    const closestEditor = target instanceof Element ? target.closest('[data-blok-testid="blok-editor"]') : null;

    if ((closestEditor !== null && closestEditor !== this.wrapperElement) || !this.ownsHistoryKeyTarget(target)) {
      return;
    }

    this.handleHistoryKey(event, historyKeyOf(event, shortcutLetter(event)));
  };

  private readonly markActiveHandler = (): void => {
    KeyboardController.lastActive = this;
  };

  /** Whether the last input was a pointer press rather than a key. */
  private lastInputWasPointer = false;

  /**
   * A block that lost focus to a key (a field that blurs itself on Tab or
   * Enter, or Tab past its last control), leaving focus on the page while the
   * block stays current. Tab from outside the editor must not move that block.
   */
  private blockLeftByKey: Block | null = null;

  private readonly pointerdownHandler = (): void => {
    this.lastInputWasPointer = true;
    this.blockLeftByKey = null;
  };

  private readonly focusoutHandler = (event: Event): void => {
    const { currentBlock } = this.Blok.BlockManager;
    const target = event.target;

    // A focusin inside the editor follows and clears the mark, so focus that moves on within the editor never counts.
    if (this.lastInputWasPointer || currentBlock === undefined || !(target instanceof Element)) {
      return;
    }

    if (currentBlock.holder.contains(target)) {
      this.blockLeftByKey = currentBlock;
    }
  };

  private readonly focusinHandler = (): void => {
    this.blockLeftByKey = null;
  };

  private readonly redactorBeforeinputHandler = (event: Event): void => {
    if (event instanceof InputEvent && (event.inputType === 'historyUndo' || event.inputType === 'historyRedo')) {
      this.handleNativeHistory(event);

      return;
    }

    // force: a beforeinput is the start of a fresh user edit, so the
    // caret-before is the caret right now — discard any stale pending snapshot
    // left dangling by a previous operation's no-op follow-up write.
    this.Blok.YjsManager.markCaretBeforeChange(true);

    // The one signal that says a DOM change is the USER's: a peer's rewrite
    // never fires it. See `BlockYjsSync.noteUserInput`.
    if (event.target instanceof Node) {
      this.Blok.BlockManager.noteUserInput(event.target);
    }

    if (event instanceof InputEvent && event.target instanceof HTMLElement) {
      noteDeleteForNbsp(event, event.target);
    }
  };

  private readonly redactorKeydownHandler = (event: Event): void => {
    if (!(event instanceof KeyboardEvent)) {
      return;
    }

    const target = event.target;

    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      return;
    }

    // Skip events from nested editors
    if (target instanceof Element) {
      const closestEditor = target.closest('[data-blok-testid="blok-editor"]');

      if (closestEditor !== null && closestEditor !== this.wrapperElement) {
        return;
      }
    }

    if (KEYS_REQUIRING_CARET_CAPTURE.has(event.key)) {
      // force: this keydown begins a new gesture (Enter split, Backspace merge,
      // etc.). Re-capture so a stale pending from a prior operation's deferred
      // sync can't become this gesture's caret-before (which would reset the
      // caret to the wrong position on undo).
      this.Blok.YjsManager.markCaretBeforeChange(true);
    }
  };

  constructor(options: {
    config: Controller['config'];
    eventsDispatcher: Controller['eventsDispatcher'];
    someToolbarOpened: () => boolean;
  }) {
    super(options);
    this.someToolbarOpened = options.someToolbarOpened;
  }

  /**
   * Set the redactor element for keydown capture
   */
  public setRedactorElement(element: HTMLElement): void {
    this.redactorElement = element;
  }

  /**
   * Set the editor wrapper element for editor boundary checks
   */
  public setWrapperElement(element: HTMLElement): void {
    this.wrapperElement = element;
  }

  /**
   * Enable keyboard event listeners
   */
  public override enable(): void {
    if (!this.redactorElement) {
      return;
    }

    this.isDisabled = false;

    // Document-level keydown handler
    this.readOnlyMutableListeners.on(document, 'keydown', this.documentKeydownHandler, true);
    // Bubble phase on window: runs after every handler inside the page.
    this.readOnlyMutableListeners.on(window, 'keydown', this.ownerHistoryKeyHandler);

    /**
     * Capture caret position before any input changes the DOM.
     * This ensures undo/redo restores the caret to the correct position.
     */
    this.readOnlyMutableListeners.on(this.redactorElement, 'beforeinput', this.redactorBeforeinputHandler, true);

    /**
     * Capture caret position on keydown for keys that tools commonly intercept.
     * Uses capture phase to run before tool handlers. Both this and the
     * beforeinput handler force a re-capture; when both fire for one keystroke
     * they capture the same pre-change caret, so the duplicate is harmless.
     */
    this.readOnlyMutableListeners.on(this.redactorElement, 'keydown', this.redactorKeydownHandler, true);

    KeyboardController.enabled.add(this);

    if (this.wrapperElement) {
      this.readOnlyMutableListeners.on(this.wrapperElement, 'pointerdown', this.markActiveHandler, true);
      this.readOnlyMutableListeners.on(this.wrapperElement, 'focusin', this.markActiveHandler, true);
      this.readOnlyMutableListeners.on(this.wrapperElement, 'focusout', this.focusoutHandler);
      this.readOnlyMutableListeners.on(this.wrapperElement, 'focusin', this.focusinHandler);
      this.readOnlyMutableListeners.on(document, 'pointerdown', this.pointerdownHandler, true);
    }
  }

  /**
   * Disable the controller — marks it as inactive so stale handlers bail out.
   */
  public override disable(): void {
    this.isDisabled = true;
    KeyboardController.enabled.delete(this);

    if (KeyboardController.lastActive === this) {
      KeyboardController.lastActive = null;
    }
    super.disable();
  }

  /**
   * Main keyboard event router
   * @param event - keyboard event
   */
  private handleKeydown(event: KeyboardEvent): void {
    /**
     * Guard against destroyed or disabled editor instances whose listeners
     * were not properly removed. When the controller is disabled the handler
     * bails out early so it does not throw or interfere with other editors.
     * A delete question is a modal dialog: its keys are its own.
     */
    if (this.isDisabled || isAskingBeforeDelete(this.Blok)) {
      return;
    }

    this.lastInputWasPointer = false;

    const target = event.target;
    const key = shortcutLetter(event);
    const history = historyKeyOf(event, key);
    const historyKey = history !== null;

    /**
     * A Tool can claim the whole keyboard for a subtree it renders by marking it
     * `data-blok-keyboard-owner`; the editor-level handling stands down there
     * too, not just the block-level pipeline. The input/textarea skip below only
     * covers NATIVE form controls — a Tool's field is often a contenteditable
     * sub-region or a custom widget, which this attribute covers tag-agnostically.
     *
     * Undo and redo are the exception: they still reach the editor's history
     * unless the subtree calls preventDefault, or the target is a text field,
     * which keeps its native undo.
     */
    if (isInsideKeyboardOwner(target)) {
      const walksHistory = history === 'undo' || history === 'redo';

      this.pendingOwnerHistoryKey = walksHistory && !isTextEntry(target) && !isInsideEditable(target) ? event : null;

      return;
    }

    /**
     * Skip input/textarea targets for most keys to avoid intercepting normal
     * typing.  Escape is exempted only for inputs inside popovers (e.g. the
     * search input) so the keyboard controller can close the popover.
     * Inputs elsewhere (e.g. database title edit inputs) keep their own
     * Escape handling.
     */
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      const isInsidePopover = target.closest('[data-blok-popover]') !== null;
      const isHistoryKeyOnControl = historyKey && !isTextEntry(target);

      if (!isHistoryKeyOnControl && (key !== 'Escape' || !isInsidePopover)) {
        return;
      }
    }

    if (target instanceof Element) {
      const closestEditor = target.closest('[data-blok-testid="blok-editor"]');

      if (closestEditor !== null && closestEditor !== this.wrapperElement) {
        return;
      }
    }

    if (key === 'Enter' && this.Blok.PageReferences.ownsTarget(target)) {
      // The reference module rechecks access before opening.
      return;
    }

    if (historyKey && !this.ownsHistoryKeyTarget(target)) {
      return;
    }

    /**
     * "Turn into" shortcuts (Notion parity): Cmd+Opt+0/1/2/3 (Mac) or
     * Ctrl+Shift+0/1/2/3 (Win/Linux). Matched on event.code (layout-independent)
     * because the shifted/option-modified `key` for a digit is unreliable
     * (Shift+1 = "!", Opt+1 = "¡"). Handled before the switch so the digit is
     * never inserted as text.
     */
    /**
     * List-creation shortcuts (Cmd/Ctrl+Shift+5/6/7). Checked BEFORE the heading
     * "Turn into" handler so the list combo wins the Win/Linux Ctrl+Shift+5/6
     * collision with Heading 5/6 (the combo advertised in the list toolbox).
     */
    if (this.handleListShortcut(event)) {
      return;
    }

    if (this.handleTurnInto(event)) {
      return;
    }

    switch (key) {
      case 'Enter':
        this.handleEnter(event);
        break;

      case 'Backspace':
      case 'Delete':
        this.handleBackspace(event);
        break;

      case 'Escape':
        this.handleEscape(event);
        break;

      case 'Tab':
        this.handleTab(event);
        break;

      case 'z':
      case 'Z':
      case 'y':
      case 'Y':
        if (history === null) {
          this.handleDefault(event);
        } else {
          this.handleHistoryKey(event, history);
        }
        break;

      default:
        this.handleDefault(event);
        break;
    }
  }

  /**
   * Handle the "Turn into" shortcut (Cmd+Opt / Ctrl+Shift + digit).
   * Converts the focused block to a heading (1–6) or back to plain text (0).
   * @param event - keyboard event
   * @returns true when the shortcut was recognized and handled
   */
  private handleTurnInto(event: KeyboardEvent): boolean {
    // Mac = Cmd+Opt+digit, Win/Linux = Ctrl+Shift+digit.
    const matchesModifiers = (event.metaKey && event.altKey) || (event.ctrlKey && event.shiftKey);

    if (!matchesModifiers) {
      return false;
    }

    const level = TURN_INTO_LEVEL_BY_CODE[event.code];

    if (level === undefined) {
      return false;
    }

    const block = this.Blok.BlockManager.currentBlock;

    if (block === undefined) {
      return false;
    }

    // Don't replay the conversion while a drag is in progress (mirrors the
    // undo/redo guard in handleHistoryKey — mutating the tree under the drag is unsafe).
    if (this.Blok.DragManager.isDragging) {
      event.preventDefault();
      event.stopPropagation();

      return true;
    }

    event.preventDefault();
    event.stopPropagation();

    // Dedupe a single physical keypress that emits duplicate keydown events.
    const now = Date.now();

    if (event.code === this.lastTurnIntoCode && now - this.lastTurnIntoTime < 50) {
      return true;
    }
    this.lastTurnIntoTime = now;
    this.lastTurnIntoCode = event.code;

    void this.turnBlockInto(block, level);

    return true;
  }

  /**
   * Convert the given block to the target type and restore the caret.
   * Wrapped in stopCapturing() so the conversion is its own undo step (mirrors
   * the markdown shortcut conversions).
   * @param block - block to convert
   * @param level - 0 for plain text (paragraph), 1-6 for the heading level
   */
  private async turnBlockInto(block: Block, level: number): Promise<void> {
    const { BlockManager, Caret, YjsManager } = this.Blok;
    const isText = level === 0;
    // Core guarantees config.defaultBlock is populated at init; fall back to
    // 'paragraph' to satisfy the optional config type.
    const targetToolName = isText ? this.config.defaultBlock ?? 'paragraph' : HEADER_TOOL_NAME;
    const dataOverrides = isText ? {} : { level };

    // Capture the caret offset within the block BEFORE converting so the caret
    // can be restored to the same position in the converted block (Notion
    // parity), matching the inline-toolbar, block-tunes, markdown and
    // tool-shortcut conversion paths instead of forcing the caret to the end.
    const caretOffset = getCaretOffset();

    YjsManager.stopCapturing();

    // runConvert never rejects, so the closing stopCapturing() below always
    // runs — a refusal used to skip it and leave the undo group open.
    const newBlock = await runConvert(
      this.Blok.API.methods,
      () => BlockManager.convert(block, targetToolName, dataOverrides)
    );

    YjsManager.stopCapturing();

    if (newBlock === null) {
      return;
    }

    Caret.setToBlock(newBlock, Caret.positions.DEFAULT, caretOffset);
  }

  /**
   * Handle the list-creation shortcut (Cmd+Shift / Ctrl+Shift + digit 5/6/7).
   * Converts the focused block to a bulleted (5), numbered (6) or to-do (7) list,
   * matching the combos advertised by the list toolbox. Runs before the heading
   * "Turn into" handler so the list wins the Win/Linux Ctrl+Shift+5/6 collision.
   * @param event - keyboard event
   * @returns true when the shortcut was recognized and handled
   */
  private handleListShortcut(event: KeyboardEvent): boolean {
    // Mac = Cmd+Shift+digit, Win/Linux = Ctrl+Shift+digit. `!altKey` keeps this
    // distinct from the Mac heading combo (Cmd+Opt+digit) and from AltGr chords.
    const matchesModifiers = (event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey;

    if (!matchesModifiers) {
      return false;
    }

    const style = LIST_STYLE_BY_CODE[event.code];

    if (style === undefined) {
      return false;
    }

    const block = this.Blok.BlockManager.currentBlock;

    if (block === undefined) {
      return false;
    }

    // Don't replay the conversion while a drag is in progress (mirrors handleTurnInto).
    if (this.Blok.DragManager.isDragging) {
      event.preventDefault();
      event.stopPropagation();

      return true;
    }

    event.preventDefault();
    event.stopPropagation();

    // Dedupe a single physical keypress that emits duplicate keydown events
    // (shares the turn-into guard state; codes never overlap within one press).
    const now = Date.now();

    if (event.code === this.lastTurnIntoCode && now - this.lastTurnIntoTime < 50) {
      return true;
    }
    this.lastTurnIntoTime = now;
    this.lastTurnIntoCode = event.code;

    void this.turnBlockIntoList(block, style);

    return true;
  }

  /**
   * Convert the given block to a list of the target style and restore the caret.
   * Wrapped in stopCapturing() so the conversion is its own undo step, mirroring
   * {@link turnBlockInto}.
   * @param block - block to convert
   * @param style - list style: 'unordered', 'ordered' or 'checklist'
   */
  private async turnBlockIntoList(block: Block, style: string): Promise<void> {
    const { BlockManager, Caret, YjsManager } = this.Blok;

    // Preserve the caret position across the conversion (Notion parity).
    const caretOffset = getCaretOffset();

    YjsManager.stopCapturing();

    const newBlock = await runConvert(
      this.Blok.API.methods,
      () => BlockManager.convert(block, LIST_TOOL_NAME, { style })
    );

    YjsManager.stopCapturing();

    if (newBlock === null) {
      return;
    }

    Caret.setToBlock(newBlock, Caret.positions.DEFAULT, caretOffset);
  }

  /**
   * Handle Enter key press
   * @param event - keyboard event
   */
  private handleEnter(event: KeyboardEvent): void {
    const { BlockManager, BlockSelection, BlockEvents } = this.Blok;

    /**
     * An Enter committing an IME composition belongs to the input method, not
     * blok — mirrors the guard in KeyboardNavigation.handleEnter so neither
     * dispatch path creates a block (or calls `onEnter`) mid-composition.
     */
    if (event.isComposing) {
      return;
    }

    if (this.someToolbarOpened()) {
      return;
    }

    // Must run before the selection is cleared below, and before navigation mode
    // (Escape, then Shift+Arrow) takes Enter. Stopping the event keeps
    // the list tool's own Cmd/Ctrl+Enter from toggling the caret's item again.
    if (BlockEvents.toggleSelectedCheckboxes(event)) {
      event.stopImmediatePropagation();
      event.stopPropagation();

      return;
    }

    /**
     * If navigation mode is enabled, delegate to BlockEvents to handle Enter.
     * This will set the caret at the end of the current block.
     */
    if (BlockSelection.navigationModeEnabled) {
      BlockEvents.keydown(event);

      return;
    }

    const hasPointerToBlock = BlockManager.currentBlockIndex >= 0;
    const selectionExists = Selection.isSelectionExists;
    const selectionCollapsed = Selection.isCollapsed;

    /**
     * If any block selected and selection doesn't exists on the page (that means no other editable element is focused),
     * remove selected blocks
     */
    if (BlockSelection.anyBlockSelected && (!selectionExists || selectionCollapsed === true)) {
      /** Clear selection */
      BlockSelection.clearSelection(event);

      /**
       * Stop propagations
       * Manipulation with BlockSelections is handled in global enterPress because they may occur
       * with CMD+A or RectangleSelection
       */
      event.preventDefault();
      event.stopImmediatePropagation();
      event.stopPropagation();

      return;
    }

    /**
     * If Caret is not set anywhere, event target on Enter is always Element that we handle
     * In our case it is document.body
     *
     * So, BlockManager points some Block and Enter press is on Body
     * We can create a new block
     */
    if (!this.someToolbarOpened() && hasPointerToBlock && (event.target as HTMLElement).tagName === 'BODY') {
      /**
       * Consumer-level Enter hook (`config.onEnter`) — same contract as the
       * block-level Enter path in KeyboardNavigation.handleEnter: it fires
       * whenever blok is about to create a block from Enter, and returning true
       * suppresses that insert while blok still prevents the native newline.
       *
       * The soft-line-break escape must match that path exactly: Shift+Enter is
       * a soft break on every platform EXCEPT iOS, where Safari reports a
       * Shift+Enter for a sentence-ending ". " and blok creates a block instead.
       * So `onEnter` does fire for Shift+Enter on iOS — an absolute "never fires
       * for Shift+Enter" would be false there and disagree with handleEnter.
       */
      const onEnter = this.config.onEnter;
      const isSoftLineBreak = event.shiftKey && !isIosDevice;

      if (!isSoftLineBreak && typeof onEnter === 'function' && onEnter(event, this.Blok.API.methods) === true) {
        event.preventDefault();
        this.Blok.BlockSelection.clearSelection(event);

        return;
      }

      /**
       * Consumer-level submit hook (`config.onSubmit`) — the "Enter sends"
       * gesture on the body-target path (caret not set on a block). Mirrors the
       * block-level path in KeyboardNavigation.handleEnter: it runs after
       * `onEnter`, honors the same soft-line-break escape, serializes the
       * document and suppresses the default block create.
       */
      const onSubmit = this.config.onSubmit;

      if (!isSoftLineBreak && typeof onSubmit === 'function') {
        event.preventDefault();
        this.Blok.BlockSelection.clearSelection(event);
        deliverOnSubmit(() => this.Blok.Saver.save(), this.Blok.API.methods, onSubmit);

        return;
      }

      /**
       * Insert the default typed Block
       */
      const newBlock = this.Blok.BlockManager.insert();

      /**
       * Prevent default enter behaviour to prevent adding a new line (<div><br></div>) to the inserted block
       */
      event.preventDefault();
      this.Blok.Caret.setToBlock(newBlock);

      /**
       * Move toolbar and show plus button because new Block is empty
       */
      this.Blok.Toolbar.moveAndOpen(newBlock);
    }

    this.Blok.BlockSelection.clearSelection(event);
  }

  /**
   * Handle Backspace/Delete key press
   * @param event - keyboard event
   */
  private handleBackspace(event: KeyboardEvent): void {
    /**
     * Ignore backspace/delete from inside the BlockSettings popover (e.g., search input)
     */
    if (this.Blok.BlockSettings.contains(event.target as HTMLElement)) {
      return;
    }

    const { BlockManager, BlockSelection } = this.Blok;

    const selectionExists = Selection.isSelectionExists;
    const selectionCollapsed = Selection.isCollapsed;

    /**
     * If any block selected and selection doesn't exists on the page (that means no other editable element is focused),
     * remove selected blocks
     */
    const shouldRemoveSelection = BlockSelection.anyBlockSelected && (
      !selectionExists ||
      selectionCollapsed === true ||
      this.Blok.CrossBlockSelection.isCrossBlockSelectionStarted
    );

    if (!shouldRemoveSelection) {
      return;
    }

    const selected = BlockManager.blocks.filter((block) => block.selected);

    if (holdsLockedRoot(selectionRoots(selected))) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      return;
    }

    const asker = deleteAsker(selectionRoots(selected));

    if (asker !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      void askBeforeDelete(this.Blok, asker, selected).then((confirmed) => {
        if (confirmed) {
          this.removeSelectedBlocks(event);
        }
      });

      return;
    }

    this.removeSelectedBlocks(event);
  }

  /**
   * Removes the selected blocks, after any question their tools asked.
   * @param event - the remove key
   */
  private removeSelectedBlocks(event: KeyboardEvent): void {
    const { BlockManager, BlockSelection, Caret } = this.Blok;
    const selected = BlockManager.blocks.filter((block) => block.selected);
    const nestedContainer = findCommonNestedContainer(selected);
    const roots = selectionRoots(selected);

    const insertedBlock = deleteWithTrashToast(this.Blok, roots, () => BlockManager.deleteSelectedBlocksAndInsertReplacement());

    // Only the count is said, so leave navigation mode quietly. After the delete,
    // which reads the selection; before setToBlock, whose clearSelection would say the exit.
    BlockSelection.disableNavigationMode(false, false);

    announceDeletedRoots(this.Blok.I18n, roots, (id) => BlockManager.getBlockById(id) !== undefined);

    if (insertedBlock) {
      Caret.setToBlock(insertedBlock, Caret.positions.START);
    } else {
      /**
       * A partial multi-block delete inserts no replacement and sets no caret.
       * When the deleted blocks all lived in one nested-blocks container (e.g.
       * a table cell), restore the caret there so focus does not fall to <body>.
       */
      scheduleCaretIntoNestedContainer(nestedContainer, {
        getBlock: (holder) => BlockManager.getBlock(holder),
        setCaretToBlockStart: (block) => Caret.setToBlock(block, Caret.positions.START),
      });
    }

    BlockSelection.clearSelection(event);

    /**
     * Stop propagations
     * Manipulation with BlockSelections is handled in global backspacePress because they may occur
     * with CMD+A or RectangleSelection and they can be handled on document event
     */
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  }

  /**
   * Handle Escape key press
   * If some of Toolbar components are opened, then close it otherwise close Toolbar.
   * If focus is in editor content and no toolbars are open, enable navigation mode.
   * @param event - escape keydown event
   */
  private handleEscape(event: KeyboardEvent): void {
    /**
     * If navigation mode is already enabled, disable it and return
     */
    if (this.Blok.BlockSelection.navigationModeEnabled) {
      this.Blok.BlockSelection.disableNavigationMode(false);

      return;
    }

    /**
     * Toolbox needs specific Escape handling for caret restoration,
     * so check it before the registry.
     *
     * stopPropagation() is required here: this handler runs in the capture phase
     * on document, BEFORE the block-level keydown handler.  If we let the event
     * continue bubbling after closing the toolbox, the block's keydown handler
     * (navigationMode.handleEscape) will see `toolbox.opened === false` and
     * incorrectly enable navigation mode, which calls `activeElement.blur()`
     * and drops focus to body.
     */
    if (this.Blok.Toolbar.toolbox.opened) {
      event.stopPropagation();
      this.Blok.Toolbar.toolbox.close();

      return;
    }

    /**
     * The emoji menu needs the same specific handling as the toolbox, for the
     * same reason: it keeps DOM focus on the block's contentEditable while
     * open (the user is still typing the query), so an Escape here still
     * targets an element INSIDE the block holder. Read `opened` and call
     * `stopPropagation()` before `close()` resets it — closing via the
     * generic PopoverRegistry branch below fires `PopoverEvent.Closed`
     * synchronously, which flips `opened` to false, so a check made AFTER
     * that close would always read false and this branch would never fire.
     * Without the stopPropagation, the event keeps bubbling to the block's
     * keydown handler, whose emoji guard now also sees `opened === false`,
     * and falls through to `navigationMode.handleEscape`, which does not
     * know about this menu and incorrectly enables navigation mode.
     */
    if (this.Blok.BlockEvents.emojiTrigger.opened) {
      event.stopPropagation();
      this.Blok.BlockEvents.emojiTrigger.close();

      return;
    }

    if (this.Blok.BlockEvents.pageReferenceTrigger.opened) {
      event.stopPropagation();
      this.Blok.BlockEvents.pageReferenceTrigger.close();

      return;
    }

    /**
     * Close any open popover via registry (BlockSettings, table grips, future popovers).
     * Must come before block selection clearing to prevent navigation mode
     * from being enabled when closing block settings.
     */
    if (PopoverRegistry.instance.hasOpenPopovers()) {
      // Each editor on the page gets the press; the first one closed a popover already.
      if (isEscapeConsumed(event)) {
        return;
      }
      // Later Blok Escape handlers (navigation mode, a row peek) skip a consumed press.
      markEscapeConsumed(event);
      // A layer (modal, toast) listens later on document and would also peel on this press.
      if (hasEscapeLayer()) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      PopoverRegistry.instance.closeTopmost();

      return;
    }

    /**
     * Clear blocks selection by ESC (but not when entering navigation mode).
     *
     * Notion parity (BUG #19): Escape from the all-blocks selection (Cmd+A
     * twice) must clear the highlight AND return a text caret, so that case
     * restores the caret; partial selections just clear.
     */
    if (this.Blok.BlockSelection.anyBlockSelected) {
      if (this.Blok.BlockSelection.allBlocksSelected) {
        this.clearAllBlocksSelectionRestoringCaret(event);

        /**
         * Stop the event here so downstream Escape listeners (block.holder keydown,
         * navigation mode) don't run and blur the caret we just restored.
         */
        event.preventDefault();
        event.stopImmediatePropagation();
      } else {
        this.Blok.BlockSelection.clearSelection(event);
      }

      return;
    }

    /**
     * If a nested popover is open (like convert-to dropdown),
     * close only the nested popover, not the entire inline toolbar.
     * We use stopImmediatePropagation to prevent other keydown listeners
     * (like the one on block.holder) from also handling this event.
     */
    if (this.Blok.InlineToolbar.opened && this.Blok.InlineToolbar.hasNestedPopoverOpen) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      this.Blok.InlineToolbar.closeNestedPopover();

      return;
    }

    if (this.Blok.InlineToolbar.opened) {
      /**
       * Same hazard the toolbox branch above documents: `close()` flips
       * `InlineToolbar.opened` synchronously, so an Escape that keeps
       * propagating reaches the block holder's bubble handler, where
       * navigationMode.handleEscape sees every toolbar closed, enables
       * navigation mode and blurs the caret to <body>. One Escape dismisses
       * exactly one layer.
       */
      event.stopPropagation();
      this.Blok.InlineToolbar.dismiss();

      return;
    }

    const target = event.target;
    const isTargetElement = target instanceof HTMLElement;

    /**
     * An Escape raised from inside the Toolbar's own UI belongs to the Toolbar:
     * its bubble-phase handler returns the caret to the block the user entered
     * from via Alt+F10. The toolbar is mounted INSIDE the redactor (and, while
     * open, inside the target block's holder), so without this guard the
     * navigation-mode branch below claims the Escape, blurs the focused toolbar
     * button to <body>, and stops propagation while still in the document
     * CAPTURE phase — so that handler never runs.
     */
    if (isTargetElement && target.closest(createSelector(DATA_ATTR.toolbar)) !== null) {
      return;
    }

    /**
     * The find bar is its own layer, closed from the text or from <body> too.
     * It sits after the menus and toolbars above (they are nearer the caret)
     * and before navigation mode, which would blur the caret.
     */
    if (this.Blok.Find.isOpen) {
      event.preventDefault();
      event.stopPropagation();
      this.Blok.Find.close();

      return;
    }

    /**
     * A cross-block TEXT selection becomes a selection of the same BLOCKS
     * (Notion parity) rather than falling through to navigation mode, which
     * would blur the caret and drop the selection entirely. This sits after the
     * toolbar branches on purpose: one Escape dismisses exactly one layer, so
     * the formatting toolbar the selection opened goes first.
     */
    if (this.Blok.CrossBlockSelection.selectBlocksOfTextSelection()) {
      event.preventDefault();
      event.stopPropagation();

      return;
    }

    /**
     * If focus is inside editor content and no toolbars are open,
     * enable navigation mode for keyboard-based block navigation.
     *
     * Skip navigation mode when a drag operation is in progress:
     * the drag's own keydown handler (DragController.onKeyDown) must receive
     * this Escape event to announce the cancellation and clean up drag state.
     * Enabling navigation mode here would call blur() on the active element,
     * then the block holder's bubbling keydown handler would see navigation
     * mode enabled and call event.stopPropagation(), preventing DragController
     * from ever receiving the event.
     */
    const isInsideRedactor = this.redactorElement && isTargetElement && this.redactorElement.contains(target);
    const hasCurrentBlock = this.Blok.BlockManager.currentBlock !== undefined;
    /**
     * A button in a block gets Escape the way a text field there does: the
     * block's own handler enters navigation mode, and the event still reaches
     * the tool. Stopping it here hid it from tools that close on Escape (the
     * database page peek listens on document).
     */
    const isButtonInBlock = target instanceof HTMLButtonElement && target.closest(createSelector(DATA_ATTR.element)) !== null;

    if (isInsideRedactor && hasCurrentBlock && !isButtonInBlock && !this.Blok.DragManager.isDragging) {
      event.preventDefault();
      /**
       * Stop propagation so the block holder's bubble keydown handler (blockEvents.keydown)
       * does not see this same Escape event. Without this, the block-level NavigationMode
       * composer's handleKey() would receive the event AFTER navigation mode is enabled,
       * see navigationModeEnabled=true + key='Escape', and immediately disable it.
       */
      event.stopPropagation();
      this.Blok.Toolbar.close();
      this.Blok.BlockSelection.enableNavigationMode();

      return;
    }

    this.Blok.Toolbar.close();
  }

  /**
   * Clears an all-blocks selection on Escape and returns a text caret to the
   * editor (Notion parity, BUG #19). selectAllBlocks removed the native range,
   * so restore the saved selection; if nothing was restored, fall back to
   * focusing a previously selected block so the user never ends up caretless.
   * @param event - the Escape keydown event that triggered the clear
   */
  private clearAllBlocksSelectionRestoringCaret(event: KeyboardEvent): void {
    const { BlockSelection, Caret } = this.Blok;
    const [fallbackBlock] = BlockSelection.selectedBlocks;

    BlockSelection.clearSelection(event, true);

    /**
     * `selectAllBlocks` removed the native range, so `restoreSelection` has no real
     * caret to bring back, and any leftover range from the block selection is not
     * inside an editable block. Deterministically return the caret to the END of the
     * first formerly-selected block so focus lands back in the editor (Notion's
     * Escape behaviour) — gating on `isSelectionExists` skipped it, because that flag
     * can be true for a stale, non-editable range.
     */
    if (fallbackBlock !== undefined) {
      Caret.setToBlock(fallbackBlock, Caret.positions.END);
    }
  }

  /**
   * Handle Tab key press for multi-select indent/outdent
   * @param event - keyboard event
   */
  private handleTab(event: KeyboardEvent): void {
    const { BlockSelection } = this.Blok;

    /**
     * Only handle Tab when blocks are selected (for multi-select indent)
     * Otherwise, let the default behavior handle it (e.g., toolbar navigation)
     */
    if (!BlockSelection.anyBlockSelected) {
      // Not prevented: the browser moves focus, so Shift+Tab goes back into the block.
      if (this.isTabAfterKeyLeftBlock(event)) {
        return;
      }

      this.handleDefault(event);

      return;
    }

    /**
     * Forward to BlockEvents to handle the multi-select indent/outdent.
     * BlockEvents.keydown will call preventDefault if needed.
     */
    this.Blok.BlockEvents.keydown(event);

    /**
     * When blocks are selected, always prevent default Tab behavior (focus navigation)
     * even if the indent operation couldn't be performed (e.g., mixed block types).
     * This ensures Tab doesn't unexpectedly move focus or trigger single-block indent.
     * We call preventDefault AFTER BlockEvents.keydown so that check for defaultPrevented passes.
     * We also stop propagation to prevent the event from reaching block-level handlers
     * (like ListItem's handleKeyDown) which might try to handle the Tab independently.
     */
    event.preventDefault();
    event.stopPropagation();
  }

  /** Tab from outside the editor while the current block is one a key just left. */
  private isTabAfterKeyLeftBlock(event: KeyboardEvent): boolean {
    const { currentBlock } = this.Blok.BlockManager;
    const target = event.target;
    const fromOutside = !(target instanceof Node) || this.wrapperElement?.contains(target) !== true;

    return fromOutside && currentBlock !== undefined && currentBlock === this.blockLeftByKey;
  }

  /**
   * Whether this editor handles a history key whose target is not inside
   * another editor. Focus on <body> goes to the editor used last.
   * @param target - the keydown target
   */
  private ownsHistoryKeyTarget(target: EventTarget | null): boolean {
    if (target instanceof Node && this.wrapperElement?.contains(target) === true) {
      return true;
    }

    // A host page's own editable keeps its native undo. Attribute form because jsdom has no isContentEditable.
    if (target instanceof Element && target.closest('[contenteditable]:not([contenteditable="false"])') !== null) {
      return false;
    }

    if (KeyboardController.enabled.size < 2) {
      return true;
    }

    return KeyboardController.lastActive === this;
  }

  /**
   * The browser's own undo (Edit menu, or a key Blok stood down on) would
   * rewind block DOM behind Blok's history. Run Blok's history instead.
   * @param event - a historyUndo / historyRedo beforeinput
   */
  private handleNativeHistory(event: InputEvent): void {
    const target = event.target;

    // A tool's own text field keeps its native undo.
    if (!(target instanceof Element) || isTextEntry(target) || isInsideKeyboardOwner(target)) {
      return;
    }

    const closestEditor = target.closest('[data-blok-testid="blok-editor"]');

    if (closestEditor !== null && closestEditor !== this.wrapperElement) {
      return;
    }

    event.preventDefault();

    // The browser's undo stack is page-wide: Cmd+Z in another editor's empty field lands here.
    const focusedEditor = document.activeElement?.closest('[data-blok-testid="blok-editor"]') ?? null;

    if (focusedEditor !== null && focusedEditor !== this.wrapperElement) {
      return;
    }

    if (this.Blok.DragManager.isDragging) {
      return;
    }

    this.runHistory(event.inputType === 'historyRedo' ? 'redo' : 'undo');
  }

  /**
   * Handle an undo, redo or blocked history key (see `historyKeyOf`).
   * @param event - keyboard event
   * @param history - what the key does to history
   */
  private handleHistoryKey(event: KeyboardEvent, history: HistoryKey): void {
    if (history === null) {
      return;
    }

    /**
     * Layer 18: block undo/redo while a drag is in progress.
     *
     * Regression: "wrong block dropped" family. `moveUndoStack` entries capture
     * `fromIndex`/`toIndex` at record time. Replaying them synchronously while
     * DragController still holds a live source/target reference mutates the
     * flat blocks array under the drag's feet — subsequent `handleDrop` then
     * operates on stale indices and silently drops an unrelated block.
     *
     * The Escape handler already guards on `DragManager.isDragging` (see
     * handleEscape above). Mirror that here: swallow the keystroke so the
     * drag completes cleanly, then the user can undo.
     *
     * A blocked key is swallowed the same way: its default could be the
     * browser's own undo, which would rewind block DOM behind Yjs.
     */
    if (history === 'blocked' || this.Blok.DragManager.isDragging) {
      event.preventDefault();
      event.stopPropagation();

      return;
    }

    if (event === this.lastHistoryEvent) {
      event.preventDefault();

      return;
    }
    this.lastHistoryEvent = event;

    event.preventDefault();
    event.stopPropagation();

    this.runHistory(history);
  }

  /**
   * Run one undo or redo for a user press and say what it did.
   * @param direction - which history to walk
   */
  private runHistory(direction: 'undo' | 'redo'): void {
    const { YjsManager } = this.Blok;
    const active = document.activeElement;
    const draft = active instanceof HTMLElement && this.wrapperElement?.contains(active) === true
      ? active.closest<HTMLElement>(`[${DATA_ATTR.draftField}]`)
      : null;

    if (draft === null) {
      this.applyHistory(direction);

      return;
    }
    // The field writes on blur: as its own step, so this press undoes the typing and not an older edit.
    YjsManager.beginGesture('discrete');
    draft.blur();
    YjsManager.onPendingBlockWritesSettled(() => {
      if (!this.isDisabled && !YjsManager.isDestroying) {
        this.applyHistory(direction);
      }
    });
  }

  /**
   * @param direction - which history to walk
   */
  private applyHistory(direction: 'undo' | 'redo'): void {
    const { YjsManager, I18n, Toolbar, BlockSelection } = this.Blok;

    // Notion closes the slash menu on undo and redo, and redo does not reopen it (U178).
    if (Toolbar.toolbox.opened) {
      Toolbar.toolbox.close();
    }

    const applied = direction === 'undo' ? YjsManager.undo(true) : YjsManager.redo();

    // Notion says "Nothing to undo" only with the caret in the page (RM8), not with blocks block-selected (U121).
    const caretInEditor = this.wrapperElement?.contains(window.getSelection()?.anchorNode ?? null) === true;

    if (!applied && direction === 'undo' && (BlockSelection.anyBlockSelected || !caretInEditor)) {
      return;
    }

    announceHistoryPress((key) => I18n.t(key), direction, applied);
  }

  /**
   * Handle default key behavior when no special keys are pressed
   * @param event - keyboard event
   */
  private handleDefault(event: KeyboardEvent): void {
    const { currentBlock } = this.Blok.BlockManager;
    const target = event.target;
    const isTargetElement = target instanceof HTMLElement;
    const keyDownOnBlok = isTargetElement ? target.closest('[data-blok-testid="blok-editor"]') : null;
    const isMetaKey = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;

    /**
     * Ignore keydowns from inside the BlockSettings popover (e.g., search input)
     * to prevent closing the popover when typing
     */
    if (isTargetElement && this.Blok.BlockSettings.contains(target)) {
      return;
    }

    /**
     * Handle navigation mode keys even when focus is outside the editor
     * Skip if event was already handled (e.g., by block holder listener)
     */
    if (this.Blok.BlockSelection.navigationModeEnabled && !event.defaultPrevented) {
      this.Blok.BlockEvents.keydown(event);
    }

    if (this.Blok.BlockSelection.navigationModeEnabled) {
      return;
    }

    /**
     * When some block is selected, but the caret is not set inside the blok, treat such keydowns as keydown on selected block.
     */
    if (currentBlock !== undefined && keyDownOnBlok === null) {
      this.Blok.BlockEvents.keydown(event);

      return;
    }

    /**
     * Ignore keydowns on blok and meta keys
     */
    if (keyDownOnBlok || (currentBlock && isMetaKey)) {
      return;
    }

    /**
     * Remove all highlights and remove caret
     */
    this.Blok.BlockManager.unsetCurrentBlock();

    /**
     * Close Toolbar
     */
    this.Blok.Toolbar.close();
  }
}
