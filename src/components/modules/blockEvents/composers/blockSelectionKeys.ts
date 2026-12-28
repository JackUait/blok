import type { Block } from '../../../block';
import type { BlokModules } from '../../../../types-internal/blok-modules';
import { applyDirectedSpanningSelection, getEditingHost, textRangeDeletePlan } from '../../../selection/cross-block-range';
import { SELF_PLACING_PARENTS } from '../../../../tools/nested-blocks';
import { isInsideTableCell } from '../../../../tools/table/table-restrictions';
import type { CrossBlockTextSelection } from '../../../selection/cross-block-range';
import { SelectionUtils } from '../../../selection/index';
import { createSelector, DATA_ATTR } from '../../../constants';
import { areBlocksMergeable } from '../../../utils/blocks';
import { focus } from '../../../utils/caret/index';
import { findOwn } from '../../../utils/own-element';
import { findCommonNestedContainer, scheduleCaretIntoNestedContainer } from '../../../utils/nested-container-caret';
import { announceDeletedRoots, selectionRoots } from '../../../utils/selection-roots';
import { LIST_TOOL_NAME } from '../constants';
import { isFocusedControl, isPrintableKeyEvent } from '../utils/keyboard';

import { BlockEventComposer } from './__base';
import { adoptFollowingSiblings, canOutdent, getIndentTarget, openIndentTarget } from './structural-siblings';
import { deletesChildren, isChildToolAllowed } from '../../../utils/child-tools';
import { resolveCaretRange } from '../../collaboration/caret-position';
import { hiddenAncestors } from '../../blockManager/new-block-placement';
import { carriesReadOnly } from '../../../utils/read-only-blocks';
import { deleteWithTrashToast } from '../../../utils/trash-toast';
import { askBeforeDelete, deleteAsker, holdsLockedRoot, isAskingBeforeDelete } from '../../../utils/delete-confirm';
import { PopoverRegistry } from '../../../utils/popover/popover-registry';
import { runSelectionActions, shortcut, type SelectionAction, type SelectionKeyContext } from './selection-actions';
import { SelectionKeyActions } from './selection-key-actions';
import { SelectionFormat } from './selection-format';
import { isModKey } from '../../../utils/mod-key';
import { inOneUndoStep } from '../../../utils/one-undo-step';

const EDITING_HOST_SELECTOR = '[contenteditable]:not([contenteditable="false"])';

/**
 * The editing host around a node. A `contenteditable="false"` chip inside a
 * host is skipped, so a range ending in a mention still finds the host.
 * @param node - a range boundary
 */
const editingHostOf = (node: Node): HTMLElement | null => {
  const element = node instanceof Element ? node : node.parentElement;

  return element?.closest<HTMLElement>(EDITING_HOST_SELECTOR) ?? null;
};

/** Keys that only hold a modifier: pressing one is not a key on the selection yet. */
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn', 'AltGraph', 'OS']);

const EDITABLE_SELECTOR = '[contenteditable]:not([contenteditable="false"])';

const insideEditable = (target: EventTarget | null): boolean => target instanceof Element && target.closest(EDITABLE_SELECTOR) !== null;

/** A key that would type: a letter, a digit, "/", Space (RULES K2). Option and AltGr type too. */
const isTyping = (event: KeyboardEvent): boolean => isPrintableKeyEvent(event)
  && event.key !== 'Enter'
  && !event.metaKey
  && (!event.ctrlKey || (event.altKey && (event.getModifierState?.('AltGraph') || event.key.charCodeAt(0) > 127)));

const outsideTableCells = ({ roots }: SelectionKeyContext): boolean => roots.every((block) => !isInsideTableCell(block));

const isTab = (event: KeyboardEvent): boolean => event.key === 'Tab' && !event.metaKey && !event.ctrlKey && !event.altKey;

const isSelectAll = (event: KeyboardEvent): boolean => isModKey(event) && !event.shiftKey && !event.altKey && event.code === 'KeyA';

/** Keys that edit, so they do nothing where editing is off (RULES L2). */
const EDIT_KEYS = new Set(['Enter', 'Backspace', 'Delete', 'Tab']);

/**
 * BlockSelectionKeys Composer handles keyboard interactions when blocks are selected.
 *
 * Every key on a block selection goes through one ordered table, whatever
 * made the selection (RULES K1). Also handles:
 * - Delete/Backspace of selected blocks
 * - Cmd+C / Cmd+X for copy/cut of selected blocks
 * - List indent/outdent with Tab/Shift+Tab
 * - Keys over a cross-block text selection
 */
export class BlockSelectionKeys extends BlockEventComposer {
  private readonly selectionActions = new SelectionKeyActions(this.Blok);

  /**
   * @param blok - the editor's modules; a composer's set has no BlockEvents
   * @param extend - grows or shrinks the selection on Shift+Up/Down (BlockEvents.extendBlockSelection)
   */
  constructor(blok: BlokModules, private readonly extend: (event: KeyboardEvent) => void = () => undefined) {
    super(blok);
  }

  private selectionFormat?: SelectionFormat;

  private actionTable?: SelectionAction[];

