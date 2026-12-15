import { DATA_ATTR } from '../../components/constants/data-attributes';
import type { I18n } from '../../../types/api';
import { createTooltipContent } from '../../components/modules/toolbar/tooltip';
import { show as showTooltip, showReadout, hide as hideTooltip } from '../../components/utils/tooltip';
import { getElementDirection } from '../../components/utils/direction';

import { IconPlus20 } from '../../components/icons';

import { columnSteps, rowSteps } from './table-add-steps';
import { isTableBleeding } from './table-bleed';
import { inlineAxis, scrollToInlineEnd } from './table-direction';
import type { InlineAxis } from './table-direction';

const CORNER_DRAG_ATTR = 'data-blok-table-corner-drag';

export interface TableCornerDragOptions {
  wrapper: HTMLElement;
  gridEl: HTMLElement;
  i18n: I18n;
  onAddRow: () => void;
  onAddColumn: () => void;
  onRemoveLastRow: () => void;
  onRemoveLastColumn: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  getTableSize: () => { rows: number; cols: number };
  canRemoveLastRow: () => boolean;
  canRemoveLastColumn: () => boolean;
  onClickAdd?: () => void;
}

const DRAG_THRESHOLD = 5;

/** Notion's corner button: 16px, centred on the grid's corner. */
const CORNER_SIZE = 16;
const CORNER_OFFSET = CORNER_SIZE / 2;
/** The add bars draw their plus at 12px too. */
const CORNER_ICON_SIZE = '12';

/**
 * Upper bound on how many rows/columns a single pointermove may add or remove.
 * Only a runaway guard.
 */
const MAX_STEPS_PER_MOVE = 200;

/**
 * Horizontal positions in the drag state are mirrored for RTL by `axis`, so
 * "right"/"outward" below always means toward the table's inline end.
 */
interface DragState {
  axis: InlineAxis;
  startX: number;
  startY: number;
  /** Table size at pointerdown: Notion counts steps from it, not from the pointer's place on the grid. */
  startRows: number;
  startCols: number;
  pointerId: number;
  didDrag: boolean;
}

export class TableCornerDrag {
  private wrapper: HTMLElement;
  private gridEl: HTMLElement;
  private hitZone: HTMLElement;
  private i18n: I18n;
  private getTableSize: () => { rows: number; cols: number };
  private onAddRow: () => void;
  private onAddColumn: () => void;
  private onRemoveLastRow: () => void;
  private onRemoveLastColumn: () => void;
  private onDragStart: () => void;
  private onDragEnd: () => void;
  private canRemoveLastRow: () => boolean;
  private canRemoveLastColumn: () => boolean;
  private onClickAdd: (() => void) | null;
  private dragState: DragState | null = null;
  private scrollContainer: HTMLElement | null = null;
  private boundScrollHandler: (() => void) | null = null;
  private scrollContainerResizeObserver: ResizeObserver | null = null;
  private readonly boundMouseEnter: () => void;
  private readonly mark: HTMLElement;
  private readonly showMark = (): void => this.setMarkShown(true);
  private readonly hideMark = (): void => this.setMarkShown(false);
  private readonly boundMouseLeave: () => void;
  private readonly boundPointerDown: (e: PointerEvent) => void;
  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerUp: (e: PointerEvent) => void;
  private readonly boundPointerCancel: () => void;

