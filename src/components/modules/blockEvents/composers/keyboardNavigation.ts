import type { BlokConfig } from '../../../../../types';
import type { BlokModules } from '../../../../types-internal/blok-modules';
import type { Block } from '../../../block';
import { Flipper } from '../../../flipper';
import { SelectionUtils } from '../../../selection';
import { keyCodes, delay, isIosDevice } from '../../../utils';
import { areBlocksMergeable } from '../../../utils/blocks';
import { findNbspAfterEmptyInline, focus, isCaretAtEndOfInput, isCaretAtFirstLine, isCaretAtLastLine, isCaretAtStartOfInput } from '../../../utils/caret/index';
import { CODE_TOOL_NAME, DATABASE_TOOL_NAME, EDITABLE_INPUT_SELECTOR, HEADER_TOOL_NAME, LIST_TOOL_NAME, QUOTE_TOOL_NAME } from '../constants';
import { deliverOnSubmit } from '../../../utils/on-submit';
import { horizontalArrowIntent, keyCodeFromEvent } from '../utils/keyboard';
import { findAllOwn, findOwn } from '../../../utils/own-element';
import { applyDirectedSpanningSelection, getEditingHost } from '../../../selection/cross-block-range';

import { BlockEventComposer } from './__base';
import { adoptFollowingSiblings, canOutdent, getIndentTarget, getVisiblePrecedingSibling } from './structural-siblings';
import { carriesReadOnly } from '../../../utils/read-only-blocks';
import { hiddenAncestors, isHiddenInTree } from '../../blockManager/new-block-placement';
import { SELF_PLACING_PARENTS } from '../../../../tools/nested-blocks';

/**
 * Checks if the keyboard event is a block movement shortcut (Cmd/Ctrl+Shift+Arrow)
 * @param event - keyboard event
 * @param direction - 'up' or 'down'
 * @returns true if this is a block movement shortcut
 */
const isBlockMovementShortcut = (event: KeyboardEvent, direction: 'up' | 'down'): boolean => {
  const targetKey = direction === 'up' ? 'ArrowUp' : 'ArrowDown';

  return event.key === targetKey &&
    event.shiftKey &&
    (event.ctrlKey || event.metaKey);
};

/**
 * KeyboardNavigation Composer handles caret and block navigation via keyboard.
 *
 * Handles:
 * - Arrow keys for navigation (both horizontal and vertical)
 * - Enter key for block creation/splitting
 * - Tab key for navigating between inputs
 * - NBSP handling after empty inline elements
 * - Block merging on Backspace/Delete when at boundaries
 */
export class KeyboardNavigation extends BlockEventComposer {
  /**
   * @param Blok - Blok modules
   * @param getOnEnter - resolves the consumer-level `config.onEnter` hook at
   * call time (a getter, so the composer never holds a stale reference)
   * @param getOnSubmit - resolves the consumer-level `config.onSubmit` hook at
   * call time (same reasoning as `getOnEnter`)
   */
  constructor(
    Blok: BlokModules,
    private readonly getOnEnter: () => BlokConfig['onEnter'] = () => undefined,
    private readonly getOnSubmit: () => BlokConfig['onSubmit'] = () => undefined
  ) {
    super(Blok);
  }

  /**
   * Reading-order meaning of a horizontal arrow for this event. The dispatcher
   * routes with the same helper, so both sides always agree.
   */
  private horizontalIntent(event: KeyboardEvent): 'forward' | 'backward' | null {
    return horizontalArrowIntent(event, this.Blok.UI.nodes?.wrapper);
  }

  /**
   * Check if the current block is inside a table cell.
   * Used to prevent closing the toolbar when the user navigates
   * within a table — closing it makes the toolbar permanently
   * disappear because the hover controller deduplicates by block id
   * and all cells resolve to the same parent table block.
   */
  private get isCurrentBlockInsideTableCell(): boolean {
    const currentBlock = this.Blok.BlockManager.currentBlock;

    return Boolean(currentBlock?.holder?.closest('[data-blok-table-cell-blocks]'));
  }

  /**
   * True only for a cell's own line: its holder sits directly in the cell.
   * A child of a callout or toggle inside a cell is false here, so it keeps
   * the container rules it has at the root.
   */
  private get isCurrentBlockACellLine(): boolean {
    const currentBlock = this.Blok.BlockManager.currentBlock;
    const cell = this.getTableCellContainer(currentBlock);

    return cell !== null && currentBlock?.holder.parentElement === cell;
  }

  /**
   * Inside a table cell, a Shift+Arrow that starts from a plain caret belongs to
   * the table's rectangular CELL selection (TableCellSelection), not to the core's
   * cross-block selection — a CBS there would select the cell's child blocks and
   * fight the cell rectangle for the same gesture.
   *
   * Deferral is limited to the "starting from a caret" case: once lines inside the
   * cell are already block-selected (e.g. Cmd+A on a cell line), Shift+Arrow keeps
   * extending that intra-cell selection exactly as before.
   *
   * Every core cross-block-selection entry point must consult this guard —
   * enforced by test/unit/architecture/table-cell-keyboard-guard-law.test.ts.
   */
  private get shouldDeferSelectionToTableCell(): boolean {
    return this.isCurrentBlockInsideTableCell && !this.Blok.BlockSelection.anyBlockSelected;
  }

  /**
   * Resolve the table-cell-blocks container element that owns the given block,
   * or null if the block is not inside a table cell.
   */
  private getTableCellContainer(block: Block | null | undefined): HTMLElement | null {
    return block?.holder?.closest<HTMLElement>('[data-blok-table-cell-blocks]') ?? null;
  }

  /**
   * True when `a` and `b` live inside the same table cell (same
   * `[data-blok-table-cell-blocks]` container). Used to decide whether
   * a Backspace/Delete merge would cross a cell boundary.
   */
  private areBlocksInSameTableCell(a: Block | null | undefined, b: Block | null | undefined): boolean {
    const cellA = this.getTableCellContainer(a);
    const cellB = this.getTableCellContainer(b);

    return cellA !== null && cellA === cellB;
  }

  private joinIntoTitle(block: Block): void {
    const { PageTitle, BlockManager } = this.Blok;

    if (!PageTitle?.isEnabled) {
      return;
    }
    const inputs = findAllOwn(block.holder, '[contenteditable="true"]:not([data-blok-mutation-free])');
    const movable = block.contentIds.length === 0 && inputs.length === 1;

    if (!movable) {
      PageTitle.focus('end');

      return;
    }
    PageTitle.appendAndFocus(block.currentInput?.textContent ?? '');
    // Removal hands the current pointer to block 0, but focus is already in the title.
    void BlockManager.removeBlock(block).then(() => {
      const title = PageTitle.titleElement;

      if (title !== null && title.contains(document.activeElement)) {
        BlockManager.unsetCurrentBlock();
      }
    });
  }

  /**
   * Fully close the toolbar if the current block is NOT inside a table cell.
   * Used for destructive operations (Backspace, Delete, merge) where the
   * toolbar should be dismissed — unlike arrow navigation where
   * hideBlockActions() is preferred to allow reopening.
   */
  private closeToolbarIfNotInTableCell(): void {
    if (this.isCurrentBlockInsideTableCell) {
      return;
    }

    this.Blok.Toolbar.close();
  }

  /** Whether Backspace or Delete must leave this block alone (BlockTool.isReadOnly, here or above or below). */
  private isReadOnly(block: Block | null | undefined): boolean {
    return block !== null && carriesReadOnly(block, (id) => this.Blok.BlockManager.getBlockById(id));
  }

  /**
   * Tab pressed inside a Block.
   * @param event - keydown event
   */
  public handleTab(event: KeyboardEvent): void {
    const { InlineToolbar, BlockSelection } = this.Blok;

    const isFlipperActivated = InlineToolbar.opened;

    if (isFlipperActivated) {
      return;
    }

    /**
     * Skip Tab handling for blocks inside table cells — the table's own grid-level
     * handler (setupKeyboardNavigation) manages cell-to-cell and table-exit navigation.
     */
    if (this.isCurrentBlockInsideTableCell) {
      return;
    }

    /**
     * Multi-block selections are indented/outdented by blockSelectionKeys.handleIndent,
     * which runs before this handler. If we still reach here with a selection it could
     * not act, so do nothing rather than relocate the caret.
     */
    if (BlockSelection.anyBlockSelected) {
      return;
    }

    /**
     * Notion-style indentation: Tab nests the current block under the preceding
     * sibling; Shift+Tab outdents.
     *
     * Wrap the structural reparent in a single `transactMoves` group so it lands
     * as ONE atomic, undoable entry — exactly like a drag-drop reparent. A bare
     * `setBlockParent` splits across two history stacks (the array-reorder move
     * stack plus the `parentId`/`contentIds` write on Y.UndoManager), so a single
     * Cmd+Z cannot reverse it. `transactMoves` routes the parent write through
     * `transactWithoutCapture` and attaches it to the move entry. It also keeps the
     * indent OFF the typing's Y.UndoManager entry, so one Cmd+Z reverts only the
     * indent and the text typed just before it survives.
     */
    const { YjsManager } = this.Blok;
    const outcome = { handled: false };
    const caret = this.selectionInCurrentBlock();
    const reparent = (): void => {
      outcome.handled = event.shiftKey ? this.outdentCurrentBlock() : this.indentCurrentBlock();
      // Inside the move group: its caret-after is read when the group ends.
      if (outcome.handled) {
        this.revealAndRestoreCaret(caret);
      }
    };

    if (typeof YjsManager.transactMoves === 'function') {
      YjsManager.transactMoves(reparent);
    } else {
      reparent();
    }

    if (outcome.handled) {
      /**
       * The indent/outdent shifts the block horizontally. The toolbar's
       * content-relative gutter offset is cached by the positioner, so without
       * an explicit reposition the +/⋮⋮ handles keep the pre-indent offset and
       * end up jammed against the text. Re-run moveAndOpen (same call Enter
       * makes) so the positioner recomputes against the new nested geometry.
       */
      this.Blok.Toolbar.moveAndOpen(this.Blok.BlockManager.currentBlock);

      event.preventDefault();

      return;
    }

    /**
     * Indent/outdent was impossible (no preceding sibling for Tab, already at root
     * for Shift+Tab). Notion never tabs focus OUT of the editor, so a non-indentable
     * Tab must not relocate focus to an element outside Blok.
     *
     * Exception: a block with multiple inputs (e.g. a caption) should still let
     * native Tab walk between its own inputs. So if the current block has a further
     * input in the Tab direction, let native Tab move to it (it stays inside the
     * editor); otherwise preventDefault so focus stays put instead of leaving.
     */
    const { currentBlock } = this.Blok.BlockManager;
    const hasInputToMoveTo = event.shiftKey
      ? currentBlock?.previousInput !== undefined
      : currentBlock?.nextInput !== undefined;

    if (hasInputToMoveTo) {
      return;
    }

    event.preventDefault();
  }

