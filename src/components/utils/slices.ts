/**
 * Work that can wait for the page: one queue for the whole page, run in small
 * parts while the browser is idle. Oldest first.
 */

/** The most one part may take. A frame has 8.3 ms, and typing or scrolling needs the rest. */
export const SLICE_MS = 5;
/** Queued work starts by then, even on a page that is never idle. */
const WAIT_MS = 2000;
/** At most one forced part per frame, so late work cannot hold frames back. */
const FRAME_MS = 16;

/** A step returns this to be called again. It keeps its place in the queue. */
export const MORE = Symbol('more');

type Step = () => typeof MORE | void;

export interface SliceTask {
  /** False once the step has run to its end or was canceled. */
  readonly pending: boolean;
  /** Runs what is left of this step now. */
  finishNow(): void;
  cancel(): void;
}

export interface Slices {
  readonly pending: boolean;
  /** `waitMs` is the longest wait on a busy page. */
  add(step: Step, waitMs?: number): SliceTask;
  /** Runs everything queued so far, in order. */
  finishNow(): void;
  cancel(): void;
}

interface Queued {
  step: Step;
  owner: Set<Queued>;
  order: number;
  running: boolean;
}

interface Request {
  via: Window['requestIdleCallback'] | undefined;
  dueAt: number;
}

const queue = new Set<Queued>();
const state: { added: number; dueAt: number; slicing: boolean; request: Request | null } = {
  added: 0,
  dueAt: 0,
  slicing: false,
  request: null,
};

const drop = (task: Queued): void => {
  queue.delete(task);
  task.owner.delete(task);
};

/** Runs one step. An error is reported, and the steps after it still run. */
const runStep = (task: Queued): void => {
  task.running = true;
  try {
    if (task.step() !== MORE) {
      drop(task);
    }
  } catch (error) {
    drop(task);
    queueMicrotask(() => {
      throw error;
    });
  } finally {
    task.running = false;
  }
};

const finish = (task: Queued): void => {
  // A step that asks to finish itself is already on its way.
  while (!task.running && queue.has(task)) {
    runStep(task);
  }
};

const runSlice = (deadline: IdleDeadline | undefined): void => {
  const startedAt = performance.now();
  const newest = state.added;
  const spent = { steps: 0, slowest: 0 };

  // Counts on the next step taking as long as the slowest one so far.
  const hasTime = (): boolean => {
    if (spent.steps === 0) {
      return true;
    }
    if (performance.now() - startedAt + spent.slowest > SLICE_MS) {
      return false;
    }

    return deadline === undefined || deadline.didTimeout || deadline.timeRemaining() > spent.slowest;
  };

  for (const task of queue) {
    // Work added by this slice waits for the next one.
    while (task.order <= newest && queue.has(task) && hasTime()) {
      const stepAt = performance.now();

      runStep(task);
      spent.steps += 1;
      spent.slowest = Math.max(spent.slowest, performance.now() - stepAt);
    }
    if (queue.has(task)) {
      return;
    }
  }
};

const requestSlice = (): void => {
  const via = window.requestIdleCallback;
  const request: Request = { via, dueAt: state.dueAt };

  const run = (deadline?: IdleDeadline): void => {
    if (state.request !== request) {
      return;
    }
    state.request = null;
    // Tests take the window away before a late callback.
    if (typeof window === 'undefined') {
      return;
    }

    state.slicing = true;
    runSlice(deadline);
    state.slicing = false;

    if (queue.size > 0) {
      requestSlice();
    }
  };

  state.request = request;
  if (typeof via === 'function') {
    window.requestIdleCallback(run, { timeout: Math.max(FRAME_MS, Math.round(state.dueAt - performance.now())) });
  } else {
    window.setTimeout(run, 0);
  }
};

const enqueue = (task: Queued, waitMs: number): void => {
  const dueAt = performance.now() + waitMs;

  // Order is kept, so an urgent step pulls everything before it along.
  state.dueAt = queue.size === 0 ? dueAt : Math.min(state.dueAt, dueAt);
  queue.add(task);
  task.owner.add(task);

  // A page can swap requestIdleCallback; what was asked of the old one may never come.
  const asked = state.request !== null
    && state.request.via === window.requestIdleCallback
    && state.request.dueAt <= state.dueAt;

  if (!state.slicing && !asked) {
    requestSlice();
  }
};

/** A named part of the page's queue, to finish or cancel as one. */
export const createSlices = (): Slices => {
  const own = new Set<Queued>();

  return {
    get pending() {
      return own.size > 0;
    },
    add: (step, waitMs = WAIT_MS) => {
      state.added += 1;

      const task: Queued = { step, owner: own, order: state.added, running: false };

      // Without a window there is no page to wait for.
      if (typeof window !== 'undefined') {
        enqueue(task, waitMs);
      }

      return {
        get pending() {
          return queue.has(task);
        },
        finishNow: () => finish(task),
        cancel: () => drop(task),
      };
    },
    finishNow: () => [...own].forEach(finish),
    cancel: () => [...own].forEach(drop),
  };
};

/** What an editor must have done when `isReady` resolves. The Renderer finishes it then. */
export const setupSlices = createSlices();

const idleSlices = createSlices();

/** Runs `step` when the page is idle. */
export const whenIdle = (step: Step, waitMs?: number): SliceTask => idleSlices.add(step, waitMs);
