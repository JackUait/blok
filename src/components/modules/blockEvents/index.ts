/**
 * Contains keyboard and mouse events bound on each Block by Block Manager
 */
import type { ModuleConfig } from '../../../types-internal/module-config';
import { Module } from '../../__module';
import { Dom as $ } from '../../dom';
import { keyCodes } from '../../utils';
import { isInlineEmojiEnabled } from '../../utils/emoji/inline-emoji-config';

import { BlockSelectionKeys } from './composers/blockSelectionKeys';
import { EmojiTrigger } from './composers/emojiTrigger';
import { KeyboardNavigation } from './composers/keyboardNavigation';
import { MarkdownShortcuts } from './composers/markdownShortcuts';
import { NavigationMode } from './composers/navigationMode';
import { PageReferenceTrigger } from './composers/pageReferenceTrigger';
import { horizontalArrowIntent, isPrintableKeyEvent, isFocusedControl, isInsideKeyboardOwner, keyCodeFromEvent } from './utils/keyboard';
import { isTextLikeBlock } from './utils/text-like-block';
import { restoreDeletedBoundarySpace } from '../../utils/delete-boundary-nbsp';
import { isModKey } from '../../utils/mod-key';

/**
 * The text of `fragment`'s last line. A <br> is a line break, which
 * Range.toString() drops.
 * @param fragment - the content before the caret
 */
const textOnCaretLine = (fragment: DocumentFragment): string => {
  const breaks = fragment.querySelectorAll('br');
  const lastBreak = breaks.item(breaks.length - 1);

  if (lastBreak === null) {
    return fragment.textContent ?? '';
  }

  const line = document.createRange();

  line.setStartAfter(lastBreak);
  line.setEnd(fragment, fragment.childNodes.length);

  return line.toString();
};

/**
 * All keydowns on Block
 * @param {KeyboardEvent} event - keydown
 */
export class BlockEvents extends Module {
  /**
   * Lazy-loaded composer instances
   */
  private _navigationMode?: NavigationMode;
  private _markdownShortcuts?: MarkdownShortcuts;
  private _blockSelectionKeys?: BlockSelectionKeys;
  private _keyboardNavigation?: KeyboardNavigation;
  private _emojiTrigger?: EmojiTrigger;
  private _pageReferenceTrigger?: PageReferenceTrigger;

  /** The last key pressed since the last input. A tool may stop its keydown, so it is read in the capture phase. */
  private lastKey: string | null = null;

  /** A "/" that came as text, with no key, is about to land where the menu opens. */
  private slashTextComing = false;

  constructor(options: ModuleConfig) {
    super(options);

    this.listeners.on(document, 'keydown', (event) => {
      this.lastKey = event instanceof KeyboardEvent ? event.key : null;
    }, true);
    this.listeners.on(document, 'beforeinput', (event) => {
      if (event instanceof InputEvent) {
        this.beforeTextInput(event);
      }
    });
  }

  /**
   * Get the NavigationMode composer instance
   */
  private get navigationMode(): NavigationMode {
    if (!this._navigationMode) {
      this._navigationMode = new NavigationMode(this.Blok);
    }
    return this._navigationMode;
  }

  /**
   * Get the MarkdownShortcuts composer instance
   */
  private get markdownShortcuts(): MarkdownShortcuts {
    if (!this._markdownShortcuts) {
      this._markdownShortcuts = new MarkdownShortcuts(this.Blok);
    }
    return this._markdownShortcuts;
  }

  /**
   * Get the EmojiTrigger composer instance. Public: KeyboardController's
   * capture-phase Escape handler reads `emojiTrigger.opened` and calls
   * `close()` directly (see keyboard.ts) — the same pattern it already uses
   * for `Toolbar.toolbox`.
   */
  public get emojiTrigger(): EmojiTrigger {
    if (!this._emojiTrigger) {
      this._emojiTrigger = new EmojiTrigger(this.Blok);
    }
    return this._emojiTrigger;
  }

