import { prefersReducedMotion } from './reduced-motion';

/**
 * Notion's one sortable list (db-infra-sortable-list): past a 6px start the
 * pressed row follows the pointer, held inside the list, and every row it
 * passes slides one place over 200ms (the CSS keyed on the attributes below).
 * No drop line. The release commits the order shown.
 */

/** Notion starts a list drag once the pointer is more than 6px away. */
export const LIST_REORDER_THRESHOLD = 6;

/** On every row while a drag runs; the source also gets `data-dragging`. */
export const LIST_REORDER_ROW_ATTR = 'data-blok-list-reorder-row';

/** On the source while it sits in another row's slot. */
export const LIST_REORDER_MOVED_ATTR = 'data-blok-list-reorder-moved';

export interface ListReorderOptions {
  /** Every row the drag may pass, in the order shown, the source among them. Headers may be rows too. */
  rows: HTMLElement[];
  source: HTMLElement;
  axis?: 'x' | 'y';
  /** How far a passed row moves. Default: to the source's place, the gap included. */
  pitch?: number;
  /** Eases the row into its slot over this many ms before the drop commits (Notion's colour-rule cards). */
  settleMs?: number;
  /** Called after a real drag with the source's new index among the other rows. Not called when it did not move. */
  onDrop: (index: number) => void;
  /** Called once the drag passes the threshold. */
  onStart?: () => void;
  /** Called after every press, dropped or not, once the rows are back in place. */
  onEnd?: () => void;
}

const swallowNextClick = (target: HTMLElement): void => {
  // The browser's click after the release lands on the row and would open it.
  const swallow = (event: MouseEvent): void => {
    event.stopImmediatePropagation();
    event.preventDefault();
  };

  target.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => target.removeEventListener('click', swallow, { capture: true }), 0);
};

/** Returns a cancel that puts the rows back and drops nothing. */
export const startListReorder = (event: PointerEvent, options: ListReorderOptions): (() => void) => {
  const { rows, source } = options;
  const from = rows.indexOf(source);

  if (event.button !== 0 || from === -1) return () => undefined;
  event.preventDefault();
  event.stopPropagation();
  const horizontal = options.axis === 'x';
  const at = (e: PointerEvent): number => (horizontal ? e.clientX : e.clientY);
  const start = at(event);
  // Read once: the transforms written below move these boxes.
  const boxes = rows.map((row) => {
    const rect = row.getBoundingClientRect();

    return horizontal ? { start: rect.left, end: rect.right } : { start: rect.top, end: rect.bottom };
  });
  const self = boxes[from];
  // A passed row moves by the source's size plus the gap on that side.
  const pitchBack = options.pitch ?? (from > 0 ? self.end - boxes[from - 1].end : 0);
  const pitchOn = options.pitch ?? (from < rows.length - 1 ? boxes[from + 1].start - self.start : 0);
  const size = self.end - self.start;
  const gapBack = Math.max(0, pitchBack - size);
  const gapOn = Math.max(0, pitchOn - size);
  const minOffset = boxes[0].start - self.start;
  const maxOffset = boxes[boxes.length - 1].end - self.end;
  const axis = horizontal ? 'X' : 'Y';
  const state = { dragging: false, slot: from, done: false };

  const clear = (): void => {
    state.done = true;
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', cancel);
    document.removeEventListener('keydown', key, true);
    // The rows lose their transition first, so they jump home instead of sliding back.
    for (const row of rows) {
      row.removeAttribute(LIST_REORDER_ROW_ATTR);
      row.style.transform = '';
    }
    source.removeAttribute('data-dragging');
    source.removeAttribute(LIST_REORDER_MOVED_ATTR);
  };
  const move = (moveEvent: PointerEvent): void => {
    const delta = at(moveEvent) - start;

    if (!state.dragging) {
      if (Math.abs(delta) <= LIST_REORDER_THRESHOLD) return;
      state.dragging = true;
      for (const row of rows) row.setAttribute(LIST_REORDER_ROW_ATTR, '');
      source.setAttribute('data-dragging', '');
      options.onStart?.();
    }
    const pointer = at(moveEvent);
    const offset = Math.min(maxOffset, Math.max(minOffset, delta));

    source.style.transform = `translate${axis}(${offset}px)`;
    state.slot = from;
    for (const [index, row] of rows.entries()) {
      if (index === from) continue;
      // A row's slot runs from the previous row's end to its own end; the end itself is the earlier slot's.
      // Across a gap wider than the list's own (a heading between groups) the slot starts one gap before the row.
      const passedBack = index < from && pointer <= Math.min(boxes[index].end, boxes[index + 1].start - gapBack);
      const passedOn = index > from && pointer > Math.max(boxes[index - 1].end, boxes[index].start - gapOn);
      const shift = (passedBack ? pitchBack : 0) - (passedOn ? pitchOn : 0);

      state.slot += (passedOn ? 1 : 0) - (passedBack ? 1 : 0);
      row.style.transform = shift === 0 ? '' : `translate${axis}(${shift}px)`;
    }
    source.toggleAttribute(LIST_REORDER_MOVED_ATTR, state.slot !== from);
  };
  const up = (): void => {
    const { dragging, slot } = state;
    const settle = options.settleMs ?? 0;

    if (dragging && slot !== from && settle > 0 && !prefersReducedMotion()) {
      // Ease-out lands once, with no overshoot; the rows stay put until the drop redraws them.
      const offset = slot > from ? boxes[slot].end - self.end : boxes[slot].start - self.start;

      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', cancel);
      document.removeEventListener('keydown', key, true);
      source.style.transition = `transform ${settle}ms ease-out`;
      source.style.transform = `translate${axis}(${offset}px)`;
      swallowNextClick(source);
      window.setTimeout(() => {
        clear();
        source.style.transition = '';
        options.onDrop(slot);
        options.onEnd?.();
      }, settle);

      return;
    }
    clear();
    if (dragging) swallowNextClick(source);
    if (dragging && slot !== from) options.onDrop(slot);
    options.onEnd?.();
  };
  const cancel = (): void => {
    if (state.done) return;
    clear();
    options.onEnd?.();
  };
  const key = (keyEvent: KeyboardEvent): void => {
    if (keyEvent.key !== 'Escape' || !state.dragging) return;
    keyEvent.preventDefault();
    keyEvent.stopPropagation();
    cancel();
  };

  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', cancel);
  document.addEventListener('keydown', key, true);

  return cancel;
};
