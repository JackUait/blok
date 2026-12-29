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

interface Waiting {
  running: number;
  ends: Set<() => void>;
}

const batches: Waiting = { running: 0, ends: new Set() };
const runs: Waiting = { running: 0, ends: new Set() };
/** What the changes made in one go already did once. */
const doneOnce = new Set<() => void>();

const wait = (waiting: Waiting, run: () => void): boolean => {
  if (waiting.running > 0) {
    waiting.ends.add(run);
  }

  return waiting.running > 0;
};

const end = (waiting: Waiting): void => {
  Object.assign(waiting, { running: waiting.running - 1 });
  if (waiting.running > 0) {
    return;
  }
  const ends = [...waiting.ends];

  waiting.ends.clear();
  if (waiting === runs) {
    doneOnce.clear();
  }
  ends.forEach((run) => run());
};

/**
 * For work that many changes in a row would repeat. Runs `run` when the changes
 * end, once however often it is asked for.
 * @param run - the work; keep one function, a new one counts as other work
 * @returns false when nothing runs now, in any editor: do the work at once
 */
export const atBatchEnd = (run: () => void): boolean => wait(batches, run);

/**
 * As {@link atBatchEnd}, for work that writes: it waits only for changes made in
 * one go by {@link inOneGo}. A batch has pauses, and another editor or a key
 * pressed in one would wait past the end of its own undo step.
 * The first time is done at once: a host hears of a block in the order of its
 * first change.
 * @param run - the work; keep one function, a new one counts as other work
 * @returns false when the work has to be done at once
 */
export const atGoEnd = (run: () => void): boolean => {
  if (runs.running > 0 && !doneOnce.has(run)) {
    doneOnce.add(run);

    return false;
  }

  return wait(runs, run);
};

/**
 * Makes many changes without a pause. Call it inside the undo step.
 * @param work - makes the changes
 */
export const inOneGo = (work: () => void): void => {
  runs.running++;
  try {
    work();
  } finally {
    end(runs);
  }
};

export const asChangeBatch = async <Result>(events: BatchEvents, work: () => Promise<Result>): Promise<Result> => {
  batches.running++;
  events.emit(ChangeBatch, { running: true });
  try {
    return await work();
  } finally {
    end(batches);
    events.emit(ChangeBatch, { running: false });
  }
};
