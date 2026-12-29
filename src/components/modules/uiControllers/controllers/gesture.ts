import type { Block } from '../../../block';
import type { GestureKind } from '../../yjs/undo-history';
import { DATA_ATTR } from '../../../constants';
import { isCaretAtEndOfInput, isCaretAtStartOfInput } from '../../../utils/caret/boundaries';
import { isPasteContinuation, LATE_PASTE_EVENT } from '../../../utils/paste-continuation';
import { matchesShortcut } from '../../../utils/shortcut';

import { Controller } from './_base';

/** Keys that neither edit nor act: they never start a gesture. */
const PASSIVE_KEYS = new Set([
  'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn', 'Process', 'Dead', 'Unidentified',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown',
]);

/** Named keys that edit text; see `isEditKey`. */
const EDIT_KEYS = new Set(['Tab', 'Enter', 'Backspace', 'Delete']);

/** What any edit of a person starts with. `input` alone comes from extensions, `click` alone from assistive tools. */
const EDIT_STARTS = ['keydown', 'beforeinput', 'pointerdown', 'click', 'paste', 'cut', 'drop', 'compositionstart', 'input'];

/** Input types that continue a typing run; `historyUndo`/`historyRedo` are left to the keyboard router. */
const TYPING_INPUT_TYPES = new Set(['insertText', 'insertReplacementText', 'insertLineBreak', 'deleteContentBackward', 'deleteContentForward']);
const IGNORED_INPUT_TYPES = new Set(['insertCompositionText', 'historyUndo', 'historyRedo']);

/** The browser's own edits for a text drop; it fires them in the drop's task. */
const DROP_INPUT_TYPES = new Set(['deleteByDrag', 'insertFromDrop']);

/** What a person's edit can start with. */
const TOUCH_EVENTS = ['keydown', 'beforeinput', 'pointerdown', 'paste', 'cut', 'drop', 'compositionstart', 'input'];

/**
 * Tells the undo history where each user gesture starts. A gesture start is
 * the only thing that closes an undo step and the moment its caret-before is
 * taken, before any handler moves the caret.
 *
 * Listens on the window in the capture phase: the inline toolbar and the
 * block menus are mounted outside the editor, and window capture runs before
 * every document listener, whatever its registration order. The inline tools'
 * shortcut manager is a page-level singleton that swallows Cmd+B on the
 * document, and it registers before every editor but the first.
 */
export class GestureController extends Controller {
  private wrapperElement: HTMLElement | null = null;

  /** Whether this controller holds the step open for a pointer press. */
  private pointerHeld = false;

  /** Whether this controller holds the step open for an IME composition. */
  private composing = false;

  /** Whether a drop on this editor opened a step in the current task. */
  private dropOpen = false;

  /** Before the editor is ready only touched blocks are watched, so this must run before the edit. */
  private readonly touchHandler = (event: Event): void => {
    const { ModificationsObserver } = this.Blok;

    if (!ModificationsObserver.awaitsTouches || !(event.target instanceof Node)) {
      return;
    }

    if (this.owns(event) || this.ownsNavigationKey(event) || this.inBlockMenu(event.target)) {
      // An extension may change the text and send only `input`, after the change.
      ModificationsObserver.noteTouch(event.target, { changed: event.type === 'input' });
    }
  };

  /** Never add a check for a kind of edit here: one it misses is no undo step in the frame after an undo. */
  private readonly editStartHandler = (event: Event): void => {
    if (event instanceof KeyboardEvent && PASSIVE_KEYS.has(event.key ?? '')) {
      return;
    }
    if (this.owns(event) || this.inBlockMenu(event.target) || (event instanceof KeyboardEvent && this.ownsNavigationKey(event)) || this.isToolboxOpen()) {
      this.Blok.BlockManager.noteUserAct(event.target);
    }
  };

