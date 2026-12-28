import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SheetDrag } from '../../../src/components/utils/sheet-drag';
import type { SheetDragOptions } from '../../../src/components/utils/sheet-drag';

const HALF = 400;
const FULL = 800;

describe('SheetDrag', () => {
  const nodes = { sheet: document.createElement('div'), head: document.createElement('div'), list: document.createElement('div') };
  const clock = { now: 0 };
  const calls = { grab: vi.fn(), move: vi.fn(), close: vi.fn(), settle: vi.fn() };
  const state = { full: false, grows: true };
  const drags: SheetDrag[] = [];

  const start = (options: Partial<SheetDragOptions> = {}): void => {
    drags.push(new SheetDrag({
      ...nodes,
      onGrab: calls.grab,
      isFull: () => state.full,
      canGrow: () => state.grows,
      setFull: (full) => {
        state.full = full;
      },
      onMove: calls.move,
      onClose: calls.close,
      onSettle: calls.settle,
      ...options,
    }));
  };

  /** Sends one touch event; `ys` holds a height for each finger. */
  const touch = (type: string, target: HTMLElement, ys: number[], wait = 100): Event => {
    clock.now += wait;
    const event = new Event(type, { bubbles: true, cancelable: true });

    Object.defineProperty(event, 'touches', { value: ys.map((clientY) => ({ clientX: 100, clientY })) });
    target.dispatchEvent(event);

    return event;
  };

  beforeEach(() => {
    clock.now = 0;
    Object.assign(state, { full: false, grows: true });
    Object.values(calls).forEach((call) => call.mockReset());
    vi.spyOn(performance, 'now').mockImplementation(() => clock.now);
    vi.spyOn(nodes.sheet, 'offsetHeight', 'get').mockImplementation(() => (state.full ? FULL : HALF));
    nodes.sheet.replaceChildren(nodes.head, nodes.list);
    document.body.append(nodes.sheet);
    nodes.list.scrollTop = 0;
  });

  afterEach(() => {
    drags.splice(0).forEach((drag) => drag.destroy());
    nodes.sheet.remove();
    vi.restoreAllMocks();
  });

  it('ends a motion that still runs before it reads the place of the sheet', () => {
    state.full = true;
    calls.grab.mockImplementation(() => {
      state.full = false;
    });
    start();
    touch('touchstart', nodes.head, [500]);
    touch('touchmove', nodes.head, [600]);

    expect(calls.move).toHaveBeenLastCalledWith(FULL - HALF + 100);
  });

  it('follows a pull down, and goes back when it was short', () => {
    start();
    touch('touchstart', nodes.head, [500]);
    touch('touchmove', nodes.head, [550]);
    touch('touchmove', nodes.head, [600]);
    expect(calls.move).toHaveBeenLastCalledWith(FULL - HALF + 100);
    touch('touchend', nodes.head, [], 300);

    expect(calls.close).not.toHaveBeenCalled();
    expect(calls.settle).toHaveBeenCalledWith(FULL - HALF, false);
  });

  it('closes past 40% of what shows of it', () => {
    start();
    touch('touchstart', nodes.head, [500]);
    touch('touchmove', nodes.head, [670]);
    touch('touchend', nodes.head, [], 300);

    expect(calls.close).toHaveBeenCalledTimes(1);
  });

  it('closes on a short flick down, and not when the finger turned back', () => {
    start();
    touch('touchstart', nodes.head, [500]);
    touch('touchmove', nodes.head, [520], 16);
    touch('touchmove', nodes.head, [560], 16);
    touch('touchend', nodes.head, [], 5);
    expect(calls.close).toHaveBeenCalledTimes(1);

    touch('touchstart', nodes.head, [500], 500);
    touch('touchmove', nodes.head, [600], 16);
    touch('touchmove', nodes.head, [560], 16);
    touch('touchmove', nodes.head, [550], 16);
    touch('touchend', nodes.head, [], 5);
    expect(calls.close).toHaveBeenCalledTimes(1);
  });

  it('grows to the full height on a pull up', () => {
    start();
    touch('touchstart', nodes.head, [500]);
    touch('touchmove', nodes.head, [250]);
    expect(calls.move).toHaveBeenLastCalledWith(150);
    touch('touchend', nodes.head, [], 300);

    expect(calls.settle).toHaveBeenCalledWith(0, true);
  });

  it('does not grow when all of it shows already', () => {
    state.grows = false;
    start();
    touch('touchstart', nodes.head, [500]);
    touch('touchmove', nodes.head, [250]);
    touch('touchend', nodes.head, [], 300);

    expect(state.full).toBe(false);
    expect(calls.settle).toHaveBeenCalledWith(0, false);
  });

  it('leaves the list to scroll, unless it is at its top and the finger goes down', () => {
    start();
    nodes.list.scrollTop = 30;
    touch('touchstart', nodes.list, [500]);
    expect(touch('touchmove', nodes.list, [600]).defaultPrevented).toBe(false);
    touch('touchend', nodes.list, []);

    nodes.list.scrollTop = 0;
    touch('touchstart', nodes.list, [500]);
    expect(touch('touchmove', nodes.list, [400]).defaultPrevented).toBe(false);
    expect(touch('touchmove', nodes.list, [600]).defaultPrevented).toBe(false);
    touch('touchend', nodes.list, []);
    expect(calls.move).not.toHaveBeenCalled();

    touch('touchstart', nodes.list, [500]);
    expect(touch('touchmove', nodes.list, [560]).defaultPrevented).toBe(true);
    expect(calls.move).toHaveBeenCalled();
  });

  it('goes back when a second finger lands or the system takes the touch', () => {
    start();
    touch('touchstart', nodes.head, [500]);
    touch('touchmove', nodes.head, [700]);
    touch('touchstart', nodes.head, [700, 300]);
    touch('touchend', nodes.head, [700]);
    expect(calls.settle).toHaveBeenCalledTimes(1);

    touch('touchstart', nodes.head, [500]);
    touch('touchmove', nodes.head, [700]);
    touch('touchcancel', nodes.head, []);
    expect(calls.settle).toHaveBeenCalledTimes(2);
    expect(calls.close).not.toHaveBeenCalled();
  });

  it('takes a small move for a tap', () => {
    start();
    touch('touchstart', nodes.head, [500]);
    touch('touchmove', nodes.head, [504]);
    touch('touchend', nodes.head, []);

    expect(calls.move).not.toHaveBeenCalled();
    expect(calls.settle).not.toHaveBeenCalled();
  });
});
