import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ScrollThumb } from '../../../../src/components/utils/scroll-thumb';

interface Metrics {
  clientHeight: number;
  scrollHeight: number;
  scrollTop: number;
  offsetTop?: number;
}

/** jsdom reports 0 for every geometry read, so the metrics are stubbed. */
const stubMetrics = (element: HTMLElement, metrics: Metrics): void => {
  Object.defineProperty(element, 'clientHeight', { configurable: true, get: () => metrics.clientHeight });
  Object.defineProperty(element, 'scrollHeight', { configurable: true, get: () => metrics.scrollHeight });
  Object.defineProperty(element, 'offsetTop', { configurable: true, get: () => metrics.offsetTop ?? 0 });
  Object.defineProperty(element, 'scrollTop', {
    configurable: true,
    get: () => metrics.scrollTop,
    set: (value: number) => {
      Object.assign(metrics, { scrollTop: value });
    },
  });
};

/** A card `height` tall inside its border, with `radius` px corners. */
const card = (height: number, radius = 0): HTMLElement => {
  const host = document.createElement('div');

  host.style.setProperty('border-top-right-radius', `${radius}px`);
  host.style.setProperty('border-bottom-right-radius', `${radius}px`);
  Object.defineProperty(host, 'clientHeight', { configurable: true, get: () => height });
  document.body.append(host);

  return host;
};

const mount = (metrics: Metrics, cardHeight = 0, radius = 0): { host: HTMLElement; scroller: HTMLElement; thumb: ScrollThumb } => {
  const host = card(cardHeight, radius);
  const scroller = document.createElement('div');

  host.append(scroller);
  stubMetrics(scroller, metrics);

  return { host, scroller, thumb: new ScrollThumb({ host, scroller }) };
};