  public get pageReferenceTrigger(): PageReferenceTrigger {
    if (!this._pageReferenceTrigger) {
      this._pageReferenceTrigger = new PageReferenceTrigger(this.Blok);
    }
    return this._pageReferenceTrigger;
  }

  /**
   * Get the BlockSelectionKeys composer instance
   */
  private get blockSelectionKeys(): BlockSelectionKeys {
    if (!this._blockSelectionKeys) {
      this._blockSelectionKeys = new BlockSelectionKeys(this.Blok, (event) => this.extendBlockSelection(event));
    }
    return this._blockSelectionKeys;
  }

  /** The shell's own keys for a block selection, which it used while the page was read. */
  public shareSelectionKeys(keys: BlockSelectionKeys): void {
    this._blockSelectionKeys = keys;
  }

  /**
   * Get the KeyboardNavigation composer instance
   */
  private get keyboardNavigation(): KeyboardNavigation {
    if (!this._keyboardNavigation) {
      this._keyboardNavigation = new KeyboardNavigation(
        this.Blok,
        () => this.config.onEnter,
        () => this.config.onSubmit
      );
    }
    return this._keyboardNavigation;
  }

  /**
   * All keydowns on Block
   * @param {KeyboardEvent} event - keydown
   */
  public keydown(event: KeyboardEvent): void {
    /**
     * A Tool can claim the whole keyboard for a subtree it renders (a field with
     * its own Tab/Escape/arrow semantics) by marking it
     * `data-blok-keyboard-owner`. Blok's block-level pipeline stands down
     * entirely there — see the attribute's note in constants/data-attributes.
     * Checked before ANY handler so navigation mode, the structural keys, "/",
     * the block shortcuts and the caret navigation are all skipped in one place.
     */
    if (isInsideKeyboardOwner(event.target)) {
      return;
    }

    /**
     * The emoji menu owns Escape/ArrowUp/ArrowDown/Home/End/Enter/Tab while it
     * is open. This must run before navigationMode.handleEscape below — that
     * handler has no knowledge of the emoji menu, so an unclaimed Escape would
     * enter block navigation mode instead of closing the menu.
     */
    if (this.emojiTrigger.opened && this.emojiTrigger.handleKeydown(event)) {
      return;
    }
    if (this.pageReferenceTrigger.opened) {
      const handled = this.pageReferenceTrigger.handleKeydown(event);

      // Tab keeps its browser default, not block indentation.
      if (handled || event.key === 'Tab') {
        return;
      }
    }

    // The editor-wide keydown runs this first; a block's own keydown can come alone (a tool re-dispatching).
    if (this.blockSelectionKeys.dispatch(event)) {
      return;
    }

    /**
     * Handle Escape key to enable navigation mode
     */
    if (this.navigationMode.handleEscape(event)) {
      return;
    }

    /**
     * A cross-block TEXT selection spans two editing hosts, which no engine will
     * edit natively — the keystroke has to replace the range itself. Checked
     * before beforeKeydownProcessing so the printable-key path here wins over the
     * block-selection one, which reads a different selection unit entirely.
     */
    if (this.blockSelectionKeys.handleTextSelectionEditKey(event)) {
      return;
    }

    /**
     * Run common method for all keydown events
     */
    this.beforeKeydownProcessing(event);

    if (this.blockSelectionKeys.handleDeletion(event)) {
      return;
    }

    /**
     * If event was already handled by something (e.g. tool), we should not handle it
     */
    if (event.defaultPrevented) {
      return;
    }

    const keyCode = keyCodeFromEvent(event);

    /**
     * Eagerly resolve currentBlock from the event target for keys that mutate
     * block structure (Enter split, Backspace/Delete merge). The debounced
     * selectionchange handler (180ms) may not have fired yet when the caret was
     * set programmatically (e.g. inside a column), leaving currentBlock
     * undefined — the handlers would then bail before preventDefault and the
     * browser would perform a destructive native edit. Mirrors slashPressed.
     */
    if (
      (keyCode === keyCodes.ENTER || keyCode === keyCodes.BACKSPACE || keyCode === keyCodes.DELETE) &&
      event.target instanceof Node
    ) {
      this.Blok.BlockManager.setCurrentBlockByChildNode(event.target);
    }

    /**
     * A native form control a tool renders (<input>, <textarea>) owns its own
     * keyboard — the block's structural keys are not ours to claim there. Blok's
     * Enter/Backspace/Delete handling is contenteditable-shaped: it would insert a
     * paragraph beside the block, run the merge/remove cascade against the previous
     * block, or (mid-field) split the block and truncate `input.value` into a new
     * one — all while preventDefault() swallows the keystroke the field expected.
     * "/" would likewise open the toolbox instead of typing a slash.
     *
     * A focused button, link, select or other non-text control owns the same keys:
     * Enter must reach it so the browser clicks it.
     *
     * Everything else stays handled: Escape (navigation mode), arrows, Tab and the
     * Cmd shortcuts are how a user leaves a field, not how they edit inside one.
     */
    const isInNativeControl = $.isNativeInput(event.target) || isFocusedControl(event.target);

    /**
     * Fire keydown processor by normalized keyboard code
     */
    switch (keyCode) {
      case keyCodes.BACKSPACE:
        if (isInNativeControl) {
          break;
        }
        this.keyboardNavigation.handleBackspace(event);
        break;

      case keyCodes.DELETE:
        if (isInNativeControl) {
          break;
        }
        this.keyboardNavigation.handleDelete(event);
        break;

      case keyCodes.ENTER:
        if (isInNativeControl) {
          break;
        }
        this.keyboardNavigation.handleEnter(event);
        break;

      case keyCodes.DOWN:
        this.keyboardNavigation.handleArrowRightAndDown(event);
        break;

      case keyCodes.UP:
        this.keyboardNavigation.handleArrowLeftAndUp(event);
        break;

      case keyCodes.RIGHT:
      case keyCodes.LEFT:
        if (horizontalArrowIntent(event, this.Blok.UI.nodes.wrapper) === 'forward') {
          this.keyboardNavigation.handleArrowRightAndDown(event);
        } else {
          this.keyboardNavigation.handleArrowLeftAndUp(event);
        }
        break;

      case keyCodes.TAB:
        if (this.blockSelectionKeys.handleIndent(event)) {
          return;
        }
        this.keyboardNavigation.handleTab(event);
        break;

      case null:
        break; // Unknown key code, skip handling
    }

    /**
     * Home/End move the caret horizontally to the line start/end via the
     * browser's native handling. Like ArrowLeft/Right, a horizontal move must
     * reset the sticky vertical goal column so the next ArrowUp/Down aims at the
     * caret's new X instead of a stale column captured by an earlier move.
     */
    if (event.key === 'Home' || event.key === 'End') {
      this.Blok.Caret.resetGoalColumn();
    }

    this.keyboardNavigation.handleShiftLineBoundary(event);

    /**
     * We check for "key" here since on different keyboard layouts "/" can be typed as "Shift + 7" etc
     * @todo probably using "beforeInput" event would be better here
     */
    if (event.key === '/' && !event.ctrlKey && !event.metaKey && !isInNativeControl) {
      this.slashPressed(event);
    }

    /**
     * If user pressed "Cmd + /" ("Ctrl + /" outside a Mac) — open Block Settings
     * We check for "code" here since on different keyboard layouts there can be different keys in place of Slash.
     */
    if (event.code === 'Slash' && isModKey(event)) {
      event.preventDefault();
      this.commandSlashPressed();
    }

    // Cmd+Shift+P opens "Move to" (RULES K41); with no page to move to, the browser keeps the key.
    if (event.code === 'KeyP' && isModKey(event) && event.shiftKey && !event.altKey && this.Blok.BlockSettings.openMoveTo()) {
      event.preventDefault();
    }

    /**
     * Shift+F10 opens the block context menu (Block Settings) for the current
     * block — the standard keyboard equivalent of a right-click. A keyboard-only
     * path to the block menu that never depends on the hover-driven settings
     * toggler.
     */
    if (event.key === 'F10' && event.shiftKey) {
      event.preventDefault();
      this.contextMenuKeyPressed(event);
    }
  }

