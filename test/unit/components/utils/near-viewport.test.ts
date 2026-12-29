import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLazyImage, holdEarlyMedia, whenNearViewport } from '../../../../src/components/utils/near-viewport';
import { FakeObserver } from '../../helpers/fake-intersection-observer';
import { watchImageSources } from '../../helpers/watch-sources';

const EARLY = '1000px 0px';
const ON_SCREEN = '0px';

const element = (): HTMLElement => document.createElement('div');
/** The one observer that still watches something. */
const current = (): FakeObserver => {
  const live = FakeObserver.live();

  expect(live).toHaveLength(1);

  return live[0];
};
const report = (target: Element, isIntersecting: boolean): void => current().report([{ target, isIntersecting }]);

describe('near-viewport', () => {
  // One observer serves the whole page, so a test that leaves a watch behind reaches the next one.
  const cleanups: Array<() => void> = [];
  const watch = (el: Element, run: () => void, options?: Parameters<typeof whenNearViewport>[2]): (() => void) => {
    const cancel = whenNearViewport(el, run, options);

    cleanups.push(cancel);

    return cancel;
  };
  const hold = (): (() => void) => {
    const release = holdEarlyMedia();

    cleanups.push(release);

    return release;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    FakeObserver.all = [];
    vi.stubGlobal('IntersectionObserver', FakeObserver);
  });

  afterEach(() => {
    cleanups.splice(0).forEach((cleanup) => cleanup());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('whenNearViewport', () => {
    it('runs at once where IntersectionObserver is missing, held or not', () => {
      vi.stubGlobal('IntersectionObserver', undefined);
      const run = vi.fn();

      watch(element(), run);
      expect(run).toHaveBeenCalledTimes(1);

      const release = hold();

      watch(element(), run);
      expect(run).toHaveBeenCalledTimes(2);
      release();
      expect(run).toHaveBeenCalledTimes(2);
    });

    it('waits until the element nears the viewport, then runs once', () => {
      const el = element();
      const run = vi.fn();

      watch(el, run);
      const observer = current();

      expect(run).not.toHaveBeenCalled();
      expect(observer.options.rootMargin).toBe(EARLY);

      report(el, false);
      expect(run).not.toHaveBeenCalled();

      observer.report([{ target: el, isIntersecting: true }, { target: el, isIntersecting: true }]);
      expect(run).toHaveBeenCalledTimes(1);
      expect(observer.targets).toEqual([]);
    });

    it('never runs once cancelled, even for a batch the browser had queued', () => {
      const el = element();
      const run = vi.fn();
      const cancel = watch(el, run);
      const observer = current();

      cancel();
      observer.report([{ target: el, isIntersecting: true }]);

      expect(observer.targets).toEqual([]);
      expect(run).not.toHaveBeenCalled();
    });

    it('watches 300 elements with one observer and starts only the near one', () => {
      const elements = Array.from({ length: 300 }, element);
      const runs = elements.map((el) => {
        const run = vi.fn();

        watch(el, run);

        return run;
      });

      expect(FakeObserver.all).toHaveLength(1);
      report(elements[7], true);

      expect(runs.map((run) => run.mock.calls.length).filter((calls) => calls > 0)).toEqual([1]);
      expect(runs[7]).toHaveBeenCalledTimes(1);
      expect(current().targets).toHaveLength(299);
    });

    it('lets the observer go when nothing waits, so no removed element is kept', () => {
      const cancel = watch(element(), vi.fn());
      const observer = current();

      cancel();

      expect(observer.disconnect).toHaveBeenCalled();
      expect(FakeObserver.live()).toEqual([]);
    });

    it('runs both starts of one element, and cancels only the one asked for', () => {
      const el = element();
      const first = vi.fn();
      const second = vi.fn();
      const cancel = watch(el, first);

      watch(el, second);
      cancel();
      report(el, true);

      expect(first).not.toHaveBeenCalled();
      expect(second).toHaveBeenCalledTimes(1);
    });

    it('starts the others when one start throws, and still reports the error', () => {
      const [bad, good] = [element(), element()];
      const run = vi.fn();
      const queued: Array<() => void> = [];

      vi.stubGlobal('queueMicrotask', (task: () => void) => queued.push(task));
      watch(bad, () => {
        throw new Error('broken start');
      });
      watch(good, run);
      current().report([{ target: bad, isIntersecting: true }, { target: good, isIntersecting: true }]);

      expect(run).toHaveBeenCalledTimes(1);
      expect(queued).toHaveLength(1);
      expect(queued[0]).toThrow('broken start');
    });

    it('starts what must be on paper before printing, and nothing else', () => {
      const printed = vi.fn();
      const player = vi.fn();

      watch(element(), printed, { print: true });
      watch(element(), player);
      window.dispatchEvent(new Event('beforeprint'));

      expect(printed).toHaveBeenCalledTimes(1);
      expect(player).not.toHaveBeenCalled();
    });
  });

  describe('holdEarlyMedia', () => {
    it('starts only what is on the screen until the first screen is ready', () => {
      const release = hold();
      const shown = element();
      const below = element();
      const runs = { shown: vi.fn(), below: vi.fn() };

      watch(shown, runs.shown);
      watch(below, runs.below);
      expect(current().options.rootMargin).toBe(ON_SCREEN);

      current().report([{ target: shown, isIntersecting: true }, { target: below, isIntersecting: false }]);
      expect(runs.shown).toHaveBeenCalledTimes(1);

      release();
      expect(current().options.rootMargin).toBe(EARLY);
      expect(current().targets).toEqual([below]);

      report(below, true);
      expect(runs.below).toHaveBeenCalledTimes(1);
    });

    it('holds until every editor on the page is ready', () => {
      const releases = [hold(), hold()];

      watch(element(), vi.fn());
      releases[0]();
      releases[0]();
      expect(current().options.rootMargin).toBe(ON_SCREEN);

      releases[1]();
      expect(current().options.rootMargin).toBe(EARLY);
    });

    it('holds back what already waited when a second editor opens', () => {
      watch(element(), vi.fn());
      hold();

      expect(current().options.rootMargin).toBe(ON_SCREEN);
      expect(current().targets).toHaveLength(1);
    });
  });

  it('createLazyImage marks the picture lazy before it gives the address', () => {
    const sources = watchImageSources();
    const image = createLazyImage('https://example.com/a.png');

    expect(sources).toEqual([{ src: 'https://example.com/a.png', loading: 'lazy' }]);
    expect(image.getAttribute('alt')).toBe('');
  });
});