  private readonly keydownHandler = (event: Event): void => {
    if (!(event instanceof KeyboardEvent) || event.isComposing || this.menuHoldsStep() || !(this.owns(event) || this.ownsNavigationKey(event) || this.ownsMenuPick(event))) {
      return;
    }

    const kind = this.keyKind(event);

    if (kind !== null) {
      this.begin(kind);
    }

    if (this.isEditKey(event) && event.target instanceof Node) {
      this.Blok.BlockManager.noteUserInput(event.target);
    }
  };

  private readonly beforeinputHandler = (event: Event): void => {
    if (!(event instanceof InputEvent) || event.isComposing || IGNORED_INPUT_TYPES.has(event.inputType) || this.menuHoldsStep() || !this.owns(event)) {
      return;
    }

    // The delete in the source and the insert in the target join the drop's
    // step. A new gesture here would close the step holding the delete.
    if (this.dropOpen && DROP_INPUT_TYPES.has(event.inputType)) {
      return;
    }

    this.begin(TYPING_INPUT_TYPES.has(event.inputType) ? 'typing' : 'discrete');
  };

  private readonly discreteHandler = (event: Event): void => {
    if (this.owns(event) && !isPasteContinuation(event)) {
      this.begin('discrete');
    }
  };

  private readonly dropHandler = (event: Event): void => {
    if (!this.owns(event)) {
      return;
    }

    this.begin('discrete');
    this.dropOpen = true;
    // The browser's drop edits run in this same task.
    setTimeout(() => {
      this.dropOpen = false;
    }, 0);
  };

  private readonly pointerdownHandler = (event: Event): void => {
    const insideMenu = this.menuHoldsStep() && event.target instanceof Element && event.target.closest('[data-blok-popover]') !== null;

    if (insideMenu || !(this.owns(event) || this.inBlockMenu(event.target))) {
      return;
    }

    this.begin('discrete');

    // A drag inside the editor may pause longer than the capture timeout.
    // Only the main button drags; a right press opens a context menu, which
    // on macOS takes its pointerup and would leave the hold on.
    const drags = !(event instanceof MouseEvent) || event.button === 0;

    if (drags && !this.pointerHeld && this.isInsideWrapper(event.target)) {
      this.pointerHeld = true;
      this.Blok.YjsManager.holdCapture();
    }
  };

  private readonly pointerReleaseHandler = (): void => {
    if (this.pointerHeld) {
      this.pointerHeld = false;
      this.Blok.YjsManager.releaseCapture();
    }
  };

  private readonly compositionstartHandler = (event: Event): void => {
    if (this.composing || !this.owns(event)) {
      return;
    }

    this.begin('typing');
    // The user may pause over the candidate list; the composition stays one step.
    this.composing = true;
    this.Blok.YjsManager.holdCapture();
  };

  private readonly compositionendHandler = (): void => {
    if (this.composing) {
      this.composing = false;
      this.Blok.YjsManager.releaseCapture();
    }
  };

  /**
   * Start a gesture. An edit still held from the last key (one made in the
   * frame after an undo) belongs to the step this gesture closes, so it lands first.
   * @param kind - see `UndoHistory.beginGesture`
   */
  private begin(kind: GestureKind): void {
    this.Blok.BlockManager.landHeldUserEdits();
    this.Blok.YjsManager.beginGesture(kind);
  }

  /**
   * Set the editor wrapper element
   * @param element - the editor wrapper
   */
  public setWrapperElement(element: HTMLElement): void {
    this.wrapperElement = element;
  }