  /**
   * The actions for keys on a block selection, in order: a key runs the first
   * one whose shortcut matches and whose checks pass (RULES K1). Another lane
   * adds its key here, in one line, with its code in its own file.
   */
  private get table(): SelectionAction[] {
    if (this.actionTable !== undefined) {
      return this.actionTable;
    }
    const actions = this.selectionActions;
    const editable = (context: SelectionKeyContext): boolean => actions.canEdit(context);
    /**
     * A caret move that is not an arrow (Caret.setToBlock) still selects a block
     * with no text; the next arrow goes on with the caret. Arrows pass such a
     * block (RULES E30, KeyboardNavigation.passBlocksWithoutText).
     * Read-only has no caret, and its blocks no inputs (RULES L1).
     */
    const notCaretStop = ({ selected }: SelectionKeyContext): boolean =>
      BlockSelection.navigationModeEnabled || ReadOnly.isEnabled || selected.length !== 1 || selected[0].focusable;
    const { BlockSelection, ReadOnly } = this.Blok;

    this.selectionFormat ??= new SelectionFormat(this.Blok);
    const format = this.selectionFormat;

    this.actionTable = [
      // Turn into, Cmd+Shift+H and the mark keys (selection-format.ts).
      { id: 'format', keys: (event) => event.metaKey || event.ctrlKey, run: ({ event }) => format.handle(event) },
      { id: 'delete', keys: (event) => event.key === 'Backspace' || event.key === 'Delete', checks: [ editable ], run: (context) => this.deleteSelection(context) },
      { id: 'enter', keys: shortcut('Enter'), checks: [ editable ], run: (context) => actions.enter(context) },
      { id: 'activate', keys: shortcut('Enter', { mod: true }), run: (context) => actions.activate(context) },
      { id: 'activate-new-tab', keys: shortcut('Enter', { mod: true, shift: true }), run: (context) => actions.activateInNewTab(context) },
      { id: 'full-screen', keys: shortcut(' '), run: (context) => actions.openFullScreen(context) },
      // Space with focus on the page keeps its scroll.
      { id: 'type', keys: isTyping, run: () => undefined, keepDefault: ({ event }) => event.key === ' ' && !insideEditable(event.target) },
      { id: 'escape', keys: shortcut('Escape'), run: (context) => actions.escape(context) },
      { id: 'up', keys: shortcut('ArrowUp'), checks: [ notCaretStop ], run: (context) => actions.step(context, -1) },
      { id: 'down', keys: shortcut('ArrowDown'), checks: [ notCaretStop ], run: (context) => actions.step(context, 1) },
      { id: 'sibling-up', keys: shortcut('ArrowUp', { alt: true }), run: (context) => actions.sibling(context, -1) },
      { id: 'sibling-down', keys: shortcut('ArrowDown', { alt: true }), run: (context) => actions.sibling(context, 1) },
      { id: 'first', keys: shortcut('ArrowUp', { mod: true }), run: () => { actions.edge('first'); } },
      { id: 'last', keys: shortcut('ArrowDown', { mod: true }), run: () => { actions.edge('last'); } },
      { id: 'left', keys: shortcut('ArrowLeft'), checks: [ notCaretStop ], run: (context) => actions.left(context) },
      { id: 'right', keys: shortcut('ArrowRight'), checks: [ notCaretStop ], run: (context) => actions.right(context) },
      // Shift+Up/Down grow or shrink the set. In a table cell the table's own cell selection takes them.
      { id: 'extend', keys: shortcut([ 'ArrowUp', 'ArrowDown' ], { shift: true }), checks: [ outsideTableCells ], run: ({ event }) => this.extend(event) },
      { id: 'indent', keys: isTab, checks: [ editable ], run: ({ event }) => this.handleIndent(event) },
      { id: 'select-all', keys: isSelectAll, run: ({ roots }) => BlockSelection.selectNextStage(roots[0]) },
      // Shift+Enter and an edit key where editing is off do nothing (K8, L2).
      // On a Mac that covers Control+Enter: left to the page, Enter would add a block. Control+Tab is the browser's.
      { id: 'no-edit', keys: (event) => EDIT_KEYS.has(event.key) && !isModKey(event) && !(event.key === 'Tab' && event.ctrlKey), run: () => undefined },
    ];

    return this.actionTable;
  }

  /**
   * A key on a block selection, from the editor-wide keydown, before any
   * block's own handler. Also an arrow with nothing selected, which selects
   * the pivot a delete or Escape left (RULES K11).
   * @param event - the keydown
   * @returns true when an action took the key
   */
  public dispatch(event: KeyboardEvent): boolean {
    const { BlockSelection } = this.Blok;
    const selecting = BlockSelection.anyBlockSelected;

    const { rows } = this.selectionActions;

    if ((!selecting && !this.selectionActions.hasPivot() && !rows.active) || !this.mayDispatch(event)) {
      return false;
    }
    if (!selecting) {
      return rows.key(event) || this.arrowToPivot(event);
    }
    rows.drop();
    if (MODIFIER_KEYS.has(event.key)) {
      return false;
    }
    this.selectionActions.forgetPivot();
    this.dropCaret();
    const selected = BlockSelection.selectedBlocks;

    return runSelectionActions(this.table, { event, selected, roots: selectionRoots(selected) }) !== undefined;
  }

  /**
   * Whether the key is the selection's: no menu, drag or text range has it,
   * and it was pressed on the page or in this editor, not in a field.
   * @param event - the keydown
   */
  private mayDispatch(event: KeyboardEvent): boolean {
    const { BlockSettings, CrossBlockSelection, DragManager, InlineToolbar, Toolbar, UI } = this.Blok;
    const target = event.target;

    if (event.isComposing || DragManager.isDragging || CrossBlockSelection.textSelection !== null) {
      return false;
    }
    if (PopoverRegistry.instance.hasOpenPopovers() || Toolbar.toolbox.opened || BlockSettings.opened || InlineToolbar.opened) {
      return false;
    }
    // The ⋮⋮ handle keeps focus after its menu closes; the key is still the selection's (RULES K1).
    const ownControl = isFocusedControl(target) && !(target instanceof Element && target.closest(createSelector(DATA_ATTR.toolbar)) !== null);

    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || ownControl) {
      return false;
    }

