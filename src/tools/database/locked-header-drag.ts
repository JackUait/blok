import { swallowClickAfterCancel } from './drag-click-guard';

/** Notion's drag threshold for database gestures. */
const THRESHOLD = 6;

/**
 * r14 db-locked-database-drags: under Lock database a column header press-drag in
 * Notion starts a block lasso that selects the database. `onDrag` runs once the
 * pointer has moved past the threshold; a press without a move stays a click.
 * A drag's release makes no click, so it opens no column menu.
 */
export const watchLockedHeaderDrag = (press: PointerEvent, onDrag: () => void): void => {
  const { clientX: x, clientY: y } = press;
  const done = (): void => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', done);
    document.removeEventListener('pointercancel', done);
  };
  const move = (event: PointerEvent): void => {
    if (Math.hypot(event.clientX - x, event.clientY - y) <= THRESHOLD) return;
    done();
    swallowClickAfterCancel();
    onDrag();
  };

  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', done);
  document.addEventListener('pointercancel', done);
};
