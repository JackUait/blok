import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TouchHold } from '../../../../src/components/utils/touch-hold';

type Kind = 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel';

const touch = (type: Kind, points: Array<[number, number]>, target: EventTarget = document.body): Event => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const list = points.map(([clientX, clientY], identifier) => ({ clientX, clientY, identifier, target }));

  Object.defineProperty(event, 'touches', { value: type === 'touchend' || type === 'touchcancel' ? [] : list });
  Object.defineProperty(event, 'changedTouches', { value: list });
  target.dispatchEvent(event);

  return event;
};

describe('TouchHold', () => {
  const calls = { onHold: vi.fn(), onMove: vi.fn(), onRelease: vi.fn(), onCancel: vi.fn() };
  let hold: TouchHold;
  let begin: (event: Event) => void;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    hold = new TouchHold();
    begin = (event): void => hold.begin(event as TouchEvent, calls);
    document.body.addEventListener('touchstart', begin);
  });

  afterEach(() => {
    hold.cancel();
    document.body.removeEventListener('touchstart', begin);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('takes the finger after 500ms and hands over its moves and its release', () => {
    touch('touchstart', [[10, 20]]);
    vi.advanceTimersByTime(499);
    expect(calls.onHold).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(calls.onHold).toHaveBeenCalledWith({ clientX: 10, clientY: 20 });

    // Without this the page would scroll under the drag.
    expect(touch('touchmove', [[10, 90]]).defaultPrevented).toBe(true);
    expect(calls.onMove).toHaveBeenCalledWith({ clientX: 10, clientY: 90 });
    const end = touch('touchend', [[10, 95]]);

    expect(calls.onRelease).toHaveBeenCalledWith({ clientX: 10, clientY: 95 }, end);
    expect(calls.onCancel).not.toHaveBeenCalled();
  });

  it('leaves a finger that moves first to the scroll', () => {
    touch('touchstart', [[10, 20]]);
    expect(touch('touchmove', [[10, 27]]).defaultPrevented).toBe(false);
    vi.advanceTimersByTime(1000);
    touch('touchend', [[10, 27]]);

    expect(calls.onHold).not.toHaveBeenCalled();
    expect(calls.onRelease).not.toHaveBeenCalled();
  });

  it('leaves the finger when something scrolls first', () => {
    touch('touchstart', [[10, 20]]);
    document.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(1000);

    expect(calls.onHold).not.toHaveBeenCalled();
  });

  it.each([
    ['the system takes the touch', (): Event => touch('touchcancel', [[10, 20]])],
    ['a second finger lands anywhere', (): Event => touch('touchstart', [[10, 20], [80, 80]], document.documentElement)],
  ])('cancels a held touch when %s', (_how, stop) => {
    touch('touchstart', [[10, 20]]);
    vi.advanceTimersByTime(500);
    stop();
    touch('touchmove', [[10, 90]]);

    expect(calls.onCancel).toHaveBeenCalledTimes(1);
    expect(calls.onMove).not.toHaveBeenCalled();
  });

  it('gives one touch to one owner: the innermost', () => {
    const outer = new TouchHold();
    const outerCalls = { onHold: vi.fn(), onMove: vi.fn(), onRelease: vi.fn(), onCancel: vi.fn() };
    const beginOuter = (event: Event): void => outer.begin(event as TouchEvent, outerCalls);

    document.addEventListener('touchstart', beginOuter);
    touch('touchstart', [[10, 20]]);
    vi.advanceTimersByTime(500);
    document.removeEventListener('touchstart', beginOuter);

    expect(calls.onHold).toHaveBeenCalledTimes(1);
    expect(outerCalls.onHold).not.toHaveBeenCalled();
  });

  it('with its own menu, keeps the platform menu shut and takes its long press as the hold', () => {
    document.body.removeEventListener('touchstart', begin);
    begin = (event): void => hold.begin(event as TouchEvent, calls, { ownMenu: true });
    document.body.addEventListener('touchstart', begin);
    const menu = (): MouseEvent => {
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });

      document.body.dispatchEvent(event);

      return event;
    };

    touch('touchstart', [[10, 20]]);
    vi.advanceTimersByTime(400);
    expect(menu().defaultPrevented).toBe(true);
    expect(calls.onHold).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    expect(calls.onHold).toHaveBeenCalledTimes(1);

    touch('touchend', [[10, 20]]);
    expect(menu().defaultPrevented).toBe(false);
  });
});
