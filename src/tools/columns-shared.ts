import type { API } from '../../types';
import { DATA_ATTR } from '../components/constants/data-attributes';
import { getElementDirection, inlineDelta } from '../components/utils/direction';

export const COLUMN_LIST_TOOL = 'column_list';
export const COLUMN_TOOL = 'column';
/**
 * The column layout attributes are published hooks (see
 * types/data-attributes.d.ts), so they are read from DATA_ATTR rather than
 * restated here — two copies of a name are two things to keep in sync.
 */
export const COLUMNS_ATTR = DATA_ATTR.columns;
export const COLUMN_ATTR = DATA_ATTR.column;
export const COLUMN_RESIZER_ATTR = DATA_ATTR.columnResizer;
/**
 * Marks a column_list whose gutter must come from the container's own
 * horizontal gap rather than from resizer elements. Set only in read-only
 * mode, where resizers are not built — without it, columns would render flush
 * with no gutter (the resizers ARE the gutter in editing mode).
 */
export const COLUMNS_STATIC_GUTTER_ATTR = DATA_ATTR.columnsStaticGutter;

/**
 * Fallback smallest width (px) a column may be squeezed to while dragging a
 * resizer, used when the stylesheet resolves no floor of its own. Zero means
 * no min-width restriction — a column can be dragged all the way to collapse.
 * The resize math still clamps to [0, pairWidth] so widths never go negative
 * or overflow the pair.
 */
export const COLUMN_MIN_WIDTH = 0;

/**
 * Smallest width the layout will actually give this pair of columns, read back
 * from the cascade (`--blok-column-min-width`, see src/styles/columns.css).
 *
 * The drag maths used to clamp against the constant above, so a host that
 * raised the floor got a handle that "sticks": the computed flex-grow implied
 * a width the layout refused to honour, and the widthRatio Column.save()
 * persisted diverged from what was rendered. Resolved once per gesture — a
 * getComputedStyle read per pointerdown/keypress, never per pointermove.
 * @param holders - the two column holders being resized
 * @returns the floor in px, or {@link COLUMN_MIN_WIDTH} when none resolves
 */
const resolvePairMinWidth = (holders: HTMLElement[]): number =>
  holders.reduce((floor, holder) => {
    const resolved = Number.parseFloat(getComputedStyle(holder).minWidth);

    return Number.isFinite(resolved) ? Math.max(floor, resolved) : floor;
  }, COLUMN_MIN_WIDTH);

/**
 * Highest flat index taken by a block's subtree. A block placed at
 * `subtreeEndIndex + 1` comes right after the block and all its descendants,
 * which keeps the flat array depth-first.
 * @param api - the editor API
 * @param blockId - root of the subtree
 */
export const subtreeEndIndex = (api: API, blockId: string): number => {
  const index = api.blocks.getBlockIndex(blockId) ?? -1;

  return api.blocks
    .getChildren(blockId)
    .reduce((max, child) => Math.max(max, subtreeEndIndex(api, child.id)), index);
};

/**
 * Redistribute the flex-grow of two adjacent columns as their shared separator
 * is dragged by `delta` px. The pair's total grow is preserved so columns
 * outside the pair keep their width; widths are clamped to `minWidth` so
 * neither column collapses.
 *
 * Width-driven because the columns use `flex-basis: 0` — width is proportional
 * to flex-grow, so the new grows are the pair's grow sum split by the new
 * width fractions.
 */
