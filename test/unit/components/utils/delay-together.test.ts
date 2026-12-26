import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { delayTogether } from '../../../../src/components/utils/delay-together';

describe('delayTogether', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('uses one timer for the runs asked for in one task, and keeps their order', () => {
    const later = delayTogether(200);
    const ran: number[] = [];

    Array.from({ length: 50 }, (_, index) => index).forEach((index) => later(() => ran.push(index)));

    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(199);
    expect(ran).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ran).toEqual(Array.from({ length: 50 }, (_, index) => index));
  });

  it('gives each run its full wait when the task that asks is slow', () => {
    const later = delayTogether(200);
    const ran: string[] = [];

    later(() => ran.push('first'));
    vi.advanceTimersByTime(10);
    later(() => ran.push('soon after'));
    vi.advanceTimersByTime(40);
    later(() => ran.push('late'));

    vi.advanceTimersByTime(159);
    expect(ran).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ran).toEqual(['first', 'soon after']);
    vi.advanceTimersByTime(39);
    expect(ran).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(ran).toEqual(['first', 'soon after', 'late']);
  });

  it('starts a new timer in the next task', async () => {
    const later = delayTogether(200);

    later(() => undefined);
    await Promise.resolve();
    later(() => undefined);

    expect(vi.getTimerCount()).toBe(2);
  });

  it('drops only the run that is canceled', () => {
    const later = delayTogether(200);
    const ran: string[] = [];

    later(() => ran.push('kept'));
    const cancel = later(() => ran.push('canceled'));

    cancel();
    vi.advanceTimersByTime(200);

    expect(ran).toEqual(['kept']);
  });

  it('leaves no timer behind when every run is canceled, and starts a new one after that', () => {
    const later = delayTogether(200);
    const ran: string[] = [];

    [later(() => ran.push('one')), later(() => ran.push('two'))].forEach((cancel) => cancel());
    expect(vi.getTimerCount()).toBe(0);

    later(() => ran.push('three'));
    vi.advanceTimersByTime(200);

    expect(ran).toEqual(['three']);
  });

  it('takes a run asked for by another run as a new one', () => {
    const later = delayTogether(200);
    const ran: string[] = [];

    later(() => {
      ran.push('first');
      later(() => ran.push('second'));
    });

    vi.advanceTimersByTime(200);
    expect(ran).toEqual(['first']);
    vi.advanceTimersByTime(200);
    expect(ran).toEqual(['first', 'second']);
  });
});