    return !(target instanceof Element) || target === document.body || UI.nodes.wrapper.contains(target);
  }

  /**
   * A block selection has no caret (RULES §0): drop one an origin left in a
   * block's text, so every origin gives the key the same start.
   */
  private dropCaret(): void {
    const active = document.activeElement;

    if (!(active instanceof HTMLElement) || !insideEditable(active) || !this.Blok.UI.nodes.wrapper.contains(active)) {
      return;
    }
    SelectionUtils.get()?.removeAllRanges();
    active.blur();
  }

  /**
   * Up or Down with nothing selected and no caret in a block (RULES K11, K13).
   * @param event - the keydown
   */
  private arrowToPivot(event: KeyboardEvent): boolean {
    if (!shortcut([ 'ArrowUp', 'ArrowDown' ])(event)) {
      return false;
    }
    if (insideEditable(document.activeElement) || this.selectionElsewhere() || !this.selectionActions.selectPivot(event.key === 'ArrowDown' ? 1 : -1)) {
      this.selectionActions.forgetPivot();

      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    return true;
  }

  /**
   * Whether another editor on the page holds a block selection. Every editor
   * hears a key on <body>; a stale pivot here must not take it from that one.
   */
  private selectionElsewhere(): boolean {
    const wrapper = this.Blok.UI.nodes.wrapper;

    return Array.from(document.querySelectorAll(createSelector(DATA_ATTR.selected, 'true'))).some((node) => !wrapper.contains(node));
  }

  /**
   * Backspace/Delete on the selection (RULES K10), leaving the pivot for the next arrow (K11).
   * @param context - the key and the selection
   */
  private deleteSelection(context: SelectionKeyContext): boolean {
    this.selectionActions.rememberDeletePivot(context);

    if (this.handleDeletion(context.event)) {
      return true;
    }
    this.selectionActions.forgetPivot();

    return false;
  }

  /**
   * Get the depth of a list block from its data attribute.
   * @param block - the block to get depth from
   * @returns depth value (0 if not found or not a list)
   */
  private getListBlockDepth(block: Block): number {
    const depthAttr = block.holder?.querySelector('[data-list-depth]')?.getAttribute('data-list-depth');

    return depthAttr ? parseInt(depthAttr, 10) : 0;
  }

  /**
   * Check if all of the given list items can be indented.
   * Each item must have a previous list item, and its depth must be <= previous item's depth.
   * @param listItems - the list blocks to test
   * @returns true if all of them can be indented
   */
  private canIndentListItems(listItems: Block[]): boolean {
    const { BlockManager } = this.Blok;
    const selectedSet = new Set(listItems);

    for (const block of listItems) {
      const blockIndex = BlockManager.getBlockIndex(block);

      if (blockIndex === undefined) {
        return false;
      }

      const previousBlock = blockIndex > 0
        ? BlockManager.getBlockByIndex(blockIndex - 1)
        : undefined;

      const isFirstInGroup = !previousBlock || previousBlock.name !== LIST_TOOL_NAME;

      // First-in-group items can nest one level; mid-list items can't exceed previous depth
      if (isFirstInGroup && this.getListBlockDepth(block) >= 1) {
        return false;
      }
      if (isFirstInGroup) {
        continue;
      }

      /**
       * If the predecessor is also selected, both will be indented together,
       * so the relative depth difference is preserved — skip the check.
       */
      if (selectedSet.has(previousBlock)) {
        continue;
      }

      if (this.getListBlockDepth(block) > this.getListBlockDepth(previousBlock)) {
        return false;
      }
    }

    return true;
  }

  /**
   * Check if all of the given list items can be outdented (all have depth > 0).
   * @param listItems - the list blocks to test
   * @returns true if all of them can be outdented
   */
  private canOutdentListItems(listItems: Block[]): boolean {
    return listItems.every((block) => this.getListBlockDepth(block) > 0);
  }

  /**
   * Update depth of the given list items.
   * @param listItems - the list blocks to re-depth
   * @param delta - depth change (+1 for indent, -1 for outdent)
   * @param select - mark the re-rendered blocks selected; off for a text selection
   */
  private async updateListItemsDepth(listItems: Block[], delta: number, select = true): Promise<void> {
    const { BlockSelection, BlockManager } = this.Blok;

    const blockIndices = listItems
      .map((block) => BlockManager.getBlockIndex(block))
      .filter((index): index is number => index >= 0)
      .sort((a, b) => a - b);

    const updateAt = async (blockIndex: number): Promise<void> => {
      const block = BlockManager.getBlockByIndex(blockIndex);

      if (!block) {
        return;
      }

      // A partial patch: update merges it into the block's data. (Spreading
      // block.save() here wrote its id, tool, time and tunes into the data.)
      const newBlock = await BlockManager.update(block, {
        depth: Math.max(0, this.getListBlockDepth(block) + delta),
      });

      newBlock.selected = select;
    };
    const [first, ...rest] = blockIndices;

    // The caller nests the other selected blocks while the first item updates,
    // and the rest must read their depth after that. They go together: one
    // after another, each re-marks the spacing of the whole group.
    if (first !== undefined) {
      await updateAt(first);
    }
    await Promise.all(rest.map(updateAt));

    BlockSelection.clearCache();
  }

  /**
   * Handles Tab/Shift+Tab for multi-selected list items.
   * @param event - keyboard event
   * @returns true if the event was handled, false to fall through to default behavior
   */
  public handleIndent(event: KeyboardEvent): boolean {
    const { BlockManager, BlockSelection } = this.Blok;

    if (!BlockSelection.anyBlockSelected) {
      return this.indentTextSelection(event);
    }

    event.preventDefault();
    // Each block nests in a write of its own.
    void inOneUndoStep(BlockManager, () => this.indentSelectedBlocks(BlockSelection.selectedBlocks, event.shiftKey));

    return true;
  }

  /**
   * @param selectedBlocks - the selected blocks, in document order
   * @param outdent - Shift+Tab instead of Tab
   */
  private async indentSelectedBlocks(selectedBlocks: Block[], outdent: boolean): Promise<void> {
    const listItems = selectedBlocks.filter((block) => block.name === LIST_TOOL_NAME);
    const structuralItems = selectedBlocks.filter((block) => block.name !== LIST_TOOL_NAME);

    const allListItems = structuralItems.length === 0;

    if (allListItems) {
      /**
       * List nesting is STRUCTURAL (parentId/contentIds), the same as single-item
       * Tab — not a flat `data.depth` bump (Notion parity M-9/M-8). The list tool's
       * `moved()` hook derives `data.depth` from the new tree position, so the
       * visual indent and the saved tree stay in sync.
       *
       * Tab nests every selected item but the first: it nests under the preceding
       * sibling of the first selected item, or — when the first selected item has
       * no preceding sibling (it is the first item of its list and cannot indent,
       * Notion) — the remaining items nest under that first item.
       *
       * Shift+Tab outdents each item with a parent INDIVIDUALLY, leaving items
       * already at the document root (leftmost) in place. Items nested via the
       * FLAT `data.depth` carrier (authored/drag-nested, no structural parent) are
       * outdented by decrementing that carrier — all-or-nothing across the flat
       * items, so a selection that includes a depth-0 flat item is a no-op.
       */
      if (outdent) {
        this.outdentListItemsStructurally(listItems);
        await this.outdentFlatListItems(listItems);
      } else {
        this.indentSelectedBlocksStructurally(listItems);
      }

      return;
    }

    /**
     * Non-list and MIXED selections indent/outdent each block by its own mechanism,
     * the same way single-block Tab nesting does (Notion parity): structural blocks
     * (paragraph/header/…) nest under their preceding sibling, while list items move
     * by their data-driven depth. A mixed selection is no longer a no-op — each kind
     * is handled independently and the relative structure of each is preserved.
     */
    const canShiftDepth = listItems.length > 0 && (outdent ? this.canOutdentListItems(listItems) : this.canIndentListItems(listItems));
    // Started before the structural moves, and waited for after them.
    const depthUpdate = canShiftDepth ? this.updateListItemsDepth(listItems, outdent ? -1 : 1) : undefined;

    if (outdent) {
      this.outdentSelectedBlocksStructurally(structuralItems);
    } else {
      this.indentSelectedBlocksStructurally(structuralItems);
    }
    await depthUpdate;
  }

  /**
   * Tab/Shift+Tab over a text selection that spans blocks: the blocks it touches
   * move like a block selection, and the same characters stay selected (Notion).
   * Every kind of block nests by the tree here, lists included.
   * @param event - the Tab keydown
   * @returns true when there was such a selection
   */
  private indentTextSelection(event: KeyboardEvent): boolean {
    const { BlockManager, CrossBlockSelection, ReadOnly, YjsManager } = this.Blok;
    const selection = ReadOnly.isEnabled ? null : CrossBlockSelection.textSelection;

    // In a table cell, Tab moves between cells (the table's own handler).
    if (selection === null || selection.startBlock.holder.closest('[data-blok-table-cell-blocks]') !== null) {
      return false;
    }

    event.preventDefault();

    const first = BlockManager.getBlockIndex(selection.startBlock);
    const last = BlockManager.getBlockIndex(selection.endBlock);
    // Every block from the first to the last, so one with no text in between moves too.
    const blocks = BlockManager.blocks.slice(Math.min(first, last), Math.max(first, last) + 1);
    const allListItems = blocks.every((block) => block.name === LIST_TOOL_NAME);
    const restore = this.snapshotTextSelection(selection.range);

    const move = (): void => {
      if (!event.shiftKey) {
        this.indentSelectedBlocksStructurally(blocks);
      } else if (allListItems) {
        this.outdentListItemsStructurally(blocks);
      } else {
        this.outdentSelectedBlocksStructurally(blocks);
      }
      blocks
        .flatMap((block) => hiddenAncestors(block, (id) => BlockManager.getBlockById(id)).reverse())
        .forEach((parent) => parent.call('expand'));
      // Inside the move group: its caret-after is read when the group ends.
      restore();
    };

    if (typeof YjsManager?.transactMoves === 'function') {
      YjsManager.transactMoves(move);
    } else {
      move();
    }

    if (event.shiftKey && allListItems) {
      void this.outdentFlatListItems(blocks, false)?.then(restore);
    }

    return true;
  }

  /**
   * Record a range as block id, input and character offset, so it can be put
   * back after the blocks under it re-render or move.
   * @param range - the spanning range
   * @returns a function that re-applies it, keeping its direction
   */
  private snapshotTextSelection(range: Range): () => void {
    const { BlockManager } = this.Blok;
    const live = SelectionUtils.get();
    const backward = live !== null && live.anchorNode === range.endContainer && live.anchorOffset === range.endOffset;

    const record = (node: Node, offset: number): { blockId: string; input: number; offset: number } | null => {
      const block = BlockManager.getBlockByChildNode(node);
      const input = block?.inputs.findIndex((candidate) => candidate.contains(node)) ?? -1;
      const host = block?.inputs[input];

      if (block === undefined || host === undefined) {
        return null;
      }
      const before = document.createRange();

      before.selectNodeContents(host);
      before.setEnd(node, offset);

      return { blockId: block.id, input, offset: before.toString().length };
    };

    const start = record(range.startContainer, range.startOffset);
    const end = record(range.endContainer, range.endOffset);

    const resolve = (point: typeof start): { node: Node; offset: number } | null => {
      const host = point === null ? undefined : BlockManager.getBlockById(point.blockId)?.inputs[point.input];
      const caret = point === null || host === undefined ? null : resolveCaretRange(host, point.offset);

      return caret === null ? null : { node: caret.startContainer, offset: caret.startOffset };
    };

    return () => {
      const from = resolve(start);
      const to = resolve(end);

      if (from === null || to === null) {
        return;
      }
      // The moved holders are not laid out yet; Chrome then sometimes collapses
      // a range added across them. Forcing layout first keeps it.
      document.body.offsetHeight;
      if (backward) {
        applyDirectedSpanningSelection(to, from);
      } else {
        applyDirectedSpanningSelection(from, to);
      }
    };
  }

  /**
   * Nest the selection one level deeper. The anchor is the first selected block's
   * indent target, or — when it has none (it is the first item of its list and
   * cannot indent, Notion; or the sibling above owns its children and can never
   * adopt it) — the first selected block itself. Every selected top-level block EXCEPT the anchor
   * is reparented under the anchor; their descendants follow automatically.
   *
   * So a selection that starts at the very top of a list still indents every item
   * but the first (the first becomes the new parent), while a selection with room
   * above it nests entirely under that preceding sibling.
   * @param blocks - the selected blocks, in document order
   */
  private indentSelectedBlocksStructurally(blocks: Block[]): void {
    const { BlockManager } = this.Blok;
    const first = blocks[0];

    if (first === undefined) {
      return;
    }

    const indentTarget = getIndentTarget(BlockManager, first);
    const anchor = indentTarget ?? first;
    const originalParentId = first.parentId;

    if (blocks.some((block) => carriesReadOnly(block, (id) => BlockManager.getBlockById(id)))) {
      return;
    }
    // All or nothing: the blocks that would nest under the anchor must all be allowed there.
    if (blocks.some((block) => block !== anchor && block.parentId === originalParentId && !isChildToolAllowed(anchor, block.name))) {
      return;
    }

    openIndentTarget(anchor);

    for (const block of blocks) {
      if (block === anchor) {
        continue;
      }

      if (block.parentId === originalParentId) {
        BlockManager.setBlockParent(block, anchor.id);
      }
    }
  }

  /**
   * Outdent the whole selection one level: each top-level selected block becomes a
   * sibling of its former parent (a child of the grandparent). The siblings that
   * follow the last selected block are adopted under it, mirroring single-block
   * Shift+Tab. No-op when the selection is already at the document root.
   * @param blocks - the selected blocks, in document order
   */
  private outdentSelectedBlocksStructurally(blocks: Block[]): void {
    const { BlockManager } = this.Blok;
    const first = blocks[0];
    const last = blocks[blocks.length - 1];

    if (first === undefined || last === undefined || first.parentId === null) {
      return;
    }

    const parent = BlockManager.getBlockById(first.parentId);

    if (parent === undefined) {
      return;
    }

    const grandparentId = parent.parentId;
    const originalParentId = first.parentId;
    const movable = blocks.filter(block => block.parentId === originalParentId);

    if (!movable.every(block => canOutdent(BlockManager, block))) {
      return;
    }

    /**
     * Capture and adopt the following siblings BEFORE reparenting (reparenting
     * mutates the parent's contentIds) so the content below the selection stays
     * nested beneath the outdented group.
     */
    adoptFollowingSiblings(BlockManager, last);

    // Last block first: each one leaving goes to the end of the parent's run.
    for (const block of [...movable].reverse()) {
      BlockManager.setBlockParent(block, grandparentId);
    }
  }

  /**
   * Outdent the FLAT-carrier list items in the selection (no structural parent but
   * `data.depth` > 0, e.g. authored/drag-nested). Decrement is all-or-nothing across
   * the flat items, so a selection that includes a depth-0 flat item is a no-op —
   * matching the legacy flat multi-select semantics. Structurally nested items are
   * handled separately by {@link outdentListItemsStructurally}.
   * @param listItems - the selected list blocks, in document order
   * @param select - mark the re-rendered blocks selected
   * @returns the pending update, or undefined when nothing moves
   */
  private outdentFlatListItems(listItems: Block[], select = true): Promise<void> | undefined {
    const flatItems = listItems.filter((block) => block.parentId === null);

    if (flatItems.length > 0 && flatItems.every((block) => this.getListBlockDepth(block) > 0)) {
      return this.updateListItemsDepth(flatItems, -1, select);
    }

    return undefined;
  }

  /**
   * Outdent each selected list item that has a structural parent (depth > 0) by one
   * level — Notion's per-item Shift+Tab on a mixed-depth selection (M-8). Items
   * already at the document root (leftmost) stay put instead of failing the whole
   * group, and an item whose ancestor is also selected is carried along by that
   * ancestor's move, so it is not reparented directly (preserving relative nesting).
   * @param listItems - the selected list blocks, in document order
   */
  private outdentListItemsStructurally(listItems: Block[]): void {
    const { BlockManager } = this.Blok;
    const selectedIds = new Set(listItems.map((block) => block.id));

    /**
     * Resolve each eligible item's target parent (its grandparent) BEFORE mutating
     * the tree, so one item's move can't shift a sibling's computed grandparent.
     */
    const moves: Array<{ block: Block; grandparentId: string | null }> = [];

    for (const block of listItems) {
      // Already leftmost, or held by its parent (a tab, a column).
      if (!canOutdent(BlockManager, block)) {
        continue;
      }

      // A selected ancestor will carry this block along; don't move it directly.
      if (this.hasSelectedAncestor(block, selectedIds)) {
        continue;
      }

      const parent = block.parentId === null ? undefined : BlockManager.getBlockById(block.parentId);

      if (parent === undefined) {
        continue;
      }

      moves.push({ block, grandparentId: parent.parentId });
    }

    // Last item first: each one leaving goes to the end of its parent's run.
    for (const { block, grandparentId } of moves.reverse()) {
      BlockManager.setBlockParent(block, grandparentId);
    }
  }

  /**
   * True when any ancestor of `block` (walking the parentId chain) is itself in
   * the selection.
   * @param block - the block whose ancestors to test
   * @param selectedIds - ids of every block in the current selection
   */
  private hasSelectedAncestor(block: Block, selectedIds: Set<string>): boolean {
    const { BlockManager } = this.Blok;
    const { parentId } = block;

    if (parentId === null) {
      return false;
    }

    if (selectedIds.has(parentId)) {
      return true;
    }

    const parent = BlockManager.getBlockById(parentId);

    return parent !== undefined ? this.hasSelectedAncestor(parent, selectedIds) : false;
  }

  /**
   * Tries to delete selected blocks when remove keys pressed.
   * @param event - keyboard event
   * @returns true if event was handled
   */
  public handleDeletion(event: KeyboardEvent): boolean {
    const { BlockSelection, BlockManager, BlockSettings } = this.Blok;

    /**
     * Ignore delete/backspace from inside the BlockSettings popover (e.g., search input)
     */
    if (BlockSettings.contains(event.target as HTMLElement)) {
      return false;
    }

    const isRemoveKey = event.key === 'Backspace' || event.key === 'Delete';

    if (!isRemoveKey) {
      return false;
    }

    // A question is open: the key must not ask again or edit a block.
    if (isAskingBeforeDelete(this.Blok)) {
      event.preventDefault();

      return true;
    }

    const selectionExists = SelectionUtils.isSelectionExists;
    const selectionCollapsed = SelectionUtils.isCollapsed === true;
    const shouldHandleSelectionDeletion = BlockSelection.anyBlockSelected &&
      (!selectionExists || selectionCollapsed);

    if (!shouldHandleSelectionDeletion) {
      return false;
    }

    const selected = BlockManager.blocks.filter((block) => block.selected);

    if (holdsLockedRoot(selectionRoots(selected))) {
      event.preventDefault();
      event.stopImmediatePropagation();
      event.stopPropagation();

      return true;
    }

    const asker = deleteAsker(selectionRoots(selected));

    if (asker === undefined) {
      this.removeSelectedBlocks(event);
    } else {
      void askBeforeDelete(this.Blok, asker, selected).then((confirmed) => {
        if (confirmed) {
          this.removeSelectedBlocks(event);
        }
      });
    }

    event.preventDefault();
    event.stopImmediatePropagation();
    event.stopPropagation();

    return true;
  }

  /**
   * Removes the selected blocks, after any question their tools asked.
   * @param event - the remove key
   */
  private removeSelectedBlocks(event: KeyboardEvent): void {
    const { BlockSelection, BlockManager, Caret } = this.Blok;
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
      this.scheduleCaretRestore(nestedContainer);
    }

    BlockSelection.clearSelection(event);
  }

  /**
   * Restore the caret into the nested-blocks container (e.g. a table cell)
   * that held the deleted selection, so focus does not fall onto <body>.
   * @param container - the container the deleted blocks lived in, or null
   */
  private scheduleCaretRestore(container: HTMLElement | null): void {
    const { BlockManager, Caret } = this.Blok;

    scheduleCaretIntoNestedContainer(container, {
      getBlock: (holder) => BlockManager.getBlock(holder),
      setCaretToBlockStart: (block) => Caret.setToBlock(block, Caret.positions.START),
    });
  }

  /**
   * Handle a key that EDITS OVER a cross-block text selection — Backspace,
   * Delete, Enter, or a printable character.
   *
   * The browser cannot do this itself: a range spanning two editing hosts is not
   * something any engine will edit, so without this the keystroke either does
   * nothing or mangles one end of the selection while leaving the rest behind.
   * @param event - the keydown event
   * @returns true when the event was consumed
   */
  public handleTextSelectionEditKey(event: KeyboardEvent): boolean {
    const { BlockManager, Caret, CrossBlockSelection } = this.Blok;

    if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) {
      return false;
    }

    const isRemoveKey = event.key === 'Backspace' || event.key === 'Delete';
    const isEnter = event.key === 'Enter';
    /** Single-character `key` values are the printable ones; named keys are longer. */
    const isPrintable = event.key.length === 1;

    if (!isRemoveKey && !isEnter && !isPrintable) {
      return false;
    }

    const selection = CrossBlockSelection.textSelection;

    if (selection === null) {
      return false;
    }

    event.preventDefault();
    event.stopPropagation();

    const first = selection.subRanges[0].block;
    const last = selection.subRanges[selection.subRanges.length - 1].block;
    const plan = textRangeDeletePlan(BlockManager.blocks, first, last);
    const removed = plan === null || plan.mode === 'none' ? [] : plan.inside;
    const asker = deleteAsker(removed);

    // Typing or Enter never replaces a block whose tool asks before it goes;
    // a remove key asks first, as with the block selected (notion-motion.md Round 67 §2).
    if (asker !== undefined) {
      if (isRemoveKey && !isAskingBeforeDelete(this.Blok)) {
        void askBeforeDelete(this.Blok, asker, removed).then((confirmed) => {
          if (confirmed) {
            this.Blok.BlockSelection.clearSelection();
            void this.replaceCrossBlockTextSelection(selection);
          }
        });
      }

      return true;
    }

    const typedCharacter = isPrintable ? event.key : null;

    void inOneUndoStep(BlockManager, async () => {
      const block = await this.replaceCrossBlockTextSelection(selection);

      if (block === undefined) {
        return;
      }

      if (isEnter) {
        Caret.setToBlock(BlockManager.split(), Caret.positions.START);

        return;
      }

      if (typedCharacter !== null) {
        Caret.insertContentAtCaretPosition(typedCharacter);
      }
    });

    return true;
  }

  /**
   * Replace a cross-block TEXT selection with nothing: delete exactly the
   * selected characters and join what remains into one block.
   *
   * Done as DOM surgery on the two end hosts plus the existing block merge,
   * rather than a bespoke data splice: `Block.data` re-runs the tool's `save()`
   * against the live DOM, so truncating the hosts IS the data edit, and
   * `BlockManager.mergeBlocks` already owns the conversion/hierarchy rules for
   * joining two blocks.
   *
   * The step is held: the removals and the merge are separate writes with
   * waits between them, and they must undo as one.
   * @param selection - the cross-block text selection to delete
   * @returns the block the remaining content ended up in, or undefined
   */
  public async replaceCrossBlockTextSelection(selection: CrossBlockTextSelection): Promise<Block | undefined> {
    return inOneUndoStep(this.Blok.BlockManager, () => this.deleteCrossBlockTextSelection(selection));
  }

  /**
   * {@link replaceCrossBlockTextSelection} without the hold on the undo step.
   * @param selection - the cross-block text selection to delete
   * @returns the block the remaining content ended up in, or undefined
   */
  private async deleteCrossBlockTextSelection(selection: CrossBlockTextSelection): Promise<Block | undefined> {
    const { BlockManager, Caret, CrossBlockSelection } = this.Blok;
    const first = selection.subRanges[0];
    const last = selection.subRanges[selection.subRanges.length - 1];

    /** Two hosts of the SAME block (a multi-input tool) are that tool's business. */
    const plan = first.block === last.block ? null : textRangeDeletePlan(BlockManager.blocks, first.block, last.block);

    if (plan === null || plan.mode === 'none') {
      return undefined;
    }

    const doomed = plan.inside;
    const containerChains = [first.block, last.block].map((end) => this.ancestorIds(end));

    const doomedIds = new Set(doomed.map((block) => block.id));
    const selfRemoved = new Set<string>();

    // A table, a database or a column removes its own children; removing them first would break it.
    for (const block of doomed) {
      const parent = block.parentId === null ? undefined : BlockManager.getBlockById(block.parentId);

      if (parent !== undefined && doomedIds.has(parent.id)
        && (selfRemoved.has(parent.id) || deletesChildren(parent) || SELF_PLACING_PARENTS.has(parent.name))) {
        selfRemoved.add(block.id);
      }
    }

    first.range.deleteContents();
    last.range.deleteContents();

    /**
     * What survives in the first host now ends exactly where the selection began
     * — that character offset is the join point, and it must be read BEFORE the
     * merge appends the tail after it.
     */
    const joinOffset = first.input.textContent?.length ?? 0;

    CrossBlockSelection.clearTextSelection();

    // Deepest first, so a collapsed toggle's hidden lines go before it and are never shown.
    for (const block of [...doomed].reverse()) {
      if (!selfRemoved.has(block.id) && BlockManager.blocks.includes(block)) {
        await BlockManager.removeBlock(block);
      }
    }

    /**
     * Everything left of the selection now ENDS the first host, so its end is the
     * join point — the same anchor the Backspace-at-block-start merge uses.
     */
    if (first.block.lastInput !== undefined) {
      focus(first.block.lastInput, false);
    }

    if (plan.mode === 'split') {
      return this.finishSplitDelete(first, last, containerChains, joinOffset);
    }

    if (areBlocksMergeable(first.block, last.block)) {
      await BlockManager.mergeBlocks(first.block, last.block, { acrossParents: first.block.parentId !== last.block.parentId });
    } else if (last.block.isEmpty) {
      await BlockManager.removeBlock(last.block);
    }

    await this.removeEmptiedContainers(containerChains, new Set());

    /**
     * Re-anchored by OFFSET, not by END: the merge appends the tail after the
     * join point, so "end of block" is the wrong place, and a tool's merge() may
     * rebuild its DOM and drop the pre-merge caret entirely.
     */
    const survivingInput = first.input.isConnected ? first.input : first.block.firstInput;

    if (survivingInput !== undefined) {
      /**
       * The caret moved into a block that may not be the one the gesture left
       * `currentBlock` pointing at, and setToInput alone does not re-point it —
       * whatever runs next (a paste, the next keystroke) would target the wrong
       * block.
       */
      BlockManager.setCurrentBlockByChildNode(survivingInput);
      Caret.setToInput(survivingInput, Caret.positions.DEFAULT, joinOffset);
    }

    return first.block;
  }

  /**
   * End a range delete whose ends do not join: each end keeps what is left of
   * it, a container left with nothing goes, and the caret goes where the
   * selection began (or to the other end, or to an empty line in place of
   * what went).
   * @param first - the range's start share
   * @param last - the range's end share
   * @param containerChains - each end's container ids, nearest first, read before the delete
   * @param joinOffset - where the selection began in the first host
   * @returns the block holding the caret
   */
  private async finishSplitDelete(
    first: CrossBlockTextSelection['subRanges'][number],
    last: CrossBlockTextSelection['subRanges'][number],
    containerChains: string[][],
    joinOffset: number
  ): Promise<Block | undefined> {
    const { BlockManager, Caret } = this.Blok;
    const emptied = new Set([first.block, last.block].filter((block) => block.isEmpty).map((block) => block.id));
    const gap = await this.removeEmptiedContainers(containerChains, emptied);
    const alive = (block: Block): boolean => BlockManager.blocks.includes(block);

    if (alive(first.block) && first.input.isConnected) {
      BlockManager.setCurrentBlockByChildNode(first.input);
      Caret.setToInput(first.input, Caret.positions.DEFAULT, joinOffset);

      return first.block;
    }

    if (alive(last.block) && last.input.isConnected) {
      BlockManager.setCurrentBlockByChildNode(last.input);
      Caret.setToInput(last.input, Caret.positions.START);

      return last.block;
    }

    if (gap === null) {
      return undefined;
    }

    const line = BlockManager.insert({ index: gap.index, needToFocus: true, ...(gap.parentId === null ? {} : { parentId: gap.parentId }) });

    Caret.setToBlock(line, Caret.positions.START);

    return line;
  }

  /**
   * After a range delete, remove each container on an end's path that is left
   * with no content: no lines, or only end lines the delete emptied. Only a
   * frame with no text of its own goes (a callout, a column, a row of
   * columns); never a tab, a table, a database or hidden content.
   * @param chains - container ids per end, nearest first
   * @param emptied - ids of end lines the delete emptied
   * @returns where the outermost removed container stood, or null
   */
  private async removeEmptiedContainers(
    chains: string[][],
    emptied: Set<string>
  ): Promise<{ index: number; parentId: string | null } | null> {
    const { BlockManager } = this.Blok;
    const ownsLines = (block: Block | undefined): boolean =>
      block !== undefined && (SELF_PLACING_PARENTS.has(block.name) || (block.tool.ownsChildren && !block.tool.isLayout));
    const hasOwnText = (block: Block): boolean => {
      const host = findOwn(block.holder, '[contenteditable]:not([contenteditable="false"])');

      return host instanceof HTMLElement && getEditingHost(host) !== null;
    };
    const holdsContent = (container: Block): boolean => BlockManager.blocks
      .some((child) => child.parentId === container.id && !(emptied.has(child.id) && child.isEmpty));
    const removable = (id: string): Block | undefined => {
      const container = BlockManager.getBlockById(id);
      const parent = container === undefined || container.parentId === null ? undefined : BlockManager.getBlockById(container.parentId);
      const keeps = container === undefined || ownsLines(container) || ownsLines(parent) || hasOwnText(container) || holdsContent(container);

      return keeps ? undefined : container;
    };
    const gaps: Array<{ index: number; parentId: string | null }> = [];

    // Nearest first: an inner container that goes can leave its outer one empty.
    for (const id of chains.flat()) {
      const container = removable(id);

      if (container !== undefined) {
        gaps.push({ index: BlockManager.getBlockIndex(container), parentId: container.parentId });
        await BlockManager.removeBlock(container, false);
      }
    }

    return gaps.at(-1) ?? null;
  }

  /**
   * A block's ancestor ids, nearest first.
   * @param block - the block to start from
   */
  private ancestorIds(block: Block): string[] {
    const up = (id: string | null, ids: string[]): string[] =>
      id === null || ids.includes(id) ? ids : up(this.Blok.BlockManager.getBlockById(id)?.parentId ?? null, [...ids, id]);

    return up(block.parentId, []);
  }

  /**
   * Copying selected blocks.
   * Before putting to the clipboard we sanitize all blocks and then copy to the clipboard.
   * @param event - clipboard event
   */
  public handleCopy(event: ClipboardEvent): void {
    const { BlockSelection, CrossBlockSelection } = this.Blok;
    const textSelection = CrossBlockSelection.textSelection;

    if (textSelection !== null) {
      BlockSelection.copyCrossBlockTextSelection(event, textSelection);

      return;
    }

    if (!BlockSelection.anyBlockSelected) {
      const covered = this.readOnlyTextSelection();

      if (covered !== null) {
        void BlockSelection.copySelectedBlocks(event, covered);

        return;
      }

      const inHost = this.singleHostSelection(event);

      if (inHost !== null) {
        BlockSelection.copyHostTextSelection(event, inHost.range, inHost.host);
      }

      return;
    }

    void BlockSelection.copySelectedBlocks(event);
  }

  /**
   * A text selection inside ONE editing host of this editor: a block's input
   * or the page title.
   * @param event - the copy or cut event; one an inner handler took is skipped
   */
  private singleHostSelection(event: ClipboardEvent): { range: Range; host: HTMLElement } | null {
    const { BlockManager, PageTitle } = this.Blok;
    const selection = SelectionUtils.get();
    const active = document.activeElement;

    if (event.defaultPrevented || selection === null || selection.rangeCount === 0) {
      return null;
    }

    // A native input keeps its own selection, which the page selection does not show.
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
      return null;
    }

    const range = selection.getRangeAt(0);
    const host = editingHostOf(range.startContainer);

    if (range.collapsed || host === null || host !== editingHostOf(range.endContainer)) {
      return null;
    }

    const ours = host === PageTitle.titleElement || BlockManager.getBlockByChildNode(host) !== undefined;

    return ours ? { range, host } : null;
  }

  /**
   * The blocks a read-only text selection spans, when it crosses a block edge,
   * with the selection. Read-only inputs are not contenteditable, so the
   * cross-block text selection never resolves there. The browser's own copy of
   * the rendered DOM loses lists and toggles, so these blocks are copied as
   * blocks, cut to the selected text.
   */
  private readOnlyTextSelection(): { blocks: Block[]; range: Range } | null {
    const { BlockManager, ReadOnly } = this.Blok;
    const selection = SelectionUtils.get();

    if (!ReadOnly.isEnabled || selection === null || selection.rangeCount === 0) {
      return null;
    }

    const range = selection.getRangeAt(0);
    const start = BlockManager.getBlockByChildNode(range.startContainer);
    const end = BlockManager.getBlockByChildNode(range.endContainer);

    if (range.collapsed || start === undefined || end === undefined || start === end) {
      return null;
    }

    return { blocks: BlockManager.getSelectionSiblingRange(start, end), range };
  }

  /**
   * Copy and Delete selected Blocks.
   * @param event - clipboard event
   */
  public handleCut(event: ClipboardEvent): void {
    const { BlockSelection, BlockManager, Caret, CrossBlockSelection } = this.Blok;

    // A delete question is open: the selection it keeps must not go another way.
    if (isAskingBeforeDelete(this.Blok)) {
      return;
    }
    const textSelection = CrossBlockSelection.textSelection;

    if (textSelection !== null) {
      BlockSelection.copyCrossBlockTextSelection(event, textSelection);
      void this.replaceCrossBlockTextSelection(textSelection);

      return;
    }

    if (!BlockSelection.anyBlockSelected) {
      const inHost = this.singleHostSelection(event);

      if (inHost !== null) {
        BlockSelection.copyHostTextSelection(event, inHost.range, inHost.host);
        this.deleteHostRange(inHost.range, inHost.host);
      }

      return;
    }

    BlockSelection.copySelectedBlocks(event, { cut: true }).then(() => {
      const nestedContainer = findCommonNestedContainer(BlockManager.blocks.filter((block) => block.selected));

      const insertedBlock = BlockManager.deleteSelectedBlocksAndInsertReplacement();

      if (insertedBlock) {
        Caret.setToBlock(insertedBlock, Caret.positions.START);
      } else {
        this.scheduleCaretRestore(nestedContainer);
      }

      BlockSelection.clearSelection(event);
    })
      .catch(() => {
        // Handle copy operation failure silently
      });
  }

  /**
   * Delete what a cut took from one editing host. The cut's default was
   * prevented, so the browser deletes nothing and fires no `input`; the
   * `input` here is what tools and the page title sync their data from.
   * @param range - the cut range
   * @param host - the editing host holding it
   */
  private deleteHostRange(range: Range, host: HTMLElement): void {
    const selection = SelectionUtils.get();

    range.deleteContents();
    range.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(range);
    host.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteByCut' }));
  }
}
