import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDarkroom, type OpenDarkroomOptions } from '../../../../../src/tools/image/darkroom';
import { fitFrame } from '../../../../../src/tools/image/darkroom/camera';
import { freeCornersPath } from '../../../../../src/tools/image/darkroom/shape-glyph';
import { resolveFilters } from '../../../../../src/tools/image/adjust';
import { fakeFrameClock } from '../../../helpers/fake-frame-clock';
import { cssValue } from '../../../helpers/css-value';
import { renderPopovers } from '../../../helpers/render-popovers';

// jsdom lacks the Popover API that promoteToTopLayer calls.
const stubPopover = (): void => {
  renderPopovers();
  if (!('popover' in HTMLElement.prototype)) {
    Object.defineProperty(HTMLElement.prototype, 'popover', {
      configurable: true,
      get(this: HTMLElement) { return this.getAttribute('popover'); },
      set(this: HTMLElement, v: string) { this.setAttribute('popover', v); },
    });
  }
  const proto = HTMLElement.prototype as unknown as { showPopover?: () => void; hidePopover?: () => void };

  if (typeof proto.showPopover !== 'function') {
    proto.showPopover = function showPopover() {};
    proto.hidePopover = function hidePopover() {};
  }
};

const closers: Array<() => void> = [];

const open = (over: Partial<OpenDarkroomOptions> = {}) => {
  const { clock, advance } = fakeFrameClock();
  const onApply = vi.fn();
  const onCancel = vi.fn();
  const close = openDarkroom({ url: 'x.png', onApply, onCancel, clock, ...over });

  closers.push(close);
  const photo = document.querySelector<HTMLImageElement>('[data-role="darkroom-photo"]');

  if (!photo) throw new Error('no photo');
  Object.defineProperty(photo, 'naturalWidth', { configurable: true, get: () => 800 });
  Object.defineProperty(photo, 'naturalHeight', { configurable: true, get: () => 534 });
  photo.dispatchEvent(new Event('load'));
  advance(3000);

  return { onApply, onCancel, advance, photo };
};

const one = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T => {
  const el = root.querySelector<T>(selector);

  if (!el) throw new Error(`no ${selector}`);

  return el;
};
const section = (key: string): HTMLElement => one(`[data-section="${key}"]`);
const mode = (): string | null => one('.blok-darkroom__surface').getAttribute('data-mode');
const press = (el: Element): void => { el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 })); };
const texts = (root: ParentNode, selector: string): string[] =>
  Array.from(root.querySelectorAll(selector)).map((n) => n.textContent ?? '');