  /** The selection's ends, when both lie in the current block. */
  private selectionInCurrentBlock(): { anchor: Node; anchorOffset: number; focus: Node; focusOffset: number } | null {
    const holder = this.Blok.BlockManager.currentBlock?.holder;
    const selection = window.getSelection();
    const anchor = selection?.anchorNode ?? null;
    const focusNode = selection?.focusNode ?? null;

    if (holder === undefined || selection === null || anchor === null || focusNode === null
      || !holder.contains(anchor) || !holder.contains(focusNode)) {
      return null;
    }

    return { anchor, anchorOffset: selection.anchorOffset, focus: focusNode, focusOffset: selection.focusOffset };
  }

  /**
   * A reparent re-inserts the holder, and the DOM collapses a selection inside a
   * removed node. A closed toggle or tab would hide the block, so it opens first:
   * its open state is personal view state, not history.
   * @param caret - the selection from before the reparent
   */
  private revealAndRestoreCaret(caret: ReturnType<KeyboardNavigation['selectionInCurrentBlock']>): void {
    const { BlockManager } = this.Blok;
    const block = BlockManager.currentBlock;

    if (block === undefined) {
      return;
    }
    hiddenAncestors(block, (id) => BlockManager.getBlockById(id))
      .reverse()
      .forEach((parent) => parent.call('expand'));

    if (caret === null || !caret.anchor.isConnected || !caret.focus.isConnected) {
      return;
    }
    const editable = (caret.anchor instanceof HTMLElement ? caret.anchor : caret.anchor.parentElement)?.closest('[contenteditable="true"]');

    if (editable instanceof HTMLElement && document.activeElement !== editable) {
      editable.focus();
    }
    window.getSelection()?.setBaseAndExtent(caret.anchor, caret.anchorOffset, caret.focus, caret.focusOffset);
  }

  /**
   * Indent the current block one level deeper, nesting it structurally under the
   * immediately preceding sibling (the block right above it at the same parent
   * level) via parentId/contentIds — matching Notion's Tab rule.
   *
   * @returns true if the block was indented; false when it cannot be (no
   *   preceding sibling), so the caller can treat Tab as a no-op.
   */
  private indentCurrentBlock(): boolean {
    const { BlockManager } = this.Blok;
    const { currentBlock } = BlockManager;

    if (currentBlock === undefined) {
      return false;
    }

    /**
     * Notion's Tab nests the block as the LAST child of its preceding sibling
     * (the nearest block before it at the same level). No indent target — the
     * block is the first child of its parent (or the first block), or the
     * sibling above owns its children (a table, a column_list) and can never
     * adopt it — means there is nothing to nest under, so this is a no-op.
     */
    const indentTarget = getIndentTarget(BlockManager, currentBlock);

    if (indentTarget === null) {
      return false;
    }

    BlockManager.setBlockParent(currentBlock, indentTarget.id);

    return true;
  }

  /**
   * Outdent the current block one structural level. The block becomes a sibling
   * of its former parent (a child of the grandparent), and — matching Notion's
   * outliner — adopts its following same-parent siblings as its own children.
   *
   * @returns true if the block was outdented; false when it cannot be (already
   *   at root), so the caller can treat Shift+Tab as a no-op.
   */
  private outdentCurrentBlock(): boolean {
    const { BlockManager } = this.Blok;
    const { currentBlock } = BlockManager;

    if (currentBlock === undefined) {
      return false;
    }

    if (currentBlock.parentId === null || !canOutdent(BlockManager, currentBlock)) {
      return false;
    }

    const parent = BlockManager.getBlockById(currentBlock.parentId);

    if (parent === undefined) {
      return false;
    }

    const grandparentId = parent.parentId;

    /**
     * Capture the following siblings BEFORE any reparent (reparenting mutates
     * the parent's contentIds), then adopt them under the outdented block so the
     * content that used to sit below it stays nested beneath it.
     */
    adoptFollowingSiblings(BlockManager, currentBlock);
    BlockManager.setBlockParent(currentBlock, grandparentId);

    return true;
  }

  /**
   * ENTER pressed on block
   * @param event - keydown event
   */
  public handleEnter(event: KeyboardEvent): void {
    const { BlockManager, UI } = this.Blok;
    const currentBlock = BlockManager.currentBlock;

    if (currentBlock === undefined) {
      return;
    }

    /**
     * An Enter that commits an IME composition (CJK/accent input) fires keydown
     * with `isComposing` true. It belongs to the input method, not to blok —
     * splitting the block or invoking `onEnter` here would fire mid-word and
     * swallow the browser's composition commit. Bail before any Enter handling.
     */
    if (event.isComposing) {
      return;
    }

    /**
     * Don't handle Enter keydowns when Tool sets enableLineBreaks to true.
     * Uses for Tools like <code> where line breaks should be handled by default behaviour.
     */
    if (currentBlock.tool.isLineBreaksEnabled) {
      return;
    }

    /**
     * Opened Toolbars uses Flipper with own Enter handling
     * Allow split block when no one button in Flipper is focused
     */
    if (UI.someToolbarOpened && UI.someFlipperButtonFocused) {
      return;
    }

    /**
     * Allow to create line breaks by Shift+Enter
     *
     * Note. On iOS devices, Safari automatically treats enter after a period+space (". |") as Shift+Enter
     * (it used for capitalizing of the first letter of the next sentence)
     * We don't need to lead soft line break in this case — new block should be created
     */
    if (event.shiftKey && !isIosDevice) {
      return;
    }

    /**
     * Consumer-level Enter hook (`config.onEnter`). Runs after the built-in
     * escapes above (enableLineBreaks, flipper, Shift+Enter) so those behaviors
     * stay untouched. Returning `true` means "handled": blok suppresses its
     * default block split/create but still prevents the browser's native newline.
     */
    const onEnter = this.getOnEnter();

    if (typeof onEnter === 'function' && onEnter(event, this.Blok.API.methods) === true) {
      event.preventDefault();

      return;
    }

    /**
     * Consumer-level submit hook (`config.onSubmit`) — the "Enter sends"
     * gesture. Runs after `onEnter` (a handled `onEnter` takes precedence) and
     * inherits the same escapes above (enableLineBreaks, flipper, Shift+Enter,
     * IME), so it only fires on the Enter that would otherwise create a block.
     * It serializes the document and hands it to the consumer, and suppresses
     * the default block split/create (Enter submits, it does not insert a line).
     */
    const onSubmit = this.getOnSubmit();

    if (typeof onSubmit === 'function') {
      event.preventDefault();
      deliverOnSubmit(() => this.Blok.Saver.save(), this.Blok.API.methods, onSubmit);

      return;
    }

    /**
     * Capture caret position before block creation so undo can restore it.
     * Must run before stopCapturing/block insertion since the keyboard capture
     * handler fires AFTER handleEnter (document capture runs before redactor capture).
     */
    this.Blok.YjsManager.markCaretBeforeChange();

    /**
     * Use transactForTool to keep the entire Enter operation in a single undo entry:
     * 1. Calls stopCapturing() to separate from previous typing
     * 2. Suppresses stopCapturing during block creation + caret movement
     *    (prevents currentBlockIndex setter from splitting the undo entry
     *    before async table cell content sync completes)
     * 3. Calls stopCapturing() in rAF after all async syncs complete
     */
    this.Blok.BlockManager.transactForTool(() => {
      const blockToFocus = this.createBlockOnEnter(currentBlock);

      this.Blok.Caret.setToBlock(blockToFocus);

      /**
       * Refresh the "after" caret snapshot now that focus has moved to the new
       * block. Yjs `stack-item-added` fires inside createBlockOnEnter (the split
       * / insert transaction) BEFORE setToBlock runs, so the snapshot captured
       * there still points at the original block. Without this, redo restores
       * the caret to the old block instead of the newly created one.
       */
      this.Blok.YjsManager.updateLastCaretAfterPosition();

      /**
       * Show Toolbar
       */
      this.Blok.Toolbar.moveAndOpen(blockToFocus);
    });

    event.preventDefault();
  }

  /**
   * Determines which block to create when Enter is pressed and returns the block to focus.
   * Handles three cases:
   * 1. Caret at start of block → insert empty block above, focus stays on current
   * 2. Caret at end of block → insert empty block below, focus moves to new block
   * 3. Caret in middle → split block, focus moves to new block
   *
   * @param currentBlock - the block where Enter was pressed
   * @returns the block that should receive focus after the operation
   */
  /**
   * Whether a nested block should stepwise-outdent — used both for Enter on an
   * empty nested block and for Backspace at the start of a nested block (the
   * "remove one indent level" gesture). True only for blocks structurally nested
   * under a PLAIN parent (e.g. a paragraph indented under another paragraph via
   * Tab). Special containers — toggles, columns and callouts — manage their own
   * child behaviour and are excluded, as are table cells and lists (lists handle
   * their own keydowns).
   * @param block - the nested block where Enter/Backspace was pressed
   */
  /**
   * True when `block`'s immediate parent is a toggle container — the toggle tool
   * or a toggle heading, both of which render the `data-blok-toggle-open` marker on
   * their wrapper. Column and callout containers do not render it, so they keep
   * their own empty-child behaviour. Used to decide whether a no-previous-sibling
   * Backspace should outdent the child out of the toggle (Notion parity).
   * @param block - the block whose parent is inspected
   */
  private hasToggleParent(block: Block): boolean {
    if (block.parentId === null) {
      return false;
    }

    const parent = this.Blok.BlockManager.getBlockById(block.parentId);

    return parent !== undefined && findOwn(parent.holder, '[data-blok-toggle-open]') !== null;
  }

  /**
   * True when `container` declares — via its Tool's `keepsChildrenOnEnter` —
   * that Enter on its empty LAST child must create the new line INSIDE it.
   *
   * This replaced a hardcoded `name === 'column' || name === 'column_list'`
   * comparison that no host Tool could ever join: a custom container was forced
   * onto the editor-global `config.onEnter` to re-derive containment core
   * already knows. The decision cannot be a DOM probe either — a callout
   * renders the same `[data-blok-nested-blocks]` slot as a column, yet Notion
   * parity says Enter LEAVES a callout.
   * @param container - the parent block being asked
   */
  private keepsChildrenOnEnter(container: Block): boolean {
    return container.tool.keepsChildrenOnEnter;
  }

  private shouldOutdentNestedBlock(block: Block): boolean {
    if (block.parentId == null || block.name === LIST_TOOL_NAME || this.isCurrentBlockACellLine) {
      return false;
    }

    const parent = this.Blok.BlockManager.getBlockById(block.parentId);

    if (parent === undefined) {
      return false;
    }

    /**
     * Container tools (toggle, callout, column) render a dedicated nested-blocks
     * area in their holder and own their empty-child Enter behaviour. A plain
     * structural parent (a paragraph/header with Tab-nested children) renders no
     * such area — only that case should stepwise-outdent.
     */
    const hasNestedBlocksContainer = parent.name !== QUOTE_TOOL_NAME && parent.holder.querySelector(
      '[data-blok-toggle-open], [data-blok-toggle-children], [data-blok-nested-blocks]'
    ) !== null;

    if (hasNestedBlocksContainer || this.keepsChildrenOnEnter(parent)) {
      return false;
    }

    return true;
  }

