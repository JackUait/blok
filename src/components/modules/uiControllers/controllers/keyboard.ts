import type { Block } from '../../../block';
import { SELF_PLACING_PARENTS } from '../../../../tools/nested-blocks';
import { createSelector, DATA_ATTR } from '../../../constants';
import { KEYBOARD_OWNER_QUESTION } from '../../../constants/data-attributes';
import { getUserOS, isIosDevice } from '../../../utils/browser';
import { deliverOnSubmit } from '../../../utils/on-submit';
import { getCaretOffset } from '../../../utils/caret/selection';
import { isEscapeConsumed, markEscapeConsumed } from '../../../utils/consumed-escape';
import { ancestorClaimsEscape } from '../../../utils/escape-claim';
import { runConvert } from '../../../utils/convert-refusal';
import { isToolConvertable } from '../../../utils/tools';
import { hasEscapeLayer } from '../../../utils/dismissable-layer';
import { announceHistoryPress } from '../../../utils/history-announcement';
import { historyKeyOf, type HistoryKey } from '../../../utils/history-keys';
import { isAskingBeforeDelete } from '../../../utils/delete-confirm';
import { PopoverRegistry } from '../../../utils/popover/popover-registry';
import { turnIntoShortcut, type TurnIntoTarget } from '../../blockEvents/composers/selection-format';
import { isInsideKeyboardOwner } from '../../blockEvents/utils/keyboard';
import { noteDeleteForNbsp } from '../../../utils/delete-boundary-nbsp';
import { KEYS_REQUIRING_CARET_CAPTURE } from '../constants';

import { Controller } from './_base';

/**
 * Input types that have no text undo of their own.
 */
const LONE_MODIFIER_KEYS = new Set(['Alt', 'Shift', 'Control', 'Meta']);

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

    const target = event.target;
    const owner = target instanceof Element ? target.closest(`[${DATA_ATTR.keyboardOwner}]`) : null;
    // An inert editor sits behind a modal dialog: undo would change a document the user cannot see.
    const isHidden = this.wrapperElement?.closest('[inert]') != null && owner?.getAttribute(DATA_ATTR.keyboardOwner) !== KEYBOARD_OWNER_QUESTION;

    if (event.defaultPrevented || this.isDisabled || isHidden) {
      return;
    }

    const closestEditor = target instanceof Element ? target.closest('[data-blok-testid="blok-editor"]') : null;

    if ((closestEditor !== null && closestEditor !== this.wrapperElement) || !this.ownsHistoryKeyTarget(target)) {
      return;
    }

    this.handleHistoryKey(event, historyKeyOf(event, shortcutLetter(event)));
  };

  private readonly markActiveHandler = (): void => {
    KeyboardController.lastActive = this;
  };

  /** Whether Control+Y on a Mac is still running its default action. */
  private yanking = false;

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

    // Control+Y is yank on a Mac. A browser that maps it to its own redo fires that in the key's default action.
    if (event.ctrlKey && key.toLowerCase() === 'y' && getUserOS().mac) {
      this.yanking = true;
      window.setTimeout(() => {
        this.yanking = false;
      });
    }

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
     * Every key on a block selection goes through one action table, whatever
     * made the selection (RULES K1). Capture phase, so no block's own keydown
     * runs it again.
     */
    if (this.Blok.BlockEvents.handleSelectionKey(event)) {
      return;
    }

    /**
     * "Turn into" and list shortcuts at a caret, from one table (turnIntoShortcut).
     * Matched on event.code because the shifted/option-modified `key` for a digit
     * is unreliable (Opt+1 = "¡"). Handled before the switch so the digit is
     * never inserted as text.
     */
    if (this.handleTurnInto(event)) {
      return;
    }

    switch (key) {
      case 'Enter':
        this.handleEnter(event);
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
   * Handle the "Turn into" shortcut (Cmd+Opt / Ctrl+Shift + digit) at a caret.
   * A block selection takes it earlier, in BlockEvents.handleSelectionKey.
   * @param event - keyboard event
   * @returns true when the shortcut was recognized and handled
   */
  private handleTurnInto(event: KeyboardEvent): boolean {
    const target = turnIntoShortcut(event, this.config.defaultBlock ?? 'paragraph');

    if (target === undefined) {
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

    // Converting into a tool that cannot import text (the page tool today) removes the block.
    const targetTool = this.Blok.Tools.blockTools.get(target.tool);

    if (targetTool === undefined || !isToolConvertable(targetTool, 'import')) {
      return true;
    }

    // Dedupe a single physical keypress that emits duplicate keydown events.
    const now = Date.now();

    if (event.code === this.lastTurnIntoCode && now - this.lastTurnIntoTime < 50) {
      return true;
    }
    this.lastTurnIntoTime = now;
    this.lastTurnIntoCode = event.code;

    void this.turnBlockInto(block, target);

    return true;
  }

  /**
   * Convert the given block to the target type and restore the caret.
   * Wrapped in stopCapturing() so the conversion is its own undo step (mirrors
   * the markdown shortcut conversions).
   * @param block - block to convert
   * @param target - tool and data to convert to
   */
  private async turnBlockInto(block: Block, target: TurnIntoTarget): Promise<void> {
    const { BlockManager, Caret, YjsManager } = this.Blok;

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
      () => BlockManager.convert(block, target.tool, target.data)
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
    const { BlockManager } = this.Blok;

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

    // A block selection's Enter is its action table's (handleSelectionKey).
    const hasPointerToBlock = BlockManager.currentBlockIndex >= 0;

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
      const newBlock = this.insertAfterCurrent();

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
   * Adds an empty line after the current block and its children, under the
   * same parent. A table or database places its children itself.
   */
  private insertAfterCurrent(): Block {
    const { BlockManager } = this.Blok;
    const { currentBlock } = BlockManager;
    const parent = typeof currentBlock?.parentId === 'string' ? BlockManager.getBlockById(currentBlock.parentId) : undefined;

    if (currentBlock === undefined || SELF_PLACING_PARENTS.has(parent?.name ?? '')) {
      return BlockManager.insert();
    }

    return BlockManager.insert({ placement: { parentId: parent?.id ?? null, afterId: currentBlock.id } });
  }

  /**
   * Handle Escape key press
   * If some of Toolbar components are opened, then close it otherwise close Toolbar.
   * If focus is in editor content and no toolbars are open, enable navigation mode.
   * @param event - escape keydown event
   */
  private handleEscape(event: KeyboardEvent): void {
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

    // A block selection's Escape is its action table's (handleSelectionKey, RULES E27).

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
    if (this.Blok.Find?.isOpen) {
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
    if (this.Blok.CrossBlockSelection?.selectBlocksOfTextSelection?.()) {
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

      if (!ancestorClaimsEscape(this.Blok.BlockManager, event)) {
        this.Blok.BlockSelection.enableNavigationMode();
      }

      return;
    }

    this.Blok.Toolbar.close();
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

    if (this.Blok.DragManager.isDragging || this.yanking) {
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
     * A blocked key is swallowed: its default could be the browser's own
     * undo, which would rewind block DOM behind Yjs.
     */
    if (history === 'blocked') {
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

    // Notion runs undo and redo under a held drag, and the drag goes on. The
    // step may move or remove the target, so the drag finds it again: a drop
    // on the old one would land at a stale place.
    if (this.Blok.DragManager.isDragging) {
      this.Blok.DragManager.retarget();
    }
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

    if (applied) {
      Toolbar.hideUntilPointerMoves();
    }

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

    // A modifier held alone (Alt for a copy-drag) must keep the hovered handle.
    if (LONE_MODIFIER_KEYS.has(event.key)) {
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