export const resizeColumnGrow = (params: {
  leftWidth: number;
  rightWidth: number;
  leftGrow: number;
  rightGrow: number;
  delta: number;
  minWidth: number;
  /** With columnCount: snap to Notion's 1/(8 x columns) of the list, which is also the floor. */
  listWidth?: number;
  columnCount?: number;
}): { leftGrow: number; rightGrow: number } => {
  const pairWidth = params.leftWidth + params.rightWidth;
  const growSum = params.leftGrow + params.rightGrow;

  if (pairWidth <= 0 || growSum <= 0) {
    return { leftGrow: params.leftGrow, rightGrow: params.rightGrow };
  }

  const step = params.listWidth !== undefined && params.columnCount !== undefined && params.columnCount > 0
    ? params.listWidth / (8 * params.columnCount)
    : 0;
  const wanted = params.leftWidth + params.delta;
  const snapped = step > 0 ? Math.round(wanted / step) * step : wanted;
  const minWidth = Math.max(params.minWidth, step);
  const leftWidth = Math.max(minWidth, Math.min(pairWidth - minWidth, snapped));
  const rightWidth = pairWidth - leftWidth;

  return {
    leftGrow: (growSum * leftWidth) / pairWidth,
    rightGrow: (growSum * rightWidth) / pairWidth,
  };
};

/** Update the separator's slider value to the left column's width percentage. */
const updateResizerAria = (
  resizer: HTMLElement,
  leftHolder: HTMLElement,
  rightHolder: HTMLElement
): void => {
  const leftGrow = Number(leftHolder.style.flexGrow) || 1;
  const rightGrow = Number(rightHolder.style.flexGrow) || 1;
  const growSum = leftGrow + rightGrow;
  const percent = growSum > 0 ? Math.round((leftGrow / growSum) * 100) : 50;

  resizer.setAttribute('aria-valuenow', String(percent));
};

/** Apply a px `delta` to the column pair and sync the separator's aria value. */
const applyResizeDelta = (
  resizer: HTMLElement,
  leftHolder: HTMLElement,
  rightHolder: HTMLElement,
  delta: number
): void => {
  // Alias to locals so we set flex-grow without tripping no-param-reassign.
  const leftEl = leftHolder;
  const rightEl = rightHolder;
  const next = resizeColumnGrow({
    leftWidth: leftEl.getBoundingClientRect().width,
    rightWidth: rightEl.getBoundingClientRect().width,
    leftGrow: Number(leftEl.style.flexGrow) || 1,
    rightGrow: Number(rightEl.style.flexGrow) || 1,
    delta,
    minWidth: resolvePairMinWidth([ leftEl, rightEl ]),
  });

  leftEl.style.flexGrow = String(next.leftGrow);
  rightEl.style.flexGrow = String(next.rightGrow);
  updateResizerAria(resizer, leftEl, rightEl);
};

/** Per-press keyboard resize step in px. */
const KEYBOARD_RESIZE_STEP = 16;

/**
 * Whether a separator beside this column is being dragged, so its flex-grow is
 * only a preview of a width the user has not chosen yet.
 * @param holder - the column's block holder
 */
export const isColumnResizing = (holder: HTMLElement): boolean =>
  [holder.previousElementSibling, holder.nextElementSibling]
    .some(sibling => sibling?.matches(`[${COLUMN_RESIZER_ATTR}][data-dragging]`) === true);

/**
 * Flush the live flex-grow of the just-resized column holders into Yjs.
 *
 * The resizer writes flex-grow directly on each column's `block.holder`, which
 * sits OUTSIDE the column tool's observed subtree — so the per-block
 * MutationObserver never fires and `Column.save()` is never run. Dispatch a
 * change on each affected column block so its `save()` runs, reads the new
 * flex-grow back as `widthRatio`, and writes it to Yjs. Without this the resize
 * is invisible to undo/redo and to remote collaborators (a full
 * `editor.save()` still captures the live width, which is why reload is
 * unaffected).
 */
const persistColumnWidths = (
  api: API,
  columnListId: string,
  holders: HTMLElement[]
): void => {
  const columns = api.blocks.getChildren(columnListId) ?? [];

  for (const holder of holders) {
    columns.find(column => column.holder === holder)?.dispatchChange();
  }
};

