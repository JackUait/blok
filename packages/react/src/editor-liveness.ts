import type { Blok } from '@/types';

/**
 * The editor, or null once it was destroyed. Core's destroy deletes every
 * member, so any call on a dead editor throws.
 * @param editor - an editor a component still holds
 */
export const aliveOrNull = (editor: Blok | null): Blok | null =>
  typeof (editor as Partial<Blok> | null)?.on === 'function' ? editor : null;

/**
 * Removes a listener. Does nothing on a destroyed editor: its listeners are gone.
 * @param editor - the editor the listener was added to
 * @param event - event name
 * @param handler - the added handler
 */
export const removeEditorListener = (editor: Blok, event: string, handler: (payload?: unknown) => void): void => {
  aliveOrNull(editor)?.off(event, handler);
};
