import type { BlokModules } from '../../types-internal/blok-modules';

type StepHolder = Pick<BlokModules['BlockManager'], 'beginToolTransaction' | 'endToolTransaction'>;

/**
 * Run one user action as one undo step, however long it waits between its
 * writes. Without the hold, the clock decides: a write that lands more than
 * the typing window after the last one opens a new step.
 * Older test mocks may not expose the group API.
 * @param blockManager - holds the step until the action's last write lands
 * @param action - the action
 */
export const inOneUndoStep = async <T>(blockManager: StepHolder, action: () => Promise<T>): Promise<T> => {
  const holds = typeof blockManager.beginToolTransaction === 'function';

  if (holds) {
    blockManager.beginToolTransaction();
  }

  try {
    return await action();
  } finally {
    if (holds) {
      blockManager.endToolTransaction();
    }
  }
};
