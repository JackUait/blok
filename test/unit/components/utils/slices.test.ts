import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BlokEventMap } from '../../../../src/components/events';
import { EventsDispatcher } from '../../../../src/components/utils/events';
import type * as Slices from '../../../../src/components/utils/slices';

/** A page whose clock moves only when a step works, and whose idle time the test hands out. */
const fakePage = () => {
  const clock = { now: 0 };
  const asked: Array<{ callback: (deadline?: IdleDeadline) => void; timeout?: number }> = [];

  vi.spyOn(performance, 'now').mockImplementation(() => clock.now);
  vi.stubGlobal('requestIdleCallback', (callback: IdleRequestCallback, options?: IdleRequestOptions) =>
    asked.push({ callback: callback as (deadline?: IdleDeadline) => void, timeout: options?.timeout }));

  return {
    asked,
    clock,
    /** Runs the callbacks asked for so far. Returns how long they took. */
    idle: (left = 50, didTimeout = false): number => {
      const from = clock.now;

      asked.splice(0).forEach(({ callback }) => callback({
        didTimeout,
        timeRemaining: () => Math.max(0, left - (clock.now - from)),
      }));

      return clock.now - from;
    },
  };
};

const load = async (): Promise<typeof Slices> => {
  vi.resetModules();

  return import('../../../../src/components/utils/slices');
};