  /**
   * Key up on Block:
   * - shows Inline Toolbar if something selected
   * - shows conversion toolbar with 85% of block selection
   * @param {KeyboardEvent} event - keyup event
   */
  public keyup(event: KeyboardEvent): void {
    /**
     * If shift key was pressed some special shortcut is used (eg. cross block selection via shift + arrows)
     */
    if (event.shiftKey) {
      return;
    }

    /**
     * Check if blok is empty on each keyup and add special css class to wrapper
     */
    this.Blok.UI.checkEmptiness();
  }

  /**
   * Input event handler for Block
   * Detects markdown-like shortcuts for auto-converting to lists or headers
   * @param {InputEvent} event - input event
   */
  public input(event: InputEvent): void {
    /**
     * Same stand-down as keydown: inside a `data-blok-keyboard-owner` subtree the
     * Tool owns typing too, so the markdown auto-convert must not read "# " typed
     * into a Tool's field as a request to turn the surrounding BLOCK into a
     * heading.
     */
    if (isInsideKeyboardOwner(event.target)) {
      return;
    }

    /**
     * Ensure currentBlock is set from the input target.
     * The debounced selectionchange handler may not have fired yet,
     * leaving currentBlock undefined for blocks inside table cells.
     */
    if (event.target instanceof Node) {
      this.Blok.BlockManager.setCurrentBlockByChildNode(event.target);
    }

    // Before the triggers below read the text.
    if (event.target instanceof HTMLElement) {
      restoreDeletedBoundarySpace(event, event.target);
    }

    /**
     * Typing starts a fresh vertical-navigation column: the next ArrowUp/Down
     * should aim at the caret's new X, not a stale goal column from earlier.
     */
    this.Blok.Caret.resetGoalColumn();

    if (this.slashTextComing) {
      this.slashTextComing = false;
      this.openToolboxAtSlash();

      return;
    }

    /**
     * Markdown shortcuts first: a markdown conversion rewrites the block, and
     * an emoji span resolved against the pre-conversion text would be stale.
     */
    this.markdownShortcuts.handleInput(event);

    if (isInlineEmojiEnabled(this.config)) {
      void this.emojiTrigger.handleInput(event);
    }
    void this.pageReferenceTrigger.handleInput(event);
  }