  /**
   * Start listening for gesture starts
   */
  public override enable(): void {
    const on = this.readOnlyMutableListeners.on;

    TOUCH_EVENTS.forEach((type) => on(window, type, this.touchHandler, true));
    EDIT_STARTS.forEach((type) => on(window, type, this.editStartHandler, true));
    on(window, 'keydown', this.keydownHandler, true);
    on(window, 'beforeinput', this.beforeinputHandler, true);
    on(window, 'pointerdown', this.pointerdownHandler, true);
    on(window, 'paste', this.discreteHandler, true);
    on(window, LATE_PASTE_EVENT, this.discreteHandler, true);
    on(window, 'cut', this.discreteHandler, true);
    on(window, 'drop', this.dropHandler, true);
    on(window, 'compositionstart', this.compositionstartHandler, true);
    on(window, 'compositionend', this.compositionendHandler, true);
    on(window, 'pointerup', this.pointerReleaseHandler, true);
    on(window, 'pointercancel', this.pointerReleaseHandler, true);
    // Ctrl+click on macOS is a main-button press that opens a context menu.
    on(window, 'contextmenu', this.pointerReleaseHandler, true);
    on(window, 'blur', this.pointerReleaseHandler);
    on(window, 'blur', this.compositionendHandler);
  }

  /**
   * Stop listening and release any hold
   */
  public override disable(): void {
    this.pointerReleaseHandler();
    this.compositionendHandler();
    super.disable();
  }

  /**
   * Classify a key press
   * @param event - the keydown
   * @returns the gesture kind, or null for a key that starts no gesture
   */
  /**
   * A mark shortcut (code, underline...) at a collapsed caret in text. It
   * writes a placeholder that the next typed text fills, so it types: the
   * placeholder and that text are one step. Bold and italic write nothing
   * here (the browser keeps them pending), and a caret tool opens a menu.
   * @param event - the keydown
   * @returns true when the key toggles a mark at the caret
   */
  private isCaretMarkToggle(event: KeyboardEvent): boolean {
    const selection = window.getSelection();

    if (selection === null || selection.rangeCount === 0 || !selection.getRangeAt(0).collapsed || this.caretInput() === null) {
      return false;
    }

    return Array.from(this.Blok.Tools.inlineTools.values()).some((tool) => {
      const shortcut = tool.shortcut;

      return shortcut !== undefined && !tool.nativeCaretShortcut && !tool.allowCaretShortcut && matchesShortcut(shortcut, event);
    });
  }

  private keyKind(event: KeyboardEvent): GestureKind | null {
    const key = event.key ?? '';

    if (PASSIVE_KEYS.has(key)) {
      return null;
    }

    if (this.Blok.BlockSelection.anyBlockSelected) {
      return 'discrete';
    }

    if (event.ctrlKey || event.metaKey) {
      return this.isCaretMarkToggle(event) ? 'typing' : 'discrete';
    }

    if (key.length === 1) {
      return 'typing';
    }

    // Deleting inside the text types; deleting across the edge merges blocks.
    const input = this.caretInput();

    if (key === 'Backspace' && input !== null) {
      return isCaretAtStartOfInput(input) ? 'merge' : 'typing';
    }

    if (key === 'Delete' && input !== null && !isCaretAtEndOfInput(input)) {
      return 'typing';
    }

    if (key === 'Enter' && input !== null && !event.altKey) {
      return this.enterKind(event);
    }

    return 'discrete';
  }

  /**
   * A key that edits text. A tool that handles it itself (Tab in code) fires
   * no beforeinput, so this mark is what tells its DOM change from an undo's
   * rewrite in the frame after the undo; without it the change lands
   * untracked. It must run before the tool's listener. Never a shortcut:
   * a marked Cmd+Z would make the undo's own rewrite a new step.
   * @param event - the keydown
   */
  private isEditKey(event: KeyboardEvent): boolean {
    const key = event.key ?? '';

    if (event.ctrlKey || event.metaKey || event.altKey) {
      return false;
    }

    return key.length === 1 || EDIT_KEYS.has(key);
  }

  /**
   * Enter with a collapsed caret in a block input. In code it types a newline
   * (Notion U153); elsewhere Shift+Enter types a soft break (U032) and Enter
   * splits the block.
   * @param event - the keydown
   */
  private enterKind(event: KeyboardEvent): GestureKind {
    const lineBreaks = this.caretBlock()?.tool.isLineBreaksEnabled === true;

    if (lineBreaks) {
      return event.shiftKey ? 'discrete' : 'typing';
    }

    return event.shiftKey ? 'typing' : 'split';
  }

