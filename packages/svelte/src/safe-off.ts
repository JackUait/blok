import type { Blok } from '@/types';

/** `off` for a cleanup that may run after `destroy()`, which deletes every method. */
export const safeOff = (editor: Blok, event: string, handler: (payload?: unknown) => void): void => {
  const { off } = editor as Partial<Pick<Blok, 'off'>>;

  if (typeof off === 'function') {
    editor.off(event, handler);
  }
};