  /**
   * Enter on the empty LAST child of a container: hands back the block the
   * caret should land in outside that container, or null when the container
   * keeps the caret inside — because its Tool declares `keepsChildrenOnEnter`
   * (column, column_list, toggle, any host container) or it is a toggle heading
   * — and the caller should fall through to the normal "new sibling below" path.
   * @param currentBlock - the block where Enter was pressed
   */
  private promoteLastEmptyToggleChild(currentBlock: Block): Block | null {
    if (!currentBlock.isEmpty || currentBlock.parentId == null || this.isCurrentBlockACellLine) {
      return null;
    }

    const parentBlock = this.Blok.BlockManager.getBlockById(currentBlock.parentId);
    const isLastChild = parentBlock !== undefined &&
      parentBlock.contentIds[parentBlock.contentIds.length - 1] === currentBlock.id;

    if (!isLastChild || parentBlock === undefined) {
      return null;
    }

    /**
     * Per-tool policy first. A container whose Tool declares
     * `keepsChildrenOnEnter` — Blok's own column, column_list and toggle, and
     * any host container that says so — never lets Enter unwrap it: promoting
     * the empty child past the container would strand the new line beside it
     * (for a column, at the document root, holder and all). Returning null
     * falls through to the normal Case 2 path, which re-parents the new sibling
     * into the same container.
     *
     * This used to be `parentBlock.name === 'column' || 'column_list'` — a
     * registry only Blok's own tools could ever be in, which is why a host
     * container had to re-derive containment in an editor-global
     * `config.onEnter` running on every Enter in the document.
     */
    if (this.keepsChildrenOnEnter(parentBlock)) {
      return null;
    }

    /**
     * Toggle HEADINGS stay on the DOM marker. The `header` tool renders
     * `data-blok-toggle-open` only for blocks whose `isToggleable` is set, so
     * its toggle-ness is per-BLOCK state that a class-level declaration cannot
     * express — declaring the flag on `header` would also trap Enter inside a
     * plain h2 that merely has Tab-nested children. The toggle TOOL itself
     * declares `keepsChildrenOnEnter` and is handled above.
     */
    if (findOwn(parentBlock.holder, '[data-blok-toggle-open]') !== null) {
      return null;
    }

    /**
     * Non-toggle containers (e.g. callout). Notion parity: Enter on the empty
     * LAST line leaves the container.
     *
     * With other children present, that empty line IS the exit block — outdent
     * it one structural level and keep the caret in it. It already sits at the
     * end of the container's flat-array span (children follow their container,
     * and an empty block has no descendants of its own), so only its parent
     * link and its holder move; `setBlockParent` relocates the holder to just
     * after the container. Nothing is inserted and nothing is deleted, so the
     * whole exit is one undo step.
     *
     * This used to be gated on the container having exactly ONE child, which
     * meant every callout with content trapped the caret: Enter fell through to
     * the generic Case 2 sibling insert and stamped one more empty paragraph
     * inside the panel, every time. Those blocks are saved, so the callout
     * reloaded with its text pinned to the top of a panel padded out by
     * invisible blank lines, and Backspace was the only way out.
     */
    if (parentBlock.contentIds.length > 1) {
      /**
       * Same wrapper the Tab outdent uses: a bare `setBlockParent` splits
       * across two history stacks, and the parentId write lands as its own
       * Y.UndoManager stack item. `transactMoves` attaches it to the move
       * entry instead, so undo AND redo replay the exit as one step.
       */
      const { YjsManager } = this.Blok;

      if (typeof YjsManager.transactMoves === 'function') {
        YjsManager.transactMoves(() => {
          this.outdentCurrentBlock();
        });
      } else {
        this.outdentCurrentBlock();
      }

      return currentBlock;
    }

    /**
     * The empty line is the container's ONLY child. Outdenting it would leave a
     * childless callout — a panel with no text area and no way back into it —
     * so insert a fresh block after the container instead and preserve both.
     *
     * The index must clear the container's whole flat-array span: its children
     * follow it, so the old `parentIndex + 1` put the exit block BEFORE the
     * callout's own child in the flat array (and in save() output) while the
     * DOM showed it after the panel. The child's index + 1 is the first free
     * slot past the container.
     */
    const exitIndex = this.Blok.BlockManager.getBlockIndex(currentBlock) + 1;
    const containerParentId = parentBlock.parentId;

    /**
     * `forceTopLevel` anchors the holder at workingArea root — required when the
     * container is top-level, because the flat predecessor at `exitIndex` is the
     * empty child INSIDE the panel and `afterend previous` would drop the exit
     * block back into it. A NESTED container (a callout inside a column) must
     * not force root: the exit block belongs beside the callout in the column,
     * so it inherits the container's own parent instead.
     */
    const newBlock = this.Blok.BlockManager.insertDefaultBlockAtIndex(
      exitIndex,
      false,
      false,
      containerParentId === null
    );

    if (containerParentId !== null) {
      this.Blok.BlockManager.setBlockParent(newBlock, containerParentId);
    }

    return newBlock;
  }

  private createBlockOnEnter(currentBlock: Block): Block {
    /**
     * When the current block is top-level (parentId === null), pass forceTopLevel
     * so the new block's DOM holder is anchored at workingArea root level even if
     * the previous block in the flat array is nested inside a callout/toggle/table.
     * Without this, insertAdjacentElement('afterend', previousBlock.holder) drops
     * the new holder inside the nested container — the Enter-after-callout bug.
     */
    const isCurrentTopLevel = currentBlock.parentId === null;

    /**
     * Empty styled block + Enter: convert the block to a plain paragraph IN PLACE
     * (preserving its position), instead of leaving the empty styled block behind.
     * The caret stays in the now-paragraph. Covers headings and quotes — the same
     * styled blocks the Backspace path resets to text. Toggle headings are excluded
     * — their open state nests a new child via the Case 2 toggle path below.
     */
    const isToggleHeading = currentBlock.holder.querySelector('[data-blok-toggle-open]') !== null;
    const resetsToTextOnEmptyEnter = currentBlock.name === HEADER_TOOL_NAME || currentBlock.name === QUOTE_TOOL_NAME;

    if (currentBlock.isEmpty && resetsToTextOnEmptyEnter && !isToggleHeading) {
      return this.Blok.BlockManager.replace(currentBlock, this.Blok.Tools.defaultTool.name, { text: '' });
    }

    /**
     * Empty nested block + Enter: stepwise outdent (Notion). Instead of creating a
     * new sibling below, promote THIS block one structural level (to its grandparent,
     * adopting its following siblings — the same as Shift+Tab) and keep the caret in
     * it. Repeated Enter steps it out until it reaches the top level, where the normal
     * Case 2 path then creates a new block. Special containers (toggle, column,
     * callout) are excluded — they keep their own empty-child Enter behaviour below.
     */
    if (currentBlock.isEmpty && this.shouldOutdentNestedBlock(currentBlock)) {
      this.outdentCurrentBlock();

      return currentBlock;
    }

    /**
     * Case 1: Caret at start - insert block above.
     *
     * For an EMPTY non-default block (e.g. a heading), inserting above and keeping
     * the caret would trap it in the still-empty heading. Notion instead exits the
     * heading: a new default paragraph is created below and the caret moves into it.
     * So empty non-default blocks skip Case 1 and fall through to Case 2.
     * (An empty default paragraph keeps Case 1 — inserting above with the caret on
     * the now-lower block is equivalent to inserting below and moving down.)
     */
    const isEmptyNonDefaultBlock = currentBlock.isEmpty && !currentBlock.tool.isDefault;

    if (currentBlock.currentInput !== undefined && isCaretAtStartOfInput(currentBlock.currentInput) && !currentBlock.hasMedia && (currentBlock.parentId === null || !currentBlock.isEmpty) && !isEmptyNonDefaultBlock) {
      const newBlock = this.Blok.BlockManager.insertDefaultBlockAtIndex(this.Blok.BlockManager.currentBlockIndex, false, false, isCurrentTopLevel);

      /**
       * When the current block is a child of a toggle, the new block inserted above
       * should also be a child of the same parent.
       */
      if (currentBlock.parentId !== null) {
        this.Blok.BlockManager.setBlockParent(newBlock, currentBlock.parentId);
      }

      return currentBlock;
    }

    // Case 2: Caret at end - insert block below
    if (currentBlock.currentInput && isCaretAtEndOfInput(currentBlock.currentInput)) {
      /**
       * When the current block is an empty last child of a toggle, pressing Enter
       * should exit the toggle — promote the block to be a sibling after the toggle,
       * similar to how pressing Enter on an empty list item exits the list.
       */
      const promotedBlock = this.promoteLastEmptyToggleChild(currentBlock);

      if (promotedBlock !== null) {
        return promotedBlock;
      }

      /**
       * When the current block is an open toggle (heading or list item),
       * the new block should become a child of the toggle rather than a sibling.
       * Detect via the data-blok-toggle-open DOM attribute set by toggle tools.
       *
       * forceTopLevel is safe to pass only when the current block is top-level
       * AND is not an open toggle (which intentionally nests the new block as its child).
       */
      const toggleWrapper = findOwn(currentBlock.holder, '[data-blok-toggle-open]');
      const isToggleOpen = toggleWrapper?.getAttribute('data-blok-toggle-open') === 'true';
      // Like an open toggle: the new line goes right under the text, as the first child.
      const nestsNewLine = isToggleOpen || this.isPlainParentWithVisibleChildren(currentBlock);
      const forceTopLevelCase2 = isCurrentTopLevel && !nestsNewLine;

      const newBlock = this.insertNextSibling(currentBlock, forceTopLevelCase2);

      if (nestsNewLine) {
        this.Blok.BlockManager.setBlockParent(newBlock, currentBlock.id);
      } else if (currentBlock.parentId !== null && newBlock.parentId !== currentBlock.parentId) {
        /**
         * A nested block's new sibling keeps the same parent — Notion creates the
         * new line at the same nesting level, not at root.
         */
        this.Blok.BlockManager.setBlockParent(newBlock, currentBlock.parentId);
      }

      return newBlock;
    }

    /**
     * Case 3: caret in the middle - split. A heading or quote leaves its second
     * half as a text block (Notion U093, U145). Toggle headings keep their kind;
     * their own keydown handles Enter.
     */
    const tailTool = resetsToTextOnEmptyEnter && !isToggleHeading ? this.Blok.Tools.defaultTool.name : undefined;

    return this.Blok.BlockManager.split(tailTool);
  }

