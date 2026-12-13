import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spring } from './spring';

describe('spring', () => {
  let frames: FrameRequestCallback[] = [];
  let now = 0;

  beforeEach(() => {
    vi.clearAllMocks();
    frames = [];
    now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const run = (limit = 400): void => {
    for (let k = 0; k < limit && frames.length > 0; k++) {
      now += 16;
      const cb = frames.shift();
      cb?.(now);
    }
  };

  // Critically damped: it lands once and never flies past the target.
  it('lands on the target without passing it, even when thrown toward it', () => {
    const seen: number[] = [];
    const done = vi.fn();

    spring(0, 100, 1200, (v) => seen.push(v), done);
    run();

    expect(done).toHaveBeenCalledTimes(1);
    expect(seen.at(-1)).toBe(100);
    expect(Math.max(...seen)).toBeLessThanOrEqual(100);
  });

  it('jumps straight to the target when the reader asks for less motion', () => {
    vi.mocked(window.matchMedia).mockImplementation((query: string) => ({ matches: query.includes('reduce'), media: query } as MediaQueryList));
    const set = vi.fn();
    const done = vi.fn();

    spring(0, 100, 0, set, done);

    expect(set).toHaveBeenCalledWith(100);
    expect(done).toHaveBeenCalledTimes(1);
    expect(frames).toHaveLength(0);
  });
});
