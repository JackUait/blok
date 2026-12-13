import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../contexts/I18nContext';
import { PosterSlider } from './PosterSlider';

vi.mock('./cards/LanguagesCard', () => ({ LanguagesCard: () => <div className="tile nc slide hc hc-big" /> }));

const SLIDE = 988, GAP = 16, VIEW = 1100;

/** jsdom lays nothing out: give the slider the lab's sizes and a scroll area that moves. */
const mount = () => {
  const utils = render(<I18nProvider><PosterSlider /></I18nProvider>);
  const view = utils.container.querySelector<HTMLElement>('.sl-view');
  const track = utils.container.querySelector<HTMLElement>('.sl-track');

  if (!view || !track) throw new Error('no slider');

  const slots = [...track.children];
  let left = 0;
  const scrollTo = vi.fn((to: ScrollToOptions) => { left = to.left ?? 0; fireEvent.scroll(view); });

  Object.defineProperty(view, 'scrollLeft', { configurable: true, get: () => left, set: (value: number) => { left = value; fireEvent.scroll(view); } });
  Object.defineProperty(view, 'scrollWidth', { configurable: true, value: SLIDE * slots.length + GAP * (slots.length - 1) });
  Object.defineProperty(view, 'clientWidth', { configurable: true, value: VIEW });
  Object.defineProperty(view, 'scrollTo', { configurable: true, value: scrollTo });
  Object.defineProperty(view, 'setPointerCapture', { configurable: true, value: vi.fn() });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect(this: Element) {
    const slot = slots.findIndex((s) => s === this || s.contains(this));
    const x = (slot < 0 ? 0 : slot * (SLIDE + GAP)) - left;

    return { left: x, right: x + SLIDE, top: 0, bottom: 540, width: SLIDE, height: 540, x, y: 0, toJSON: () => ({}) };
  });

  // The first paint ran before the sizes above existed: paint again, as a resize would.
  fireEvent.scroll(view);
  act(() => { vi.advanceTimersByTime(200); });
  scrollTo.mockClear();

  return { ...utils, view, track, slots, scrollTo };
};

/** Runs the frame that follows a scroll and the moment the scroll counts as settled. */
const settle = (): void => { act(() => { vi.advanceTimersByTime(200); }); };

const pointer = (type: string, x: number, more: Record<string, unknown> = {}): MouseEvent => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, button: 0 });

  Object.entries({ pointerType: 'mouse', pointerId: 1, ...more }).forEach(([key, value]) => Object.defineProperty(event, key, { value }));

  return event;
};

const current = (): string[] => screen.getAllByRole('button', { current: true }).map((b) => b.getAttribute('aria-label') ?? '');