const onResizerKeydown = (
  event: KeyboardEvent,
  resizer: HTMLElement,
  leftHolder: HTMLElement,
  rightHolder: HTMLElement,
  api: API,
  columnListId: string
): void => {
  const pairWidth =
    leftHolder.getBoundingClientRect().width + rightHolder.getBoundingClientRect().width;

  // `leftHolder` is the first column, which sits on the right in RTL. Arrows
  // follow the screen; Home/End set the first column's share, so they don't flip.
  const direction = getElementDirection(resizer);
  const deltaByKey: Record<string, number> = {
    ArrowLeft: inlineDelta(-KEYBOARD_RESIZE_STEP, direction),
    ArrowRight: inlineDelta(KEYBOARD_RESIZE_STEP, direction),
    Home: -pairWidth,
    End: pairWidth,
  };

  const delta = deltaByKey[event.key];

  if (delta === undefined) {
    return;
  }

  event.preventDefault();
  applyResizeDelta(resizer, leftHolder, rightHolder, delta);
  persistColumnWidths(api, columnListId, [leftHolder, rightHolder]);
};

/**
 * Drag handler for a single separator: redistribute flex-grow between the two
 * neighbouring column holders as the separator moves. Pointer capture keeps the
 * move/up events flowing even when the cursor leaves the thin handle. The
 * holder's flex-grow is the live source of truth (Column.save reads it back),
 * but it lives outside the column's observed subtree — so on pointer-up the new
 * widths are flushed to Yjs via `persistColumnWidths` for undo/redo and collab.
 */
const startColumnResize = (
  event: PointerEvent,
  resizer: HTMLElement,
  leftHolder: HTMLElement,
  rightHolder: HTMLElement,
  api: API,
  columnListId: string
): void => {
  if (event.button !== 0) {
    return;
  }

  event.preventDefault();

  // Alias to locals so the move handler mutates flex-grow without tripping
  // no-param-reassign on the parameters.
  const leftEl = leftHolder;
  const rightEl = rightHolder;
  const startX = event.clientX;
  const direction = getElementDirection(resizer);
  const leftWidth = leftEl.getBoundingClientRect().width;
  const rightWidth = rightEl.getBoundingClientRect().width;
  const startGrow = { left: leftEl.style.flexGrow, right: rightEl.style.flexGrow };
  const leftGrow = Number(startGrow.left) || 1;
  const rightGrow = Number(startGrow.right) || 1;
  const minWidth = resolvePairMinWidth([ leftEl, rightEl ]);
  const columns = api.blocks.getChildren(columnListId).map(column => column.holder);
  const listWidth = columns.reduce((sum, holder) => sum + holder.getBoundingClientRect().width, 0);

  resizer.setPointerCapture(event.pointerId);
  resizer.setAttribute('data-dragging', '');

  const drag = { cancelled: false };

  // Notion: Escape mid-drag puts both widths back; the release then keeps them.
  const onKeyDown = (keyEvent: KeyboardEvent): void => {
    if (keyEvent.key !== 'Escape') {
      return;
    }
    keyEvent.preventDefault();
    keyEvent.stopPropagation();
    window.removeEventListener('keydown', onKeyDown, true);
    drag.cancelled = true;
    leftEl.style.flexGrow = startGrow.left;
    rightEl.style.flexGrow = startGrow.right;
    updateResizerAria(resizer, leftEl, rightEl);
    // The captured pointer still counts as over the gutter: the mark hides its line until the release.
    resizer.setAttribute('data-resize-cancelled', '');
    resizer.removeAttribute('data-dragging');
  };

  window.addEventListener('keydown', onKeyDown, true);

  const onMove = (moveEvent: PointerEvent): void => {
    if (drag.cancelled) {
      return;
    }
    const next = resizeColumnGrow({
      leftWidth,
      rightWidth,
      leftGrow,
      rightGrow,
      delta: inlineDelta(moveEvent.clientX - startX, direction),
      minWidth,
      listWidth,
      columnCount: columns.length,
    });

    leftEl.style.flexGrow = String(next.leftGrow);
    rightEl.style.flexGrow = String(next.rightGrow);
    updateResizerAria(resizer, leftEl, rightEl);
  };

  // pointerup AND pointercancel: with pointer capture the browser fires
  // pointercancel INSTEAD of pointerup when it takes the gesture over, and the
  // widths are already live in the DOM by then — so the end handler must run on
  // both, or the drag leaks its listeners and the flex-grow values are never
  // persisted (the DOM would silently revert on the next render).
  const onEnd = (endEvent: PointerEvent): void => {
    resizer.releasePointerCapture(endEvent.pointerId);
    resizer.removeAttribute('data-dragging');
    resizer.removeAttribute('data-resize-cancelled');
    resizer.removeEventListener('pointermove', onMove);
    resizer.removeEventListener('pointerup', onEnd);
    resizer.removeEventListener('pointercancel', onEnd);
    window.removeEventListener('keydown', onKeyDown, true);
    if (!drag.cancelled) {
      persistColumnWidths(api, columnListId, [leftEl, rightEl]);
    }
  };

  resizer.addEventListener('pointermove', onMove);
  resizer.addEventListener('pointerup', onEnd);
  resizer.addEventListener('pointercancel', onEnd);
};

