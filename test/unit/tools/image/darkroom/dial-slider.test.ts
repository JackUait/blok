import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDial, type Dial, type DialOptions } from '../../../../../src/tools/image/darkroom/dial';

const pointer = (el: Element, type: string, init: PointerEventInit = {}): void => {
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, ...init }));
};

describe('createDial as a slider', () => {
  let dial: Dial;
  let onInput: ReturnType<typeof vi.fn<(v: number) => void>>;
  let onCommit: ReturnType<typeof vi.fn<(v: number) => void>>;

  const make = (over: Partial<DialOptions> = {}): Dial => {
    dial = createDial({ min: -100, max: 100, value: 0, label: 'Brightness', valueText: String, onInput, onCommit, ...over });
    document.body.appendChild(dial.box);

    return dial;
  };
  const part = (role: string): HTMLElement => {
    const el = dial.box.querySelector<HTMLElement>(`[data-role="${role}"]`);

    if (el === null) throw new Error(`no ${role}`);

    return el;
  };
  /** A 200px track starting at x = 100. */
  const sized = (): HTMLElement => {
    const track = part('dial-track');

    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 200, 16));

    return track;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    onInput = vi.fn<(v: number) => void>();
    onCommit = vi.fn<(v: number) => void>();
  });

  afterEach(() => {
    dial.destroy();
    dial.box.remove();
    vi.restoreAllMocks();
  });

  it('shows its name and its value in one row above the track', () => {
    make({ value: 15 });

    expect(part('dial-name').textContent).toBe('Brightness');
    expect(part('dial-value').textContent).toBe('+15');
  });

  it('adds the unit to the shown value', () => {
    make({ min: -45, max: 45, value: -3, unit: '°' });

    expect(part('dial-value').textContent).toBe('−3°');
  });

  it('marks the value as set only while it is off its rest value', () => {
    make({ value: 0 });
    expect(part('dial-value').hasAttribute('data-set')).toBe(false);
    dial.set(4);
    expect(part('dial-value').hasAttribute('data-set')).toBe(true);
  });

  it('a strength slider rests at full, so 100 is not marked as set', () => {
    make({ min: 0, max: 100, value: 100, resetTo: 100 });

    expect(part('dial-value').hasAttribute('data-set')).toBe(false);
  });

  it('puts the thumb at the value along the track', () => {
    make({ value: 50 });

    expect(part('dial-thumb').style.left).toBe('75%');
  });

  it('a range through zero has a notch at zero and fills from the notch edge to the thumb', () => {
    make({ value: 50 });

    expect(part('dial-zero').style.left).toBe('50%');
    expect(part('dial-fill').style.left).toBe('calc(50% + 1px)');
    expect(part('dial-fill').style.width).toBe('calc(25% - 1px)');
  });

  it('below zero the fill runs from the thumb up to the notch edge', () => {
    make({ value: -50 });

    expect(part('dial-fill').style.left).toBe('25%');
    expect(part('dial-fill').style.width).toBe('calc(25% - 1px)');
  });

  it('a range from zero has no notch and fills from the very start of the rail', () => {
    make({ min: 0, max: 100, value: 60 });

    expect(dial.box.querySelector('[data-role="dial-zero"]')).toBeNull();
    expect(part('dial-fill').style.left).toBe('-7px');
    expect(part('dial-fill').style.width).toBe('calc(60% + 7px)');
  });

  it('a press on the track moves the value to that point and a release commits once', () => {
    make();
    const track = sized();

    pointer(track, 'pointerdown', { clientX: 250 });
    expect(onInput).toHaveBeenLastCalledWith(50);
    pointer(track, 'pointermove', { clientX: 280 });
    expect(onInput).toHaveBeenLastCalledWith(80);
    expect(onCommit).not.toHaveBeenCalled();
    pointer(track, 'pointerup', { clientX: 280 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(80);
  });

  it('is marked held while the pointer is down, so the thumb can swell', () => {
    make();
    const track = sized();

    pointer(track, 'pointerdown', { clientX: 250 });
    expect(dial.el.hasAttribute('data-held')).toBe(true);
    pointer(track, 'pointerup', { clientX: 250 });
    expect(dial.el.hasAttribute('data-held')).toBe(false);
  });

  it('catches at zero when the pointer is within 1.2% of the range of it', () => {
    make({ value: 40 });
    const track = sized();

    pointer(track, 'pointerdown', { clientX: 202 });
    expect(onInput).toHaveBeenLastCalledWith(0);
    pointer(track, 'pointermove', { clientX: 203 });
    expect(onInput).toHaveBeenLastCalledWith(3);
  });

  it('a drag stays inside the range past either end of the track', () => {
    make();
    const track = sized();

    pointer(track, 'pointerdown', { clientX: 900 });
    expect(onInput).toHaveBeenLastCalledWith(100);
    pointer(track, 'pointermove', { clientX: -50 });
    expect(onInput).toHaveBeenLastCalledWith(-100);
  });

  it('a range that ends below zero has no zero to catch at', () => {
    make({ min: -100, max: -1, value: -50 });
    const track = sized();

    pointer(track, 'pointerdown', { clientX: 900 });

    expect(onInput).toHaveBeenLastCalledWith(-1);
    expect(dial.box.querySelector('[data-role="dial-zero"]')).toBeNull();
  });

  it('with shiftSnap, a Shift drag lands on whole multiples of it', () => {
    make({ min: -45, max: 45, shiftSnap: 15 });
    const track = sized();

    pointer(track, 'pointerdown', { clientX: 200 });
    pointer(track, 'pointermove', { clientX: 240, shiftKey: true });
    expect(onInput).toHaveBeenLastCalledWith(15);
  });

  it('a press on the name or the number does not move the value', () => {
    make();
    sized();

    pointer(part('dial-name'), 'pointerdown', { clientX: 250 });
    pointer(part('dial-value'), 'pointerdown', { clientX: 250 });
    expect(onInput).not.toHaveBeenCalled();
  });

  it('inline puts name, track and value on one line for a heading row', () => {
    make({ inline: true });

    expect(dial.box.classList.contains('blok-darkroom__dial-box--inline')).toBe(true);
  });
});
