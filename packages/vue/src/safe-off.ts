import type { Blok } from '@/types';

/**
 * Drops an event listener. A destroyed editor has no `off`, because destroy
 * deletes its fields, and its listeners are gone already.
 * @param editor - the editor the listener was added to
 * @param event - the event name
 * @param handler - the listener
 */
export const safeOff = (editor: Blok, event: string, handler: (payload?: unknown) => void): void => {
  const off = (editor as Partial<Blok>).off;

  if (typeof off === 'function') {
    off.call(editor, event, handler);
  }
};