  /**
   * The end of composed text. The triggers skip text that is still composed,
   * and no input event follows, so its last character is read here.
   * @param event - compositionend event
   */
  public compositionend(event: CompositionEvent): void {
    const { target } = event;
    const typed = event.data.slice(-1);

    if (typed === '' || !(target instanceof HTMLElement) || isInsideKeyboardOwner(target) || $.isNativeInput(target)) {
      return;
    }

    this.Blok.BlockManager.setCurrentBlockByChildNode(target);

    if (typed === '/' && this.slashOpensToolbox(target, typed)) {
      this.openToolboxAtSlash();

      return;
    }

    const asTyped = new InputEvent('input', { inputType: 'insertText', data: typed });

    Object.defineProperty(asTyped, 'target', { value: target });
    this.markdownShortcuts.handleInput(asTyped);
    if (isInlineEmojiEnabled(this.config)) {
      void this.emojiTrigger.handleInput(asTyped);
    }
    void this.pageReferenceTrigger.handleInput(asTyped);
  }

  /**
   * On-screen keyboards send "/" as text, with no key to read. The step is
   * split here, before the "/" is in the text, as `slashPressed` does.
   * @param event - beforeinput event
   */
  private beforeTextInput(event: InputEvent): void {
    const byKey = this.lastKey === '/';

    this.lastKey = null;
    this.slashTextComing = event.data === '/' && event.inputType === 'insertText' && !event.isComposing && !byKey &&
      !event.defaultPrevented && this.slashOpensToolbox(event.target);

    if (this.slashTextComing) {
      this.Blok.YjsManager.startSubStep();
    }
  }

