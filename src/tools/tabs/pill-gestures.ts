import { DATA_ATTR } from '../../components/constants/data-attributes';
import { getElementDirection } from '../../components/utils/direction';
import { TABS_ATTR } from './constants';
import type { StripAxis } from './motion';
import { awayFromStrip, createStripDock, type StripDockOptions } from './strip-dock';

const DRAG_THRESHOLD_PX = 4;
// Pulled this far across the strip, a drag stops reordering and lifts every tab.
const LIFT_PX = 28;
// How long a block dragged over a pill rests there before the tab opens.
const DWELL_MS = 450;

export interface PillGesturesOptions {
  strip: HTMLElement;
  scroller: HTMLElement;
  /** Pills in strip order, read fresh on every gesture. */
  pills(): HTMLElement[];
  isReadOnly(): boolean;
  /** Move tab `id` before `before`, or to the end when undefined. */
  onReorder(id: string, before: string | undefined): void;
  /** Open a tab because a block is being dragged over its pill. */
  onDwell(id: string): void;
  /** The way the strip runs. Tabs reorder along it. Default: along the line. */
  axis?(): StripAxis;
  /** Lets the tabs be lifted off and put down on the other side of the block. */
  dock?: StripDockOptions;
}

interface DragState {
  /** Null when the press began on an empty part of the strip. */
  pill: HTMLElement | null;
  pointerId: number;
  startX: number;
  startY: number;
  axis: StripAxis;
  moved: boolean;
  /** Index the dragged pill would land at once dropped. */
  target: number;
  from: number;
  /** Offset of every pill along the strip at drag start, plus its size. */
  slots: { start: number; width: number }[];
}

const pillId = (pill: HTMLElement): string => pill.dataset.tabId ?? '';

/**
 * Pointer gestures on the tab strip:
 * - drag a pill along the strip to reorder; the other pills slide out of its way;
 * - pull it across the strip and every tab lifts off, to dock on the other side;
 * - while a block is being dragged, rest on a pill to open that tab.
 * @param options - strip elements and callbacks
 * @returns a cleanup function
 */
