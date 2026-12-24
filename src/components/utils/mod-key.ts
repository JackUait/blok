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