  /**
   * Whether `block` is a plain line (no toggle, no container area of its own)
   * whose Tab-nested children show right below it.
   * @param block - the block Enter was pressed in
   */
  private isPlainParentWithVisibleChildren(block: Block): boolean {
    const { BlockManager } = this.Blok;
    // Flat order is the tree walk, so a first child comes right after its parent.
    const firstChild = BlockManager.nextBlock;

    return firstChild !== null
      && firstChild.parentId === block.id
      && block.name !== LIST_TOOL_NAME
      && !SELF_PLACING_PARENTS.has(block.name)
      && !this.keepsChildrenOnEnter(block)
      && !this.hasChildArea(block)
      && !isHiddenInTree(firstChild, (id) => BlockManager.getBlockById(id));
  }

  /**
   * Inserts the default block right after `currentBlock`.
   * @param currentBlock - the block Enter was pressed in
   * @param forceTopLevel - see insertDefaultBlockAtIndex
   */
  private insertNextSibling(currentBlock: Block, forceTopLevel: boolean): Block {
    const { BlockManager, Tools } = this.Blok;
    const parent = currentBlock.parentId === null ? undefined : BlockManager.getBlockById(currentBlock.parentId);

    if (parent === undefined || !SELF_PLACING_PARENTS.has(parent.name)) {
      return BlockManager.insertDefaultBlockAtIndex(BlockManager.currentBlockIndex + 1, false, false, forceTopLevel);
    }

    // A table or database places its children itself. After its last flat
    // child the new holder lands outside the grid, so the table needs the
    // parent named to claim it into this cell, not the first one.
    return BlockManager.insert({
      tool: Tools.defaultTool.name,
      index: BlockManager.currentBlockIndex + 1,
      needToFocus: false,
      forceTopLevel,
      origin: 'user',
      eventParentId: parent.id,
    });
  }

  /**
   * Handle backspace keydown on Block
   * @param event - keydown event
   */
  public handleBackspace(event: KeyboardEvent): void {
    const { BlockManager, Caret } = this.Blok;
    const { currentBlock } = BlockManager;

    if (currentBlock === undefined) {
      return;
    }

    /**
     * If some fragment is selected, leave native behaviour
     */
    if (!SelectionUtils.isCollapsed) {
      return;
    }

    /**
     * If caret is not at the start, leave native behaviour
     */
    if (!currentBlock.currentInput || !isCaretAtStartOfInput(currentBlock.currentInput)) {
      return;
    }

    /**
     * All the cases below have custom behaviour, so we don't need a native one
     */
    event.preventDefault();

    // A code block never joins, converts or selects from its start (user decision).
    if (this.isReadOnly(currentBlock) || currentBlock.name === CODE_TOOL_NAME) {
      return;
    }

    this.closeToolbarIfNotInTableCell();

    const isFirstInputFocused = currentBlock.currentInput === currentBlock.firstInput;

    /**
     * For example, caret at the start of the Quote second input (caption) — just navigate previous input
     */
    if (!isFirstInputFocused) {
      Caret.navigatePrevious();

      return;
    }

    /**
     * When the caret is at the start of a toggle child block, keep navigation
     * within the toggle rather than promoting (un-nesting) the block to root level.
     *
     * If there is no previous sibling in the same parent (i.e. this is the first
     * or only child):
     *   - If the block is empty and a next sibling exists in the same parent,
     *     remove it and focus the next sibling (acts like deleting an empty line).
     *   - Otherwise do nothing — the block must stay inside the toggle.
     * If a previous sibling exists in the same parent, fall through to the
     * normal merge/remove logic below so the interaction stays within the toggle.
     *
     * Skip this guard for table cell blocks — they use a separate mechanism.
     */
    const previousSibling = this.previousSiblingOf(currentBlock);
    const hasNoPreviousSiblingInParent = previousSibling === null;
    /**
     * The line the user sees above: the last visible block of the previous
     * sibling (the last line of columns or an open toggle, a collapsed
     * toggle's own title). Flat order alone can land in a hidden block.
     */
    const previousBlock = previousSibling === null
      ? BlockManager.previousBlock
      : this.lineAbove(currentBlock, previousSibling);
    const previousIsNested = previousBlock !== null && previousBlock.parentId !== currentBlock.parentId;

    if (currentBlock.parentId != null && !this.isCurrentBlockACellLine && hasNoPreviousSiblingInParent) {
      /**
       * Notion parity — "remove the indent with Backspace". When the block is
       * nested under a PLAIN structural parent (a paragraph/header indented under
       * another block via Tab) and the block immediately above is that parent,
       * Backspace at the start removes ONE indent level: the block outdents to a
       * sibling of its former parent (adopting its following siblings, like
       * Shift+Tab) while keeping its content — instead of doing nothing or merging
       * into the parent. Repeated Backspace steps it out until it reaches root,
       * where the normal merge/remove logic below takes over.
       *
       * Container parents (toggle, column, callout) are excluded by
       * shouldOutdentNestedBlock and keep their own empty-child behaviour below.
       */
      const parent = BlockManager.getBlockById(currentBlock.parentId);

      // The first line of an open toggle, toggle heading or quote joins its text (user decision).
      if (parent !== undefined && this.joinsParentText(parent, currentBlock)) {
        this.mergeBlocks(parent, currentBlock, parent.isEmpty, true, true);

        return;
      }

      if (this.shouldOutdentNestedBlock(currentBlock)) {
        this.outdentNestedBlockOnBackspace(currentBlock);

        return;
      }

      /**
       * Only reached when the child cannot join the title (see joinsParentText).
       * Notion parity — a NON-EMPTY first/only child of a toggle outdents OUT of
       * the toggle to become a following sibling at the toggle's level, preserving
       * its text. This mirrors the plain-parent "Backspace removes the indent"
       * behaviour above; it is NOT a cross-container merge (the previous toggle's
       * content is untouched). Only toggle containers (the toggle tool and toggle
       * headings, both detected via the `data-blok-toggle-open` marker) take this
       * path — column/callout keep their own empty-child handling below. Empty
       * children still fall through to remove-and-focus-next.
       */
      if (!currentBlock.isEmpty && this.hasToggleParent(currentBlock)) {
        this.outdentNestedBlockOnBackspace(currentBlock);

        return;
      }

      if (this.replaceEmptyCalloutWithParagraph(currentBlock)) {
        return;
      }

      // A column's sole empty child collapses the column itself; otherwise
      // fall back to the toggle-child behaviour (remove + focus next sibling).
      if (!this.removeSoleEmptyColumnChild(currentBlock)) {
        this.removeEmptyToggleChildAndFocusNext(currentBlock);
      }

      return;
    }
    // Previous sibling exists in the same parent — fall through to merge/remove logic

    /**
     * Don't merge across table cell boundaries.
     * When the caret is at the start of the FIRST block in a table cell, Backspace
     * must be a no-op rather than merging the previous cell's last block into the
     * current cell. Merges within the same cell (e.g. the user hit Enter to split a
     * paragraph and now wants to undo it) must still work.
     */
    if (this.isCurrentBlockInsideTableCell && !this.areBlocksInSameTableCell(currentBlock, previousBlock)) {
      return;
    }

    /**
     * Notion-style "reset block type to text first" cascade.
     *
     * Pressing Backspace at the start of a styled single-line text block converts
     * it to a plain paragraph — preserving its text and inline formatting —
     * instead of merging into the previous block or deleting an empty block. A
     * subsequent Backspace then runs the normal merge/remove logic on the
     * now-paragraph block.
     *
     * This central handler covers the styled blocks whose own tools do NOT already
     * reset to text on Backspace: headings and quotes. The list, callout and
     * toggle tools self-convert to a paragraph in their own keydown handlers
     * (which preventDefault), so they never reach here.
     *
     * Toggle headings are excluded: their own element-level keydown handler resets
     * the toggle state first (and preventDefault()s, so this central handler does
     * not run for the empty case). They are detected via the toggle-open marker the
     * header tool renders on its holder.
     */
    const isToggleHeading = currentBlock.holder.querySelector('[data-blok-toggle-open]') !== null;
    const resetsToTextOnBackspace = currentBlock.name === HEADER_TOOL_NAME || currentBlock.name === QUOTE_TOOL_NAME;

    /**
     * A heading with text merges straight into a non-empty text block above at
     * the same level (Notion U098). Any other block above (none, empty, code,
     * list, heading, a child of another parent) still resets it to text first:
     * Notion has no entry for those.
     */
    const headingMergesUp = currentBlock.name === HEADER_TOOL_NAME &&
      !currentBlock.isEmpty &&
      previousBlock !== null &&
      previousBlock.tool.isDefault &&
      previousBlock.parentId === currentBlock.parentId &&
      !previousBlock.isEmpty &&
      !this.isReadOnly(previousBlock) &&
      areBlocksMergeable(previousBlock, currentBlock);

    if (resetsToTextOnBackspace && !isToggleHeading && !headingMergesUp) {
      const defaultToolName = this.Blok.Tools.defaultTool.name;
      const text = currentBlock.currentInput.innerHTML;
      const newBlock = BlockManager.replace(currentBlock, defaultToolName, { text });

      Caret.setToBlock(newBlock, Caret.positions.START);

      return;
    }

    /** Backspace at the start of the first Block: into the page title when there is one. */
    if (previousBlock === null) {
      this.joinIntoTitle(currentBlock);

      return;
    }

    /**
     * If prev Block is empty, it should be removed just like a character.
     *
     * Exception (Notion parity): when the empty previous block is a STYLED block
     * (heading/quote/list — anything that isn't the plain default paragraph) and
     * the current block has text, the text is absorbed INTO the previous block
     * and adopts its type — the destination type wins. Only a plain empty
     * paragraph above is deleted like a line break.
     */
    const previousReadOnly = this.isReadOnly(previousBlock);

    if (previousBlock.isEmpty && !previousReadOnly && !previousIsNested) {
      if (!currentBlock.isEmpty && !previousBlock.tool.isDefault && areBlocksMergeable(previousBlock, currentBlock)) {
        this.mergeBlocks(previousBlock, currentBlock);

        return;
      }

      void BlockManager.removeBlock(previousBlock);

      return;
    }

    /**
     * If current Block is empty, just remove it and set cursor to the previous Block (like we're removing line break char)
     */
    if (currentBlock.isEmpty) {
      void BlockManager.removeBlock(currentBlock);

      // A database never shows its rows' lines on the page (an open row is in
      // the peek, its layout in a hidden pool); a table does show its cells.
      const database = previousIsNested ? this.selfPlacingOwnerBelow(previousBlock, currentBlock) : null;

      // The line above is a table or database only when none of its own lines show.
      if (SELF_PLACING_PARENTS.has(previousBlock.name)) {
        this.Blok.BlockSelection.selectBlock(previousBlock);
      } else if (database !== null && database.name === DATABASE_TOOL_NAME) {
        this.Blok.BlockSelection.selectBlock(database);
      } else if (previousBlock.hasMedia && !areBlocksMergeable(previousBlock, currentBlock)) {
        // Same as Delete before an image: its caption is not a line to land in (user decision).
        this.selectWholeBlock(previousBlock);
      } else {
        Caret.setToBlock(previousBlock, Caret.positions.END);
      }

      return;
    }

    if (previousReadOnly) {
      return;
    }

    /** Text never merges into a table cell or a database from outside it. */
    const closedOwner = previousIsNested ? this.selfPlacingOwnerBelow(previousBlock, currentBlock) : null;

    if (closedOwner !== null) {
      this.Blok.BlockSelection.selectBlock(closedOwner);

      return;
    }

    const bothBlocksMergeable = areBlocksMergeable(previousBlock, currentBlock);

    /**
     * If Blocks could be merged, do it.
     *
     * Otherwise the previous block cannot absorb this one (e.g. an image or other
     * non-mergeable block). Notion SELECTS that previous block so a second
     * Backspace deletes it, rather than silently parking the caret at its end.
     */
    if (bothBlocksMergeable) {
      this.mergeBlocks(previousBlock, currentBlock, false, previousIsNested);
    } else {
      this.Blok.BlockSelection.selectBlock(previousBlock);
    }
  }