const createColumnResizer = (
  leftHolder: HTMLElement,
  rightHolder: HTMLElement,
  api: API,
  columnListId: string
): HTMLElement => {
  const resizer = document.createElement('div');

  resizer.setAttribute(COLUMN_RESIZER_ATTR, '');
  resizer.setAttribute('data-blok-testid', 'column-resizer');
  resizer.setAttribute('role', 'separator');
  resizer.setAttribute('aria-orientation', 'vertical');
  resizer.setAttribute('tabindex', '0');
  resizer.setAttribute('aria-label', api.i18n.t('tools.columns.resizeAriaLabel'));
  resizer.setAttribute('aria-valuemin', '0');
  resizer.setAttribute('aria-valuemax', '100');
  updateResizerAria(resizer, leftHolder, rightHolder);

  resizer.addEventListener('pointerdown', event => {
    startColumnResize(event, resizer, leftHolder, rightHolder, api, columnListId);
  });

  // Double-click equalizes every column in the list, à la Notion.
  resizer.addEventListener('dblclick', () => {
    // flex-grow alone never reaches the document, so undo could not bring the
    // old width back. Write the even width explicitly as a tracked update.
    const resized = api.blocks.getChildren(columnListId)
      .filter(column => !['', '1'].includes(column.holder.style.flexGrow));

    resetColumnsToEvenWidth(api, columnListId);
    resized.forEach(column => void api.blocks.update(column.id, { widthRatio: 1 }));
  });

  resizer.addEventListener('keydown', event => {
    onResizerKeydown(event, resizer, leftHolder, rightHolder, api, columnListId);
  });

  return resizer;
};

/**
 * (Re)build the drag-to-resize separators inside a column_list `container`:
 * one between each adjacent pair of column `holders`. Existing separators are
 * cleared first so repeated calls never stack duplicates. No-op in read-only
 * mode — columns are not resizable there.
 *
 * Shared so BOTH the ColumnList tool (on render/seed) and the drag-beside
 * "add a column" path can rebuild handles. The latter mutates an
 * already-rendered list whose rendered() hook never fires again, so it must
 * rebuild the separators itself rather than rely on a re-render.
 */
export const buildColumnResizers = (
  container: HTMLElement,
  holders: HTMLElement[],
  readOnly: boolean,
  api: API,
  columnListId: string
): void => {
  if (readOnly) {
    return;
  }

  container
    .querySelectorAll(`[${COLUMN_RESIZER_ATTR}]`)
    .forEach(resizer => resizer.remove());

  holders.slice(1).forEach((rightHolder, index) => {
    const leftHolder = holders[index];
    const resizer = createColumnResizer(leftHolder, rightHolder, api, columnListId);

    container.insertBefore(resizer, rightHolder);
  });
};

/**
 * Re-split a column_list evenly: reset every child column's holder flex-grow
 * to 1. Called only when a column is added, so the row re-balances; resize is
 * the only OTHER place widths change. The holder's flex-grow is the live source
 * of truth (Column.save reads it back), so setting it to 1 resizes live and a
 * full editor.save() correctly omits the now-default widthRatio.
 *
 * flex-grow sits outside the column's observed subtree, so a changed column
 * dispatches its own change: the flush then drops widthRatio from the shared
 * document, and other tabs and peers see the even split.
 */