  constructor(options: TableCornerDragOptions) {
    this.wrapper = options.wrapper;
    this.gridEl = options.gridEl;
    this.i18n = options.i18n;
    this.getTableSize = options.getTableSize;
    this.onAddRow = options.onAddRow;
    this.onAddColumn = options.onAddColumn;
    this.onRemoveLastRow = options.onRemoveLastRow;
    this.onRemoveLastColumn = options.onRemoveLastColumn;
    this.onDragStart = options.onDragStart;
    this.onDragEnd = options.onDragEnd;
    this.canRemoveLastRow = options.canRemoveLastRow;
    this.canRemoveLastColumn = options.canRemoveLastColumn;
    this.onClickAdd = options.onClickAdd ?? null;

    this.hitZone = document.createElement('div');
    this.hitZone.setAttribute(CORNER_DRAG_ATTR, '');
    // Chrome, not content: placing it (scroll, direction flip) is not an edit.
    this.hitZone.setAttribute(DATA_ATTR.mutationFree, 'true');
    this.hitZone.setAttribute('contenteditable', 'false');
    Object.assign(this.hitZone.style, {
      position: 'absolute',
      width: `${CORNER_SIZE}px`,
      height: `${CORNER_SIZE}px`,
      cursor: 'nwse-resize',
      zIndex: '2',
      pointerEvents: 'auto',
      bottom: `-${CORNER_OFFSET}px`,
      right: `-${CORNER_OFFSET}px`,
    });
    this.mark = this.buildMark();
    this.hitZone.appendChild(this.mark);
    // Like Notion, the button shows while the pointer is on the table.
    this.wrapper.addEventListener('mouseenter', this.showMark);
    this.wrapper.addEventListener('mouseleave', this.hideMark);

    this.boundMouseEnter = this.handleMouseEnter.bind(this);
    this.boundMouseLeave = this.handleMouseLeave.bind(this);
    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundPointerCancel = this.handlePointerCancel.bind(this);

    this.hitZone.addEventListener('mouseenter', this.boundMouseEnter);
    this.hitZone.addEventListener('mouseleave', this.boundMouseLeave);
    this.hitZone.addEventListener('pointerdown', this.boundPointerDown);

    this.wrapper.appendChild(this.hitZone);
    this.syncPosition();
  }

  private buildMark(): HTMLElement {
    const mark = document.createElement('div');

    mark.setAttribute('data-blok-table-corner-mark', '');
    Object.assign(mark.style, {
      boxSizing: 'border-box',
      width: '100%',
      height: '100%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'var(--blok-gray-fill-hover-overlay)',
      border: '1px solid var(--blok-gray-line-overlay)',
      borderRadius: 'var(--blok-radius-control-sm)',
      color: 'var(--blok-icon-soft)',
      pointerEvents: 'none',
      opacity: '0',
      transition: 'opacity 150ms ease 50ms',
    });
    mark.insertAdjacentHTML('beforeend', IconPlus20);

    const svg = mark.querySelector('svg');

    svg?.setAttribute('width', CORNER_ICON_SIZE);
    svg?.setAttribute('height', CORNER_ICON_SIZE);

    return mark;
  }

  private setMarkShown(shown: boolean): void {
    // A drag keeps it, even when the pointer leaves the table.
    const next = shown || this.dragState?.didDrag === true ? '1' : '0';

    if (this.mark.style.opacity !== next) {
      this.mark.style.opacity = next;
    }
  }

  /**
   * Pin the hit zone to the grid's bottom-right corner.
   *
   * The old static `bottom: -36px; right: -16px` was measured against the
   * wrapper, which does not grow with the grid inside its scroll container — so
   * adding a column left the handle stranded well inside the table (measured:
   * grid right edge moved 699px -> 816px while the handle stayed put).
   *
   * The right edge is clamped to the scroll container's visible right edge, the
   * same rule TableAddControls.visibleSpan() applies.
   */
  public syncPosition(): void {
    const gridRect = this.gridEl.getBoundingClientRect();
    const wrapperRect = this.wrapper.getBoundingClientRect();

    // jsdom and pre-layout return all-zero rects; keep the static offsets.
    if (gridRect.width === 0 && gridRect.height === 0) {
      return;
    }

    const isRtl = getElementDirection(this.gridEl) === 'rtl';
    const axis = inlineAxis(isRtl ? 'rtl' : 'ltr');
    const scrollEnd = this.scrollContainer !== null ? axis.end(this.scrollContainer.getBoundingClientRect()) : Infinity;
    const visibleEnd = Math.min(axis.end(gridRect), scrollEnd);
    // A top-level scroller ends at the editor's edge: hanging past it would make the page scroll sideways.
    const corner = isTableBleeding(this.wrapper)
      ? Math.min(visibleEnd - CORNER_OFFSET, scrollEnd - this.hitZone.offsetWidth)
      : visibleEnd - CORNER_OFFSET;
    // The corner sits at the inline end: measure from the wrapper's left in LTR, its right in RTL.
    const fromStart = `${corner - axis.start(wrapperRect)}px`;

    this.hitZone.style.bottom = '';
    this.hitZone.style.left = isRtl ? '' : fromStart;
    this.hitZone.style.right = isRtl ? fromStart : '';
    this.hitZone.style.top = `${gridRect.bottom - wrapperRect.top - CORNER_OFFSET}px`;
    this.hitZone.style.cursor = this.resizeCursor(isRtl);
  }