export const attachPillGestures = (options: PillGesturesOptions): (() => void) => {
  const { strip, scroller } = options;
  const state: { drag: DragState | null; dwellId: string | null; dwellTimer: number | null; suppressClick: boolean } = {
    drag: null,
    dwellId: null,
    dwellTimer: null,
    suppressClick: false,
  };

  const dock = options.dock === undefined ? null : createStripDock(strip, scroller, options.dock);
  const axisNow = (): StripAxis => options.axis?.() ?? 'inline';
  const canLift = (): boolean => options.dock?.canLift() === true;
  // A column runs down the page in every reading direction.
  const signOf = (axis: StripAxis): number => (axis === 'inline' && getElementDirection(scroller) === 'rtl' ? -1 : 1);

  const slotOf = (axis: StripAxis) => (pill: HTMLElement): { start: number; width: number } => {
    const rect = pill.getBoundingClientRect();
    const box = scroller.getBoundingClientRect();

    if (axis === 'block') {
      return { start: rect.top - box.top, width: rect.height };
    }

    const start = signOf(axis) === 1 ? rect.left - box.left : box.right - rect.right;

    return { start, width: rect.width };
  };

  // Core reads a press dragged over another block as a block-range selection
  // (crossBlockSelection listens on document). A tab drag is not one. Core
  // drops its own watch on the next mouseover that comes with no button held.
  const swallow = (event: Event): void => event.stopPropagation();
  const holdPointer = (held: boolean): void => {
    (['mouseover', 'mousemove', 'mouseup'] as const).forEach((type) => {
      if (held) {
        document.addEventListener(type, swallow, true);
      } else {
        document.removeEventListener(type, swallow, true);
      }
    });
  };

  const clearShifts = (): void => {
    options.pills().forEach((pill) => {
      pill.style.removeProperty('transform');
      pill.removeAttribute('data-shifting');
    });
    strip.removeAttribute('data-reordering');
  };

  const onPointerDown = (event: PointerEvent): void => {
    const origin = event.target instanceof Element ? event.target : null;
    const pill = origin?.closest<HTMLElement>(`[${TABS_ATTR.pill}]`) ?? null;
    const onAdd = origin?.closest(`[${TABS_ATTR.add}]`) !== null && origin !== null;

    if (event.button !== 0 || options.isReadOnly() || onAdd || pill?.hasAttribute('data-renaming') === true) {
      return;
    }

    // An empty part of the strip only lifts.
    if (pill === null && !canLift()) {
      return;
    }

    const pills = options.pills();
    const from = pill === null ? -1 : pills.indexOf(pill);
    const axis = axisNow();

    state.drag = {
      pill,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      axis,
      moved: false,
      target: from,
      from,
      slots: pills.map(slotOf(axis)),
    };
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerCancel);
  };

  const onPointerMove = (event: PointerEvent): void => {
    const drag = state.drag;

    if (drag === null || event.pointerId !== drag.pointerId) {
      return;
    }

    if (dock?.isLifted() === true) {
      dock.move(event);

      return;
    }

    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    const travel = drag.axis === 'block' ? dy : dx;
    const away = awayFromStrip(drag.axis, dx, dy);
    const pill = drag.pill;

    if (!drag.moved && Math.max(Math.abs(travel), away) < DRAG_THRESHOLD_PX) {
      return;
    }

    if (dock !== null && canLift() && (pill === null || away > LIFT_PX)) {
      drag.moved = true;
      holdPointer(true);
      pill?.removeAttribute('data-dragging');
      clearShifts();
      dock.lift(event);
      dock.move(event);

      return;
    }

    if (pill === null) {
      return;
    }

    if (!drag.moved) {
      drag.moved = true;
      holdPointer(true);
      pill.setAttribute('data-dragging', '');
      strip.setAttribute('data-reordering', '');
    }

    const sign = signOf(drag.axis);
    const translate = drag.axis === 'block' ? 'translateY' : 'translateX';
    const self = drag.slots[drag.from];
    const first = drag.slots[0];
    const last = drag.slots[drag.slots.length - 1];
    // Keep the pill inside the strip, measured along the reading direction.
    const along = Math.min(Math.max(travel * sign, first.start - self.start), last.start + last.width - (self.start + self.width));
    const center = self.start + along + self.width / 2;

    // Final index = how many other pills now sit before the dragged one.
    // At the clamped ends the centers tie; a tie counts only past the start slot.
    drag.target = drag.slots.filter((slot, index) => {
      const other = slot.start + slot.width / 2;

      return index !== drag.from && (other < center || (other === center && index > drag.from));
    }).length;
    pill.style.setProperty('transform', `${translate}(${along * sign}px)`);

    const gap = drag.slots.length > 1 ? drag.slots[1].start - (drag.slots[0].start + drag.slots[0].width) : 0;

    options.pills().forEach((other, index) => {
      if (other === pill) {
        return;
      }

      const movesBack = drag.from < index && index <= drag.target;
      const movesForward = drag.target <= index && index < drag.from;

      other.setAttribute('data-shifting', '');

      if (!movesBack && !movesForward) {
        other.style.removeProperty('transform');

        return;
      }

      const shift = (movesBack ? -1 : 1) * (self.width + gap);

      other.style.setProperty('transform', `${translate}(${shift * sign}px)`);
    });
  };

  const finishDrag = (commit: boolean): void => {
    const drag = state.drag;

    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('pointercancel', onPointerCancel);
    state.drag = null;

    if (drag === null || !drag.moved) {
      return;
    }

    drag.pill?.removeAttribute('data-dragging');
    // The click a drag causes fires in the same task as pointerup. When the
    // pointer ends elsewhere no click comes, so the flag must not outlive the task.
    state.suppressClick = true;
    // The same goes for the mouseup held back from core.
    window.setTimeout(() => {
      state.suppressClick = false;
      holdPointer(false);
    }, 0);
    clearShifts();

    if (dock?.isLifted() === true) {
      dock.release(commit);

      return;
    }

    const pill = drag.pill;

    if (!commit || pill === null || drag.target === drag.from) {
      return;
    }

    const before = options.pills().filter(other => other !== pill)[drag.target];

    options.onReorder(pillId(pill), before === undefined ? undefined : pillId(before));
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (state.drag?.pointerId === event.pointerId) {
      finishDrag(true);
    }
  };

  const onPointerCancel = (): void => finishDrag(false);

  // The pointerup of a drag fires a click on the pill: swallow that one.
  const onClickCapture = (event: MouseEvent): void => {
    if (state.suppressClick) {
      state.suppressClick = false;
      event.stopPropagation();
      event.preventDefault();
    }
  };

  const stopDwell = (): void => {
    if (state.dwellTimer !== null) {
      window.clearTimeout(state.dwellTimer);
    }
    strip.querySelector('[data-dwell]')?.removeAttribute('data-dwell');
    state.dwellTimer = null;
    state.dwellId = null;
  };

  // Blok's block drag is pointer-based and marks the editor wrapper.
  const onStripPointerMove = (event: PointerEvent): void => {
    const blockDrag = strip.closest(`[${DATA_ATTR.dragging}="true"]`) !== null;
    const pill = event.target instanceof Element ? event.target.closest<HTMLElement>(`[${TABS_ATTR.pill}]`) : null;

    if (!blockDrag || pill === null || pill.getAttribute('aria-selected') === 'true') {
      if (pill === null || !blockDrag || pillId(pill) !== state.dwellId) {
        stopDwell();
      }

      return;
    }

    const id = pillId(pill);

    if (id === state.dwellId) {
      return;
    }

    stopDwell();
    state.dwellId = id;
    pill.setAttribute('data-dwell', '');
    state.dwellTimer = window.setTimeout(() => {
      stopDwell();
      options.onDwell(id);
    }, DWELL_MS);
  };

  // A block released on a pill drops into that tab: open it so the block stays in view.
  const onStripPointerUp = (event: PointerEvent): void => {
    const pill = event.target instanceof Element ? event.target.closest<HTMLElement>(`[${TABS_ATTR.pill}]`) : null;

    if (pill === null || strip.closest(`[${DATA_ATTR.dragging}="true"]`) === null) {
      return;
    }

    stopDwell();
    options.onDwell(pillId(pill));
  };

  strip.addEventListener('pointerdown', onPointerDown);
  strip.addEventListener('click', onClickCapture, true);
  strip.addEventListener('pointermove', onStripPointerMove);
  strip.addEventListener('pointerleave', stopDwell);
  strip.addEventListener('pointerup', onStripPointerUp);

  return (): void => {
    finishDrag(false);
    stopDwell();
    strip.removeEventListener('pointerdown', onPointerDown);
    strip.removeEventListener('click', onClickCapture, true);
    strip.removeEventListener('pointermove', onStripPointerMove);
    strip.removeEventListener('pointerleave', stopDwell);
    strip.removeEventListener('pointerup', onStripPointerUp);
  };
};
