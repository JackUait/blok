import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoScroll, notionEdgeScrollSpeed, visibleBand } from '../../../../../../src/components/modules/drag/utils/AutoScroll';

/** Frames queued by the helper, run by hand with a chosen timestamp. */
let frames: Array<(now: number) => void> = [];

const runFrame = (now: number): void => {
  const queued = frames;

  frames = [];
  queued.forEach((callback) => callback(now));
};

const scroller = (): HTMLElement => {
  const el = document.createElement('div');

  document.body.appendChild(el);

  return el;
};

/** jsdom keeps scrollTop/scrollLeft at 0, so give them plain storage. */
const trackScroll = (el: HTMLElement): void => {
  let top = 0;
  let left = 0;

  Object.defineProperty(el, 'scrollTop', { get: () => top, set: (v: number) => { top = Math.max(0, v); }, configurable: true });
  Object.defineProperty(el, 'scrollLeft', { get: () => left, set: (v: number) => { left = Math.max(0, v); }, configurable: true });
};

describe('AutoScroll with a speed option', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (callback: (now: number) => void) => {
      frames.push(callback);

      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames = [];
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('scrolls down in steps, by speed × time, while the pointer holds still near the end edge', () => {
    const el = scroller();

    trackScroll(el);
    const auto = new AutoScroll(el, {
      bounds: () => ({ start: 0, end: 450 }),
      speed: (distance) => (distance <= 10 ? 1 : 0),
      stepMs: 24,
    });

    auto.start(440);
    runFrame(1000);
    runFrame(1008);
    runFrame(1016);
    expect(el.scrollTop).toBe(0);

    runFrame(1024);
    expect(el.scrollTop).toBe(24);

    runFrame(1048);
    expect(el.scrollTop).toBe(48);
  });

  it('keeps the fractions of slow steps, so a scroller that rounds to whole pixels still moves (Firefox)', () => {
    const el = scroller();
    let top = 0;

    // Firefox keeps whole pixels: a 0.32px step alone rounds back to where it was.
    Object.defineProperty(el, 'scrollTop', { get: () => top, set: (v: number) => { top = Math.max(0, Math.round(v)); }, configurable: true });
    const auto = new AutoScroll(el, {
      bounds: () => ({ start: 0, end: 450 }),
      speed: (distance) => (distance <= 10 ? 0.02 : 0),
    });

    auto.start(445);
    for (let frame = 0; frame <= 10; frame++) {
      runFrame(1000 + frame * 16);
    }
    expect(el.scrollTop).toBeGreaterThanOrEqual(3);
  });

  it('with armOnSecondMove, a pointer whose only move lands it in the band does not scroll (Notion)', () => {
    const el = scroller();

    trackScroll(el);
    const auto = new AutoScroll(el, {
      bounds: () => ({ start: 0, end: 450 }),
      speed: (distance) => (distance <= 10 ? 1 : 0),
      armOnSecondMove: true,
    });

    auto.start(300);
    auto.start(445);
    runFrame(1000);
    runFrame(1100);
    expect(el.scrollTop).toBe(0);
  });

  it('with armOnSecondMove, a further move inside the band starts the scroll, which goes on with the pointer still', () => {
    const el = scroller();

    trackScroll(el);
    const auto = new AutoScroll(el, {
      bounds: () => ({ start: 0, end: 450 }),
      speed: (distance) => (distance <= 10 ? 1 : 0),
      armOnSecondMove: true,
    });

    auto.start(300);
    auto.start(445);
    auto.start(446);
    runFrame(1000);
    runFrame(1100);
    runFrame(1200);
    expect(el.scrollTop).toBe(200);
  });

  it('with armOnSecondMove, leaving the band and jumping back in needs another move again', () => {
    const el = scroller();

    trackScroll(el);
    const auto = new AutoScroll(el, {
      bounds: () => ({ start: 0, end: 450 }),
      speed: (distance) => (distance <= 10 ? 1 : 0),
      armOnSecondMove: true,
    });

    auto.start(445);
    auto.start(446);
    runFrame(1000);
    runFrame(1100);
    expect(el.scrollTop).toBe(100);

    auto.start(300);
    runFrame(1200);
    auto.start(445);
    runFrame(1300);
    runFrame(1400);
    expect(el.scrollTop).toBe(100);
  });

  it('follows the latest pointer position: slower further from the edge, stopped outside the zone', () => {
    const el = scroller();

    trackScroll(el);
    const auto = new AutoScroll(el, {
      bounds: () => ({ start: 0, end: 450 }),
      speed: (distance) => Math.max(0, (30 - distance) / 20),
      stepMs: 24,
    });

    auto.start(440);
    runFrame(0);
    runFrame(24);
    expect(el.scrollTop).toBe(24);

    auto.start(430);
    runFrame(48);
    expect(el.scrollTop).toBe(36);

    auto.start(200);
    runFrame(72);
    runFrame(96);
    expect(el.scrollTop).toBe(36);
    expect(frames).toHaveLength(0);
  });

  it('scrolls back toward the start edge', () => {
    const el = scroller();

    trackScroll(el);
    el.scrollTop = 100;
    const auto = new AutoScroll(el, {
      bounds: () => ({ start: 50, end: 450 }),
      speed: (distance) => (distance <= 10 ? 1 : 0),
      stepMs: 24,
    });

    auto.start(55);
    runFrame(0);
    runFrame(24);
    expect(el.scrollTop).toBe(76);
  });

  it('scrolls sideways on the x axis', () => {
    const el = scroller();

    trackScroll(el);
    const auto = new AutoScroll(el, {
      axis: 'x',
      bounds: () => ({ start: 270, end: 900 }),
      speed: (distance) => (distance <= 10 ? 1.5 : 0),
      stepMs: 24,
    });

    auto.start(890);
    runFrame(0);
    runFrame(24);
    expect(el.scrollLeft).toBe(36);
    expect(el.scrollTop).toBe(0);
  });

  it('calls onStep after each step that moved the scroller, and not once it is at the end', () => {
    const el = scroller();
    const onStep = vi.fn();

    trackScroll(el);
    el.scrollTop = 30;
    const auto = new AutoScroll(el, {
      bounds: () => ({ start: 0, end: 450 }),
      speed: (distance) => (distance <= 10 ? 1 : 0),
      stepMs: 24,
      onStep,
    });

    auto.start(5);
    runFrame(0);
    runFrame(24);
    expect(onStep).toHaveBeenCalledTimes(1);

    runFrame(48);
    expect(el.scrollTop).toBe(0);
    expect(onStep).toHaveBeenCalledTimes(2);

    runFrame(72);
    expect(onStep).toHaveBeenCalledTimes(2);
  });

  it('scrolls up from the top band as fast as down from the bottom one, on Notion\'s 756px scroller (r10b)', () => {
    const run = (jump: number, held: number): number => {
      const el = scroller();

      trackScroll(el);
      el.scrollTop = 1000;
      const bounds = { start: 44, end: 800 };
      const auto = new AutoScroll(el, { bounds: () => bounds, speed: notionEdgeScrollSpeed(bounds.end - bounds.start), armOnSecondMove: true });

      auto.start(jump);
      auto.start(held);
      runFrame(0);
      runFrame(100);
      auto.stop();

      return el.scrollTop - 1000;
    };
    // Jump 75 from an edge, then 1px toward it: held 74 in, inside the 75.6px band.
    const up = run(44 + 75, 44 + 74);
    const down = run(800 - 75, 800 - 74);

    expect(up).toBeLessThan(0);
    expect(down).toBeCloseTo(-up, 5);
    // Notion r10b: held 74 from the top, 11.6px per 100ms.
    expect(Math.abs(-up - 11.6)).toBeLessThanOrEqual(2.5);
    // A jump to 76 and 1px in: the move that enters the band only arms it, as Notion's 0.
    expect(run(44 + 76, 44 + 75)).toBe(0);
  });

  it('stops scrolling on stop()', () => {
    const el = scroller();

    trackScroll(el);
    const auto = new AutoScroll(el, {
      bounds: () => ({ start: 0, end: 450 }),
      speed: () => 1,
      stepMs: 24,
    });

    auto.start(445);
    runFrame(0);
    auto.stop();
    runFrame(24);
    expect(el.scrollTop).toBe(0);
    expect(frames).toHaveLength(0);
  });

  it('scrolls the window when there is no scroller', () => {
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    const auto = new AutoScroll(null, {
      axis: 'x',
      bounds: () => ({ start: 0, end: 900 }),
      speed: () => 1,
      stepMs: 24,
    });

    auto.start(895);
    runFrame(0);
    runFrame(24);
    expect(scrollBy).toHaveBeenCalledWith(24, 0);
  });

  describe('the selection box\'s options', () => {
    const lasso = (el: HTMLElement | null, onStep = vi.fn()): AutoScroll => new AutoScroll(el, {
      bounds: () => ({ start: 100, end: 450, windowEnd: 700 }),
      speed: (distance) => (distance <= 10 ? 1 : 0),
      pastEdge: 'window',
      longestStepMs: 100,
      instant: true,
      stopsAtEnd: true,
      onStep,
    });
    /** A scroller of `range` px that records what each step asked for. */
    const instantScroller = (range: number): { el: HTMLElement; asked: ScrollToOptions[] } => {
      const el = scroller();
      const asked: ScrollToOptions[] = [];

      trackScroll(el);
      Object.defineProperty(el, 'scrollBy', { configurable: true,
        value: (options: ScrollToOptions) => {
          asked.push(options);
          el.scrollTop = Math.min(range, el.scrollTop + (options.top ?? 0));
        } });

      return { el, asked };
    };

    it('scrolls whole pixels at once, whatever scroll-behavior the host set', () => {
      const { el, asked } = instantScroller(1000);
      const auto = lasso(el);

      auto.start(445);
      runFrame(0);
      runFrame(16.5);
      runFrame(33);

      expect(asked).toEqual([{ top: 16, behavior: 'instant' }, { top: 17, behavior: 'instant' }]);
    });

    it('counts a stall as its longest step, so the page does not jump', () => {
      const { el } = instantScroller(5000);
      const auto = lasso(el);

      auto.start(445);
      runFrame(0);
      runFrame(2000);

      expect(el.scrollTop).toBe(100);
    });

    it('does not scroll for a pointer past the scroller but in the window', () => {
      const { asked, el } = instantScroller(1000);
      const auto = lasso(el);

      auto.start(500);
      runFrame(0);
      runFrame(16);
      auto.start(50);
      runFrame(32);
      runFrame(48);

      expect(asked).toEqual([]);
    });

    it('scrolls at full speed for a pointer past the window', () => {
      const { el } = instantScroller(1000);
      const auto = lasso(el);

      auto.start(720);
      runFrame(0);
      runFrame(16);

      expect(el.scrollTop).toBe(16);
    });

    it('stops at the end of the content until the pointer moves again', () => {
      const { el, asked } = instantScroller(10);
      const onStep = vi.fn();
      const auto = lasso(el, onStep);

      auto.start(445);
      runFrame(0);
      runFrame(16);
      runFrame(32);

      expect(el.scrollTop).toBe(10);
      expect(asked).toHaveLength(2);
      expect(onStep).toHaveBeenCalledTimes(1);
      expect(frames).toHaveLength(0);

      auto.start(446);
      expect(frames).toHaveLength(1);
    });
  });

  describe('the database drags\' options', () => {
    const drag = (el: HTMLElement): AutoScroll => new AutoScroll(el, {
      bounds: () => ({ start: 0, end: 450, windowEnd: 700 }),
      speed: (distance) => (distance <= 10 ? 1 : 0),
      pastEdge: 'running',
      armOnSecondMove: true,
    });

    it('starts no scroll past the window, however often the pointer moves there', () => {
      const el = scroller();

      trackScroll(el);
      const auto = drag(el);

      auto.start(710);
      auto.start(711);
      auto.start(712);
      runFrame(0);
      runFrame(100);

      expect(el.scrollTop).toBe(0);
    });

    it('keeps a running scroll going past the window', () => {
      const el = scroller();

      trackScroll(el);
      const auto = drag(el);

      auto.start(445);
      auto.start(446);
      runFrame(0);
      auto.start(710);
      runFrame(100);

      expect(el.scrollTop).toBe(100);
    });

    it('starts over after the pointer left for a bar between the scroller and the window', () => {
      const el = scroller();

      trackScroll(el);
      const auto = drag(el);

      auto.start(445);
      auto.start(446);
      auto.start(500);
      auto.start(446);
      runFrame(0);
      runFrame(100);

      expect(el.scrollTop).toBe(0);
    });
  });

  describe('visibleBand', () => {
    it('cuts the scroller to the window', () => {
      const el = scroller();

      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(-20, -100, 5000, 5000));

      expect(visibleBand(el)).toEqual({ start: 0, end: window.innerHeight, windowEnd: window.innerHeight });
      expect(visibleBand(el, 'x')).toEqual({ start: 0, end: window.innerWidth, windowEnd: window.innerWidth });
      expect(visibleBand(el, 'y', 300)).toEqual({ start: 0, end: 300, windowEnd: 300 });
    });

    it('is the window with no scroller', () => {
      expect(visibleBand(null)).toEqual({ start: 0, end: window.innerHeight, windowEnd: window.innerHeight });
    });
  });
});
