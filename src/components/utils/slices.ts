import type { BlokEventMap } from '../events';
import type { EventsDispatcher } from './events';

/**
 * Work that can wait for the page: one queue for the whole page, run in small
 * parts while the browser is idle. Oldest first.
 */

/** The most one part may take. A frame has 8.3 ms, and typing or scrolling needs the rest. */
export const SLICE_MS = 5;
/** The most a part may take when the page is busy: a person is typing or scrolling in that frame. */
export const BUSY_SLICE_MS = 2;
/** For work that must start even on a page that is never idle. */
export const WAIT_MS = 2000;
/** Overdue work asks for one part per frame at most. */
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
  /**
   * Runs everything queued so far in parts, with a pause for input and frames between them.
   * Then calls `done`: at once if one part was enough.
   */
  finishInParts(done: () => void): void;
  cancel(): void;
}

interface Queued {
  step: Step;
  owner: Set<Queued>;
  order: number;
  waitMs: number;
  dueAt: number;
}

interface Request {
  via: Window['requestIdleCallback'] | undefined;
  dueAt: number;
}

const queue = new Set<Queued>();
/** Tasks with a longest wait, by that wait: within one wait, the first is due first. */
const limited = new Map<number, Set<Queued>>();
const running = new Set<Queued>();
const state: { added: number; slicing: boolean; request: Request | null } = {
  added: 0,
  slicing: false,
  request: null,
};

const drop = (task: Queued): void => {
  queue.delete(task);
  limited.get(task.waitMs)?.delete(task);
  task.owner.delete(task);
};

/** Runs one step. An error is reported, and the steps after it still run. */
const runStep = (task: Queued): void => {
  running.add(task);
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
    running.delete(task);
  }
};

const finish = (task: Queued): void => {
  // A step that asks to finish itself is already on its way.
  while (!running.has(task) && queue.has(task)) {
    runStep(task);
  }
};

/**
 * Runs the tasks up to number `newest`, in order. False when time ran out before the last one.
 * On a busy page only tasks with a longest wait run: the others may be long, and wait for idle time.
 */
const runPart = (tasks: Set<Queued>, newest: number, deadline?: IdleDeadline, busy = false): boolean => {
  const startedAt = performance.now();
  const budget = busy ? BUSY_SLICE_MS : SLICE_MS;
  const spent = { steps: 0, slowest: 0 };

  // Counts on the next step taking as long as the slowest one so far.
  const hasTime = (): boolean => {
    if (spent.steps === 0) {
      return true;
    }
    if (performance.now() - startedAt + spent.slowest > budget) {
      return false;
    }

    return deadline === undefined || deadline.didTimeout || deadline.timeRemaining() > spent.slowest;
  };

  for (const task of tasks) {
    if (task.order > newest) {
      return true;
    }
    if (busy && task.dueAt === Infinity) {
      continue;
    }
    while (!running.has(task) && queue.has(task) && hasTime()) {
      const stepAt = performance.now();

      runStep(task);
      spent.steps += 1;
      spent.slowest = Math.max(spent.slowest, performance.now() - stepAt);
    }
    if (queue.has(task)) {
      return false;
    }
  }

  return true;
};

/** When the next part must run. Never later than a task's own wait from now, also after the clock was set back. */
const nextDueAt = (now: number): number => Math.min(...Array.from(limited, ([waitMs, [first]]) =>
  first === undefined ? Infinity : Math.min(first.dueAt, now + waitMs)));

const requestSlice = (now: number): void => {
  const via = window.requestIdleCallback;
  const request: Request = { via, dueAt: nextDueAt(now) };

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
    // Work added by this part waits for the next one.
    runPart(queue, state.added, deadline, deadline?.didTimeout === true && request.dueAt !== Infinity);
    state.slicing = false;

    if (queue.size > 0) {
      requestSlice(performance.now());
    }
  };

  state.request = request;
  if (typeof via === 'function' && request.dueAt === Infinity) {
    window.requestIdleCallback(run);
  } else if (typeof via === 'function') {
    window.requestIdleCallback(run, { timeout: Math.max(FRAME_MS, Math.round(request.dueAt - now)) });
  } else {
    window.setTimeout(run, 0);
  }
};

const enqueue = (task: Queued, now: number): void => {
  queue.add(task);
  task.owner.add(task);
  if (task.dueAt !== Infinity) {
    limited.set(task.waitMs, (limited.get(task.waitMs) ?? new Set<Queued>()).add(task));
  }

  // A page can swap requestIdleCallback; what was asked of the old one may never come.
  const asked = state.request !== null
    && state.request.via === window.requestIdleCallback
    && state.request.dueAt <= task.dueAt;

  if (!state.slicing && !asked) {
    requestSlice(now);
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

      const now = performance.now();
      const task: Queued = { step, owner: own, order: state.added, waitMs, dueAt: now + waitMs };

      // Without a window there is no page to wait for.
      if (typeof window !== 'undefined') {
        enqueue(task, now);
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
    finishInParts: (done) => {
      const newest = state.added;

      const part = (): void => {
        // Tests take the window away before a late timer.
        if (typeof window === 'undefined') {
          return;
        }
        // A hidden tab has no frames to protect, and browsers slow its timers down.
        if (document.hidden) {
          [...own].filter((task) => task.order <= newest).forEach(finish);
        }
        if (runPart(own, newest)) {
          done();
        } else {
          window.setTimeout(part, 0);
        }
      };

      part();
    },
    cancel: () => [...own].forEach(drop),
  };
};

const setups = new WeakMap<EventsDispatcher<BlokEventMap>, Slices>();

/**
 * What one editor must have done when its `isReady` resolves: the Renderer waits for it.
 * @param editor - the event bus of the editor
 */
export const setupSlicesOf = (editor: EventsDispatcher<BlokEventMap>): Slices => {
  const known = setups.get(editor) ?? createSlices();

  setups.set(editor, known);

  return known;
};

const idleSlices = createSlices();

/** Runs `step` when the page is idle. Without `waitMs` it never runs while the page is busy. */
export const whenIdle = (step: Step, waitMs = Infinity): SliceTask => idleSlices.add(step, waitMs);
