import { getUserOS } from './browser';

/**
 * Whether the key of the editor's own shortcuts is held: Command on a Mac, Ctrl elsewhere.
 * On a Mac Control belongs to the text (Control+D deletes a letter, Control+E goes to the
 * end of the line), and Control+Command to the system. iPad and iPhone count as a Mac.
 * @param event - the key press
 */
export const isModKey = (event: KeyboardEvent): boolean => getUserOS().mac
  ? event.metaKey && !event.ctrlKey
  : event.metaKey || event.ctrlKey;

/**
 * The `aria-keyshortcuts` value for a key taken with `isModKey`.
 * @param key - the key, such as `Enter`
 */
export const modAriaKeys = (key: string): string => getUserOS().mac ? `Meta+${key}` : `Meta+${key} Control+${key}`;

/**
 * What a keydown does to the editor history. `blocked` is Control+Z on macOS,
 * which does nothing there (Notion keys); its default must still be cancelled so
 * the browser's own undo never runs. Control+Y is the system's yank: it puts back
 * what Control+K cut.
 */
export type HistoryKey = 'undo' | 'redo' | 'blocked' | null;

/**
 * @param event - the keydown
 * @param letter - the shortcut letter, already mapped from the physical key on non-Latin layouts
 */
export const historyKeyOf = (event: KeyboardEvent, letter: string): HistoryKey => {
  const lower = letter.toLowerCase();
  const isZ = lower === 'z';
  const isY = lower === 'y';

  if (!isZ && !isY) {
    return null;
  }

  // Read per press: the platform is mocked in tests.
  if (getUserOS().mac) {
    if (event.ctrlKey) {
      return isZ ? 'blocked' : null;
    }
    if (!event.metaKey) {
      return null;
    }
    if (isZ) {
      return event.shiftKey ? 'redo' : 'undo';
    }

    return event.shiftKey ? null : 'redo';
  }

  if (isZ && (event.metaKey || event.ctrlKey)) {
    return event.shiftKey ? 'redo' : 'undo';
  }

  return isY && event.ctrlKey && !event.shiftKey ? 'redo' : null;
};