describe('openDarkroom: the studio panel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubPopover();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1200, 800));
  });

  afterEach(() => {
    closers.splice(0).forEach((close) => close());
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('has one side panel and no top bar, mode tabs or help button', () => {
    open();

    expect(document.querySelectorAll('[data-role="darkroom-studio"]')).toHaveLength(1);
    expect(document.querySelector('.blok-darkroom__bar')).toBeNull();
    expect(document.querySelector('[role="tablist"][aria-label="Edit modes"]')).toBeNull();
    expect(document.querySelector('[data-action="shortcuts"]')).toBeNull();
  });

  it('shows Crop, Light, Markup and Looks together, in that order', () => {
    open();

    expect(Array.from(document.querySelectorAll('[data-section]')).map((s) => s.getAttribute('data-section')))
      .toEqual(['crop', 'adjust', 'markup', 'filters']);
    expect(texts(document, '[data-section] > .blok-darkroom__section-head > h3')).toEqual(['Crop', 'Light', 'Markup', 'Looks']);
  });

  it('each section is a group named by its heading', () => {
    open();
    const light = section('adjust');
    const heading = one('h3', light);

    expect(light.getAttribute('role')).toBe('group');
    expect(heading.id).not.toBe('');
    expect(light.getAttribute('aria-labelledby')).toBe(heading.id);
  });

  it('the footer holds Cancel and Reset all on one side and Done on the other', () => {
    open();
    const foot = one('[data-role="studio-foot"]');

    expect(Array.from(foot.querySelectorAll('[data-action]')).map((b) => b.getAttribute('data-action')))
      .toEqual(['cancel', 'reset', 'compare', 'done']);
    expect(one('[data-action="reset"]').textContent).toBe('Reset all');
    expect(one('[data-action="cancel"]').parentElement).toBe(one('[data-action="reset"]').parentElement);
    expect(one('[data-action="done"]').parentElement).not.toBe(one('[data-action="cancel"]').parentElement);
  });

  it('rotate and flip sit in the Crop heading, after its Reset', () => {
    open();
    const acts = one('.blok-darkroom__section-acts', section('crop'));

    expect(Array.from(acts.querySelectorAll('[data-action]')).map((b) => b.getAttribute('data-action')))
      .toEqual(['reset-crop', 'rotate-left', 'flip']);
  });

  it('a section Reset reads Reset and is named for what it resets', () => {
    open();

    expect(one('[data-action="reset-crop"]').textContent).toBe('Reset');
    expect(one('[data-action="reset-crop"]').getAttribute('aria-label')).toBe('Reset crop');
    expect(one('[data-action="reset-adjust"]').textContent).toBe('Reset');
    expect(one('[data-action="reset-adjust"]').getAttribute('aria-label')).toBe('Reset adjustments');
    expect(one('[data-action="reset-markup"]').textContent).toBe('Reset');
    expect(one('[data-action="reset-markup"]').getAttribute('aria-label')).toBe('Clear markup');
  });

  it('the Light and Markup resets sit in their headings', () => {
    open();

    expect(one('.blok-darkroom__section-acts', section('adjust')).contains(one('[data-action="reset-adjust"]'))).toBe(true);
    expect(one('.blok-darkroom__section-acts', section('markup')).contains(one('[data-action="reset-markup"]'))).toBe(true);
  });

  it('Looks has no Reset of its own: the Original tile does that, and Strength takes the heading', () => {
    open();
    const acts = one('.blok-darkroom__section-acts', section('filters'));

    expect(document.querySelector('[data-action="reset-filter"]')).toBeNull();
    expect(acts.querySelector('[role="slider"]')?.getAttribute('aria-label')).toBe('Strength');
  });

  it('each crop shape is a tile with a drawing over its name', () => {
    open();
    const tiles = Array.from(section('crop').querySelectorAll<HTMLElement>('[role="radio"][data-ratio]'));

    expect(tiles).toHaveLength(6);
    for (const tile of tiles) {
      expect(tile.querySelector('svg')).not.toBeNull();
      expect(tile.querySelector('.blok-darkroom__shape-name')?.textContent).not.toBe('');
    }
    expect(texts(section('crop'), '.blok-darkroom__shape-name')).toEqual(['Free', '1:1', '4:3', '16:9', 'Circle', 'Oval']);
  });

  it('the Free drawing takes the shape of the crop frame', () => {
    const { advance } = open();
    const free = (): string | null => one('[data-role="shape-free"]').getAttribute('d');
    // 800 × 534 inside 1200 × 800 less the panel: the frame keeps the photo's aspect.
    const full = free();

    expect(full).toBe(freeCornersPath(800 / 534));
    one<HTMLButtonElement>('[data-ratio="1"]').click();
    advance(3000);

    expect(free()).toBe(freeCornersPath(1));
  });

  it('a portrait ratio stands its drawing up', () => {
    const { advance } = open();

    one<HTMLButtonElement>(`[data-ratio="${String(4 / 3)}"]`).click();
    advance(3000);
    const lying = one(`[data-ratio="${String(4 / 3)}"] rect`).getAttribute('width');

    one('.blok-darkroom__surface').dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }));
    advance(3000);

    expect(lying).toBe('14');
    expect(one(`[data-ratio="${String(4 / 3)}"] rect`).getAttribute('height')).toBe('14');
    expect(one(`[data-ratio="${String(4 / 3)}"] .blok-darkroom__shape-name`).textContent).toBe('3:4');
  });

  it('Straighten is a slider in Crop that reads in degrees', () => {
    open();
    const slider = one('[role="slider"][aria-label="Straighten"]', section('crop'));

    expect(slider.querySelector('[data-role="dial-value"]')?.textContent).toBe('0°');
  });

  it('Light shows its three sliders at once', () => {
    open();

    expect(Array.from(section('adjust').querySelectorAll('[role="slider"]')).map((s) => s.getAttribute('aria-label')))
      .toEqual(['Brightness', 'Contrast', 'Saturation']);
  });

  it('opens in Crop, and the section you press sets what the picture shows', () => {
    open();
    expect(mode()).toBe('crop');

    press(section('adjust'));
    expect(mode()).toBe('adjust');
    press(section('filters'));
    expect(mode()).toBe('filters');
    press(section('markup'));
    expect(mode()).toBe('markup');
    press(section('crop'));
    expect(mode()).toBe('crop');
  });

  it('keyboard focus entering a section does the same', () => {
    open();

    one('[role="slider"][aria-label="Contrast"]').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    expect(mode()).toBe('adjust');
  });

  it('the footer does not change what the picture shows', () => {
    open();
    press(section('adjust'));

    press(one('[data-role="studio-foot"]'));

    expect(mode()).toBe('adjust');
  });

  it('a click on the picture brings the crop frame back from Light or Looks', () => {
    open();
    press(section('filters'));

    one('[data-role="darkroom-stage"]').click();

    expect(mode()).toBe('crop');
  });

  it('a click on the picture stays in Markup, where it draws', () => {
    open();
    press(section('markup'));

    one('[data-role="darkroom-stage"]').click();

    expect(mode()).toBe('markup');
  });

  it('the mode keys still work: A, F and C', () => {
    open();
    const surface = one('.blok-darkroom__surface');
    const key = (k: string): void => { surface.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); };

    key('a');
    expect(mode()).toBe('adjust');
    key('f');
    expect(mode()).toBe('filters');
    key('c');
    expect(mode()).toBe('crop');
  });

  it('the question mark key still opens the shortcut list', () => {
    open();

    one('.blok-darkroom__surface').dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }));

    expect(document.querySelector('[data-role="darkroom-shortcuts"]')).not.toBeNull();
  });

  it('pointing at a look tries it on the picture, and leaving puts the chosen look back', () => {
    const { photo } = open({ initialFilter: 'vivid' });
    const chosen = photo.style.filter;
    const noir = one('[data-preset="noir"]');

    noir.dispatchEvent(new PointerEvent('pointerenter'));
    expect(photo.style.filter).toContain('grayscale');
    noir.dispatchEvent(new PointerEvent('pointerleave'));

    expect(photo.style.filter).toBe(chosen);
  });

  it('a look tried by pointing is never saved', () => {
    const { onApply } = open();

    one('[data-preset="noir"]').dispatchEvent(new PointerEvent('pointerenter'));
    one<HTMLButtonElement>('[data-action="done"]').click();

    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ filter: 'none' }));
  });

  it('the picture sits beside the panel: 36 clear on three sides and 368 on the panel side', () => {
    open();
    const frame = one('[data-role="darkroom-frame"]');
    const f = fitFrame(800 / 534, { w: 1200, h: 800 }, { top: 36, right: 368, bottom: 36, left: 36 });

    // The CSSOM keeps six significant digits of a length.
    expect(parseFloat(frame.style.width)).toBeCloseTo(f.w, 3);
    expect(parseFloat(frame.style.height)).toBeCloseTo(f.h, 3);
    expect(frame.style.transform).toBe(cssValue('transform', `translate(${f.x}px, ${f.y}px)`));
  });

  it('with only Original to offer there is no Looks section', () => {
    open({ filters: resolveFilters([]) });

    expect(document.querySelector('[data-section="filters"]')).toBeNull();
    expect(Array.from(document.querySelectorAll('[data-section]')).map((s) => s.getAttribute('data-section')))
      .toEqual(['crop', 'adjust', 'markup']);
  });

  it('a photo that fails to load leaves only Cancel to use', () => {
    const { clock } = fakeFrameClock();
    const close = openDarkroom({ url: 'broken.png', onApply: vi.fn(), onCancel: vi.fn(), clock });

    closers.push(close);
    one('[data-role="darkroom-photo"]').dispatchEvent(new Event('error'));

    expect(one('[data-role="studio-body"]').hidden).toBe(true);
    expect(one<HTMLButtonElement>('[data-action="done"]').disabled).toBe(true);
    expect(one<HTMLButtonElement>('[data-action="reset"]').disabled).toBe(true);
    expect(one<HTMLButtonElement>('[data-action="cancel"]').disabled).toBe(false);
  });
});