  /**
   * Whether `block` has children and no text field of its own (a callout,
   * columns, tabs), so merging it into the line above would throw it away.
   * @param block - the block after the caret
   */
  private isChildrenOnlyContainer(block: Block): boolean {
    return block.contentIds.length > 0 &&
      block.inputs.every(input => input.closest('[data-blok-id]') !== block.holder);
  }

  /**
   * The block before `block` under the same parent, by the tree: columns or a
   * toggle before it count, though their last line comes first in flat order.
   * @param block - the current block
   */
  private previousSiblingOf(block: Block): Block | null {
    return getVisiblePrecedingSibling(this.Blok.BlockManager, block);
  }

  /**
   * The last visible block from `sibling` down to just before `block`: the
   * line drawn right above `block`. Skips blocks in a collapsed toggle, an
   * inactive tab or a comment thread. Falls back to `sibling` itself.
   * @param block - the block the caret is in
   * @param sibling - its previous sibling
   */
  private lineAbove(block: Block, sibling: Block): Block {
    const { BlockManager } = this.Blok;
    const getBlock = (id: string): Block | undefined => BlockManager.getBlockById(id);
    if (sibling === BlockManager.previousBlock) {
      return sibling;
    }

    const between = BlockManager.blocks.slice(BlockManager.getBlockIndex(sibling) + 1, BlockManager.getBlockIndex(block));

    return between.reverse().find(candidate => !isHiddenInTree(candidate, getBlock)) ?? sibling;
  }

  /**
   * Selects `block` as a whole, with no caret left in any of its fields.
   * @param block - the block to select
   */
  private selectWholeBlock(block: Block): void {
    window.getSelection()?.removeAllRanges();

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    this.Blok.BlockSelection.selectBlock(block);
    this.Blok.BlockManager.currentBlock = block;
  }

  /**
   * The first block after `block` in flat order that the user can see: skips
   * blocks in a collapsed toggle, an inactive tab or a comment thread.
   * @param block - the block the caret is in
   */
  private lineBelow(block: Block): Block | null {
    const { BlockManager } = this.Blok;
    const getBlock = (id: string): Block | undefined => BlockManager.getBlockById(id);
    const { nextBlock } = BlockManager;

    if (nextBlock === null || !isHiddenInTree(nextBlock, getBlock)) {
      return nextBlock;
    }

    return BlockManager.blocks
      .slice(BlockManager.getBlockIndex(block) + 1)
      .find(candidate => !isHiddenInTree(candidate, getBlock)) ?? null;
  }

  /**
   * The block's inputs the user can see, its children's included.
   * @param block - the block the caret is in
   */
  private visibleInputs(block: Block): HTMLElement[] {
    const { BlockManager } = this.Blok;
    const getBlock = (id: string): Block | undefined => BlockManager.getBlockById(id);

    return block.inputs.filter((input) => {
      const ownerId = input.closest('[data-blok-id]')?.getAttribute('data-blok-id');
      const owner = ownerId === null || ownerId === undefined ? undefined : getBlock(ownerId);

      return owner === undefined || !isHiddenInTree(owner, getBlock);
    });
  }

  /**
   * The table or database that holds `target` and not `block`, if any.
   * @param target - the line above `block`
   * @param block - the block the caret is in
   */
  private selfPlacingOwnerBelow(target: Block, block: Block): Block | null {
    const { BlockManager } = this.Blok;
    const parentOf = (child: Block): Block | undefined =>
      child.parentId === null ? undefined : BlockManager.getBlockById(child.parentId);
    // Keeps the outermost owner below `block`'s parent.
    const walk = (cursor: Block | undefined, owner: Block | null): Block | null =>
      cursor === undefined || cursor.id === block.parentId
        ? owner
        : walk(parentOf(cursor), SELF_PLACING_PARENTS.has(cursor.name) ? cursor : owner);

    return walk(parentOf(target), null);
  }

  /**
   * Handles delete keydown on Block
   * Removes char after the caret.
   * If caret is at the end of the block, merge next block with current
   * @param event - keydown event
   */
  public handleDelete(event: KeyboardEvent): void {
    const { BlockManager, Caret } = this.Blok;
    const { currentBlock } = BlockManager;

    if (currentBlock === undefined) {
      return;
    }

    /**
     * If some fragment is selected, leave native behaviour
     */
    if (!SelectionUtils.isCollapsed) {
      return;
    }

    /**
     * If caret is not at the end, leave native behaviour
     */
    if (!currentBlock.currentInput || !isCaretAtEndOfInput(currentBlock.currentInput)) {
      return;
    }

    /**
     * All the cases below have custom behaviour, so we don't need a native one
     */
    event.preventDefault();

    if (this.isReadOnly(currentBlock)) {
      return;
    }

    this.closeToolbarIfNotInTableCell();

    // Inputs of a collapsed toggle's children count too, but the user cannot see them.
    const isLastInputFocused = currentBlock.currentInput === this.visibleInputs(currentBlock).at(-1);
    const nextBlock = this.lineBelow(currentBlock);
    // An open toggle's inputs include its children's, so its title is not its last input.
    const joinsFirstChild = nextBlock !== null
      && nextBlock.parentId === currentBlock.id
      && currentBlock.currentInput === this.ownInputs(currentBlock).at(-1)
      && this.joinsChildLines(currentBlock);

    /**
     * For example, caret at the end of the Quote first input (quote text) — just navigate next input (caption)
     */
    if (!isLastInputFocused && !joinsFirstChild) {
      Caret.navigateNext();

      return;
    }

    /**
     * Delete at the end of the last Block should do nothing
     */
    if (nextBlock === null) {
      return;
    }

    /**
     * Don't cross parent block boundaries (e.g., don't operate on blocks outside a toggle).
     * Two joins cross on purpose (user decision): a line and its first child, and
     * the last line nested under plain lines and the outer line after them.
     */
    const joinsOuterLine = !joinsFirstChild && this.joinsOuterLine(currentBlock, nextBlock);

    if (nextBlock.parentId !== currentBlock.parentId && !joinsFirstChild && !joinsOuterLine) {
      return;
    }

    /**
     * Don't merge across table cell boundaries.
     * When the caret is at the end of the LAST block in a table cell, Delete must
     * be a no-op rather than pulling the next cell's first block into the current
     * cell. Merges within the same cell must still work.
     */
    if (this.isCurrentBlockInsideTableCell && !this.areBlocksInSameTableCell(currentBlock, nextBlock)) {
      return;
    }

    // A code block is never glued to the line above (user decision).
    if (nextBlock.name === CODE_TOOL_NAME && !currentBlock.isEmpty) {
      return;
    }

    // Runs before the empty-line paths below: they would remove the parent with its children.
    if (joinsFirstChild) {
      this.joinFirstChild(currentBlock, nextBlock);

      return;
    }

    // An empty line before a toggle goes; the toggle keeps its type and children.
    // Runs before the empty-next and upper-wins paths, which would take the toggle.
    if (currentBlock.isEmpty && findOwn(nextBlock.holder, '[data-blok-toggle-open]') !== null) {
      void BlockManager.removeBlock(currentBlock);
      Caret.setToBlock(nextBlock, Caret.positions.START);
      this.closeToolbarIfNotInTableCell();

      return;
    }

    /**
     * A next block made only of child blocks (a callout, columns) is never
     * merged away: an empty line before it goes, and the caret steps into it.
     */
    if (this.isChildrenOnlyContainer(nextBlock)) {
      if (currentBlock.isEmpty) {
        void BlockManager.removeBlock(currentBlock);
      }

      Caret.setToBlock(nextBlock, Caret.positions.START);
      this.closeToolbarIfNotInTableCell();

      return;
    }

    /**
     * If next Block is empty, it should be removed just like a character
     */
    const nextReadOnly = this.isReadOnly(nextBlock);

    if (nextBlock.isEmpty && !nextReadOnly) {
      void BlockManager.removeBlock(nextBlock);

      return;
    }

    /**
     * Notion parity — the UPPER block's type always wins on a forward-Delete
     * merge, symmetric with Backspace (which already demotes a heading into a
     * preceding paragraph). When the current (upper) block is EMPTY and the next
     * block has mergeable text, the next block's text is pulled UP into the current
     * block, adopting the current block's type. This holds even when the empty
     * upper block is the plain default paragraph (the next styled block is demoted
     * to text) — previously default paragraphs fell through to line-break removal,
     * which let the LOWER block's type win (the m2 divergence).
     *
     * Restricted to TOP-LEVEL blocks: an empty CONTAINER child (toggle/callout/
     * column row) shares its parentId with the next sibling, so this branch would
     * otherwise absorb the sibling's text and delete it. Container children must
     * fall through to the container-aware empty-block handling below (remove self
     * when a previous sibling exists, no-op for a lone first child).
     */
    if (currentBlock.parentId === null && currentBlock.isEmpty && !nextReadOnly && nextBlock.name !== CODE_TOOL_NAME && areBlocksMergeable(currentBlock, nextBlock)) {
      // The empty upper block absorbs the next block's text, so the caret belongs
      // at the START of the merged content (the empty input the pre-merge focus()
      // anchored to is replaced when the merge re-renders — re-anchor after it).
      this.mergeBlocks(currentBlock, nextBlock, true);

      return;
    }

    /**
     * If current Block is empty, just remove it and set cursor to the next Block (like we're removing line break char)
     */
    if (currentBlock.isEmpty) {
      /**
       * If the current block is inside a parent (e.g., toggle), keep navigation within that parent.
       * When there is no previous sibling in the same parent, do nothing to prevent the cursor
       * from exiting the toggle after the flat-array index is decremented past the parent block.
       */
      const hasNoPrevSiblingInParent = this.previousSiblingOf(currentBlock) === null;
      const parentName = currentBlock.parentId === null ? undefined : BlockManager.getBlockById(currentBlock.parentId)?.name;
      // A callout's empty first line goes when a line follows it (user decision).
      const leavesCalloutLine = parentName === 'callout' && nextBlock.parentId === currentBlock.parentId;

      if (currentBlock.parentId !== null && hasNoPrevSiblingInParent && !leavesCalloutLine) {
        // A column's sole empty child collapses the column itself rather than
        // being a no-op like a toggle child.
        const collapsed = this.removeSoleEmptyColumnChild(currentBlock);

        collapsed && this.closeToolbarIfNotInTableCell();

        return;
      }

      void BlockManager.removeBlock(currentBlock);

      // An image's only field is its caption, not text this line could join.
      if (nextBlock.hasMedia && !areBlocksMergeable(currentBlock, nextBlock)) {
        this.selectWholeBlock(nextBlock);
      } else {
        // The next line moves up into the removed line's place, caret at its start.
        Caret.setToBlock(nextBlock, Caret.positions.START);
      }
      this.closeToolbarIfNotInTableCell();

      return;
    }

    const bothBlocksMergeable = !nextReadOnly && areBlocksMergeable(currentBlock, nextBlock);

    /**
     * If Blocks could be merged, do it
     * Otherwise, just navigate to the next block
     */
    if (bothBlocksMergeable) {
      // A collapsed toggle's children stay outside, in its place (user decision).
      const nextCollapsed = findOwn(nextBlock.holder, '[data-blok-toggle-open="false"]') !== null;

      this.mergeBlocks(currentBlock, nextBlock, false, joinsOuterLine, nextCollapsed);
    } else {
      Caret.setToBlock(nextBlock, Caret.positions.START);
    }
  }

