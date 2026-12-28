import { swallowClickAfterCancel } from './drag-click-guard';
import { LassoBand } from './lasso-band';

/** Notion's drag threshold for database gestures. */
const THRESHOLD = 6;

/**
 * r14 db-locked-database-drags: under Lock database a column header press-drag in
 * Notion starts a block lasso that selects the database. `onDrag` runs once the
 * pointer has moved past the threshold, and the band in `host` follows it until
 * the release; a press without a move stays a click.
 * A drag's release makes no click, so it opens no column menu. A finger scrolls the page instead.
 */
export const watchLockedHeaderDrag = (press: PointerEvent, host: HTMLElement, onDrag: () => void): void => {
  if (press.pointerType === 'touch') return;
  const { clientX: x, clientY: y } = press;
  const drawn: { band: LassoBand | null } = { band: null };
  const done = (): void => {
    drawn.band?.remove();
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', done);
    document.removeEventListener('pointercancel', done);
  };
  const move = (event: PointerEvent): void => {
    if (drawn.band === null) {
      if (Math.hypot(event.clientX - x, event.clientY - y) <= THRESHOLD) return;
      drawn.band = new LassoBand(host, x, y);
      swallowClickAfterCancel();
      onDrag();
    }
    drawn.band.to(event.clientX, event.clientY);
  };

  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', done);
  document.addEventListener('pointercancel', done);
};