describe('openDarkroom: comparing with the original', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubPopover();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1200, 800));
  });

  afterEach(() => {
    closers.splice(0).forEach((close) => close());
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  const compareBtn = (): HTMLButtonElement => one<HTMLButtonElement>('[data-action="compare"]');
  const line = (): string => one('[data-role="compare-line"]').style.left;

  it('there is nothing to compare on an untouched picture, so the button is not there', () => {
    open();

    expect(compareBtn().hidden).toBe(true);
  });

  it('the button appears once a look is on, and goes when the look is taken off', () => {
    open();

    one<HTMLButtonElement>('[data-preset="vivid"]').click();
    expect(compareBtn().hidden).toBe(false);
    one<HTMLButtonElement>('[data-preset="none"]').click();

    expect(compareBtn().hidden).toBe(true);
  });

  it('a light change or a mark also gives something to compare', () => {
    open({ initialAdjust: { brightness: 10, contrast: 0, saturation: 0 } });

    expect(compareBtn().hidden).toBe(false);
  });

  it('the line lives in the picture, right after the crop frame', () => {
    open();
    const frame = one('[data-role="darkroom-frame"]');

    expect(frame.nextElementSibling).toBe(one('[data-role="compare"]'));
    expect(one('[data-role="compare-grip"]').parentElement).toBe(frame.parentElement);
    expect(one('[data-role="compare-tags"]').parentElement).toBe(frame.parentElement);
  });

  it('pressing the button from Crop shows the finished picture with the line swept to the middle', () => {
    const { advance } = open({ initialFilter: 'noir' });

    compareBtn().click();
    advance(3000);

    expect(mode()).toBe('adjust');
    expect(compareBtn().getAttribute('aria-pressed')).toBe('true');
    expect(one('[data-role="compare"]').hidden).toBe(false);
    expect(line()).toBe('50%');
  });

  it('pressing it again sweeps the line away', () => {
    const { advance } = open({ initialFilter: 'noir' });

    compareBtn().click();
    advance(3000);
    compareBtn().click();
    advance(3000);

    expect(compareBtn().getAttribute('aria-pressed')).toBe('false');
    expect(one('[data-role="compare"]').hidden).toBe(true);
  });

  it('the line sits on the frame and shows the original with the photo\'s own turn', () => {
    const { advance, photo } = open({ initialFilter: 'noir', initialGeometry: { rotation: 0, flipX: false, straighten: 7 } });

    compareBtn().click();
    advance(3000);
    const frame = one('[data-role="darkroom-frame"]');
    const original = one<HTMLImageElement>('[data-role="compare-clip"] img');

    expect(one('[data-role="compare"]').style.width).toBe(frame.style.width);
    expect(one('[data-role="compare"]').style.transform).toBe(frame.style.transform);
    expect(original.style.transform).toBe(photo.style.transform);
    expect(original.style.filter).toBe('');
  });

  it('while comparing, a press on the picture brings the line to the pointer instead of the crop frame', () => {
    const { advance } = open({ initialFilter: 'noir' });
    const stage = one('[data-role="darkroom-stage"]');

    compareBtn().click();
    advance(3000);
    vi.spyOn(one('[data-role="darkroom-frame"]'), 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 400, 300));
    stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 400 }));
    advance(3000);
    expect(line()).toBe('75%');
    expect(one('[data-role="compare-grip"]').hasAttribute('data-held')).toBe(true);
    stage.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: 200 }));
    advance(3000);
    stage.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: 200 }));
    stage.click();

    expect(line()).toBe('25%');
    expect(one('[data-role="compare-grip"]').hasAttribute('data-held')).toBe(false);
    expect(mode()).toBe('adjust');
  });

  it('after the pointer is up, moving it no longer drags the line', () => {
    const { advance } = open({ initialFilter: 'noir' });
    const stage = one('[data-role="darkroom-stage"]');

    compareBtn().click();
    advance(3000);
    vi.spyOn(one('[data-role="darkroom-frame"]'), 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 400, 300));
    stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 400 }));
    stage.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: 400 }));
    stage.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: 150 }));
    advance(3000);

    expect(line()).toBe('75%');
  });

  it('in Markup a press on the picture draws; only the grip drags the line', () => {
    const { advance } = open({ initialFilter: 'noir' });

    compareBtn().click();
    advance(3000);
    press(section('markup'));
    vi.spyOn(one('[data-role="darkroom-frame"]'), 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 400, 300));
    one('[data-role="darkroom-stage"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 400 }));
    advance(3000);
    expect(line()).toBe('50%');
    one('[data-role="compare-grip"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 2, clientX: 180 }));
    advance(3000);

    expect(line()).toBe('20%');
  });

  it('a double-click on the picture puts the line back in the middle', () => {
    const { advance } = open({ initialFilter: 'noir' });
    const stage = one('[data-role="darkroom-stage"]');

    compareBtn().click();
    advance(3000);
    vi.spyOn(one('[data-role="darkroom-frame"]'), 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 400, 300));
    stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 400 }));
    stage.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: 400 }));
    advance(3000);
    stage.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    advance(3000);

    expect(line()).toBe('50%');
  });

  it('when the last edit goes, the comparison goes with it', () => {
    const { advance } = open({ initialFilter: 'noir' });

    compareBtn().click();
    advance(3000);
    one<HTMLButtonElement>('[data-action="reset"]').click();

    expect(compareBtn().hidden).toBe(true);
    expect(compareBtn().getAttribute('aria-pressed')).toBe('false');
    expect(one('[data-role="compare"]').hidden).toBe(true);
  });

  it('comparing is a view: Done saves the same picture with it on', () => {
    const { advance, onApply } = open({ initialFilter: 'noir' });

    compareBtn().click();
    advance(3000);
    one<HTMLButtonElement>('[data-action="done"]').click();

    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ filter: 'noir', crop: null }));
  });
});
