import { describeColumn } from '../../shared/tool-descriptions/column';
import type {
  API,
  BlockOrigin,
  BlockTool,
  BlockToolConstructorOptions,
} from '../../../types';
import { COLUMN_ATTR, COLUMN_LIST_TOOL, isColumnResizing, rebuildColumnListResizers, unwrapColumnListIfCollapsed } from '../columns-shared';
import { mountChildBlocks, withSlotlessDescendants } from '../nested-blocks';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { twMerge } from '../../components/utils/tw';
import type { ColumnData } from './types';
import { overrideStatic } from '../../components/utils/override-static';

/**
 * Origins that mean "the author just made this block" — the only ones allowed to
 * seed default children. Allow-list so a future origin fails CLOSED. `undefined`
 * means a host hand-built the constructor options (core always supplies one),
 * which is an explicit creation.
 */
const CREATION_ORIGINS: ReadonlySet<BlockOrigin | undefined> = new Set<BlockOrigin | undefined>([
  undefined,
  'user',
  'api',
  'convert',
]);

/**
 * Column block — a single vertical column inside a column_list.
 * Hosts arbitrary user blocks as nested children and seeds an empty
 * paragraph when created so it is never empty.
 */
export class Column implements BlockTool {
  public static get 'blok.runtimePartsOwner'(): string {
    return 'column';
  }

  public static get describe(): typeof describeColumn {
    return describeColumn;
  }

  public static set describe(value: typeof describeColumn) {
    overrideStatic(this, 'describe', value);
  }

  private readonly api: API;
  private _data: ColumnData;
  private readonly blockId: string;
  private readonly block: BlockToolConstructorOptions<ColumnData>['block'];
  private childContainer: HTMLElement | null = null;
  private readOnly: boolean;
  private bottomZoneBound = false;
  // Latched once the column has ever held content (mounted children or a seed).
  // Distinguishes a fresh empty column (first render → seed) from one emptied
  // later by a drag-out (re-render → self-delete).
  private populated = false;
  /**
   * True when this instance is a genuine CREATION rather than a
   * re-materialisation of a column the document already describes. Only a
   * creation may seed its paragraph.
   */
  private readonly isCreation: boolean;

  constructor({ data, api, block, readOnly, origin }: BlockToolConstructorOptions<ColumnData>) {
    this.api = api;
    this._data = { ...data };
    this.blockId = block.id;
    this.block = block;
    this.readOnly = readOnly;
    this.isCreation = CREATION_ORIGINS.has(origin);
  }

  public render(): HTMLElement {
    const wrapper = document.createElement('div');

    // `break-words` lets long unbreakable words reflow so a column can be
    // resized arbitrarily thin instead of being held open at its min-content
    // width. overflow-wrap is inherited, so descendant text picks it up.
    wrapper.className = twMerge('flex', 'flex-col', 'min-w-0', 'break-words');
    wrapper.setAttribute(COLUMN_ATTR, '');

    const childContainer = document.createElement('div');

    childContainer.setAttribute(DATA_ATTR.nestedBlocks, '');
    // Everything in this slot belongs to the child blocks, and the column's own
    // data (widthRatio, read off the holder) never reflects it. Without this,
    // any write on a child's holder — core's reindent, an adapter's
    // childAttributes, a remote peer's presence label — scores as a column edit
    // and fires UPDATED + BlockChanged on the host. Same declaration as
    // callout/toggle/toggle-heading make on their child containers.
    childContainer.setAttribute(DATA_ATTR.mutationFree, 'true');
    wrapper.appendChild(childContainer);

    this.childContainer = childContainer;

    return wrapper;
  }

