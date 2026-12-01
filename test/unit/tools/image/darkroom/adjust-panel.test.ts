import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImageAdjust } from '../../../../../types/tools/image';
import type { I18nInstance } from '../../../../../src/components/utils/tools';
import { createAdjustPanel } from '../../../../../src/tools/image/darkroom/adjust-panel';

type Adjust = Required<ImageAdjust>;

const LABELS: Record<string, string> = {
  'tools.image.adjustTools': 'Adjustments',
  'tools.image.adjustBrightness': 'Brightness',
  'tools.image.adjustContrast': 'Contrast',
  'tools.image.adjustSaturation': 'Saturation',
};

const i18n: I18nInstance = {
  has: (k) => k in LABELS,
  t: (k) => LABELS[k] ?? k,
};

const ZERO: Adjust = { brightness: 0, contrast: 0, saturation: 0 };

const key = (el: Element, k: string): void => {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
};

describe('createAdjustPanel', () => {
  let onInput: ReturnType<typeof vi.fn<(a: Adjust) => void>>;
  let onCommit: ReturnType<typeof vi.fn<(a: Adjust) => void>>;
  let panel: ReturnType<typeof createAdjustPanel>;

  const make = (value: Adjust = ZERO): ReturnType<typeof createAdjustPanel> => {
    panel = createAdjustPanel({ i18n, value, onInput, onCommit });
    document.body.appendChild(panel.el);

    return panel;
  };

  const slider = (tool: string): HTMLElement => {
    const el = panel.el.querySelector<HTMLElement>(`[data-tool="${tool}"] [role="slider"]`);

    if (el === null) throw new Error(`no slider ${tool}`);

    return el;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    onInput = vi.fn<(a: Adjust) => void>();
    onCommit = vi.fn<(a: Adjust) => void>();
  });

  afterEach(() => {
    panel.destroy();
    panel.el.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows all three sliders at once, in order, each named and at its value', () => {
    make({ brightness: 15, contrast: 80, saturation: -25 });
    const sliders = Array.from(panel.el.querySelectorAll<HTMLElement>('[role="slider"]'));

    expect(sliders.map((s) => s.getAttribute('aria-label'))).toEqual(['Brightness', 'Contrast', 'Saturation']);
    expect(sliders.map((s) => s.getAttribute('aria-valuenow'))).toEqual(['15', '80', '-25']);
    expect(sliders.map((s) => `${s.getAttribute('aria-valuemin')}..${s.getAttribute('aria-valuemax')}`)).toEqual(['-100..100', '-100..100', '-100..100']);
  });

  it('is one named group', () => {
    make();

    expect(panel.el.getAttribute('role')).toBe('group');
    expect(panel.el.getAttribute('aria-label')).toBe('Adjustments');
  });

  it('has no tool chips and no per-tool reset buttons', () => {
    make({ brightness: 15, contrast: 0, saturation: 0 });

    expect(panel.el.querySelector('[role="radio"]')).toBeNull();
    expect(panel.el.querySelector('button')).toBeNull();
  });

  it('a key on one slider reports the whole adjustment with only that value changed', () => {
    make({ brightness: 5, contrast: 0, saturation: 0 });

    key(slider('contrast'), 'ArrowRight');

    expect(onInput).toHaveBeenLastCalledWith({ brightness: 5, contrast: 1, saturation: 0 });
  });

  it('a key burst commits once after 250 ms, with every slider\'s value', () => {
    make();

    key(slider('saturation'), 'ArrowLeft');
    key(slider('saturation'), 'ArrowLeft');
    expect(onCommit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(250);

    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith({ brightness: 0, contrast: 0, saturation: -2 });
  });

  it('a double-click on a slider resets that value only', () => {
    make({ brightness: 15, contrast: 80, saturation: 0 });

    slider('contrast').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

    expect(onCommit).toHaveBeenLastCalledWith({ brightness: 15, contrast: 0, saturation: 0 });
  });

  it('set() moves every slider silently', () => {
    make();

    panel.set({ brightness: 1, contrast: 2, saturation: 3 });

    expect(['brightness', 'contrast', 'saturation'].map((t) => slider(t).getAttribute('aria-valuenow'))).toEqual(['1', '2', '3']);
    expect(onInput).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('set() drops a pending key commit', () => {
    make();

    key(slider('brightness'), 'ArrowRight');
    panel.set(ZERO);
    vi.advanceTimersByTime(250);

    expect(onCommit).not.toHaveBeenCalled();
  });

  it('flush() commits pending key bursts on every slider now', () => {
    make();

    key(slider('brightness'), 'ArrowRight');
    key(slider('saturation'), 'ArrowRight');
    panel.flush();

    expect(onCommit).toHaveBeenLastCalledWith({ brightness: 1, contrast: 0, saturation: 1 });
    vi.advanceTimersByTime(250);
    expect(onCommit).toHaveBeenCalledTimes(2);
  });

  it('the caller\'s value object is never mutated', () => {
    const value: Adjust = { ...ZERO };

    make(value);
    key(slider('brightness'), 'ArrowRight');

    expect(value).toEqual(ZERO);
  });
});
