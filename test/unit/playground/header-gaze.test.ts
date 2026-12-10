import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GAZE_REACH, gazeOffset, mountHeaderGaze } from '../../../src/playground/header-gaze';

describe('gazeOffset', () => {
  it('looks straight ahead when the pointer is on him', () => {
    expect(gazeOffset([100, 100], [100, 100])).toEqual([0, 0]);
  });

  it('looks all the way toward a far pointer, but no further', () => {
    const [x, y] = gazeOffset([0, 0], [5000, 0]);

    expect(x).toBeCloseTo(GAZE_REACH[0]);
    expect(y).toBeCloseTo(0);
    expect(gazeOffset([0, 0], [0, -5000])[1]).toBeCloseTo(-GAZE_REACH[1]);
  });

  it('looks only part of the way at a near pointer', () => {
    const [x] = gazeOffset([0, 0], [40, 0]);

    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(GAZE_REACH[0]);
  });
});

describe('mountHeaderGaze', () => {
  let svg: SVGSVGElement;
  let reduced = false;

  const move = (x: number, y: number): void => {
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y }));
    vi.runAllTimers();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    reduced = false;
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: (query: string): MediaQueryList => ({
      matches: reduced && query.includes('reduce'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }) });
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => setTimeout(() => callback(0), 0) as unknown as number);
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 40, 40));
    document.body.append(svg);
  });

  afterEach(() => {
    svg.remove();
    Reflect.deleteProperty(window, 'matchMedia');
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('turns his eyes toward the pointer', () => {
    const stop = mountHeaderGaze(svg);

    move(2000, 20);

    expect(Number(svg.style.getPropertyValue('--pg-gaze-x'))).toBeCloseTo(GAZE_REACH[0]);
    stop();
  });

  it('looks ahead again once the pointer leaves the window', () => {
    const stop = mountHeaderGaze(svg);

    move(2000, 20);
    document.documentElement.dispatchEvent(new PointerEvent('pointerleave'));
    vi.runAllTimers();

    expect(Number(svg.style.getPropertyValue('--pg-gaze-x'))).toBe(0);
    stop();
  });

  it('keeps still when motion is reduced', () => {
    reduced = true;
    const stop = mountHeaderGaze(svg);

    move(2000, 20);

    expect(svg.style.getPropertyValue('--pg-gaze-x')).toBe('');
    stop();
  });

  it('stops following once stopped', () => {
    mountHeaderGaze(svg)();
    move(2000, 20);

    expect(svg.style.getPropertyValue('--pg-gaze-x')).toBe('');
  });
});
