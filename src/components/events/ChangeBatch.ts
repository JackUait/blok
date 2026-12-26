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

const batches: { running: number; ends: Set<() => void> } = { running: 0, ends: new Set() };

/**
 * For work that many changes in a row would repeat. Runs `run` when the changes
 * end, once however often it is asked for.
 * @param run - the work; keep one function, a new one counts as other work
 * @returns false when nothing runs now, in any editor: do the work at once
 */
export const atBatchEnd = (run: () => void): boolean => {
  if (batches.running > 0) {
    batches.ends.add(run);
  }

  return batches.running > 0;
};

const endBatch = (): void => {
  batches.running--;
  if (batches.running > 0) {
    return;
  }
  const ends = [...batches.ends];

  batches.ends.clear();
  ends.forEach((run) => run());
};

export const asChangeBatch = async <Result>(events: BatchEvents, work: () => Promise<Result>): Promise<Result> => {
  batches.running++;
  events.emit(ChangeBatch, { running: true });
  try {
    return await work();
  } finally {
    endBatch();
    events.emit(ChangeBatch, { running: false });
  }
};
