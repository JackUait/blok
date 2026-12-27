import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { andThen, runLayoutSteps, watchLayout } from '../../../../src/components/utils/layout-steps';
import type { LayoutStep } from '../../../../src/components/utils/layout-steps';

class FakeResizeObserver {
  public static all: FakeResizeObserver[] = [];
  public readonly targets = new Set<Element>();

  constructor(private readonly callback: (entries: Array<{ target: Element }>) => void) {
    FakeResizeObserver.all.push(this);
  }

  public observe(target: Element): void {
    this.targets.add(target);
  }

  public unobserve(target: Element): void {
    this.targets.delete(target);
  }

  public disconnect(): void {
    this.targets.clear();
  }

  public report(...targets: Element[]): void {
    this.callback(targets.map((target) => ({ target })));
  }
}

const log: string[] = [];

/** Reads, then writes. */
const job = (name: string): LayoutStep => () => {
  log.push(`read ${name}`);

  return () => {
    log.push(`write ${name}`);

    return undefined;
  };
};

const box = (): HTMLElement => document.createElement('div');

describe('layout steps', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    log.length = 0;
    FakeResizeObserver.all = [];
    // A class per test: the shared observer is kept by class.
    vi.stubGlobal('ResizeObserver', class extends FakeResizeObserver {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reads for every job before the first one writes', () => {
    runLayoutSteps([job('a'), job('b')]);

    expect(log).toEqual(['read a', 'read b', 'write a', 'write b']);
  });

  it('joins two jobs without mixing the reads of one with the writes of another', () => {
    runLayoutSteps([andThen(job('a1'), job('a2')), andThen(job('b1'), job('b2'))]);

    expect(log).toEqual(['read a1', 'read b1', 'write a1', 'write b1', 'read a2', 'read b2', 'write a2', 'write b2']);
  });

  it('runs the other jobs when one throws, and still reports the error', () => {
    const report = vi.fn();

    vi.stubGlobal('reportError', report);
    const error = new Error('broken');

    runLayoutSteps([() => {
      throw error;
    }, job('b')]);

    expect(log).toEqual(['read b', 'write b']);
    expect(report).toHaveBeenCalledWith(error);
  });

  it('runs the jobs of all changed elements in one round, each once', () => {
    const [a, b] = [box(), box()];

    watchLayout([a], job('a'));
    watchLayout([a, b], job('b'));
    expect(FakeResizeObserver.all).toHaveLength(1);

    FakeResizeObserver.all[0].report(a, b);
    expect(log).toEqual(['read a', 'read b', 'write a', 'write b']);
  });

  it('finishes the jobs that others measure after before it starts the rest', () => {
    const [a, b] = [box(), box()];

    watchLayout([a], job('a'));
    watchLayout([b], job('b'), { first: true });

    FakeResizeObserver.all[0].report(a, b);
    expect(log).toEqual(['read b', 'write b', 'read a', 'write a']);
  });

  it('leaves out a job whose elements did not change or that stopped', () => {
    const [a, b] = [box(), box()];

    watchLayout([a], job('a'));
    const stopped = watchLayout([a, b], job('b'));

    stopped.disconnect();
    FakeResizeObserver.all[0].report(a);

    expect(log).toEqual(['read a', 'write a']);
    expect([...FakeResizeObserver.all[0].targets]).toEqual([a]);
  });

  it('does not write for a job that another one stopped in the same round', () => {
    const [a, b] = [box(), box()];
    const handles = { b: null as ReturnType<typeof watchLayout> | null };

    watchLayout([a], () => () => {
      handles.b?.disconnect();

      return undefined;
    });
    handles.b = watchLayout([b], job('b'));

    FakeResizeObserver.all[0].report(a, b);
    expect(log).toEqual(['read b']);
  });

  it('watches nothing where there is no ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined);

    expect(() => watchLayout([box()], job('a')).disconnect()).not.toThrow();
  });
});