  /**
   * Copying selected blocks
   * Before putting to the clipboard we sanitize all blocks and then copy to the clipboard
   * @param {ClipboardEvent} event - clipboard event
   */
  public handleCommandC(event: ClipboardEvent): void {
    this.blockSelectionKeys.handleCopy(event);
  }

  /**
   * Shift+Up/Down on a block selection: grow or shrink it through the
   * caret-navigation path, which holds the table-cell guard.
   * @param event - the Shift+Arrow keydown
   */
  public extendBlockSelection(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      this.keyboardNavigation.handleArrowRightAndDown(event);
    } else {
      this.keyboardNavigation.handleArrowLeftAndUp(event);
    }
  }

  /**
   * A key on a block selection, through its one action table (RULES K1).
   * @param event - keydown
   * @returns true when an action took the key
   */
  public handleSelectionKey(event: KeyboardEvent): boolean {
    return this.blockSelectionKeys.dispatch(event);
  }

  /**
   * Copy and Delete selected Blocks
   * @param {ClipboardEvent} event - clipboard event
   */
  public handleCommandX(event: ClipboardEvent): void {
    this.blockSelectionKeys.handleCut(event);
  }

  /**
   * Delete a cross-block TEXT selection so an incoming paste replaces exactly the
   * selected characters. No-op when the selection is not cross-block — a
   * single-block range is the Paste module's own business.
   * @returns true when a selection was deleted
   */
  public async clearCrossBlockTextSelectionForPaste(): Promise<boolean> {
    const selection = this.Blok.CrossBlockSelection.textSelection;

    if (selection === null) {
      return false;
    }

    await this.blockSelectionKeys.replaceCrossBlockTextSelection(selection);

    return true;
  }

  /**
   * Fires on keydown before event processing
   * @param {KeyboardEvent} event - keydown
   */
  public beforeKeydownProcessing(event: KeyboardEvent): void {
    /**
     * Do not close Toolbox on Tabs or on Enter with opened Toolbox
     */
    if (!this.needToolbarClosing(event)) {
      return;
    }

    /**
     * When user types something, clear block highlighting.
     * The toolbar stays visible — it should persist during typing.
     */
    if (!isPrintableKeyEvent(event)) {
      return;
    }

    /**
     * Allow to use shortcuts with selected blocks
     * @type {boolean}
     */
    const isShortcut = event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;

    if (isShortcut) {
      return;
    }

    this.Blok.BlockSelection.clearSelection(event);
  }

  /**
   * '/' + 'command' keydown inside a Block
   */
  private commandSlashPressed(): void {
    if (this.Blok.BlockSelection.selectedBlocks.length > 1) {
      this.activateBlockSettingsForMultipleBlocks();

      return;
    }

    this.activateBlockSettings();
  }

  /**
   * Shift+F10 keydown inside a Block — opens the block context menu.
   *
   * A multi-block selection routes to the multi-block Block Settings path
   * (turn-into, delete, etc.). A single block anchors the menu to the block's
   * holder rect (mirrors the right-click context menu), so it appears next to
   * the block even without the hover-driven settings toggler being visible.
   * @param event - keydown
   */
  private contextMenuKeyPressed(event: KeyboardEvent): void {
    if (this.Blok.BlockSelection.selectedBlocks.length > 1) {
      this.activateBlockSettingsForMultipleBlocks();

      return;
    }

    /**
     * Eagerly resolve the current block from the event target: the debounced
     * selectionchange handler may not have fired yet after a programmatic caret
     * move (e.g. inside a column), which would leave currentBlock stale.
     */
    if (event.target instanceof Node) {
      this.Blok.BlockManager.setCurrentBlockByChildNode(event.target);
    }

    const block = this.Blok.BlockManager.currentBlock;

    if (block === undefined) {
      return;
    }

    if (!this.Blok.Toolbar.opened) {
      this.Blok.Toolbar.moveAndOpen();
    }

    if (!this.Blok.BlockSettings.opened) {
      const anchor = block.holder.getBoundingClientRect();

      Promise
        .resolve(this.Blok.BlockSettings.open(block, anchor))
        .catch(() => {
          // Error handling for BlockSettings.open
        });
    }
  }

  /**
   * '/' keydown inside a Block
   * @param event - keydown
   */
  private slashPressed(event: KeyboardEvent): void {
    if (!this.slashOpensToolbox(event.target)) {
      return;
    }

    /**
     * @todo Handle case when slash pressed when several blocks are selected
     */

    /**
     * Notion parity: "/" opens the toolbox in empty and non-empty blocks,
     * unless it comes right after a letter. On an empty (or
     * slash-only) block the chosen tool
     * replaces the block in place; on a non-empty block it inserts a NEW block
     * after the current one and strips the typed "/query" (handled by the
     * Toolbox). Both flows just need the "/" inserted at the caret and the
     * toolbox activated.
     */

    /**
     * The Toolbox will be opened with immediate focus on the Search input,
     * and '/' will be added in the search input by default — we need to prevent it and add '/' manually
     */
    event.preventDefault();
    // The slash command is its own undo step: typing before it stays apart.
    this.Blok.YjsManager.startSubStep();
    this.Blok.Caret.insertContentAtCaretPosition('/');
    this.openToolboxAtSlash();
  }

  /**
   * Whether a "/" typed in `target` opens the toolbox.
   * @param target - where it is typed
   * @param typed - text of this input that is already before the caret
   */
  private slashOpensToolbox(target: EventTarget | null, typed = ''): boolean {
    if (!(target instanceof Node) || !(this.Blok.UI?.nodes.wrapper?.contains(target) ?? false) || isInsideKeyboardOwner(target) || $.isNativeInput(target)) {
      return false;
    }

    // With a "/" search already open, more slashes are just part of the query.
    if (this.Blok.Toolbar.toolbox.openedBySlash) {
      return false;
    }

    /**
     * Eagerly update currentBlock from the event target.
     * The debounced selectionchange handler (180ms) may not have fired yet
     * if '/' was typed quickly after clicking into a different block (e.g. a table cell).
     * Without this, currentBlockIndex is stale and the toolbox checks
     * the wrong block for table-cell containment, failing to hide restricted tools.
     */
    this.Blok.BlockManager.setCurrentBlockByChildNode(target);

    /**
     * Notion parity: "/" only opens the command menu in text-like blocks. In
     * blocks such as Code (or Table) "/" is a literal character — the menu must
     * not open. Generalizes to ALL non-text blocks via the tool's own settings.
     */
    if (!isTextLikeBlock(this.Blok.BlockManager.currentBlock?.tool)) {
      return false;
    }

    // Notion U060, U173: "/" right after a letter is plain text.
    return !this.isCaretRightAfterLetter(typed);
  }

  /**
   * Open the toolbox on the "/" just before the caret.
   */
  private openToolboxAtSlash(): void {
    /**
     * Drop the plus-button focus-restoration context: the user has committed
     * to the new block by pressing '/'. activateToolbox() calls moveAndOpen(),
     * which closes-and-reopens the toolbox; without this, the Closed handler
     * would yank the caret back to the pre-plus block and subsequent keystrokes
     * (the search query) would land in the wrong block.
     */
    this.Blok.Toolbar.discardPlusContext();

    this.activateToolbox();
  }

  /**
   * Whether the text just before the caret, in an editable inside this editor, ends with a letter.
   * @param typed - text at the caret to leave out
   */
  private isCaretRightAfterLetter(typed: string): boolean {
    const selection = window.getSelection();

    if (selection === null || selection.rangeCount === 0) {
      return false;
    }

    const range = selection.getRangeAt(0);
    const node = range.startContainer;
    const element = node instanceof Element ? node : node.parentElement;
    const input = element?.closest('[contenteditable="true"]');

    if (!input || !this.Blok.UI.nodes.wrapper.contains(input)) {
      return false;
    }

    const before = document.createRange();

    before.selectNodeContents(input);
    before.setEnd(node, range.startOffset);

    const line = textOnCaretLine(before.cloneContents());

    return /\p{L}$/u.test(line.endsWith(typed) ? line.slice(0, line.length - typed.length) : line);
  }

  /**
   * If Toolbox is not open, then just open it and show plus button
   */
  private activateToolbox(): void {
    this.Blok.Toolbar.moveAndOpen();

    this.Blok.Toolbar.toolbox.open();
  }

  /**
   * Open Toolbar and show BlockSettings before flipping Tools
   */
  /**
   * Open the Block Settings / turn-into menu for a multi-block selection.
   *
   * Notion parity: Cmd/Ctrl+/ with 2+ blocks selected opens the block actions
   * menu for the whole selection (turn-into, delete, etc.). We anchor the
   * toolbar to the first selected block via the multi-block path (mirrors the
   * settings-toggler click flow) and then open BlockSettings, which already
   * builds a multi-selection menu when several blocks are selected.
   */
  private activateBlockSettingsForMultipleBlocks(): void {
    if (!this.Blok.Toolbar.opened) {
      this.Blok.Toolbar.moveAndOpenForMultipleBlocks();
    }

    if (!this.Blok.BlockSettings.opened) {
      Promise
        .resolve(this.Blok.BlockSettings.open())
        .catch(() => {
          // Error handling for BlockSettings.open
        });
    }
  }

  private activateBlockSettings(): void {
    if (!this.Blok.Toolbar.opened) {
      this.Blok.Toolbar.moveAndOpen();
    }

    /**
     * If BlockSettings is not open, then open BlockSettings
     * Next Tab press will leaf Settings Buttons
     */
    if (!this.Blok.BlockSettings.opened) {
      /**
       * @todo Debug the case when we set caret to some block, hovering another block
       *       — wrong settings will be opened.
       *       To fix it, we should refactor the Block Settings module — make it a standalone class, like the Toolbox
       */
      Promise
        .resolve(this.Blok.BlockSettings.open())
        .catch(() => {
          // Error handling for BlockSettings.open
        });
    }
  }

  /**
   * Cases when we need to close Toolbar
   * @param {KeyboardEvent} event - keyboard event
   */
  private needToolbarClosing(event: KeyboardEvent): boolean {
    const keyCode = keyCodeFromEvent(event);
    const isEnter = keyCode === keyCodes.ENTER;
    const isTab = keyCode === keyCodes.TAB;
    const toolboxItemSelected = (isEnter && this.Blok.Toolbar.toolbox.opened);
    const blockSettingsItemSelected = (isEnter && this.Blok.BlockSettings.opened);
    const inlineToolbarItemSelected = (isEnter && this.Blok.InlineToolbar.opened);
    const flippingToolbarItems = isTab;

    /**
     * When Toolbox is open, allow typing for inline slash search filtering.
     * Only close on Enter (to select item) or Tab (to navigate).
     */
    const toolboxOpenForInlineSearch = this.Blok.Toolbar.toolbox.opened && !isEnter && !isTab;

    /**
     * Do not close Toolbar in cases:
     * 1. ShiftKey pressed (or combination with shiftKey)
     * 2. When Toolbar is opened and Tab leafs its Tools
     * 3. When Toolbar's component is opened and some its item selected
     * 4. When Toolbox is open for inline slash search (allow typing to filter)
     *
     * The emoji menu does not need an entry here: the keydown() guard above
     * returns before this method runs for every key the menu claims (Escape,
     * arrows, Home/End, Enter, Tab), so a matching flag here would never be
     * reachable — checked and confirmed by code review.
     */
    return !(event.shiftKey ||
      flippingToolbarItems ||
      toolboxItemSelected ||
      blockSettingsItemSelected ||
      inlineToolbarItemSelected ||
      toolboxOpenForInlineSearch
    );
  }

  /**
   * Blok.destroy() calls this on every module that has it. The emoji
   * trigger's picker element is otherwise never removed from the DOM (only
   * hidden by close()) — without this, destroying the editor leaves it
   * behind as a permanent orphan node.
   */
  public destroy(): void {
    this._emojiTrigger?.destroy();
    this._pageReferenceTrigger?.destroy();
  }
}
