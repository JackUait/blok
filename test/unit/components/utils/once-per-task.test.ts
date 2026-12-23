import { beforeEach, describe, expect, it, vi } from 'vitest';

import { oncePerTask } from '../../../../src/components/utils/once-per-task';

describe('oncePerTask', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('runs once for many calls in a task, and again for a later task', async () => {
    const run = vi.fn();
    const call = oncePerTask(run);

    call();
    call();
    expect(run).not.toHaveBeenCalled();

    await Promise.resolve();
    expect(run).toHaveBeenCalledTimes(1);

    call();
    await Promise.resolve();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('does not run after a cancel', async () => {
    const run = vi.fn();
    const call = oncePerTask(run);

    call();
    call.cancel();
    await Promise.resolve();

    expect(run).not.toHaveBeenCalled();
  });
});
