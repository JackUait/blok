import type { Block } from '../../../block';
import { DATA_ATTR } from '../../../constants';
import { findOwn } from '../../../utils/own-element';
import { holdNoSelection } from '../../../utils/page-selection';
import { isToolConvertable } from '../../../utils/tools';
import { carriesReadOnly } from '../../../utils/read-only-blocks';
import { isHiddenInTree } from '../../blockManager/new-block-placement';
import { SELF_PLACING_PARENTS } from '../../../../tools/nested-blocks';
import { LIST_TOOL_NAME } from '../constants';

import { BlockEventComposer } from './__base';
import { stepFromPivot, type SelectionKeyContext } from './selection-actions';
import { SelectionRows } from './selection-rows';

// The code block's editable is plaintext-only.
/**
 * The block's own element matching `selector`, not a child block's. A holder
 * that never mounted has none.
 * @param block - the block
 * @param selector - what to find
 */
const ownElement = (block: Block, selector: string): Element | null =>
  (block.holder as HTMLElement | undefined) === undefined ? null : findOwn(block.holder, selector);

const OWN_TEXT_SELECTOR = '[contenteditable="true"], [contenteditable="plaintext-only"]';
const TOGGLE_MARKER = '[data-blok-toggle-open]';
const CHECKBOX = 'input[type="checkbox"]';

/**
 * What the keys on a block selection do (RULES K3–K16). The order they run in
 * is the action table in blockSelectionKeys.ts.
 */
export class SelectionKeyActions extends BlockEventComposer {
  /**
   * The block an arrow selects when nothing is selected and no caret shows
   * (RULES K11): the one before a deleted set, or the pivot Escape left.
   * null: a clear with no pivot, so Up takes the last block and Down the first (K13).
   */
  private pivotAfterClear: Block | null | undefined;

  /** Rows a block draws itself, picked by Up and Down (RULES C8). */
  public readonly rows = new SelectionRows(this.Blok);

  /**
   * Whether every root takes edits: the editor is editable and no root sits in
   * a read-only block (RULES L2).
   * @param context - the key and the selection
   */
  public canEdit(context: SelectionKeyContext): boolean {
    const { BlockManager, ReadOnly } = this.Blok;

    return !ReadOnly.isEnabled && !context.roots.some((block) => carriesReadOnly(block, (id) => BlockManager.getBlockById(id)));
  }

  /**
   * Enter on the first selected block (RULES K4–K7): its editor opens, or the
   * caret goes into its text, or a new line goes after it.
   * @param context - the key and the selection
   */
  public enter(context: SelectionKeyContext): void {
    const block = context.roots[0];

    if (block === undefined) {
      return;
    }
    // Cleared first: the tool's editor may select the block again when it closes.
    this.leave();

    if (block.onNavigationEnter(context.event)) {
      return;
    }
    const input = this.ownText(block);

    if (input !== null) {
      const { BlockManager, Caret } = this.Blok;

      BlockManager.currentBlock = block;
      // A tool that keeps its own line breaks (code) starts at the top, as in Notion (K4b).
      Caret.setToInput(input, block.tool.isLineBreaksEnabled ? Caret.positions.START : Caret.positions.END);

      return;
    }
    this.lineAfter(block);
  }

  /**
   * Cmd/Ctrl+Enter (RULES K9): the first root that acts decides. To-dos flip
   * together, toggles open or close together, any other block runs its own
   * `onNavigationActivate`. Read-only lets only toggles and the tool's own action run (L2).
   * @param context - the key and the selection
   */
  public activate(context: SelectionKeyContext): void {
    // The first root that acts decides; a tool's own action runs as it is tried.
    const lead = context.roots.find((block) => this.isTodo(block) || this.toggleOpen(block) !== null || block.onNavigationActivate(context.event));

    if (lead !== undefined && this.isTodo(lead) && this.canEdit(context)) {
      void holdNoSelection(() => this.flipTodos(context.roots.filter((root) => this.isTodo(root))));
    }
    if (lead !== undefined && !this.isTodo(lead) && this.toggleOpen(lead) !== null) {
      context.roots.filter((root) => this.toggleOpen(root) !== null).forEach((root) => {
        root.call(this.toggleOpen(root) === true ? 'collapse' : 'expand');
      });
    }
  }