  /**
   * The block's own inputs, without its children's.
   * @param block - the block to read
   */
  private ownInputs(block: Block): HTMLElement[] {
    return block.inputs.filter(input => input.closest('[data-blok-id]') === block.holder);
  }

  /**
   * A line with Tab-nested children: no toggle and no container area of its own.
   * @param block - the parent to check
   */
  private isPlainParent(block: Block): boolean {
    return !SELF_PLACING_PARENTS.has(block.name)
      && !this.keepsChildrenOnEnter(block)
      && !this.hasChildArea(block);
  }

  /**
   * Whether the block has a toggle or a container area of its own. A quote's
   * slot only draws its nested lines behind its bar: its keys stay those of a
   * line with Tab-nested children (user decision, lab 2 card 16).
   * @param block - the parent to check
   */
  private hasChildArea(block: Block): boolean {
    return block.name !== QUOTE_TOOL_NAME
      && findOwn(block.holder, '[data-blok-toggle-open], [data-blok-toggle-children], [data-blok-nested-blocks]') !== null;
  }

  /**
   * Whether `block`'s first child line joins it: an open toggle or toggle
   * heading, or a plain line with Tab-nested children (user decision).
   * @param block - the parent line
   */
  private joinsChildLines(block: Block): boolean {
    return findOwn(block.holder, '[data-blok-toggle-open="true"]') !== null || this.isPlainParent(block);
  }

  /**
   * Whether Backspace at the start of `child`, the first child of `parent`,
   * joins its text to the parent's: an open toggle, toggle heading or quote.
   * @param parent - the parent line
   * @param child - its first child, the block the caret is in
   */
  private joinsParentText(parent: Block, child: Block): boolean {
    const opens = findOwn(parent.holder, '[data-blok-toggle-open="true"]') !== null || parent.name === QUOTE_TOOL_NAME;

    return opens
      && !child.isEmpty
      && !this.isReadOnly(parent)
      && this.ownInputs(parent).length > 0
      && areBlocksMergeable(parent, child);
  }

  /**
   * Whether `next` is the line after the last line nested under plain lines
   * (a sub-item before the next outer item). Containers never let it in.
   * @param block - the block the caret is in
   * @param next - the line below it
   */
  private joinsOuterLine(block: Block, next: Block): boolean {
    const { BlockManager } = this.Blok;
    const reaches = (cursor: Block): boolean => {
      if (cursor.parentId === next.parentId) {
        return true;
      }
      const parent = cursor.parentId === null ? undefined : BlockManager.getBlockById(cursor.parentId);

      return parent !== undefined && this.isPlainParent(parent) && reaches(parent);
    };

    return block.parentId !== next.parentId && next.parentId !== block.id && reaches(block);
  }

  /**
   * Delete at the end of a parent line: its first child's text joins it. The
   * child's own children and the later children stay under the parent.
   * @param parent - the block the caret is in
   * @param child - its first child, the line below
   */
  private joinFirstChild(parent: Block, child: Block): void {
    const { BlockManager, Caret } = this.Blok;

    if (child.name === CODE_TOOL_NAME || this.isReadOnly(child)) {
      return;
    }

    if (this.isChildrenOnlyContainer(child)) {
      Caret.setToBlock(child, Caret.positions.START);

      return;
    }

    if (!areBlocksMergeable(parent, child)) {
      // An image's only field is its caption, not a line to land in (user decision).
      if (child.hasMedia) {
        this.selectWholeBlock(child);
      } else {
        Caret.setToBlock(child, Caret.positions.START);
      }

      return;
    }

    if (child.isEmpty) {
      void BlockManager.removeBlock(child);
      Caret.setToBlock(parent, Caret.positions.END);

      return;
    }

    this.mergeBlocks(parent, child, parent.isEmpty, true, true);
  }

  /**
   * Merge passed Blocks
   * @param targetBlock - to which Block we want to merge
   * @param blockToMerge - what Block we want to merge
   */
  private mergeBlocks(targetBlock: Block, blockToMerge: Block, restoreCaretToStart = false, acrossParents = false, keepChildrenOutside = false): void {
    const { BlockManager, Caret } = this.Blok;

    // lastInput also counts child blocks' inputs, which a collapsed toggle hides.
    const ownInputs = targetBlock.inputs.filter(input => input.closest('[data-blok-id]') === targetBlock.holder);
    const joinInput = ownInputs.at(-1) ?? targetBlock.lastInput;

    if (joinInput === undefined) {
      return;
    }

    focus(joinInput, false);

    const options = { ...(acrossParents ? { acrossParents } : {}), ...(keepChildrenOutside ? { keepChildrenOutside } : {}) };
    const merging = Object.keys(options).length > 0
      ? BlockManager.mergeBlocks(targetBlock, blockToMerge, options)
      : BlockManager.mergeBlocks(targetBlock, blockToMerge);

    merging
      .then(() => {
        // For a merge INTO an empty target (forward-Delete "upper wins"), the
        // pre-merge focus() anchored the caret on the empty input that the merge
        // then replaced, so re-anchor it on the merged block's fresh DOM.
        if (restoreCaretToStart) {
          Caret.setToBlock(targetBlock, Caret.positions.START);
        }

        this.closeToolbarIfNotInTableCell();
      })
      .catch(() => {
        // Error handling for mergeBlocks
      });
  }

  /**
   * Handle down and forward keys. Forward is ArrowRight in LTR text and
   * ArrowLeft in RTL text.
   * @param event - keyboard event
   */
  public handleArrowRightAndDown(event: KeyboardEvent): void {
    const keyCode = keyCodeFromEvent(event);

    if (keyCode === null) {
      return;
    }

    /**
     * Skip handling if this is a block movement shortcut (Cmd/Ctrl+Shift+Down)
     * Let the shortcut system handle it instead
     */
    if (isBlockMovementShortcut(event, 'down')) {
      return;
    }

    const isFlipperCombination = Flipper.usedKeys.includes(keyCode) &&
      (!event.shiftKey || keyCode === keyCodes.TAB);

    /**
     * Arrows might be handled on toolbars by flipper
     * Check for Flipper.usedKeys to allow navigate by DOWN and disallow by RIGHT
     */
    if (this.Blok.UI.someToolbarOpened && isFlipperCombination) {
      return;
    }

    /**
     * Close Toolbar when user moves cursor, but keep toolbars open if the user
     * is extending selection with the Shift key so inline interactions remain available.
     * Skip closing when inside a table cell — the toolbar belongs to the parent
     * table block and the hover controller won't re-emit BlockHovered for it.
     */
    if (!event.shiftKey && !this.isCurrentBlockInsideTableCell) {
      this.Blok.InlineToolbar.close();
    }

    const selection = SelectionUtils.get();

    if (selection?.anchorNode && !this.Blok.BlockSelection.anyBlockSelected) {
      this.Blok.BlockManager.setCurrentBlockByChildNode(selection.anchorNode);
    }

    const { currentBlock } = this.Blok.BlockManager;
    const eventTarget = event.target as HTMLElement | null;
    const activeElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const fallbackInputCandidates: Array<HTMLElement | undefined | null> = [
      currentBlock?.inputs.find((input) => eventTarget !== null && input.contains(eventTarget)),
      currentBlock?.inputs.find((input) => activeElement !== null && input.contains(activeElement)),
      eventTarget?.closest(EDITABLE_INPUT_SELECTOR),
      activeElement?.closest(EDITABLE_INPUT_SELECTOR),
    ];
    const caretInput = currentBlock?.currentInput ?? fallbackInputCandidates.find(
      (candidate): candidate is HTMLElement => candidate instanceof HTMLElement
    );
    const caretAtEnd = caretInput !== undefined ? isCaretAtEndOfInput(caretInput) : undefined;
    const shouldEnableCBS =
      (caretAtEnd || this.Blok.BlockSelection.anyBlockSelected) && !this.shouldDeferSelectionToTableCell;

    const isShiftDownKey = event.shiftKey && keyCode === keyCodes.DOWN;
    /** caretAtEnd reads the anchor's block, so it is wrong for a range that already spans blocks. */
    const spansBlocks = selection !== null && selection.anchorNode !== null && selection.focusNode !== null &&
      getEditingHost(selection.anchorNode) !== getEditingHost(selection.focusNode);

    if (isShiftDownKey && shouldEnableCBS && !spansBlocks) {
      this.Blok.CrossBlockSelection.toggleBlockSelectedState();

      return;
    }

    /**
     * Shift+ArrowRight at the END of a block extends the selection into the next
     * block (cross-block selection) — the same path as Shift+ArrowDown — instead
     * of collapsing the caret into the adjacent block. Only fires at the boundary
     * (caret at end, or a block selection already in progress); elsewhere the
     * native within-block shift-extend is left intact.
     */
    const isForwardKey = this.horizontalIntent(event) === 'forward';
    const isShiftRightKey = event.shiftKey && isForwardKey;

    if (isShiftRightKey && shouldEnableCBS) {
      this.Blok.CrossBlockSelection.toggleBlockSelectedState();

      return;
    }

    if (isShiftDownKey) {
      void this.Blok.InlineToolbar.tryToShow();
    }

    if (isShiftDownKey && !this.shouldDeferSelectionToTableCell) {
      if (this.extendTextSelectionDown()) {
        event.preventDefault();
      }

      return;
    }

    const isPlainRightKey = isForwardKey && !event.shiftKey;

    const nbpsTarget = isPlainRightKey && caretInput instanceof HTMLElement
      ? findNbspAfterEmptyInline(caretInput)
      : null;

    if (nbpsTarget !== null) {
      SelectionUtils.setCursor(nbpsTarget.node as unknown as HTMLElement, nbpsTarget.offset);
      event.preventDefault();

      return;
    }

    /**
     * Determine navigation type based on key pressed:
     * - Arrow Down: use vertical navigation (Notion-style line-by-line)
     * - Arrow Right: use horizontal navigation (character-by-character)
     *
     * Plain (no Cmd/Ctrl/Alt) vertical navigation only — symmetric with isRightKey
     * below. A modifier+ArrowDown is a native gesture (Cmd = doc/line end, Ctrl/Alt =
     * paragraph/word) and must fall through to the browser; without this guard Blok
     * half-intercepts it, crossing blocks at a boundary or leaving the caret stuck
     * mid-block in a wrapped paragraph.
     */
    const isDownKey =
      keyCode === keyCodes.DOWN &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey;
    /**
     * Horizontal navigation flag for ArrowRight. Only plain ArrowRight qualifies;
     * Ctrl/Alt (word nav), Shift (handled above as cross-block selection) and Cmd
     * (line-end) do not.
     *
     * Cmd+ArrowRight is the macOS line-end gesture and must stay fully native
     * (symmetric with isDownKey above, which also excludes metaKey): within a
     * multi-line block it moves to the visual line end, and at the block's absolute
     * end the native gesture keeps the caret inside the block — it never crosses into
     * the next block (Notion parity: Cmd+Right is a within-line move / boundary
     * no-op, not a cross-block arrow).
     */
    const isRightKey =
      isForwardKey &&
      !event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey;

    const isNavigated = this.passBlocksWithoutText(() => {
      if (isDownKey) {
        /**
         * Arrow Down: Notion-style vertical navigation
         * Only navigate to next block when caret is at the last line.
         * Pass allowBlockCreation=false so arrowing past the last block never
         * spawns a trailing paragraph (only Enter creates blocks, like Notion).
         */
        return this.Blok.Caret.navigateVerticalNext(false);
      }

      if (isRightKey) {
        /**
         * Arrow Right: horizontal navigation
         * Navigate to next block when caret is at the end of input. Block creation
         * is disabled so the caret never spawns a trailing paragraph on Arrow Right.
         */
        return this.Blok.Caret.navigateNext(false, false);
      }

      return false;
    });

    if (isNavigated) {
      /**
       * Default behaviour moves cursor by 1 character, we need to prevent it
       */
      event.preventDefault();

      /**
       * Reposition the toolbar at the new block, but keep the block-action gutter
       * (plus button + settings toggler) hidden — caret navigation should not pop
       * the handles, matching Notion where they appear on hover only. Positioning
       * still happens so a later hover/click lands at the right place.
       */
      this.Blok.Toolbar.moveAndOpen(this.Blok.BlockManager.currentBlock);
      this.Blok.Toolbar.hideBlockActions();

      return;
    }

    /**
     * After caret is set, update Block input index
     */
    delay(() => {
      /** Check currentBlock for case when user moves selection out of Blok */
      if (this.Blok.BlockManager.currentBlock) {
        this.Blok.BlockManager.currentBlock.updateCurrentInput();
      }

    }, 20)();

    /**
     * Clear blocks selection by arrows
     */
    this.Blok.BlockSelection.clearSelection(event);
  }