  /**
   * The block holding a collapsed caret, or undefined
   */
  private caretBlock(): Block | undefined {
    const selection = window.getSelection();

    if (selection === null || !selection.isCollapsed || selection.anchorNode === null) {
      return undefined;
    }

    return this.Blok.BlockManager.getBlockByChildNode(selection.anchorNode);
  }

  /**
   * The input holding a collapsed caret, or null
   */
  private caretInput(): HTMLElement | null {
    const anchor = window.getSelection()?.anchorNode ?? null;

    return this.caretBlock()?.inputs.find((input) => input.contains(anchor)) ?? null;
  }

  /**
   * While the block menu is open, its search typing and its pick continue the
   * step that opened it (the "/" or the plus button).
   */
  private isToolboxOpen(): boolean {
    return this.wrapperElement?.hasAttribute(DATA_ATTR.toolboxOpened) === true;
  }

  /**
   * The open block menu, or a menu session that holds the step
   * (`YjsManager.holdStep`): a "/" pick still waiting on its picker, an
   * equation menu that already made its chip.
   */
  private menuHoldsStep(): boolean {
    return this.isToolboxOpen() || this.Blok.YjsManager.stepHeld;
  }

  /**
   * Whether the gesture belongs to this editor: its target is inside the
   * editor, or the caret is (for the toolbar and menus mounted on the body).
   * A target in a nested editor is that editor's, wherever the caret is.
   * @param event - the event that starts the gesture
   */
  private owns(event: Event): boolean {
    if (event.target instanceof Node && this.wrapperElement?.contains(event.target) === true) {
      return this.isInsideWrapper(event.target);
    }

    const anchor = window.getSelection()?.anchorNode ?? null;

    return (anchor !== null && this.isInsideWrapper(anchor)) || this.isInsideOutsideTitle(event.target);
  }

  /**
   * The page title can be mounted outside the wrapper (`pageTitle.holder`).
   * Without its own gesture, a title step takes its caret-before after the edit.
   * @param target - the event target
   */
  private isInsideOutsideTitle(target: EventTarget | null): boolean {
    const title = this.Blok.PageTitle?.titleElement ?? null;

    return title !== null && target instanceof Node && title.contains(target) && this.wrapperElement?.contains(title) !== true;
  }

  /**
   * In navigation mode focus sits on the page body with no caret, and the keys
   * act on this editor's selected blocks. Only a key aimed at the body: one
   * typed into a menu field must not close the step, nor may a click.
   * @param event - the keydown
   */
  private ownsNavigationKey(event: Event): boolean {
    return event.target === document.body && this.Blok.BlockSelection.anyBlockSelected;
  }

  /**
   * The block menu is mounted on the body and its block is selected, so the
   * caret is not in the editor. A pick there must still start the step, or
   * its caret-before is the caret from before the menu opened.
   * @param target - the event target
   */
  private inBlockMenu(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && this.Blok.BlockSettings.contains(target);
  }

  /**
   * A key that picks in the block menu. A letter typed into its search does not.
   * @param event - the keydown
   */
  private ownsMenuPick(event: KeyboardEvent): boolean {
    return (event.key ?? '').length > 1 && this.inBlockMenu(event.target);
  }

  /**
   * A node inside another editor nested in this one (a database card page)
   * belongs to that editor: its gestures must not close this editor's step.
   * @param target - an event target or node
   */
  private isInsideWrapper(target: EventTarget | null): boolean {
    if (!(target instanceof Node) || this.wrapperElement === null || !this.wrapperElement.contains(target)) {
      return false;
    }

    const element = target instanceof Element ? target : target.parentElement;

    return element?.closest(`[${DATA_ATTR.editor}]`) === this.wrapperElement;
  }
}