  /**
   * Cmd/Ctrl+Shift+Enter: the first selected block's own action, which a
   * page reads as "open in a new tab" (Notion's kNewTab).
   * @param context - the key and the selection
   */
  public activateInNewTab(context: SelectionKeyContext): void {
    context.roots[0]?.onNavigationActivate(context.event);
  }

  /**
   * Space on one selected block (RULES K3): its full-screen view, if it has one.
   * @param context - the key and the selection
   * @returns false when there is nothing to open
   */
  public openFullScreen(context: SelectionKeyContext): boolean {
    return context.roots.length === 1 && context.roots[0].onNavigationFullScreen();
  }

  /**
   * Escape (RULES E27): the selection clears and no caret comes back. The
   * pivot stays for the next arrow.
   * @param context - the key and the selection
   */
  public escape(context: SelectionKeyContext): void {
    const pivot = this.pivot(context);

    // No reason passed: a key as the reason puts a caret at the range's end.
    this.Blok.BlockSelection.clearSelection();
    this.pivotAfterClear = pivot;

    // Left on the block handle, focus would let the next Space or Enter open the menu again.
    const focused = document.activeElement;

    if (focused instanceof HTMLElement && focused.hasAttribute(DATA_ATTR.settingsToggler)) {
      focused.blur();
    }
  }

  /**
   * Remembers where the next arrow goes after a delete (RULES K11): the block
   * before the first root in its container, else the one after the last.
   * @param context - the key and the selection, read before the delete
   */
  public rememberDeletePivot(context: SelectionKeyContext): void {
    const first = context.roots[0];
    const last = context.roots[context.roots.length - 1];

    if (first === undefined || last === undefined) {
      return;
    }
    const order = this.Blok.BlockManager.blocks;
    const nearest = (from: number, step: number): Block | undefined => {
      const cursor = { index: from + step };
      const fits = (block: Block): boolean => block.parentId === first.parentId && !block.selected;

      while (order[cursor.index] !== undefined && !fits(order[cursor.index])) {
        cursor.index += step;
      }

      return order[cursor.index];
    };

    this.pivotAfterClear = nearest(order.indexOf(first), -1) ?? nearest(order.indexOf(last), 1) ?? null;
  }

  /**
   * Up or Down with nothing selected and no caret (RULES K11): selects the
   * pivot a delete or an Escape left. With the pivot gone, Up selects the
   * last top-level block and Down the first (K13).
   * @param step - 1 for down, -1 for up
   * @returns true when it selected one
   */
  public selectPivot(step: 1 | -1): boolean {
    const pivot = this.pivotAfterClear;

    this.pivotAfterClear = undefined;

    if (pivot === undefined) {
      return false;
    }
    if (pivot === null || !this.Blok.BlockManager.blocks.includes(pivot) || !this.shows(pivot)) {
      return this.edge(step === 1 ? 'first' : 'last');
    }
    this.select(pivot);

    return true;
  }

  /** Whether an arrow has a pivot to select. */
  public hasPivot(): boolean {
    return this.pivotAfterClear !== undefined;
  }

  /** Forgets the pivot: a caret or a new selection replaced it. */
  public forgetPivot(): void {
    this.pivotAfterClear = undefined;
  }

  /**
   * Up/Down (RULES K12): the next block that shows, from the pivot.
   * @param context - the key and the selection
   * @param step - 1 for down, -1 for up
   */
  public step(context: SelectionKeyContext, step: 1 | -1): void {
    const pivot = this.pivot(context);
    const target = stepFromPivot(this.Blok.BlockManager.blocks, pivot, step, (block) => this.shows(block) && !this.isLayoutPiece(block));

    if (this.rows.enter(pivot, target, step, context.roots.length === 1 && context.roots[0] === pivot)) {
      this.forgetPivot();

      return;
    }
    this.select(target);
  }