describe('PosterSlider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    // The setup file's matchMedia is a plain mock, so restoreAllMocks leaves a test's answer in place.
    vi.mocked(window.matchMedia).mockImplementation((query) => ({ matches: false, media: query } as MediaQueryList));
  });

  it('spans the grid and holds three slides, the languages card first', () => {
    const { container, slots } = mount();

    expect(container.firstElementChild).toHaveClass('sl');
    expect(slots).toHaveLength(3);
    expect(slots.every((slot) => slot.classList.contains('sl-slot'))).toBe(true);
    expect(slots[0].firstElementChild).toHaveClass('tile', 'nc', 'slide', 'hc-big');
  });

  it('names one dot per card and marks the first as current', () => {
    const { container } = mount();
    const dots = [...container.querySelectorAll('.sl-dots button')];

    expect(dots.map((d) => d.getAttribute('aria-label'))).toEqual(['Languages', 'Blocks', 'Services']);
    expect(dots.map((d) => d.getAttribute('aria-current'))).toEqual(['true', 'false', 'false']);
    expect(container.querySelector('.sl-dots .sl-pin')).not.toBeNull();
  });

  it('starts with Previous off and Next on', () => {
    mount();

    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
  });

  it('moves one card on Next, smoothly, and stops the last card at the right edge', () => {
    const { scrollTo } = mount();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 1004, behavior: 'smooth' });
    expect(current()).toEqual(['Blocks']);
    expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled();
    settle();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 988 * 3 + 32 - 1100, behavior: 'smooth' });
    expect(current()).toEqual(['Services']);
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('counts a second press from where the first is going', () => {
    const { view, scrollTo } = mount();

    scrollTo.mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(view.scrollLeft).toBe(0);
    expect(current()).toEqual(['Services']);
  });

  it('goes back on Previous', () => {
    const { scrollTo } = mount();

    fireEvent.click(screen.getByRole('button', { name: 'Services' }));
    settle();
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));

    expect(scrollTo).toHaveBeenLastCalledWith({ left: 1004, behavior: 'smooth' });
    expect(current()).toEqual(['Blocks']);
  });

  it('goes to a card when its dot is pressed', () => {
    const { scrollTo } = mount();

    fireEvent.click(screen.getByRole('button', { name: 'Services' }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 1896, behavior: 'smooth' });
    settle();
    fireEvent.click(screen.getByRole('button', { name: 'Languages' }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 0, behavior: 'smooth' });
    expect(current()).toEqual(['Languages']);
  });

  it('moves with the arrow keys and stays inside the cards', () => {
    const { container } = mount();
    const sl = container.querySelector('.sl') as HTMLElement;

    fireEvent.keyDown(screen.getByRole('button', { name: 'Blocks' }), { key: 'ArrowRight' });
    expect(current()).toEqual(['Blocks']);
    fireEvent.keyDown(sl, { key: 'ArrowLeft' });
    expect(current()).toEqual(['Languages']);
    fireEvent.keyDown(sl, { key: 'ArrowLeft' });
    expect(current()).toEqual(['Languages']);
  });

  it('leaves the arrow keys to a text field inside a card', () => {
    const { slots, scrollTo } = mount();
    const field = document.createElement('div'), input = document.createElement('input');

    field.setAttribute('contenteditable', 'true');
    slots[1].append(field, input);
    fireEvent.keyDown(field, { key: 'ArrowRight' });
    fireEvent.keyDown(input, { key: 'ArrowRight' });

    expect(scrollTo).not.toHaveBeenCalled();
    expect(current()).toEqual(['Languages']);
  });

  it('jumps without a glide under reduced motion', () => {
    vi.mocked(window.matchMedia).mockImplementation((query) => ({ matches: query.includes('reduce'), media: query } as MediaQueryList));

    const { scrollTo } = mount();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 1004, behavior: 'auto' });
  });

  it('slides the pin with the scroll and marks the nearest card when a swipe settles', () => {
    const { container, view } = mount();
    const pin = container.querySelector<HTMLElement>('.sl-pin');

    view.scrollLeft = 502;
    settle();
    expect(pin?.style.transform).toBe('translateX(21px)');

    view.scrollLeft = 1004;
    settle();
    expect(pin?.style.transform).toBe('translateX(42px)');
    expect(current()).toEqual(['Blocks']);
  });

  it('follows a mouse drag and lands on the next card', () => {
    const { view, scrollTo } = mount();

    act(() => { view.dispatchEvent(pointer('pointerdown', 600)); });
    act(() => { view.dispatchEvent(pointer('pointermove', 596)); });
    expect(view.classList.contains('drag')).toBe(false);

    act(() => { view.dispatchEvent(pointer('pointermove', 480)); });
    expect(view.classList.contains('drag')).toBe(true);
    expect(view.scrollLeft).toBe(120);

    act(() => { view.dispatchEvent(pointer('pointerup', 480)); });
    expect(view.classList.contains('drag')).toBe(false);
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 1004, behavior: 'smooth' });
  });

  it('does not count a drag as a press on what is under the pointer', () => {
    const { view, slots } = mount();
    const pressed = vi.fn();

    slots[0].addEventListener('click', pressed);
    act(() => { view.dispatchEvent(pointer('pointerdown', 600)); });
    act(() => { view.dispatchEvent(pointer('pointermove', 480)); });
    act(() => { view.dispatchEvent(pointer('pointerup', 480)); });
    fireEvent.click(slots[0]);
    expect(pressed).not.toHaveBeenCalled();

    act(() => { vi.advanceTimersByTime(1); });
    fireEvent.click(slots[0]);
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it('leaves a touch and a press in a text field to the browser', () => {
    const { view, slots } = mount();
    const field = document.createElement('div');

    field.setAttribute('contenteditable', 'true');
    slots[1].append(field);
    act(() => { view.dispatchEvent(pointer('pointerdown', 600, { pointerType: 'touch' })); });
    act(() => { view.dispatchEvent(pointer('pointermove', 400, { pointerType: 'touch' })); });
    act(() => { field.dispatchEvent(pointer('pointerdown', 600)); });
    act(() => { view.dispatchEvent(pointer('pointermove', 400)); });

    expect(view.classList.contains('drag')).toBe(false);
    expect(view.scrollLeft).toBe(0);
  });

  it('lets go of the scroll area when it unmounts', () => {
    const { view, unmount } = mount();
    const frames = vi.spyOn(window, 'requestAnimationFrame');

    view.scrollLeft = 300;
    unmount();
    expect(vi.getTimerCount()).toBe(0);

    frames.mockClear();
    fireEvent.scroll(view);
    expect(frames).not.toHaveBeenCalled();
  });
});