  /**
   * Shift+Home and Shift+End when the selection spans two blocks. The browser
   * clamps the extend to the anchor's block, so move the focus to its line
   * start or end here.
   * @param event - keydown
   */
  public handleShiftLineBoundary(event: KeyboardEvent): void {
    const isLineKey = event.key === 'Home' || event.key === 'End';

    if (!isLineKey || !event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }

    const selection = SelectionUtils.get();

    if (!selection?.anchorNode || !selection.focusNode) {
      return;
    }

    const anchor = { node: selection.anchorNode, offset: selection.anchorOffset };
    const focusHost = getEditingHost(selection.focusNode);

    if (focusHost === null || focusHost === getEditingHost(anchor.node)) {
      return;
    }

    selection.collapse(selection.focusNode, selection.focusOffset);
    selection.modify('move', event.key === 'End' ? 'forward' : 'backward', 'lineboundary');

    if (selection.focusNode === null) {
      return;
    }

    applyDirectedSpanningSelection(anchor, { node: selection.focusNode, offset: selection.focusOffset });
    event.preventDefault();
  }

  /**
   * Shift+ArrowDown on the last line of a block: keep the anchor and move the
   * focus to the same column in the next block, as Notion does. Each block is
   * its own editing host, so the browser cannot extend across on its own.
   * A range that already spans two blocks also moves its focus down a line
   * inside its own block here, since the browser would clamp that extend.
   * @returns true when this handled the key
   */
  private extendTextSelectionDown(): boolean {
    const { BlockManager, Caret } = this.Blok;
    const selection = SelectionUtils.get();

    if (!selection?.anchorNode || !selection.focusNode) {
      return false;
    }

    const anchor = { node: selection.anchorNode, offset: selection.anchorOffset };
    const focus = { node: selection.focusNode, offset: selection.focusOffset };

    BlockManager.setCurrentBlockByChildNode(focus.node);

    const focusHost = getEditingHost(focus.node);
    const spansBlocks = focusHost !== getEditingHost(anchor.node);

    /** The browser clamps an extend across blocks, so move the focus one line down by hand. */
    const moveFocusDownOneLine = (): boolean => {
      selection.collapse(focus.node, focus.offset);
      selection.modify('move', 'forward', 'line');

      const lineDown = selection.focusNode === null ? focus : { node: selection.focusNode, offset: selection.focusOffset };

      applyDirectedSpanningSelection(anchor, lineDown);

      return true;
    };

    /** No block below: navigation could insert one, and Shift must never add a block. */
    if (BlockManager.nextVisibleBlock === null) {
      return spansBlocks && moveFocusDownOneLine();
    }

    /** Caret helpers read a collapsed caret, so navigate from the focus alone. */
    selection.collapse(focus.node, focus.offset);

    /**
     * An open inline toolbar can cover the next block, and the column lookup
     * would hit it and fall back to offset 0. It reopens on the new selection.
     */
    if (this.Blok.InlineToolbar.opened && focusHost !== null && isCaretAtLastLine(focusHost)) {
      this.Blok.InlineToolbar.close(false);
    }

    /** Shift only selects: it must never append a block, so no undo step appears. */
    if (!Caret.navigateVerticalNext(false, false)) {
      if (spansBlocks) {
        return moveFocusDownOneLine();
      }
      /** setBaseAndExtent keeps a backward selection backward. */
      selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);

      return false;
    }

    const moved = SelectionUtils.get();

    if (this.Blok.BlockSelection.anyBlockSelected || !moved?.focusNode) {
      return true;
    }

    const anchorBlock = BlockManager.getBlockByChildNode(anchor.node);
    const targetBlock = BlockManager.getBlockByChildNode(moved.focusNode);

    /** Same rule as a mouse drag: a range stops where canSelectTextAcross says no. */
    if (
      anchorBlock !== undefined &&
      targetBlock !== undefined &&
      anchorBlock !== targetBlock &&
      !this.Blok.CrossBlockSelection.canSelectTextAcross(anchorBlock, targetBlock)
    ) {
      return true;
    }

    applyDirectedSpanningSelection(anchor, { node: moved.focusNode, offset: moved.focusOffset });