describe('slices', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('runs 4,000 steps from one request at a time, in order, with no part over the budget', async () => {
    const page = fakePage();
    const { whenIdle, SLICE_MS } = await load();
    const ran: number[] = [];

    Array.from({ length: 4000 }, (_, step) => whenIdle(() => {
      page.clock.now += 0.3;
      ran.push(step);
    }));
    expect(page.asked).toHaveLength(1);

    const parts: number[] = [];

    while (page.asked.length > 0) {
      expect(page.asked).toHaveLength(1);
      parts.push(page.idle());
    }

    expect(ran).toEqual(Array.from({ length: 4000 }, (_, step) => step));
    expect(Math.max(...parts)).toBeLessThanOrEqual(SLICE_MS);
    expect(parts.length).toBeGreaterThan(200);
  });

  it('ends a part early when the browser has less time than the budget', async () => {
    const page = fakePage();
    const { whenIdle } = await load();

    Array.from({ length: 10 }, () => whenIdle(() => {
      page.clock.now += 1;
    }));

    expect(page.idle(2.5)).toBe(2);
  });

  it('keeps moving on a busy page in parts that leave the frame to the person', async () => {
    const page = fakePage();
    const { whenIdle, BUSY_SLICE_MS, WAIT_MS } = await load();

    Array.from({ length: 100 }, () => whenIdle(() => {
      page.clock.now += 1;
    }, WAIT_MS));
    expect(page.asked[0].timeout).toBe(2000);

    page.clock.now = 2100;
    expect(page.idle(0, true)).toBe(BUSY_SLICE_MS);
    // Overdue, but a frame still gets its turn first.
    expect(page.asked[0].timeout).toBe(16);
    expect(page.idle(0, true)).toBe(BUSY_SLICE_MS);
  });

  it('gives the other steps their own wait back once an urgent one is done', async () => {
    const page = fakePage();
    const { whenIdle, WAIT_MS } = await load();
    const urgent = vi.fn();

    whenIdle(urgent, 200);
    Array.from({ length: 100 }, () => whenIdle(() => {
      page.clock.now += 1;
    }, WAIT_MS));

    page.clock.now = 200;
    page.idle(0, true);
    expect(urgent).toHaveBeenCalledTimes(1);
    expect(page.asked[0].timeout).toBe(2000 - page.clock.now);
  });

  it('asks again when a more urgent step joins', async () => {
    const page = fakePage();
    const { whenIdle, WAIT_MS } = await load();
    const ran: string[] = [];

    whenIdle(() => {
      ran.push('first');
    }, WAIT_MS);
    whenIdle(() => {
      ran.push('urgent');
    }, 200);

    expect(page.asked.map(({ timeout }) => timeout)).toEqual([2000, 200]);
    page.idle();
    expect(ran).toEqual(['first', 'urgent']);
  });

  it('leaves a step without a longest wait for idle time, also when another one is overdue', async () => {
    const page = fakePage();
    const { whenIdle } = await load();
    const ran: string[] = [];

    whenIdle(() => {
      ran.push('long');
    });
    expect(page.asked.map(({ timeout }) => timeout)).toEqual([undefined]);
    whenIdle(() => {
      ran.push('due');
    }, 200);

    page.clock.now = 200;
    page.idle(0, true);
    expect(ran).toEqual(['due']);
    expect(page.asked.map(({ timeout }) => timeout)).toEqual([undefined]);
    page.idle();
    expect(ran).toEqual(['due', 'long']);
  });

  it('waits no longer than asked when the clock was set back', async () => {
    const page = fakePage();
    const { whenIdle } = await load();

    page.clock.now = 50000;
    whenIdle(() => {
      page.clock.now += 3;
    }, 200);
    whenIdle(vi.fn(), 200);
    page.clock.now = 0;
    whenIdle(vi.fn(), 200).cancel();

    // The first step takes the whole part; the second is asked for again.
    page.idle(0, true);
    expect(page.asked.map(({ timeout }) => timeout)).toEqual([200]);
  });

  it('gives work queued by a step its own part', async () => {
    const page = fakePage();
    const { whenIdle } = await load();
    const later = vi.fn();

    whenIdle(() => {
      whenIdle(later);
    });

    page.idle();
    expect(later).not.toHaveBeenCalled();
    page.idle();
    expect(later).toHaveBeenCalledTimes(1);
  });

  it('calls a step again while it has more, before the next one', async () => {
    const page = fakePage();
    const slices = await load();
    const { whenIdle, SLICE_MS } = slices;
    const ran: string[] = [];

    whenIdle((): typeof Slices.MORE | void => {
      page.clock.now += 2;
      ran.push('long');

      if (ran.length < 5) {
        return slices.MORE;
      }
    });
    whenIdle(() => {
      ran.push('next');
    });

    expect(page.idle()).toBeLessThanOrEqual(SLICE_MS);
    expect(ran).toEqual(['long', 'long']);
    page.idle();
    page.idle();
    expect(ran).toEqual(['long', 'long', 'long', 'long', 'long', 'next']);
  });

  it('finishes one group now, in order, and leaves the others waiting', async () => {
    const page = fakePage();
    const slices = await load();
    const { createSlices, whenIdle } = slices;
    const group = createSlices();
    const ran: string[] = [];
    const other = vi.fn();

    whenIdle(other);
    group.add((): typeof Slices.MORE | void => {
      ran.push('a');

      if (ran.length < 3) {
        return slices.MORE;
      }
    });
    group.add(() => {
      ran.push('b');
    });
    expect(group.pending).toBe(true);

    group.finishNow();
    expect(ran).toEqual(['a', 'a', 'a', 'b']);
    expect(group.pending).toBe(false);
    expect(other).not.toHaveBeenCalled();

    page.idle();
    expect(ran).toHaveLength(4);
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('finishes one group in parts, with a pause between them, then says so', async () => {
    const page = fakePage();
    const { createSlices, whenIdle, SLICE_MS } = await load();
    const group = createSlices();
    const other = vi.fn();
    const done = vi.fn();
    const ran: number[] = [];

    vi.useFakeTimers({ toFake: ['setTimeout'] });
    whenIdle(other);
    Array.from({ length: 100 }, (_, step) => group.add(() => {
      page.clock.now += 1;
      ran.push(step);
    }));
    group.finishInParts(done);
    const late = vi.fn();

    group.add(late);

    const parts = [page.clock.now];

    while (vi.getTimerCount() > 0) {
      expect(done).not.toHaveBeenCalled();
      const from = page.clock.now;

      vi.runOnlyPendingTimers();
      parts.push(page.clock.now - from);
    }

    expect(Math.max(...parts)).toBeLessThanOrEqual(SLICE_MS);
    expect(ran).toEqual(Array.from({ length: 100 }, (_, step) => step));
    expect(done).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
    expect(late).not.toHaveBeenCalled();
  });

  it('says so at once when one part is enough, or nothing is left', async () => {
    fakePage();
    const { createSlices } = await load();
    const group = createSlices();
    const step = vi.fn();
    const done = vi.fn();

    group.finishInParts(done);
    expect(done).toHaveBeenCalledTimes(1);

    group.add(step);
    group.finishInParts(done);
    expect(step).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(2);
  });

  it('still says so when the rest is canceled between two parts', async () => {
    const page = fakePage();
    const { createSlices } = await load();
    const group = createSlices();
    const done = vi.fn();
    const step = vi.fn(() => {
      page.clock.now += 10;
    });

    vi.useFakeTimers({ toFake: ['setTimeout'] });
    Array.from({ length: 3 }, () => group.add(step));
    group.finishInParts(done);
    group.cancel();
    vi.runAllTimers();

    expect(step).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('does not pause in a hidden tab, where the browser slows timers down', async () => {
    const page = fakePage();
    const { createSlices } = await load();
    const group = createSlices();
    const done = vi.fn();

    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    Array.from({ length: 100 }, () => group.add(() => {
      page.clock.now += 1;
    }));
    group.finishInParts(done);

    expect(done).toHaveBeenCalledTimes(1);
  });

  it('keeps one group per editor', async () => {
    fakePage();
    const { setupSlicesOf } = await load();
    const [one, two] = [new EventsDispatcher<BlokEventMap>(), new EventsDispatcher<BlokEventMap>()];

    setupSlicesOf(one).add(vi.fn());

    expect(setupSlicesOf(one).pending).toBe(true);
    expect(setupSlicesOf(two).pending).toBe(false);
  });

  it('finishes one step now, once', async () => {
    const page = fakePage();
    const { whenIdle } = await load();
    const step = vi.fn();
    const task = whenIdle(() => {
      step();
      task.finishNow();
    });

    expect(task.pending).toBe(true);
    task.finishNow();
    expect(task.pending).toBe(false);
    page.idle();
    expect(step).toHaveBeenCalledTimes(1);
  });

  it('drops canceled work', async () => {
    const page = fakePage();
    const { createSlices, whenIdle } = await load();
    const group = createSlices();
    const step = vi.fn();

    whenIdle(step).cancel();
    group.add(step);
    group.add(step);
    group.cancel();

    page.idle();
    expect(step).not.toHaveBeenCalled();
    expect(page.asked).toHaveLength(0);
  });

  it('reports an error and still runs the steps after it', async () => {
    const page = fakePage();
    const { createSlices, whenIdle } = await load();
    const group = createSlices();
    const reported: unknown[] = [];
    const after = vi.fn();
    const fail = (): void => {
      throw new Error('broken step');
    };

    vi.stubGlobal('queueMicrotask', (run: () => void) => {
      try {
        run();
      } catch (error) {
        reported.push(error);
      }
    });

    whenIdle(fail);
    whenIdle(after);
    page.idle();
    group.add(fail);
    group.add(after);
    group.finishNow();

    expect(reported).toHaveLength(2);
    expect(after).toHaveBeenCalledTimes(2);
  });

  it('asks the new requestIdleCallback when the page swapped it', async () => {
    fakePage();
    const { whenIdle } = await load();
    const step = vi.fn();

    whenIdle(step);

    const page = fakePage();

    whenIdle(step);
    page.idle();
    expect(step).toHaveBeenCalledTimes(2);
  });

  it('works without requestIdleCallback', async () => {
    const { whenIdle } = await load();
    const step = vi.fn();

    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', undefined);
    whenIdle(step);
    expect(step).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(step).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a window, or when it is gone before the work', async () => {
    const page = fakePage();
    const { whenIdle } = await load();
    const step = vi.fn();

    whenIdle(step);
    vi.stubGlobal('window', undefined);
    page.idle();
    whenIdle(step);
    expect(step).not.toHaveBeenCalled();
  });
});
