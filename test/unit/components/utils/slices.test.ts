import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

  it('keeps moving on a busy page: one part per step of time, never the whole queue', async () => {
    const page = fakePage();
    const { whenIdle, SLICE_MS } = await load();

    Array.from({ length: 100 }, () => whenIdle(() => {
      page.clock.now += 1;
    }));
    expect(page.asked[0].timeout).toBe(2000);

    page.clock.now = 2100;
    expect(page.idle(0, true)).toBe(SLICE_MS);
    // Overdue, but a frame still gets its turn first.
    expect(page.asked[0].timeout).toBe(16);
  });

  it('asks again when a more urgent step joins', async () => {
    const page = fakePage();
    const { whenIdle } = await load();
    const ran: string[] = [];

    whenIdle(() => {
      ran.push('first');
    });
    whenIdle(() => {
      ran.push('urgent');
    }, 200);

    expect(page.asked.map(({ timeout }) => timeout)).toEqual([2000, 200]);
    page.idle();
    expect(ran).toEqual(['first', 'urgent']);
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
    const { whenIdle, MORE, SLICE_MS } = await load();
    const ran: string[] = [];

    whenIdle(() => {
      page.clock.now += 2;
      ran.push('long');

      return ran.length < 5 ? MORE : undefined;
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
    const { createSlices, whenIdle, MORE } = await load();
    const group = createSlices();
    const ran: string[] = [];
    const other = vi.fn();

    whenIdle(other);
    group.add(() => {
      ran.push('a');

      return ran.length < 3 ? MORE : undefined;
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
    const { setupSlices, whenIdle } = await load();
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
    setupSlices.add(fail);
    setupSlices.add(after);
    setupSlices.finishNow();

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