  private resizeCursor(isRtl: boolean): string {
    return isRtl ? 'nesw-resize' : 'nwse-resize';
  }

  public attachScrollContainer(sc: HTMLElement): void {
    if (this.scrollContainer && this.boundScrollHandler) {
      this.scrollContainer.removeEventListener('scroll', this.boundScrollHandler);
    }

    this.scrollContainerResizeObserver?.disconnect();

    this.scrollContainer = sc;
    this.boundScrollHandler = (): void => { this.syncPosition(); };
    sc.addEventListener('scroll', this.boundScrollHandler, { passive: true });

    this.scrollContainerResizeObserver = new ResizeObserver(() => {
      this.syncPosition();
    });
    this.scrollContainerResizeObserver.observe(sc);
  }

  private updateTooltip(): void {
    const size = this.getTableSize();

    showReadout(this.hitZone, `${size.cols} \u00D7 ${size.rows}`, { placement: 'bottom' });
  }

  /**
   * Hovering teaches the gesture; only once a drag is under way does the size
   * readout take over. A bare "3 × 2" would name the table's size without
   * ever saying what the handle does.
   */
  private handleMouseEnter(): void {
    showTooltip(
      this.hitZone,
      createTooltipContent([this.i18n.t('tools.table.dragToAddRemoveRowsColumns')]),
      { placement: 'bottom' }
    );
  }

  private handleMouseLeave(): void {
    if (this.dragState !== null) {
      return;
    }
    hideTooltip();
  }

  private handlePointerDown(e: PointerEvent): void {
    const axis = inlineAxis(getElementDirection(this.gridEl));
    const size = this.getTableSize();

    this.dragState = {
      axis,
      startX: axis.x(e.clientX),
      startY: e.clientY,
      startRows: size.rows,
      startCols: size.cols,
      pointerId: e.pointerId,
      didDrag: false,
    };

    this.updateTooltip();

    this.hitZone.setPointerCapture(e.pointerId);
    this.hitZone.addEventListener('pointermove', this.boundPointerMove);
    this.hitZone.addEventListener('pointerup', this.boundPointerUp);
    // Pointer capture makes the browser fire pointercancel INSTEAD of pointerup
    // when it takes the gesture over, so without this the drag state (and the
    // body cursor/user-select overrides) would never be released.
    this.hitZone.addEventListener('pointercancel', this.boundPointerCancel);
  }

  /**
   * The gesture was taken away (touch pan, device disruption). Rows/columns
   * added during the drag are already committed one by one, so this only tears
   * the drag down — and, unlike pointerup, it must NOT fall into the
   * "tap = add a row and a column" branch: the user never released the pointer.
   */
  private handlePointerCancel(): void {
    if (this.dragState === null) {
      return;
    }

    const { didDrag, pointerId } = this.dragState;

    this.dragState = null;
    hideTooltip();
    this.hitZone.releasePointerCapture(pointerId);
    this.hitZone.removeEventListener('pointermove', this.boundPointerMove);
    this.hitZone.removeEventListener('pointerup', this.boundPointerUp);
    this.hitZone.removeEventListener('pointercancel', this.boundPointerCancel);

    if (didDrag) {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      this.onDragEnd();
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.dragState === null) {
      return;
    }

    const dx = this.dragState.axis.x(e.clientX) - this.dragState.startX;
    const dy = e.clientY - this.dragState.startY;

    if (!this.dragState.didDrag) {
      if (Math.sqrt(dx * dx + dy * dy) < DRAG_THRESHOLD) {
        return;
      }

      this.dragState.didDrag = true;
      document.body.style.cursor = this.resizeCursor(getElementDirection(this.gridEl) === 'rtl');
      document.body.style.userSelect = 'none';
      this.onDragStart();
    }

    // Notion counts steps from the travel alone and never scrolls the page.
    const colsAdded = this.resizeTo('col', this.dragState.startCols + columnSteps(dx));

    this.resizeTo('row', this.dragState.startRows + rowSteps(dy));

    if (colsAdded && this.scrollContainer !== null) {
      scrollToInlineEnd(this.scrollContainer);
    }

    this.updateTooltip();
    this.syncPosition();
  }