describe('ScrollThumb', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('draws its thumb in the host, outside the scroller, and hides the native scrollbar', () => {
    const { host, scroller, thumb } = mount({ clientHeight: 200, scrollHeight: 400, scrollTop: 0 });

    expect(thumb.element.parentElement).toBe(host);
    expect(scroller.contains(thumb.element)).toBe(false);
    expect(thumb.element).toHaveAttribute('data-blok-scroll-thumb');
    expect(scroller).toHaveAttribute('data-blok-thumb-scroller');
    // slash-search.css positions the host by this mark.
    expect(host).toHaveAttribute('data-blok-thumb-host');
  });

  it('adopts a thumb the caller already made', () => {
    const host = card(200);
    const scroller = document.createElement('div');
    const own = document.createElement('div');

    host.append(scroller, own);
    stubMetrics(scroller, { clientHeight: 200, scrollHeight: 400, scrollTop: 0 });

    const thumb = new ScrollThumb({ host, scroller, thumb: own });

    expect(thumb.element).toBe(own);
    expect(own).toHaveAttribute('data-blok-scroll-thumb');
    expect(host.querySelectorAll('[data-blok-scroll-thumb]')).toHaveLength(1);
  });

  it('hides the thumb when the content fits', () => {
    const { thumb } = mount({ clientHeight: 200, scrollHeight: 120, scrollTop: 0 });

    thumb.update();

    expect(thumb.element.hidden).toBe(true);
  });

  it('sizes the thumb to the visible share and moves it with the scroll', () => {
    const metrics = { clientHeight: 200, scrollHeight: 400, scrollTop: 0, offsetTop: 40 };
    const { thumb } = mount(metrics);

    thumb.update();

    expect(thumb.element.hidden).toBe(false);
    expect(thumb.element.style.height).toBe('100px');
    expect(thumb.element.style.transform).toBe('translateY(40px)');

    metrics.scrollTop = 200;
    thumb.update();

    expect(thumb.element.style.transform).toBe('translateY(140px)');
  });

  it('never makes the thumb shorter than 24px', () => {
    const { thumb } = mount({ clientHeight: 200, scrollHeight: 20000, scrollTop: 0 });

    thumb.update();

    expect(thumb.element.style.height).toBe('24px');
  });

  describe('in a card with rounded corners', () => {
    it('starts below the top corner and ends above the bottom one when the list fills the card', () => {
      const metrics = { clientHeight: 200, scrollHeight: 400, scrollTop: 0 };
      const { thumb } = mount(metrics, 200, 12);

      thumb.update();

      // Track 200 - 12 - 12 = 176; half of it is the thumb.
      expect(thumb.element.style.height).toBe('88px');
      expect(thumb.element.style.transform).toBe('translateY(12px)');

      metrics.scrollTop = 200;
      thumb.update();

      // Bottom at 100 + 88 = 188 = 200 - 12.
      expect(thumb.element.style.transform).toBe('translateY(100px)');
    });

    it('keeps the whole track when the list sits clear of both corners', () => {
      const { thumb } = mount({ clientHeight: 200, scrollHeight: 400, scrollTop: 200, offsetTop: 40 }, 260, 12);

      thumb.update();

      expect(thumb.element.style.height).toBe('100px');
      expect(thumb.element.style.transform).toBe('translateY(140px)');
    });

    it('trims only the part of a corner the list reaches into', () => {
      const { thumb } = mount({ clientHeight: 200, scrollHeight: 400, scrollTop: 0, offsetTop: 4 }, 208, 12);

      thumb.update();

      expect(thumb.element.style.transform).toBe('translateY(12px)');
      expect(thumb.element.style.height).toBe('92px');
    });
  });

  it('follows the scroller that `find` names, under what sits above it', () => {
    const host = card(0);
    const list = document.createElement('div');
    const inner = document.createElement('div');

    host.append(list);
    list.append(inner);
    Object.defineProperty(inner, 'offsetParent', { configurable: true, get: () => list });
    Object.defineProperty(list, 'offsetParent', { configurable: true, get: () => host });
    stubMetrics(list, { clientHeight: 300, scrollHeight: 300, scrollTop: 0, offsetTop: 8 });
    stubMetrics(inner, { clientHeight: 200, scrollHeight: 400, scrollTop: 200, offsetTop: 40 });

    const thumb = new ScrollThumb({ host, scroller: list, find: () => inner });

    thumb.update();

    expect(thumb.element.hidden).toBe(false);
    expect(thumb.element.style.transform).toBe('translateY(148px)');
  });

  it('updates on scroll and shows the thumb for 600ms after the last one', () => {
    vi.useFakeTimers();
    const metrics = { clientHeight: 200, scrollHeight: 400, scrollTop: 0 };
    const { scroller, thumb } = mount(metrics);

    metrics.scrollTop = 100;
    scroller.dispatchEvent(new Event('scroll'));

    expect(thumb.element.style.transform).toBe('translateY(50px)');
    expect(thumb.element).toHaveAttribute('data-blok-scrolling');

    vi.advanceTimersByTime(599);
    expect(thumb.element).toHaveAttribute('data-blok-scrolling');
    vi.advanceTimersByTime(1);
    expect(thumb.element).not.toHaveAttribute('data-blok-scrolling');
  });

  it('measures again when the rows change, as a filter does without resizing the list', async () => {
    const metrics = { clientHeight: 200, scrollHeight: 400, scrollTop: 0 };
    const { scroller, thumb } = mount(metrics);

    thumb.update();
    expect(thumb.element.style.height).toBe('100px');

    metrics.scrollHeight = 800;
    scroller.append(document.createElement('div'));
    // Reported in a microtask, measured in the next frame.
    await Promise.resolve();
    expect(thumb.element.style.height).toBe('100px');
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });

    expect(thumb.element.style.height).toBe('50px');
  });

  it('measures once for many changes before a paint, and never after destroy', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    const { thumb } = mount({ clientHeight: 200, scrollHeight: 400, scrollTop: 0 });
    const update = vi.spyOn(thumb, 'update');

    thumb.updateBeforePaint();
    thumb.updateBeforePaint();
    vi.advanceTimersByTime(20);
    expect(update).toHaveBeenCalledTimes(1);

    thumb.updateBeforePaint();
    thumb.destroy();
    vi.advanceTimersByTime(20);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('measures nothing before a paint while its card is closed', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    const host = card(200);
    const scroller = document.createElement('div');
    const state = { shown: false };

    host.append(scroller);
    stubMetrics(scroller, { clientHeight: 200, scrollHeight: 400, scrollTop: 0 });

    const thumb = new ScrollThumb({ host, scroller, shown: () => state.shown });

    thumb.updateBeforePaint();
    vi.advanceTimersByTime(20);
    expect(thumb.element.hidden).toBe(true);

    state.shown = true;
    thumb.updateBeforePaint();
    vi.advanceTimersByTime(20);
    expect(thumb.element.hidden).toBe(false);
  });

  it('scrolls the list when the thumb is dragged', () => {
    const metrics = { clientHeight: 200, scrollHeight: 400, scrollTop: 0 };
    const { thumb } = mount(metrics);

    thumb.update();
    thumb.element.dispatchEvent(new MouseEvent('pointerdown', { clientY: 10, bubbles: true }));

    expect(thumb.element).toHaveAttribute('data-blok-dragging');

    // Travel is 100px for 200px of scroll: 30px of drag scrolls 60px.
    thumb.element.dispatchEvent(new MouseEvent('pointermove', { clientY: 40, bubbles: true }));

    expect(metrics.scrollTop).toBe(60);

    thumb.element.dispatchEvent(new MouseEvent('pointerup', { clientY: 40, bubbles: true }));
    thumb.element.dispatchEvent(new MouseEvent('pointermove', { clientY: 90, bubbles: true }));

    expect(thumb.element).not.toHaveAttribute('data-blok-dragging');
    expect(metrics.scrollTop).toBe(60);
  });

  it('maps a drag through the shortened track of a rounded card', () => {
    const metrics = { clientHeight: 200, scrollHeight: 400, scrollTop: 0 };
    const { thumb } = mount(metrics, 200, 12);

    thumb.update();
    thumb.element.dispatchEvent(new MouseEvent('pointerdown', { clientY: 0, bubbles: true }));
    // Travel is 176 - 88 = 88px for 200px of scroll.
    thumb.element.dispatchEvent(new MouseEvent('pointermove', { clientY: 88, bubbles: true }));

    expect(metrics.scrollTop).toBeCloseTo(200);
  });

  it('destroy removes a thumb it made, and stops following the scroller', () => {
    vi.useFakeTimers();
    const metrics = { clientHeight: 200, scrollHeight: 400, scrollTop: 0 };
    const { host, scroller, thumb } = mount(metrics);

    thumb.update();
    scroller.dispatchEvent(new Event('scroll'));
    thumb.destroy();

    expect(host.querySelector('[data-blok-scroll-thumb]')).toBeNull();
    expect(scroller).not.toHaveAttribute('data-blok-thumb-scroller');
    expect(host).not.toHaveAttribute('data-blok-thumb-host');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('destroy leaves an adopted thumb in place', () => {
    const host = card(200);
    const scroller = document.createElement('div');
    const own = document.createElement('div');

    host.append(scroller, own);
    stubMetrics(scroller, { clientHeight: 200, scrollHeight: 400, scrollTop: 0 });
    new ScrollThumb({ host, scroller, thumb: own }).destroy();

    expect(own.parentElement).toBe(host);
  });
});
