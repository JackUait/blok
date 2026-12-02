import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ScrollThumb } from '../../../../src/components/utils/scroll-thumb';

interface Metrics {
  clientWidth: number;
  scrollWidth: number;
  scrollLeft: number;
}

/** jsdom reports 0 for every geometry read, so the metrics are stubbed. */
const stubMetrics = (element: HTMLElement, metrics: Metrics): void => {
  Object.defineProperty(element, 'clientWidth', { configurable: true, get: () => metrics.clientWidth });
  Object.defineProperty(element, 'scrollWidth', { configurable: true, get: () => metrics.scrollWidth });
  Object.defineProperty(element, 'scrollLeft', {
    configurable: true,
    get: () => metrics.scrollLeft,
    set: (value: number) => {
      Object.assign(metrics, { scrollLeft: value });
    },
  });
};

/** A rail `width` wide whose left edge is at x = `left`. */
const mount = (metrics: Metrics, width: number, dir: 'ltr' | 'rtl' = 'ltr', left = 0): { rail: HTMLElement; scroller: HTMLElement; thumb: ScrollThumb } => {
  const box = document.createElement('div');
  const rail = document.createElement('div');
  const scroller = document.createElement('div');

  box.dir = dir;
  box.append(scroller, rail);
  document.body.append(box);
  stubMetrics(scroller, metrics);
  Object.defineProperty(rail, 'clientWidth', { configurable: true, get: () => width });
  rail.getBoundingClientRect = (): DOMRect => new DOMRect(left, 0, width, 14);

  return { rail, scroller, thumb: new ScrollThumb({ host: rail, scroller, axis: 'x' }) };
};

