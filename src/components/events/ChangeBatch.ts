/**
 * Fired around many changes that belong together but do not land in one task.
 * A block that redraws on every change can wait for the end. The end comes
 * while the undo step is still open, so what the block writes then joins it.
 * Wrap the work in `asChangeBatch`, so the end always comes.
 */
export const ChangeBatch = 'change batch';

export interface ChangeBatchPayload {
  running: boolean;
}

interface BatchEvents {
  emit(event: string, data: ChangeBatchPayload): void;
}

export const asChangeBatch = async <Result>(events: BatchEvents, work: () => Promise<Result>): Promise<Result> => {
  events.emit(ChangeBatch, { running: true });
  try {
    return await work();
  } finally {
    events.emit(ChangeBatch, { running: false });
  }
};