  /**
   * A column or a tab: a layout piece an arrow steps through, never selects.
   * The column list is a block of its own (RULES C5).
   * @param block - the block to test
   */
  private isLayoutPiece(block: Block): boolean {
    return block.tool.isLayout && !this.Blok.BlockManager.isSelectionUnit(block);
  }

  /**
   * Alt+Up/Down (RULES K14): the next sibling, skipping children.
   * @param context - the key and the selection
   * @param step - 1 for down, -1 for up
   */
  public sibling(context: SelectionKeyContext, step: 1 | -1): void {
    const pivot = this.pivot(context);
    const siblings = this.Blok.BlockManager.blocks.filter((block) => block.parentId === pivot.parentId);

    this.select(stepFromPivot(siblings, pivot, step, (block) => this.shows(block)));
  }

  /**
   * Cmd+Up/Down (RULES K15): the first or last top-level block of the page.
   * @param edge - which end
   * @returns false when no block shows
   */
  public edge(edge: 'first' | 'last'): boolean {
    const top = this.Blok.BlockManager.blocks.filter((block) => block.parentId === null && this.shows(block));
    const target = edge === 'first' ? top[0] : top.at(-1);

    if (target === undefined) {
      return false;
    }
    this.select(target);

    return true;
  }

  /**
   * ArrowLeft (RULES K16): an open toggle closes, otherwise the parent is selected.
   * @param context - the key and the selection
   */
  public left(context: SelectionKeyContext): void {
    const pivot = this.pivot(context);

    if (this.toggleOpen(pivot) === true) {
      pivot.call('collapse');

      return;
    }
    const parent = this.selectableParent(pivot);

    if (parent !== undefined) {
      this.select(parent);
    }
  }

  /**
   * ArrowRight (RULES K16): a closed toggle opens, otherwise the first child is
   * selected. A block with no children keeps the selection.
   * @param context - the key and the selection
   */
  public right(context: SelectionKeyContext): void {
    const pivot = this.pivot(context);

    if (this.toggleOpen(pivot) === false) {
      pivot.call('expand');

      return;
    }
    const child = this.firstSelectableChild(pivot);

    if (child !== undefined) {
      this.select(child);
    }
  }

  /**
   * The selection's moving end: the end a Shift+Arrow moved, else the block
   * Escape or an arrow selected, else the last root.
   * @param context - the key and the selection
   */
  private pivot(context: SelectionKeyContext): Block {
    const { BlockSelection, CrossBlockSelection } = this.Blok;
    const focused = BlockSelection.navigationFocusedBlock;

    return CrossBlockSelection.movingEnd
      ?? (focused?.selected === true ? focused : undefined)
      ?? context.roots[context.roots.length - 1];
  }

  /**
   * Selects one block alone, as Escape does from its text.
   * @param block - the block to select
   */
  private select(block: Block): void {
    this.Blok.BlockSelection.navigateTo(block);
  }

  /**
   * Whether a block can be selected by an arrow: it shows, so it is not inside
   * a closed toggle, an inactive tab or a database's row pool.
   * @param block - the block to test
   */
  private shows(block: Block): boolean {
    return !isHiddenInTree(block, (id) => this.Blok.BlockManager.getBlockById(id));
  }

  /**
   * The parent an arrow can select: a layout piece (a column, a tab) is
   * skipped; a column list is a block of its own (RULES C5).
   * @param block - the child
   */
  private selectableParent(block: Block): Block | undefined {
    const parent = block.parentId === null ? undefined : this.Blok.BlockManager.getBlockById(block.parentId);

    if (parent === undefined || !parent.tool.isLayout || this.Blok.BlockManager.isSelectionUnit(parent)) {
      return parent;
    }

    return this.selectableParent(parent);
  }

