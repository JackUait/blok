import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { oncePerFrame } from '../../../../src/components/utils/once-per-frame';

const FRAME = 20;

describe('oncePerFrame', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('runs once for many calls in a frame, and again for a later frame', () => {
    const run = vi.fn();
    const call = oncePerFrame(run);

    call();
    call();
    expect(run).not.toHaveBeenCalled();

    vi.advanceTimersByTime(FRAME);
    expect(run).toHaveBeenCalledTimes(1);

    call();
    vi.advanceTimersByTime(FRAME);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('runs once a second in a hidden tab, which gets no frames', () => {
    const run = vi.fn();
    const call = oncePerFrame(run);

    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    call();
    call();
    vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does not run after a cancel, and can be asked again', () => {
    const run = vi.fn();
    const call = oncePerFrame(run);

    call();
    call.cancel();
    vi.advanceTimersByTime(FRAME);
    expect(run).not.toHaveBeenCalled();

    call();
    vi.advanceTimersByTime(FRAME);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
