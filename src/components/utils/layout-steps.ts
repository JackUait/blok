/**
 * One step of a job that measures and then moves things. Steps take turns: the first
 * only reads the layout, the next only writes, the next reads again. It returns the
 * step after it, or undefined when the job is done.
 */
export type LayoutStep = () => LayoutStep | undefined;

const guarded = (step: LayoutStep): LayoutStep | undefined => {
  try {
    return step();
  } catch (error) {
    // One broken job must not stop the others.
    reportError(error);

    return undefined;
  }
};

/**
 * Runs jobs side by side: the first step of each, then the second of each. So the
 * browser lays the page out once for each reading step, not once for each job.
 */
export const runLayoutSteps = (steps: readonly LayoutStep[]): void => {
  const next = steps.flatMap((step) => guarded(step) ?? []);

  if (next.length > 0) {
    runLayoutSteps(next);
  }
};

/** `next` after the whole of `job`. A job must end on a writing step to keep the turns. */
export const andThen = (job: LayoutStep, next: LayoutStep): LayoutStep => () => {
  const more = job();

  return more === undefined ? next : andThen(more, next);
};

interface Watcher {
  readonly order: number;
  readonly elements: Set<Element>;
  readonly job: LayoutStep;
  readonly first: boolean;
}

interface Shared {
  readonly observer: ResizeObserver;
  readonly watchers: Map<Element, Set<Watcher>>;
  made: number;
}

/** By class: a test or a polyfill may replace it. */
const shared = new WeakMap<typeof ResizeObserver, Shared>();

/** A step of a watcher that does nothing once the watcher stopped. */
const whileWatched = (watcher: Watcher, step: LayoutStep): LayoutStep => () => {
  const next = watcher.elements.size > 0 ? step() : undefined;

  return next === undefined ? undefined : whileWatched(watcher, next);
};

const sharedObserver = (): Shared => {
  const known = shared.get(ResizeObserver);

  if (known !== undefined) {
    return known;
  }
  const watchers = new Map<Element, Set<Watcher>>();
  const observer = new ResizeObserver((entries) => {
    const due = [...new Set(entries.flatMap(({ target }) => [...(watchers.get(target) ?? [])]))].sort((a, b) => a.order - b.order);

    [true, false].forEach((first) => {
      runLayoutSteps(due.filter((watcher) => watcher.first === first).map((watcher) => whileWatched(watcher, watcher.job)));
    });
  });
  const made = { observer, watchers, made: 0 };

  shared.set(ResizeObserver, made);

  return made;
};

/**
 * Runs `job` when one of the elements changes size, before the paint, and once
 * at the start. A later `observe` adds no such first run. All jobs of a frame
 * run side by side ({@link runLayoutSteps}). An observer each would lay the
 * page out again for every one: 180 tables, 180 times.
 * @param options.first - the job moves what other jobs measure, so it ends before they start
 */
export const watchLayout = (
  elements: readonly Element[],
  job: LayoutStep,
  { first = false } = {}
): { observe: (element: Element) => void; disconnect: () => void } => {
  if (typeof ResizeObserver === 'undefined') {
    return { observe: () => undefined,
      disconnect: () => undefined };
  }
  const all = sharedObserver();
  const { observer, watchers } = all;
  const watcher: Watcher = { order: all.made++, elements: new Set(), job, first };
  const observe = (element: Element): void => {
    const known = watchers.get(element);

    watcher.elements.add(element);
    watchers.set(element, (known ?? new Set<Watcher>()).add(watcher));
    if (known === undefined) {
      observer.observe(element);
    }
  };
  const [ one ] = elements;

  // Only a new element is reported by itself. With none, one starts again for the first call.
  if (one !== undefined && elements.every((element) => watchers.has(element))) {
    observer.unobserve(one);
    observer.observe(one);
  }
  elements.forEach(observe);

  return {
    observe,
    disconnect: () => {
      watcher.elements.forEach((element) => {
        const left = watchers.get(element);

        left?.delete(watcher);
        if (left?.size === 0) {
          watchers.delete(element);
          observer.unobserve(element);
        }
      });
      watcher.elements.clear();
    },
  };
};