describe('ScrollThumb, sideways', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('marks its thumb as a sideways one, inside the rail', () => {
    const { rail, thumb } = mount({ clientWidth: 400, scrollWidth: 800, scrollLeft: 0 }, 400);

    expect(thumb.element.parentElement).toBe(rail);
    expect(thumb.element).toHaveAttribute('data-blok-scroll-thumb', 'x');
  });

  it('hides the rail with the thumb when the content fits, so the rail takes no room', () => {
    const metrics = { clientWidth: 400, scrollWidth: 400, scrollLeft: 0 };
    const { rail, thumb } = mount(metrics, 400);

    thumb.update();

    expect(rail.hidden).toBe(true);
    expect(thumb.element.hidden).toBe(true);

    metrics.scrollWidth = 800;
    thumb.update();

    expect(rail.hidden).toBe(false);
    expect(thumb.element.hidden).toBe(false);
  });

  it('is as wide as the visible share of the content and runs the whole rail', () => {
    const metrics = { clientWidth: 400, scrollWidth: 1600, scrollLeft: 0 };
    const { thumb } = mount(metrics, 600);

    thumb.update();

    expect(thumb.element.style.width).toBe('150px');
    expect(thumb.element.style.transform).toBe('translateX(0px)');

    metrics.scrollLeft = 1200;
    thumb.update();

    // At the end of the scroll the thumb ends on the rail's end: 600 - 150.
    expect(thumb.element.style.transform).toBe('translateX(450px)');
    expect(thumb.element.style.height).toBe('');
  });

  it('is never narrower than 24px', () => {
    const { thumb } = mount({ clientWidth: 100, scrollWidth: 100000, scrollLeft: 0 }, 100);

    thumb.update();

    expect(thumb.element.style.width).toBe('24px');
  });

  it('scrolls the content when the thumb is dragged', () => {
    const metrics = { clientWidth: 400, scrollWidth: 1600, scrollLeft: 0 };
    const { thumb } = mount(metrics, 600);

    thumb.update();
    thumb.element.dispatchEvent(new MouseEvent('pointerdown', { clientX: 10, bubbles: true }));

    expect(thumb.element).toHaveAttribute('data-blok-dragging');

    // 45px of the 450px the thumb can travel is a tenth of the 1200px scroll.
    thumb.element.dispatchEvent(new MouseEvent('pointermove', { clientX: 55, bubbles: true }));

    expect(metrics.scrollLeft).toBeCloseTo(120);

    thumb.element.dispatchEvent(new MouseEvent('pointerup', { clientX: 55, bubbles: true }));
    thumb.element.dispatchEvent(new MouseEvent('pointermove', { clientX: 300, bubbles: true }));

    expect(metrics.scrollLeft).toBeCloseTo(120);
    expect(thumb.element).not.toHaveAttribute('data-blok-dragging');
  });

  describe('right to left', () => {
    it('starts on the right and moves left as the content scrolls on', () => {
      // Browsers report rtl scrollLeft as 0 at the start and negative toward the end.
      const metrics = { clientWidth: 400, scrollWidth: 1600, scrollLeft: -1200 };
      const { thumb } = mount(metrics, 600, 'rtl');

      thumb.update();

      expect(thumb.element.style.transform).toBe('translateX(-450px)');
    });

    it('scrolls on when the thumb is dragged to the left', () => {
      const metrics = { clientWidth: 400, scrollWidth: 1600, scrollLeft: 0 };
      const { thumb } = mount(metrics, 600, 'rtl');

      thumb.update();
      thumb.element.dispatchEvent(new MouseEvent('pointerdown', { clientX: 500, bubbles: true }));
      thumb.element.dispatchEvent(new MouseEvent('pointermove', { clientX: 455, bubbles: true }));

      expect(metrics.scrollLeft).toBeCloseTo(-120);
    });
  });

  describe('a press on the rail beside the thumb', () => {
    const reduceMotion = (reduce: boolean): void => {
      // jsdom has no matchMedia.
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduce, media: query }));
    };

    it('glides until the pressed spot is in the middle of the view, and lands once', () => {
      vi.useFakeTimers();
      reduceMotion(false);
      const metrics = { clientWidth: 400, scrollWidth: 1600, scrollLeft: 0 };
      const { rail, thumb } = mount(metrics, 600, 'ltr', 100);
      const seen: number[] = [];

      thumb.update();
      // 300px into the 600px rail is the middle of the content: 800 - 400 / 2.
      rail.dispatchEvent(new MouseEvent('pointerdown', { clientX: 400, bubbles: true }));

      for (let i = 0; i < 40; i++) {
        vi.advanceTimersByTime(16);
        seen.push(metrics.scrollLeft);
      }

      expect(metrics.scrollLeft).toBe(600);
      // Mid-way it is on the way, and it never passes the target.
      expect(seen[5]).toBeGreaterThan(0);
      expect(seen[5]).toBeLessThan(600);
      expect(Math.max(...seen)).toBe(600);
    });

    it('jumps at once when the reader asked for less motion', () => {
      reduceMotion(true);
      const metrics = { clientWidth: 400, scrollWidth: 1600, scrollLeft: 0 };
      const { rail, thumb } = mount(metrics, 600);

      thumb.update();
      rail.dispatchEvent(new MouseEvent('pointerdown', { clientX: 600, bubbles: true }));

      // The far end of the rail is past the last screen, so it stops at the end.
      expect(metrics.scrollLeft).toBe(1200);
    });

    it('stops gliding when the reader scrolls with the wheel', () => {
      vi.useFakeTimers();
      reduceMotion(false);
      const metrics = { clientWidth: 400, scrollWidth: 1600, scrollLeft: 0 };
      const { rail, scroller, thumb } = mount(metrics, 600);

      thumb.update();
      rail.dispatchEvent(new MouseEvent('pointerdown', { clientX: 600, bubbles: true }));
      vi.advanceTimersByTime(64);
      const reached = metrics.scrollLeft;

      scroller.dispatchEvent(new Event('wheel'));
      vi.advanceTimersByTime(1000);

      expect(reached).toBeGreaterThan(0);
      expect(metrics.scrollLeft).toBe(reached);
    });

    it('does nothing when the press lands on the thumb itself', () => {
      reduceMotion(true);
      const metrics = { clientWidth: 400, scrollWidth: 1600, scrollLeft: 0 };
      const { thumb } = mount(metrics, 600);

      thumb.update();
      thumb.element.dispatchEvent(new MouseEvent('pointerdown', { clientX: 500, bubbles: true }));
      thumb.element.dispatchEvent(new MouseEvent('pointerup', { clientX: 500, bubbles: true }));

      expect(metrics.scrollLeft).toBe(0);
    });
  });

  it('watches no rows: a table reports its own changes', async () => {
    const metrics = { clientWidth: 400, scrollWidth: 400, scrollLeft: 0 };
    const { rail, scroller, thumb } = mount(metrics, 400);

    thumb.update();
    metrics.scrollWidth = 800;
    scroller.append(document.createElement('div'));
    await Promise.resolve();

    expect(rail.hidden).toBe(true);
  });

  it('keeps a mark the scroller already had, and leaves it on destroy', () => {
    const box = document.createElement('div');
    const rail = document.createElement('div');
    const scroller = document.createElement('div');

    scroller.setAttribute('data-blok-thumb-scroller', '');
    box.append(scroller, rail);
    document.body.append(box);

    const seen: MutationRecord[] = [];
    const observer = new MutationObserver((records) => seen.push(...records));

    observer.observe(scroller, { attributes: true });
    const thumb = new ScrollThumb({ host: rail, scroller, axis: 'x' });

    thumb.destroy();
    seen.push(...observer.takeRecords());
    observer.disconnect();

    // A write on the scroller would count as an edit of the block that owns it.
    expect(seen).toHaveLength(0);
    expect(scroller).toHaveAttribute('data-blok-thumb-scroller');
  });

  it('destroy removes the thumb and stops following the scroller', () => {
    const metrics = { clientWidth: 400, scrollWidth: 1600, scrollLeft: 0 };
    const { rail, scroller, thumb } = mount(metrics, 600);

    thumb.update();
    thumb.destroy();
    metrics.scrollLeft = 600;
    scroller.dispatchEvent(new Event('scroll'));
    rail.dispatchEvent(new MouseEvent('pointerdown', { clientX: 600, bubbles: true }));

    expect(rail.querySelector('[data-blok-scroll-thumb]')).toBeNull();
    expect(metrics.scrollLeft).toBe(600);
  });
});