    return true;
  }

  /**
   * Shift+ArrowUp on the first line of a block: keep the anchor and move the
   * focus to the same column in the previous block. Mirrors
   * {@link extendTextSelectionDown}. A range that already spans two blocks
   * also moves its focus up a line inside its own block here, since the
   * browser would clamp that extend to the anchor's block.
   * @returns true when this handled the key
   */
  private extendTextSelectionUp(): boolean {
    const { BlockManager, Caret } = this.Blok;
    const selection = SelectionUtils.get();

    if (!selection?.anchorNode || !selection.focusNode) {
      return false;
    }

    const anchor = { node: selection.anchorNode, offset: selection.anchorOffset };
    const focus = { node: selection.focusNode, offset: selection.focusOffset };

    BlockManager.setCurrentBlockByChildNode(focus.node);

    const focusHost = getEditingHost(focus.node);
    const spansBlocks = focusHost !== getEditingHost(anchor.node);

    /** The browser clamps an extend across blocks, so move the focus one line up by hand. */
    const moveFocusUpOneLine = (): boolean => {
      selection.collapse(focus.node, focus.offset);
      selection.modify('move', 'backward', 'line');

      const lineUp = selection.focusNode === null ? focus : { node: selection.focusNode, offset: selection.focusOffset };

      applyDirectedSpanningSelection(anchor, lineUp);

      return true;
    };

    const restore = (): boolean => {
      if (spansBlocks) {
        return moveFocusUpOneLine();
      }
      applyDirectedSpanningSelection(anchor, focus);

      return false;
    };

    if (BlockManager.previousVisibleBlock === null) {
      return spansBlocks && moveFocusUpOneLine();
    }

    /** Caret helpers read a collapsed caret, so navigate from the focus alone. */
    selection.collapse(focus.node, focus.offset);

    /** An open inline toolbar can cover the previous block and break the column lookup. */
    if (this.Blok.InlineToolbar.opened && focusHost !== null && isCaretAtFirstLine(focusHost)) {
      this.Blok.InlineToolbar.close(false);
    }

    if (!Caret.navigateVerticalPrevious()) {
      return restore();
    }

    const moved = SelectionUtils.get();

    if (this.Blok.BlockSelection.anyBlockSelected || !moved?.focusNode) {
      return true;
    }

    const anchorBlock = BlockManager.getBlockByChildNode(anchor.node);
    const targetBlock = BlockManager.getBlockByChildNode(moved.focusNode);

    /** The move can land in the page title, which a text range must not reach. */
    if (targetBlock === undefined) {
      return restore();
    }

    /** Same rule as a mouse drag: a range stops where canSelectTextAcross says no. */
    if (
      anchorBlock !== undefined &&
      anchorBlock !== targetBlock &&
      !this.Blok.CrossBlockSelection.canSelectTextAcross(anchorBlock, targetBlock)
    ) {
      return true;
    }

    applyDirectedSpanningSelection(anchor, { node: moved.focusNode, offset: moved.focusOffset });

    return true;
  }

  /**
   * Handle up and backward keys. Backward is ArrowLeft in LTR text and
   * ArrowRight in RTL text.
   * @param event - keyboard event
   */
  public handleArrowLeftAndUp(event: KeyboardEvent): void {
    /**
     * Arrows might be handled on toolbars by flipper
     * Check for Flipper.usedKeys to allow navigate by UP and disallow by LEFT
     */
    const toolbarOpened = this.Blok.UI.someToolbarOpened;

    const keyCode = keyCodeFromEvent(event);

    if (keyCode === null) {
      return;
    }

    /**
     * Skip handling if this is a block movement shortcut (Cmd/Ctrl+Shift+Up)
     * Let the shortcut system handle it instead
     */
    if (isBlockMovementShortcut(event, 'up')) {
      return;
    }

    if (toolbarOpened && Flipper.usedKeys.includes(keyCode) && (!event.shiftKey || keyCode === keyCodes.TAB)) {
      return;
    }

    if (toolbarOpened && !this.isCurrentBlockInsideTableCell) {
      this.Blok.UI.closeAllToolbars();
    }

    /**
     * Close Toolbar when user moves cursor, but preserve it for Shift-based selection changes.
     * Skip closing when inside a table cell — the toolbar belongs to the parent
     * table block and the hover controller won't re-emit BlockHovered for it.
     */
    if (!event.shiftKey && !this.isCurrentBlockInsideTableCell) {
      this.Blok.InlineToolbar.close();
    }

    const selection = window.getSelection();

    if (selection?.anchorNode && !this.Blok.BlockSelection.anyBlockSelected) {
      this.Blok.BlockManager.setCurrentBlockByChildNode(selection.anchorNode);
    }

    const { currentBlock } = this.Blok.BlockManager;
    const eventTarget = event.target as HTMLElement | null;
    const activeElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const fallbackInputCandidates: Array<HTMLElement | undefined | null> = [
      currentBlock?.inputs.find((input) => eventTarget !== null && input.contains(eventTarget)),
      currentBlock?.inputs.find((input) => activeElement !== null && input.contains(activeElement)),
      eventTarget?.closest(EDITABLE_INPUT_SELECTOR),
      activeElement?.closest(EDITABLE_INPUT_SELECTOR),
    ];
    const caretInput = currentBlock?.currentInput ?? fallbackInputCandidates.find(
      (candidate): candidate is HTMLElement => candidate instanceof HTMLElement
    );
    const caretAtStart = caretInput !== undefined ? isCaretAtStartOfInput(caretInput) : undefined;
    const shouldEnableCBS =
      (caretAtStart || this.Blok.BlockSelection.anyBlockSelected) && !this.shouldDeferSelectionToTableCell;

    const isShiftUpKey = event.shiftKey && keyCode === keyCodes.UP;

    if (isShiftUpKey && shouldEnableCBS) {
      this.Blok.CrossBlockSelection.toggleBlockSelectedState(false);

      return;
    }

    /**
     * Shift+ArrowLeft at the START of a block extends the selection into the
     * previous block (cross-block selection) — the same path as Shift+ArrowUp —
     * instead of collapsing the caret into the adjacent block. Only fires at the
     * boundary (caret at start, or a block selection already in progress);
     * elsewhere the native within-block shift-extend is left intact.
     */
    const isBackwardKey = this.horizontalIntent(event) === 'backward';
    const isShiftLeftKey = event.shiftKey && isBackwardKey;

    if (isShiftLeftKey && shouldEnableCBS) {
      this.Blok.CrossBlockSelection.toggleBlockSelectedState(false);

      return;
    }

    if (isShiftUpKey) {
      void this.Blok.InlineToolbar.tryToShow();
    }

    if (isShiftUpKey && !this.shouldDeferSelectionToTableCell) {
      if (this.extendTextSelectionUp()) {
        event.preventDefault();
      }

      return;
    }

    /**
     * Determine navigation type based on key pressed:
     * - Arrow Up: use vertical navigation (Notion-style line-by-line)
     * - Arrow Left: use horizontal navigation (character-by-character)
     *
     * Plain (no Cmd/Ctrl/Alt) vertical navigation only — symmetric with isLeftKey
     * below. A modifier+ArrowUp is a native gesture (Cmd = doc/line start, Ctrl/Alt =
     * paragraph/word) and must fall through to the browser; without this guard Blok
     * half-intercepts it, crossing blocks at a boundary or leaving the caret stuck
     * mid-block in a wrapped paragraph.
     */
    const isUpKey =
      keyCode === keyCodes.UP &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey;
    /**
     * Horizontal navigation flag for ArrowLeft. Only plain ArrowLeft qualifies;
     * Ctrl/Alt (word nav), Shift (handled above as cross-block selection) and Cmd
     * (line-start) do not.
     *
     * Cmd+ArrowLeft is the macOS line-start gesture and must stay fully native
     * (symmetric with isUpKey above, which also excludes metaKey): within a
     * multi-line block it moves to the visual line start, and at the block's absolute
     * start the native gesture keeps the caret inside the block — it never crosses
     * into the previous block (Notion parity: Cmd+Left is a within-line move /
     * boundary no-op, not a cross-block arrow).
     */
    const isLeftKey =
      isBackwardKey &&
      !event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey;

    const isNavigated = this.passBlocksWithoutText(() => {
      if (isUpKey) {
        /**
         * Arrow Up: Notion-style vertical navigation
         * Only navigate to previous block when caret is at the first line
         */
        return this.Blok.Caret.navigateVerticalPrevious();
      }

      if (isLeftKey) {
        /**
         * Arrow Left: horizontal navigation
         * Navigate to previous block when caret is at the start of input
         */
        return this.Blok.Caret.navigatePrevious();
      }

      return false;
    });

    if (isNavigated) {
      /**
       * Default behaviour moves cursor by 1 character, we need to prevent it
       */
      event.preventDefault();

      /**
       * Reposition the toolbar at the new block, but keep the block-action gutter
       * (plus button + settings toggler) hidden — caret navigation should not pop
       * the handles, matching Notion where they appear on hover only. Positioning
       * still happens so a later hover/click lands at the right place.
       */
      this.Blok.Toolbar.moveAndOpen(this.Blok.BlockManager.currentBlock);
      this.Blok.Toolbar.hideBlockActions();

      return;
    }

    /**
     * After caret is set, update Block input index
     */
    delay(() => {
      /** Check currentBlock for case when user ends selection out of Blok and then press arrow-key */
      if (this.Blok.BlockManager.currentBlock) {
        this.Blok.BlockManager.currentBlock.updateCurrentInput();
      }

    }, 20)();

    /**
     * Clear blocks selection by arrows
     */
    this.Blok.BlockSelection.clearSelection(event);
  }

  /**
   * When Backspace is pressed at the start of an empty toggle child block that has no
   * previous sibling in the same parent, remove the block and move the caret to the
   * next sibling (if one exists in the same parent).
   */
  private removeEmptyToggleChildAndFocusNext(block: Block): void {
    if (!block.isEmpty) {
      return;
    }

    const { BlockManager, Caret } = this.Blok;
    const nextBlock = BlockManager.nextBlock;

    if (nextBlock === null || nextBlock.parentId !== block.parentId) {
      return;
    }

    const parent = block.parentId === null ? undefined : BlockManager.getBlockById(block.parentId);
    // An open toggle's title sits right above its first line (user decision).
    const title = parent !== undefined && findOwn(parent.holder, '[data-blok-toggle-open="true"]') !== null
      ? this.ownInputs(parent).at(-1)
      : undefined;

    void BlockManager.removeBlock(block);

    if (parent !== undefined && title !== undefined) {
      // setToBlock(END) would land in the toggle's last child line.
      BlockManager.currentBlock = parent;
      parent.currentInput = title;
      focus(title, false);
    } else {
      Caret.setToBlock(nextBlock, Caret.positions.START);
    }
  }

  /**
   * When `block` is the SOLE child of a `column` and is empty, remove it so the
   * now-empty column is dropped: a column is pure layout and must not linger
   * empty. BlockManager.removeBlock cascades — deleting the last child removes
   * the column, which unwraps the column_list if it collapses to one column.
   *
   * Returns true when it handled the removal. A column with OTHER children is
   * left to the generic empty-child path so the column survives, so this only
   * fires for the sole-child case (returns false otherwise — including for
   * non-column parents such as toggles/callouts).
   */
  private removeSoleEmptyColumnChild(block: Block): boolean {
    if (!block.isEmpty || block.parentId === null) {
      return false;
    }

    const parentBlock = this.Blok.BlockManager.getBlockById(block.parentId);

    if (parentBlock === undefined || parentBlock.name !== 'column' || parentBlock.contentIds.length > 1) {
      return false;
    }

    const { BlockManager, Caret } = this.Blok;

    void BlockManager.removeBlock(block);

    const newCurrentBlock = BlockManager.currentBlock;

    if (newCurrentBlock) {
      Caret.setToBlock(newCurrentBlock, Caret.positions.END);
    }

    return true;
  }

  /**
   * When `block` is the SOLE child of a callout and is empty, turn the callout
   * into an empty paragraph and put the caret in it (Notion). The child goes
   * first: `replace` keeps the old block's children nested under the new one.
   * Returns true when it handled the key.
   */
  private replaceEmptyCalloutWithParagraph(block: Block): boolean {
    if (!block.isEmpty || block.parentId === null) {
      return false;
    }

    const { BlockManager, Caret, Tools } = this.Blok;
    const callout = BlockManager.getBlockById(block.parentId);

    if (callout === undefined || callout.name !== 'callout' || callout.contentIds.length > 1) {
      return false;
    }

    BlockManager.transactForTool(() => {
      void BlockManager.removeBlock(block, false);

      const paragraph = BlockManager.replace(callout, Tools.defaultTool.name, { text: '' });

      Caret.setToBlock(paragraph, Caret.positions.START);
    });

    return true;
  }

  /**
   * Backspace "remove one indent level": outdent a block nested under a plain
   * structural parent by one level, preserving its content and keeping the caret
   * at its start. Mirrors the Tab handler — the reparent runs inside a single
   * `transactMoves` group so one Cmd+Z reverses it, and the toolbar is
   * repositioned against the new (shallower) geometry.
   * @param block - the current block being outdented (BlockManager.currentBlock)
   */
  private outdentNestedBlockOnBackspace(block: Block): void {
    const { YjsManager, Caret, Toolbar } = this.Blok;

    const reparent = (): void => {
      this.outdentCurrentBlock();
    };

    if (typeof YjsManager.transactMoves === 'function') {
      YjsManager.transactMoves(reparent);
    } else {
      reparent();
    }

    Caret.setToBlock(block, Caret.positions.START);
    Toolbar.moveAndOpen(block);
  }

  /**
   * A plain arrow from a caret never selects a block (RULES E30). It goes on
   * past blocks with no text (a divider, a page link). With no text past them,
   * the caret stays where it was.
   * @param move - one caret move; returns true when it moved
   * @returns true when the key was used
   */
  private passBlocksWithoutText(move: () => boolean): boolean {
    const { BlockManager, BlockSelection, Caret } = this.Blok;
    const from = BlockManager.currentBlock;

    if (from?.focusable !== true || BlockSelection.anyBlockSelected) {
      return move();
    }
    const pass = { stopped: false };
    const run = (passed: boolean, hops: number): 'landed' | 'unmoved' | 'stuck' => {
      pass.stopped = false;
      const moved = move();

      if (moved && !pass.stopped) {
        return 'landed';
      }
      if (!moved && !passed) {
        return 'unmoved';
      }

      return !moved || hops <= 0 ? 'stuck' : run(true, hops - 1);
    };

    Caret.arrowPass = pass;
    try {
      const result = run(false, BlockManager.blocks.length);

      // The caret range never moved, so only the current block goes back.
      if (result === 'stuck') {
        BlockManager.currentBlock = from;
      }

      return result !== 'unmoved';
    } finally {
      Caret.arrowPass = null;
    }
  }
}