  /**
   * The first child an arrow can select. A column or a tab is stepped into;
   * a column list is a block of its own (RULES C5). A table's or a database's
   * children are its own.
   * @param block - the parent
   */
  private firstSelectableChild(block: Block): Block | undefined {
    if (SELF_PLACING_PARENTS.has(block.name)) {
      return undefined;
    }
    for (const id of block.contentIds) {
      const child = this.Blok.BlockManager.getBlockById(id);

      if (child === undefined || !this.shows(child)) {
        continue;
      }
      const found = this.isLayoutPiece(child) ? this.firstSelectableChild(child) : child;

      if (found !== undefined) {
        return found;
      }
    }

    return undefined;
  }

  /**
   * The block's own text input, when it is a text block: its tool exports
   * text and it has an editable of its own (not a child's, not a caption of a
   * picture, whose tool exports none).
   * @param block - the block
   */
  private ownText(block: Block): HTMLElement | null {
    if (!isToolConvertable(block.tool, 'export')) {
      return null;
    }
    const input = ownElement(block, OWN_TEXT_SELECTOR);

    return input instanceof HTMLElement ? input : null;
  }

  /**
   * Adds an empty line right after the block and its children, in its parent,
   * with the caret in it (RULES K6).
   * @param block - the block with no text of its own
   */
  private lineAfter(block: Block): void {
    const { BlockManager, Caret } = this.Blok;
    const order = BlockManager.blocks;
    const start = order.indexOf(block);
    const end = order.slice(start + 1).findIndex((candidate) => !this.isUnder(candidate, block));
    const index = end === -1 ? order.length : start + 1 + end;
    const line = BlockManager.insert({ index, needToFocus: true, ...(block.parentId === null ? {} : { parentId: block.parentId }) });

    Caret.setToBlock(line, Caret.positions.START);
  }

  /**
   * Whether `block` sits anywhere under `ancestor`.
   * @param block - the candidate descendant
   * @param ancestor - the ancestor
   * @param seen - ids already walked, so a cycle ends
   */
  private isUnder(block: Block, ancestor: Block, seen = new Set<string>()): boolean {
    const { parentId } = block;

    if (parentId === null || seen.has(parentId)) {
      return false;
    }
    if (parentId === ancestor.id) {
      return true;
    }
    const parent = this.Blok.BlockManager.getBlockById(parentId);

    return parent !== undefined && this.isUnder(parent, ancestor, seen.add(parentId));
  }

  /** Ends the selection without a caret; the action that follows sets one if it needs it. */
  private leave(): void {
    this.Blok.BlockSelection.clearSelection();
    this.pivotAfterClear = undefined;
  }

  /**
   * A toggle's state from its own marker: true open, false closed, null when
   * the block is not a toggle.
   * @param block - the block
   */
  private toggleOpen(block: Block): boolean | null {
    const marker = ownElement(block, TOGGLE_MARKER);

    return marker === null ? null : marker.getAttribute('data-blok-toggle-open') === 'true';
  }

  /**
   * Whether the block is a to-do: only the checklist style draws a checkbox.
   * @param block - the block
   */
  private isTodo(block: Block): boolean {
    return block.name === LIST_TOOL_NAME && ownElement(block, CHECKBOX) !== null;
  }

  /**
   * Flips every to-do's `checked` through BlockManager.update, keeping them selected.
   * @param todos - the selected to-dos
   */
  private async flipTodos(todos: Block[]): Promise<void> {
    const { BlockManager, BlockSelection } = this.Blok;

    for (const block of todos) {
      // An earlier update can re-render a later item; one whose box went away is skipped.
      const box = ownElement(block, CHECKBOX);

      if (!(box instanceof HTMLInputElement)) {
        continue;
      }
      const updated = await BlockManager.update(block, { checked: !box.checked });

      if (!updated.selected) {
        updated.selected = true;
      }
    }
    BlockSelection.clearCache();
  }
}