  public rendered(): void {
    if (this.childContainer === null) {
      return;
    }

    // The flex item is the block holder, not the rendered wrapper, and the
    // holder only exists once the block is composed (post-render). Grow it so
    // sibling columns split the row evenly; widthRatio biases the split.
    this.block.holder.style.flexGrow = String(this._data.widthRatio ?? 1);
    // The shrink floor is NOT written here: columns.css declares
    // `min-width: var(--blok-column-min-width, 0)` on these same holders.
    // Inline styles outrank every author rule, so writing it here left a host
    // no way to raise the floor short of !important.

    // Columns stretch to the tallest sibling, so a short column has dead space
    // under its content. That space belongs to the holder (the flex item), not
    // to the rendered wrapper — so the listener has to live on the holder.
    // rendered() re-fires on every child mount; bind only once.
    if (!this.bottomZoneBound) {
      this.block.holder.addEventListener('click', this.handleHolderClick);
      this.bottomZoneBound = true;
    }

    const children = this.api.blocks.getChildren(this.blockId);

    if (children.length > 0) {
      this.populated = true;
      mountChildBlocks(
        this.childContainer,
        withSlotlessDescendants(children, id => this.api.blocks.getChildren(id))
      );

      return;
    }

    // Empty AFTER having held content: the column's last block was dragged out,
    // which re-fires rendered(). A column is pure layout, never standalone — so
    // it removes itself rather than lingering as a dead, uninteractable box.
    //
    // `origin` cannot cover this branch: emptiness that happens LATER in the
    // instance's life is not a construction-time fact. During a Yjs replay the
    // children are only transiently gone (their remove/add events straddle this
    // hook), so self-deleting there would drop a column the user still has —
    // that half of the old isSyncingFromYjs guard has to stay.
    if (this.populated) {
      if (!this.api.blocks.isSyncingFromYjs) {
        this.deleteSelf();
      }

      return;
    }

    // Empty on the FIRST render. Seed only for a genuine creation: a re-applied
    // column renders as a FRESH instance — `populated` reset, `noSeed` absent
    // from its synced data — and its restored children's add events land AFTER
    // this call, so getChildren() is only TRANSIENTLY empty. Seeding then
    // fabricates a phantom empty paragraph inside the column (the
    // pasted-columns trailing ghost). Mirrors ColumnList.rendered().
    if (!this.isCreation) {
      return;
    }

    // noSeed is a one-shot creation hint for the creations that fill the column
    // THEMSELVES: a column-list wrap / add-column moves blocks in right
    // afterwards, so suppress the seed this once and let the follow-up render
    // mount them.
    if (this._data.noSeed === true) {
      this._data.noSeed = false;

      return;
    }

    // A fresh, unseeded column (e.g. a slash-menu preset): seed it so it is
    // never empty.
    this.seedParagraph();
    this.populated = true;
  }

  /**
   * Click in the column's dead space below its content — the per-column echo of
   * the editor's bottom zone: append an empty text block and focus it, so the
   * space is writable instead of inert.
   * @param event - the click that landed inside the column's holder
   */
  private readonly handleHolderClick = (event: MouseEvent): void => {
    if (this.readOnly || this.childContainer === null) {
      return;
    }

    // A click on a child block is the child's business, not ours.
    if (event.target instanceof Node && this.childContainer.contains(event.target)) {
      return;
    }

    // A drag-selection released in the dead space fires a click on the holder;
    // creating a block would destroy the selection the user just made.
    if (window.getSelection()?.isCollapsed === false) {
      return;
    }

    const children = this.api.blocks.getChildren(this.blockId);
    const lastChild = children[children.length - 1];

    // Already ends in an empty paragraph — focus it instead of stacking another.
    if (lastChild !== undefined && lastChild.isEmpty && lastChild.name === 'paragraph') {
      this.api.caret.setToBlock(lastChild.id, 'end');

      return;
    }

    const paragraph = this.api.blocks.insertAt(undefined, undefined, { parentId: this.blockId, position: 'end' });

    this.childContainer.appendChild(paragraph.holder);
    this.api.caret.setToBlock(paragraph.id, 'start');
  };

  /**
   * Remove this now-childless column from its column_list. Deferred to a
   * microtask because rendered() runs inside the drop's affected-parents loop;
   * an index-based delete fired synchronously would splice the flat array
   * mid-iteration. Re-check emptiness at fire time so a column refilled before
   * the microtask runs is spared. Deleting the column triggers its own removed()
   * hook, which unwraps the column_list if this leaves a single survivor.
   */
  private deleteSelf(): void {
    queueMicrotask(() => {
      if (this.api.blocks.getChildren(this.blockId).length > 0) {
        return;
      }

      const index = this.api.blocks.getBlockIndex(this.blockId);

      if (index !== undefined) {
        // A layout cleanup must not move the caret: it would clear the dropped block's selection.
        void this.api.blocks.delete(index, false);
      }
    });
  }

  /**
   * Seed the empty column with a paragraph. The first seeded column of a freshly
   * created column_list claims the caret; siblings carry noFocus so the
   * asynchronous last column never steals it (see {@link ColumnData}).
   */
  private seedParagraph(): void {
    if (this.api.blocks.getBlockIndex(this.blockId) === undefined || this.childContainer === null) {
      return;
    }

    const paragraph = this.api.blocks.insertAt(undefined, undefined, { parentId: this.blockId, position: 'start' });

    this.childContainer.appendChild(paragraph.holder);

    if (this._data.noFocus !== true) {
      this.api.caret.setToBlock(paragraph.id, 'start');
    }
  }

