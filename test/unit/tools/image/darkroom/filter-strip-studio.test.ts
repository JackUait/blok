import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFilterStrip, type FilterStrip, type FilterStripOptions } from '../../../../../src/tools/image/darkroom/filter-strip';

describe('createFilterStrip in the studio panel', () => {
  let strip: FilterStrip;
  let onPreview: ReturnType<typeof vi.fn<(p: string | null) => void>>;
  let onSelect: ReturnType<typeof vi.fn<(p: string) => void>>;

  const make = (over: Partial<FilterStripOptions> = {}): FilterStrip => {
    strip = createFilterStrip({
      url: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
      value: 'none',
      strength: 100,
      onSelect,
      onPreview,
      onStrengthInput: vi.fn<(s: number) => void>(),
      onStrengthCommit: vi.fn<(s: number) => void>(),
      ...over,
    });
    document.body.append(strip.el, strip.strength);

    return strip;
  };
  const chip = (p: string): HTMLElement => {
    const el = strip.el.querySelector<HTMLElement>(`[data-preset="${p}"]`);

    if (el === null) throw new Error(`no look ${p}`);

    return el;
  };
  const tab = (family: string): HTMLElement => {
    const el = strip.el.querySelector<HTMLElement>(`[role="tab"][data-mode="${family}"]`);

    if (el === null) throw new Error(`no family ${family}`);

    return el;
  };
  const visible = (): string[] => Array.from(strip.el.querySelectorAll<HTMLElement>('[data-preset]'))
    .filter((c) => !c.hidden).map((c) => c.getAttribute('data-preset') ?? '');

  beforeEach(() => {
    vi.clearAllMocks();
    onPreview = vi.fn<(p: string | null) => void>();
    onSelect = vi.fn<(p: string) => void>();
  });

  afterEach(() => {
    strip.destroy();
    strip.el.remove();
    strip.strength.remove();
    vi.restoreAllMocks();
  });

  it('shows Original first, then the open family, with no divider between them', () => {
    make();

    expect(visible()).toEqual(['none', 'vivid', 'vivid-warm', 'vivid-cool', 'chrome', 'lomo']);
    expect(strip.el.querySelector('[data-role="filter-divider"]')).toBeNull();
  });

  it('keeps Original first in every family', () => {
    make();

    tab('bw').click();

    expect(visible()).toEqual(['none', 'mono', 'silvertone', 'noir', 'high-key']);
  });

  it('names a look by what sets it apart inside its family, and keeps the full name for a screen reader', () => {
    make();

    expect(chip('vivid-warm').textContent).toBe('Warm');
    expect(chip('vivid-warm').getAttribute('aria-label')).toBe('Vivid Warm');
    expect(chip('vivid').textContent).toBe('Vivid');
    tab('dramatic').click();
    expect(chip('dramatic-cool').textContent).toBe('Cool');
    expect(chip('dramatic-cool').getAttribute('aria-label')).toBe('Dramatic Cool');
  });

  it('the family words are short enough for one row: Tone, not Warm & Cool', () => {
    make();

    expect(tab('tone').textContent).toBe('Tone');
    expect(tab('bw').textContent).toBe('B&W');
  });

  it('hands out the strength slider for the heading row instead of drawing it under the looks', () => {
    make();

    expect(strip.el.contains(strip.strength)).toBe(false);
    expect(strip.strength.classList.contains('blok-darkroom__dial-box--inline')).toBe(true);
    expect(strip.strength.querySelector('[role="slider"]')?.getAttribute('aria-label')).toBe('Strength');
  });

  it('strength is not there on Original and shows as a percent once a look is on', () => {
    make();
    expect(strip.strength.hidden).toBe(true);

    chip('vivid').click();

    expect(strip.strength.hidden).toBe(false);
    expect(strip.strength.querySelector('[data-role="dial-value"]')?.textContent).toBe('100%');
  });

  it('full strength is the rest value, so 100% is not marked as set', () => {
    make({ value: 'vivid', strength: 100 });

    expect(strip.strength.querySelector('[data-role="dial-value"]')?.hasAttribute('data-set')).toBe(false);
  });

  it('pointing at a look previews it and leaving ends the preview', () => {
    make();

    chip('lomo').dispatchEvent(new PointerEvent('pointerenter'));
    expect(onPreview).toHaveBeenLastCalledWith('lomo');
    chip('lomo').dispatchEvent(new PointerEvent('pointerleave'));
    expect(onPreview).toHaveBeenLastCalledWith(null);
  });

  it('pointing at Original previews the picture with no look', () => {
    make({ value: 'vivid' });

    chip('none').dispatchEvent(new PointerEvent('pointerenter'));

    expect(onPreview).toHaveBeenLastCalledWith('none');
  });

  it('a touch does not preview: there is no hover to leave', () => {
    make();

    chip('lomo').dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'touch' }));

    expect(onPreview).not.toHaveBeenCalled();
  });

  it('choosing a look ends the preview before it reports the choice', () => {
    make();
    const order: string[] = [];

    onPreview.mockImplementation((p) => { order.push(`preview:${String(p)}`); });
    onSelect.mockImplementation((p) => { order.push(`select:${p}`); });
    chip('lomo').dispatchEvent(new PointerEvent('pointerenter'));
    chip('lomo').click();

    expect(order).toEqual(['preview:lomo', 'preview:null', 'select:lomo']);
  });

  it('switching family ends a preview, since the look under the pointer is gone', () => {
    make();

    chip('lomo').dispatchEvent(new PointerEvent('pointerenter'));
    tab('soft').click();

    expect(onPreview).toHaveBeenLastCalledWith(null);
  });
});