export const resetColumnsToEvenWidth = (api: API, columnListId: string): void => {
  for (const column of api.blocks.getChildren(columnListId)) {
    const wasEven = ['', '1'].includes(column.holder.style.flexGrow);

    column.holder.style.flexGrow = '1';
    if (!wasEven) {
      column.dispatchChange();
    }
  }
};

/**
 * Rebuild the resize separators of a live column_list after its column set
 * changed OUTSIDE a fresh render (a column added or removed mid-life). The
 * list's rendered() hook fires only once, so such a mutation never rebuilds the
 * separators on its own — without this, a removed column leaves its separator
 * behind as a stray LEADING bar (a full-height gutter at the row's left edge
 * that reads as a phantom extra column), and an added column lands with no
 * handle. Reach the row element (COLUMNS_ATTR) from any surviving column holder;
 * a no-op when the list has no live holder (fully removed) or in read-only mode.
 */
export const rebuildColumnListResizers = (api: API, columnListId: string): void => {
  const holders = api.blocks.getChildren(columnListId).map(column => column.holder);
  const container = holders[0]?.closest(`[${COLUMNS_ATTR}]`);

  if (container instanceof HTMLElement) {
    buildColumnResizers(container, holders, api.readOnly.isEnabled, api, columnListId);
  }
};

/**
 * Delete a block by id. `api.blocks.delete` is index-based and async, and any
 * preceding delete shifts the flat array, so the id is re-resolved to its
 * CURRENT index immediately before the call. Resolving by id (never a stale
 * captured index) is what prevents the unwrap from deleting an innocent
 * sibling that has slid into the doomed block's old slot.
 */
const deleteById = async (api: API, blockId: string): Promise<void> => {
  const index = api.blocks.getBlockIndex(blockId);

  if (index !== undefined) {
    // A layout cleanup must not move the user's caret (Notion U142).
    await api.blocks.delete(index, false);
  }
};

/**
 * If a column_list has collapsed to a single column, dissolve it: promote the
 * surviving column's child blocks into the column_list's OWN parent, then
 * delete both the surviving column and the column_list.
 *
 * The promotion target is the column_list's enclosing parent, NOT a hardcoded
 * root: a top-level list promotes its survivors to root (null), but a NESTED
 * list (one living inside an outer column) promotes them into that enclosing
 * column so they stay visually inside the outer layout instead of escaping to
 * the document root.
 *
 * Deletes are resolved by id (see {@link deleteById}) so a shifted flat array
 * never targets the wrong block.
 *
 * Returns true when an unwrap occurred.
 */
export const unwrapColumnListIfCollapsed = async (
  api: API,
  columnListId: string,
  excludeId?: string
): Promise<boolean> => {
  const allColumns = api.blocks.getChildren(columnListId);
  const columns = excludeId !== undefined
    ? allColumns.filter(c => c.id !== excludeId)
    : allColumns;

  if (columns.length !== 1) {
    return false;
  }

  // The column_list's own parent is where survivors belong: root (null) for a
  // top-level list, or the enclosing column for a nested one.
  const enclosingParentId = api.blocks.getById(columnListId)?.parentId ?? null;

  const [survivingColumn] = columns;
  const survivingBlocks = api.blocks.getChildren(survivingColumn.id);

  // Last child first: each one leaving goes to the end of the list's run.
  for (const child of [...survivingBlocks].reverse()) {
    api.blocks.setBlockParent(child.id, enclosingParentId);
  }

  // Detach the surviving column to root before deleting it: its children are
  // already promoted, so deleting it drops nothing, and a null parentId means
  // its removed() hook skips the recursive unwrap call.
  api.blocks.setBlockParent(survivingColumn.id, null);

  await deleteById(api, survivingColumn.id);
  await deleteById(api, columnListId);

  return true;
};
