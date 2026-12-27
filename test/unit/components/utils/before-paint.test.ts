import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { beforePaint } from '../../../../src/components/utils/before-paint';

import { stubFrames } from '../../helpers/stub-frames';

describe('beforePaint', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs the work once, with the next frame', () => {
    const frames = stubFrames();
    const work = vi.fn();

    beforePaint(work);
    expect(work).not.toHaveBeenCalled();

    frames.next();
    frames.next();
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('forgets canceled work', () => {
    const frames = stubFrames();
    const work = vi.fn();

    beforePaint(work)();
    frames.next();

    expect(work).not.toHaveBeenCalled();
  });

  it('runs the work at once in a hidden tab, which has no frames', () => {
    const work = vi.fn();

    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    beforePaint(work);

    expect(work).toHaveBeenCalledTimes(1);
  });
});
