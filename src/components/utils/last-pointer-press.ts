/** One press of a pointer, from its start to its click. */
export interface PointerPress {
  releasedAt: number | null;
  /** The click it ended in. */
  click: MouseEvent | null;
}

/** A browser sends the click of a press right after its release. A later click is another act, made with no press. */
const CLICK_AFTER_RELEASE = 500;

/**
 * Element the user last pressed on, used to recover the dialog's opener when
 * `document.activeElement` cannot name it: WebKit does not focus a `<button>`
 * on click, so for every pointer-opened dialog there the captured
 * `activeElement` is `<body>` and restoring to it strands focus on close.
 *
 * The listener is installed at import rather than on the first
 * {@link openModalDialog} call because the press that opens the FIRST dialog
 * happens before any such call.
 */
export const lastPointerPress: { target: HTMLElement | null; press: PointerPress | null } = { target: null, press: null };

if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (event: PointerEvent) => {
      lastPointerPress.target = event.target instanceof HTMLElement ? event.target : null;
      lastPointerPress.press = { releasedAt: null, click: null };
    },
    true
  );
  document.addEventListener(
    'pointerup',
    (event: PointerEvent) => {
      if (lastPointerPress.press !== null) {
        lastPointerPress.press.releasedAt = event.timeStamp;
      }
    },
    true
  );
  document.addEventListener(
    'click',
    (event: MouseEvent) => {
      const { press } = lastPointerPress;

      // `detail` is 0 for a click with no pointer.
      if (press !== null && press.releasedAt !== null && press.click === null && event.detail > 0 && event.timeStamp - press.releasedAt < CLICK_AFTER_RELEASE) {
        press.click = event;
      }
    },
    true
  );
}
