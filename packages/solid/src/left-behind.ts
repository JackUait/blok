import { equalsOutputData } from '@bloklabs/core/adapters';
import type { OutputData } from '@/types';
import type { Document } from './document-reader';
import { snapshot } from './plain';

/**
 * The last save of a document that another one replaced. A host with one setter
 * for every document hands it back as `data`, and drawn it would put the old
 * document over the new one.
 */
export interface LeftBehind {
  /** Call it before the host gets the save. */
  expect(save: OutputData): void;
  /** Whether `next` is that save on its way back. Asked for again after another document, it is a real change. */
  isReturn(next: Document): boolean;
  forget(): void;
}

/** @param readData - `data` of the host now */
export const createLeftBehind = (readData: () => Document | undefined): LeftBehind => {
  const state: { save: OutputData | null; returned: boolean } = { save: null, returned: false };

  const forget = (): void => {
    state.save = null;
    state.returned = false;
  };

  const isReturn = (next: Document): boolean => {
    if (state.save === null) {
      return false;
    }
    if (next !== null && equalsOutputData(next, state.save)) {
      state.returned = true;

      return true;
    }
    if (state.returned) {
      forget();
    }

    return false;
  };

  return {
    expect(save): void {
      const copy = snapshot(save);

      state.save = copy;
      state.returned = false;
      // A host with a place for each document does not hand it back. Later the
      // same content is the user who opened the old document again.
      setTimeout(() => {
        const data = state.save === copy && !state.returned ? readData() : undefined;

        if (state.save === copy && !state.returned && (data === undefined || !isReturn(data))) {
          forget();
        }
      }, 0);
    },
    isReturn,
    forget,
  };
};
