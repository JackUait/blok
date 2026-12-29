/** Runs asked for within one frame share a timer. */
const FRAME_MS = 16;

interface Group {
  runs: Set<() => void>;
  timer: ReturnType<typeof setTimeout> | undefined;
  opened: number;
  /** When the newest run was asked for: nothing ends before its own wait is over. */
  asked: number;
}

/**
 * Like setTimeout, but the runs asked for in one task end in one task. A timer
 * per block ends in a task per block, and whatever watches the page then works
 * once per block.
 * @param ms - how long to wait
 * @returns a function that queues a run and returns its cancel
 */
export const delayTogether = (ms: number): ((run: () => void) => () => void) => {
  const open: { group: Group | null } = { group: null };

  const close = (group: Group): void => {
    open.group = open.group === group ? null : open.group;
  };

  const start = (now: number): Group => {
    const group: Group = { runs: new Set(), timer: undefined, opened: now, asked: now };
    const end = (): void => {
      const left = group.asked + ms - Date.now();

      if (left > 0 && left <= FRAME_MS) {
        group.timer = setTimeout(end, left);

        return;
      }

      close(group);
      group.runs.forEach((run) => {
        try {
          run();
        } catch (error) {
          // One that fails does not stop the others, as with a timer each.
          queueMicrotask(() => {
            throw error;
          });
        }
      });
    };

    group.timer = setTimeout(end, ms);
    queueMicrotask(() => close(group));
    open.group = group;

    return group;
  };

  return (run) => {
    const now = Date.now();
    const isOpen = open.group !== null && now >= open.group.opened && now - open.group.opened <= FRAME_MS;
    const group = isOpen && open.group !== null ? open.group : start(now);
    const own = (): void => run();

    group.asked = now;
    group.runs.add(own);

    return () => {
      group.runs.delete(own);
      if (group.runs.size === 0) {
        clearTimeout(group.timer);
        close(group);
      }
    };
  };
};