  /** Add or remove rows/columns until there are `target`, at least one. Returns whether any were added. */
  private resizeTo(kind: 'row' | 'col', target: number): boolean {
    const count = (): number => (kind === 'row' ? this.getTableSize().rows : this.getTableSize().cols);
    const [add, remove, canRemove] = kind === 'row'
      ? [this.onAddRow, this.onRemoveLastRow, this.canRemoveLastRow]
      : [this.onAddColumn, this.onRemoveLastColumn, this.canRemoveLastColumn];
    const goal = Math.max(1, target);
    const start = count();

    // `every` stops at the first step that changed nothing or was refused.
    Array.from({ length: Math.min(Math.abs(goal - start), MAX_STEPS_PER_MOVE) }).every(() => {
      const before = count();

      if (goal > before) {
        add();
      } else if (canRemove()) {
        remove();
      } else {
        return false;
      }

      return count() !== before;
    });

    return count() > start;
  }

  private handlePointerUp(_e: PointerEvent): void {
    if (this.dragState === null) {
      return;
    }

    const { didDrag, pointerId } = this.dragState;

    this.dragState = null;
    hideTooltip();
    this.hitZone.releasePointerCapture(pointerId);
    this.hitZone.removeEventListener('pointermove', this.boundPointerMove);
    this.hitZone.removeEventListener('pointerup', this.boundPointerUp);
    // handlePointerDown binds pointercancel on every drag; without this a stale
    // listener accumulates per completed drag.
    this.hitZone.removeEventListener('pointercancel', this.boundPointerCancel);

    if (!didDrag) {
      if (this.onClickAdd) {
        this.onClickAdd();
      } else {
        this.onAddRow();
        this.onAddColumn();
      }
    } else {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      this.onDragEnd();
    }
  }

  public setDisplay(visible: boolean): void {
    this.hitZone.style.display = visible ? '' : 'none';
  }

  public setInteractive(interactive: boolean): void {
    this.hitZone.style.pointerEvents = interactive ? 'auto' : 'none';
  }

  public destroy(): void {
    if (this.scrollContainer && this.boundScrollHandler) {
      this.scrollContainer.removeEventListener('scroll', this.boundScrollHandler);
      this.scrollContainer = null;
      this.boundScrollHandler = null;
    }

    this.scrollContainerResizeObserver?.disconnect();
    this.scrollContainerResizeObserver = null;

    this.hitZone.removeEventListener('mouseenter', this.boundMouseEnter);
    this.wrapper.removeEventListener('mouseenter', this.showMark);
    this.wrapper.removeEventListener('mouseleave', this.hideMark);
    this.hitZone.removeEventListener('mouseleave', this.boundMouseLeave);
    this.hitZone.removeEventListener('pointerdown', this.boundPointerDown);
    this.hitZone.removeEventListener('pointermove', this.boundPointerMove);
    this.hitZone.removeEventListener('pointerup', this.boundPointerUp);
    this.hitZone.removeEventListener('pointercancel', this.boundPointerCancel);
    if (this.dragState?.didDrag) {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }
    this.dragState = null;
    hideTooltip();
    this.hitZone.remove();
  }
}
