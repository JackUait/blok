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
export const lastPointerPress: { target: HTMLElement | null } = { target: null };

if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (event: PointerEvent) => {
      lastPointerPress.target = event.target instanceof HTMLElement ? event.target : null;
    },
    true
  );
}
