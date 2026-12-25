import type { Blok } from '@bloklabs/core';

/**
 * Unsubscribes from an editor that may be gone: `destroy()` deletes every
 * method of the instance, `off` included.
 * @param editor - the editor the handler was added to
 * @param event - event name
 * @param handler - the handler to remove
 */
export const safeOff = (editor: Partial<Pick<Blok, 'off'>>, event: string, handler: (payload?: unknown) => void): void => {
  if (typeof editor.off === 'function') {
    editor.off(event, handler);
  }
};