  public save(): ColumnData {
    // The resizer mutates the holder's flex-grow live, so the holder is the
    // source of truth once rendered. Fall back to the seeded data before the
    // holder exists. An even-split grow of 1 is the default — omit it.
    // Mid-drag the grow is a preview: any save then (the + and drag handle move
    // into the column) would split the resize into two undo steps.
    const holder = this.block.holder as HTMLElement | undefined;
    const liveGrow = holder === undefined || isColumnResizing(holder) ? undefined : holder.style.flexGrow;
    const ratio = liveGrow !== undefined && liveGrow !== ''
      ? Number(liveGrow)
      : this._data.widthRatio;

    return ratio !== undefined && ratio !== 1
      ? { widthRatio: ratio }
      : {};
  }

  public validate(_data: ColumnData): boolean {
    return true;
  }

  /**
   * Apply new data in place. Without it an undo of a resize rebuilds the
   * column, and the rebuild fires removed(), which dissolves the whole layout.
   * @param newData - the column's new data
   */
  public setData(newData: ColumnData): boolean {
    this._data = { ...newData };
    this.block.holder.style.flexGrow = String(this._data.widthRatio ?? 1);

    return true;
  }

  /**
   * A column is pure layout with no interactive chrome of its own (the resize
   * separators belong to the parent column_list), so the in-place read-only
   * toggle needs no DOM changes beyond muting the bottom-zone click. The method
   * must still exist: the editor only takes the in-place toggle path (instead of
   * a full save/clear/render) when EVERY registered tool implements setReadOnly.
   * @param state - true when the editor is entering read-only mode
   */
  public setReadOnly(state: boolean): void {
    this.readOnly = state;
  }

  public removed(): void {
    // removed() runs INSIDE blocksStore.remove, BEFORE this block is spliced
    // out of the flat array. The unwrap below issues index-based deletes
    // (deleteById) of the surviving column + the column_list; running them now
    // would splice the array mid-removal, shifting indices so the outer splice
    // hits the wrong slot — the storm that drops innocent blocks when an empty
    // column collapses. Defer to a microtask so the triggering removal finishes
    // its splice first and every nested delete runs on a stable array.
    //
    // Read the LIVE parent id (off the block) at fire time, not the id captured
    // at construction: a column detached to root before deletion must skip.
    //
    // A peer's change already carries the tree it ends in: the peer did any
    // unwrap itself. Unwrapping here, mid-apply, deletes blocks that change is
    // still moving. A local undo or redo still unwraps a row it left with one column.
    const fromPeer = this.api.blocks.isApplyingRemoteChange;

    queueMicrotask(() => {
      const parentId = this.block.parentId;

      if (parentId === null || fromPeer || this.api.blocks.isApplyingRemoteChange) {
        return;
      }

      // An undo that removes the whole list removes it first and re-homes its
      // columns in the list's container: never unwrap that container.
      if (this.api.blocks.getById(parentId)?.name !== COLUMN_LIST_TOOL) {
        return;
      }

      // Pass blockId as excludeId so a not-yet-spliced self is excluded from
      // the surviving-column count.
      void unwrapColumnListIfCollapsed(this.api, parentId, this.blockId).then(didUnwrap => {
        // Unwrapped → the whole list dissolved, nothing left to re-separate.
        // Otherwise the list survives with >= 2 columns but its separators are
        // now stale (the removed column's separator lingers as a leading bar):
        // rebuild them to match the surviving column set.
        if (!didUnwrap) {
          rebuildColumnListResizers(this.api, parentId);
        }
      });
    });
  }

  public static get isReadOnlySupported(): boolean {
    return true;
  }

  /**
   * A column is pure layout: Enter on its empty last line adds another line to
   * the column, it never unwraps it. Without the declaration core would promote
   * that line past the column — to the document ROOT, holder and all, since a
   * column's own parent is the column_list.
   */
  public static get keepsChildrenOnEnter(): boolean {
    return true;
  }

  /**
   * Deleting it deletes everything inside it
   */
  public static get deletesChildren(): boolean {
    return true;
  }

  /**
   * Pure layout: no toolbar, no selection, no indent for what is inside
   */
  public static get isLayout(): boolean {
    return true;
  }
}

export type { ColumnData };
