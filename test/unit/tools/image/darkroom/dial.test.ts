import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDial, type Dial, type DialOptions } from '../../../../../src/tools/image/darkroom/dial';

const key = (el: HTMLElement, k: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });

  el.dispatchEvent(e);

  return e;
};

const pointer = (el: Element, type: string, init: PointerEventInit = {}): void => {
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, ...init }));
};

describe('createDial', () => {
  let dial: Dial;
  let onInput: ReturnType<typeof vi.fn<(v: number) => void>>;
  let onCommit: ReturnType<typeof vi.fn<(v: number) => void>>;

  const make = (over: Partial<DialOptions> = {}): Dial => {
    dial = createDial({
      min: -45,
      max: 45,
      value: 0,
      label: 'Straighten',
      valueText: (v) => `${v} degrees`,
      onInput,
      onCommit,
      ...over,
    });
    document.body.appendChild(dial.box);

    return dial;
  };

  const part = (role: string): HTMLElement => {
    const el = dial.el.querySelector<HTMLElement>(`[data-role="${role}"]`);

    if (el === null) throw new Error(`no ${role}`);

    return el;
  };

  /** A 200px track starting at x = 100: with the −45..45 range, x = 200 is 0 and 20px is 9 units. */
  const sized = (): HTMLElement => {
    const track = part('dial-track');

    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 200, 16));

    return track;
  };

  const shown = (): string => part('dial-value').textContent ?? '';

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    onInput = vi.fn<(v: number) => void>();
    onCommit = vi.fn<(v: number) => void>();
  });

  afterEach(() => {
    dial.destroy();
    dial.box.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is a focusable slider with its range, value and name', () => {
    make({ value: 10 });

    expect(dial.el.getAttribute('role')).toBe('slider');
    expect(dial.el.getAttribute('tabindex')).toBe('0');
    expect(dial.el.getAttribute('aria-label')).toBe('Straighten');
    expect(dial.el.getAttribute('aria-valuemin')).toBe('-45');
    expect(dial.el.getAttribute('aria-valuemax')).toBe('45');
    expect(dial.el.getAttribute('aria-valuenow')).toBe('10');
    expect(dial.el.getAttribute('aria-valuetext')).toBe('10 degrees');
    expect(dial.el.getAttribute('aria-orientation')).toBe('horizontal');
  });

  it('arrows step by one, Shift steps by five, and each change is reported', () => {
    make();

    key(dial.el, 'ArrowRight');
    expect(onInput).toHaveBeenLastCalledWith(1);
    key(dial.el, 'ArrowUp');
    expect(onInput).toHaveBeenLastCalledWith(2);
    key(dial.el, 'ArrowLeft', { shiftKey: true });
    expect(onInput).toHaveBeenLastCalledWith(-3);
    key(dial.el, 'ArrowDown');
    expect(onInput).toHaveBeenLastCalledWith(-4);
    expect(dial.el.getAttribute('aria-valuenow')).toBe('-4');
    expect(dial.el.getAttribute('aria-valuetext')).toBe('-4 degrees');
  });

  it('PageUp and PageDown take the big step; custom steps are honoured', () => {
    make({ step: 2, bigStep: 10 });

    key(dial.el, 'PageUp');
    expect(onInput).toHaveBeenLastCalledWith(10);
    key(dial.el, 'PageDown');
    key(dial.el, 'PageDown');
    expect(onInput).toHaveBeenLastCalledWith(-10);
    key(dial.el, 'ArrowRight');
    expect(onInput).toHaveBeenLastCalledWith(-8);
  });

  it('Home returns to zero, clamped into the range; End does nothing', () => {
    make({ value: 30 });
    key(dial.el, 'Home');
    expect(onInput).toHaveBeenLastCalledWith(0);
    dial.destroy();
    dial.box.remove();

    make({ min: 10, max: 50, value: 30 });
    key(dial.el, 'Home');
    expect(onInput).toHaveBeenLastCalledWith(10);
    onInput.mockClear();
    const end = key(dial.el, 'End');

    expect(onInput).not.toHaveBeenCalled();
    expect(end.defaultPrevented).toBe(false);
  });

  it('stays inside the range and reports nothing at an edge', () => {
    make({ value: 44 });

    key(dial.el, 'ArrowRight', { shiftKey: true });
    expect(onInput).toHaveBeenLastCalledWith(45);
    onInput.mockClear();
    key(dial.el, 'ArrowRight');
    expect(onInput).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('a key burst commits once, 250 ms after the last key', () => {
    make();

    key(dial.el, 'ArrowRight');
    vi.advanceTimersByTime(200);
    key(dial.el, 'ArrowRight');
    vi.advanceTimersByTime(249);
    expect(onCommit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(2);
  });

  it('handled keys stop the page from scrolling', () => {
    make();

    expect(key(dial.el, 'ArrowLeft').defaultPrevented).toBe(true);
    expect(key(dial.el, 'PageUp').defaultPrevented).toBe(true);
  });

  it('flush() commits a pending key burst now, and only once', () => {
    make();

    key(dial.el, 'ArrowRight');
    dial.flush();
    expect(onCommit).toHaveBeenCalledWith(1);
    vi.advanceTimersByTime(1000);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('set() moves the dial silently and drops a pending key commit', () => {
    make();

    key(dial.el, 'ArrowRight');
    onInput.mockClear();
    dial.set(-9);
    vi.advanceTimersByTime(1000);
    expect(onCommit).not.toHaveBeenCalled();
    expect(onInput).not.toHaveBeenCalled();
    expect(dial.el.getAttribute('aria-valuenow')).toBe('-9');
    expect(part('dial-thumb').style.left).toBe('40%');
  });

  it('the number shows a plus above zero, a minus below, and a bare 0 at zero', () => {
    make({ value: 7 });

    expect(shown()).toBe('+7');
    dial.set(-3);
    expect(shown()).toBe('−3');
    dial.set(0);
    expect(shown()).toBe('0');
  });

  it('shows a plain number when the range has no negatives, so a strength reads 60, not +60', () => {
    make({ min: 0, max: 100, value: 60 });

    expect(shown()).toBe('60');
    dial.configure({ min: -45, max: 45, value: 5, label: 'Straighten', valueText: String });
    expect(shown()).toBe('+5');
  });

  it('a press on the track captures the pointer and focuses the slider', () => {
    make();
    const capture = vi.fn();

    dial.el.setPointerCapture = capture;
    pointer(sized(), 'pointerdown', { clientX: 220, pointerType: 'mouse', button: 0 });

    expect(capture).toHaveBeenCalledWith(1);
    expect(dial.el).toHaveFocus();
  });

  it('with shiftSnap, a Shift drag rounds to the nearest multiple and stays in range; without Shift it moves freely', () => {
    make({ shiftSnap: 15 });
    const track = sized();

    pointer(track, 'pointerdown', { clientX: 200 });
    pointer(track, 'pointermove', { clientX: 260, shiftKey: true });
    expect(onInput).toHaveBeenLastCalledWith(30);
    pointer(track, 'pointermove', { clientX: 0, shiftKey: true });
    expect(onInput).toHaveBeenLastCalledWith(-45);
    pointer(track, 'pointermove', { clientX: 240 });
    expect(onInput).toHaveBeenLastCalledWith(18);
  });

  it('a Shift drag snaps to the grid, not to steps from where it started', () => {
    make({ value: 7, shiftSnap: 15 });

    pointer(sized(), 'pointerdown', { clientX: 220, shiftKey: true });
    expect(onInput).toHaveBeenLastCalledWith(15);
  });

  it('without shiftSnap, Shift does not change a drag', () => {
    make();

    pointer(sized(), 'pointerdown', { clientX: 240, shiftKey: true });
    expect(onInput).toHaveBeenLastCalledWith(18);
  });

  it('the catch at zero never leaves a range that excludes zero', () => {
    make({ min: 0.5, max: 10, value: 5, step: 0.1 });

    pointer(sized(), 'pointerdown', { clientX: 100 });
    expect(onInput).toHaveBeenLastCalledWith(0.5);
  });

  it('a cancelled drag still commits', () => {
    make();
    const track = sized();

    pointer(track, 'pointerdown', { clientX: 220 });
    pointer(track, 'pointermove', { clientX: 240 });
    pointer(track, 'pointercancel', {});
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(18);
    pointer(track, 'pointermove', { clientX: 280 });
    expect(onInput).toHaveBeenLastCalledWith(18);
  });

  it('a press where the thumb already is commits nothing', () => {
    make();
    const track = sized();

    pointer(track, 'pointerdown', { clientX: 200 });
    pointer(track, 'pointerup', { clientX: 200 });
    expect(onInput).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('a pending key commit lands before a drag starts', () => {
    make();
    const track = sized();

    key(dial.el, 'ArrowRight');
    pointer(track, 'pointerdown', { clientX: 220 });
    expect(onCommit).toHaveBeenCalledWith(1);
    pointer(track, 'pointerup', { clientX: 220 });
    vi.advanceTimersByTime(1000);
    expect(onCommit.mock.calls).toEqual([[1], [9]]);
  });

  it('ignores a right click and a second finger', () => {
    make();
    const track = sized();

    pointer(track, 'pointerdown', { clientX: 240, pointerType: 'mouse', button: 2 });
    pointer(track, 'pointermove', { clientX: 280 });
    expect(onInput).not.toHaveBeenCalled();

    pointer(track, 'pointerdown', { clientX: 200, pointerType: 'touch' });
    pointer(track, 'pointerdown', { clientX: 280, pointerType: 'touch', pointerId: 2 });
    pointer(track, 'pointermove', { clientX: 300, pointerId: 2 });
    expect(onInput).not.toHaveBeenCalled();
    pointer(track, 'pointermove', { clientX: 220 });
    expect(onInput).toHaveBeenLastCalledWith(9);
  });

  it('configure() swaps range, name and value on the same element without callbacks', () => {
    make({ min: 0, max: 100, value: 60 });
    const el = dial.el;

    expect(el.querySelector('[data-role="dial-zero"]')).toBeNull();
    dial.configure({ min: -100, max: 100, value: 40, label: 'Contrast', valueText: (v) => `${v}%` });
    expect(dial.el).toBe(el);
    expect(el.getAttribute('aria-valuemin')).toBe('-100');
    expect(el.getAttribute('aria-valuemax')).toBe('100');
    expect(el.getAttribute('aria-valuenow')).toBe('40');
    expect(el.getAttribute('aria-valuetext')).toBe('40%');
    expect(el.getAttribute('aria-label')).toBe('Contrast');
    expect(part('dial-name').textContent).toBe('Contrast');
    expect(part('dial-thumb').style.left).toBe('70%');
    // The new range goes through zero, so the track gains its notch.
    expect(part('dial-zero').style.left).toBe('50%');
    expect(onInput).not.toHaveBeenCalled();
  });

  it('configure() commits a pending key burst under the old setup first', () => {
    make();

    key(dial.el, 'ArrowRight');
    dial.configure({ min: -100, max: 100, value: 0, label: 'Contrast', valueText: String });
    expect(onCommit).toHaveBeenCalledWith(1);
    vi.advanceTimersByTime(1000);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('destroy() drops timers and listeners', () => {
    make();
    const track = sized();

    key(dial.el, 'ArrowRight');
    dial.destroy();
    vi.advanceTimersByTime(1000);
    expect(onCommit).not.toHaveBeenCalled();
    onInput.mockClear();
    key(dial.el, 'ArrowRight');
    pointer(track, 'pointerdown', { clientX: 240 });
    pointer(track, 'pointermove', { clientX: 280 });
    expect(onInput).not.toHaveBeenCalled();
  });

  it('a double-click returns to resetTo when set, so a strength dial goes back to full, not off', () => {
    make({ min: 0, max: 100, value: 40, resetTo: 100 });

    dial.el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

    expect(dial.el.getAttribute('aria-valuenow')).toBe('100');
    expect(onCommit).toHaveBeenCalledWith(100);
  });

  it('a double-click on the dial resets to 0 and commits once, at once', () => {
    make({ value: -7 });

    dial.el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

    expect(dial.el.getAttribute('aria-valuenow')).toBe('0');
    expect(onInput).toHaveBeenLastCalledWith(0);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(0);
  });

  it('a double-click lands a pending key commit first, so the reset is its own step', () => {
    make();

    key(dial.el, 'ArrowRight');
    dial.el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    vi.advanceTimersByTime(1000);

    expect(onCommit.mock.calls).toEqual([[1], [0]]);
  });

  it('a double-click at 0 does nothing', () => {
    make();

    dial.el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

    expect(onInput).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
  });
});


describe('createDial typed value', () => {
  let dial: Dial;
  let onInput: ReturnType<typeof vi.fn<(v: number) => void>>;
  let onCommit: ReturnType<typeof vi.fn<(v: number) => void>>;

  const make = (over: Partial<DialOptions> = {}): Dial => {
    dial = createDial({
      min: -45, max: 45, value: 0, label: 'Straighten', valueText: (v) => `${v} degrees`, onInput, onCommit, ...over,
    });
    document.body.appendChild(dial.box);

    return dial;
  };

  const valueEl = (): HTMLElement => {
    const el = dial.el.querySelector<HTMLElement>('[data-role="dial-value"]');

    if (el === null) throw new Error('no value');

    return el;
  };

  const field = (): HTMLInputElement | null => dial.box.querySelector<HTMLInputElement>('input[data-role="dial-input"]');

  const typeAndSubmit = (text: string, submit = 'Enter'): KeyboardEvent => {
    const input = field();

    if (input === null) throw new Error('no field');
    input.value = text;

    return key(input, submit);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    onInput = vi.fn<(v: number) => void>();
    onCommit = vi.fn<(v: number) => void>();
  });

  afterEach(() => {
    dial.destroy();
    dial.box.remove();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('a click on the number opens a focused field named like the dial, holding the value', () => {
    make({ value: 7 });
    valueEl().click();
    const input = field();

    expect(input).not.toBeNull();
    expect(input?.getAttribute('aria-label')).toBe('Straighten');
    expect(input?.value).toBe('7');
    expect(input).toHaveFocus();
    // A text field may not sit inside a slider.
    expect(dial.el.contains(input)).toBe(false);
  });

  it('Enter applies the typed value as one commit, closes the field and keeps Enter from reaching Done', () => {
    make();
    const outer = vi.fn();

    document.body.addEventListener('keydown', outer);
    valueEl().click();
    typeAndSubmit('12');

    expect(onInput).toHaveBeenCalledWith(12);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(12);
    expect(dial.el.getAttribute('aria-valuenow')).toBe('12');
    expect(field()).toBeNull();
    expect(dial.el).toHaveFocus();
    expect(outer).not.toHaveBeenCalled();
    document.body.removeEventListener('keydown', outer);
  });

  it('clamps to the range and reads a typographic minus or a plus sign', () => {
    make();
    valueEl().click();
    typeAndSubmit('99');
    expect(dial.el.getAttribute('aria-valuenow')).toBe('45');
    valueEl().click();
    typeAndSubmit('−7');
    expect(dial.el.getAttribute('aria-valuenow')).toBe('-7');
    valueEl().click();
    typeAndSubmit('+3');
    expect(dial.el.getAttribute('aria-valuenow')).toBe('3');
  });

  it('text that is not a number changes nothing', () => {
    make({ value: 4 });
    valueEl().click();
    typeAndSubmit('abc');

    expect(onCommit).not.toHaveBeenCalled();
    expect(dial.el.getAttribute('aria-valuenow')).toBe('4');
    expect(field()).toBeNull();
  });

  it('Escape cancels the edit only: the dialog under it stays open', async () => {
    const { registerLayer } = await import('../../../../../src/components/utils/dismissable-layer');
    const dialogDismiss = vi.fn();
    const unregister = registerLayer({ element: document.body, onDismiss: dialogDismiss });

    make({ value: 4 });
    valueEl().click();
    const input = field();

    if (input === null) throw new Error('no field');
    input.value = '20';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    expect(dialogDismiss).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
    expect(dial.el.getAttribute('aria-valuenow')).toBe('4');
    expect(field()).toBeNull();
    unregister();
  });

  it('leaving the field applies it', () => {
    make();
    valueEl().click();
    const input = field();

    if (input === null) throw new Error('no field');
    input.value = '-9';
    input.dispatchEvent(new FocusEvent('blur'));

    expect(onCommit).toHaveBeenCalledWith(-9);
    expect(field()).toBeNull();
  });

  it('typing a digit on the focused dial opens the field with that digit', () => {
    make();
    dial.el.focus();
    key(dial.el, '3');

    expect(field()?.value).toBe('3');
    expect(field()).toHaveFocus();
  });

  it('a press on the number does not start a drag', () => {
    make();
    pointer(valueEl(), 'pointerdown', { clientX: 100, button: 0, pointerType: 'mouse' });
    pointer(dial.el, 'pointermove', { clientX: 40 });

    expect(onInput).not.toHaveBeenCalled();
  });
});
