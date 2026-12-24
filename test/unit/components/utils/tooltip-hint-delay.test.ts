import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DATA_ATTR, TOOLTIP_INTERFACE_VALUE } from '../../../../src/components/constants';
import {
  destroy,
  hide,
  HINT_DELAY,
  MIN_HINT_DELAY,
  offHover,
  onHover,
  PASSING_HINT_DELAY,
  show,
  showReadout,
  TAB_HINT_DELAY,
} from '../../../../src/components/utils/tooltip';

const getWrapper = (): HTMLElement | null =>
  document.querySelector(`[${DATA_ATTR.interface}="${TOOLTIP_INTERFACE_VALUE}"]`);

const isShown = (): boolean => getWrapper()?.getAttribute('aria-hidden') === 'false';

const createTarget = (): HTMLElement => {
  const element = document.createElement('button');

  element.getBoundingClientRect = vi.fn(() => DOMRect.fromRect({ x: 10, y: 20, width: 100, height: 40 }));
  document.body.appendChild(element);

  return element;
};

const hoverIn = (element: HTMLElement): void => {
  element.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse', bubbles: true }));
  element.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
};

const hoverOut = (element: HTMLElement): void => {
  element.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
};

const pressKey = (key: string): void => {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
};

/** Focus as Tab moves it: the key first, then the focus. */
const tabTo = (element: HTMLElement): void => {
  pressKey('Tab');
  element.focus();
  vi.advanceTimersByTime(0);
};

/** Focus as a press moves it. */
const pressOn = (element: HTMLElement): void => {
  element.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', bubbles: true }));
  element.focus();
  vi.advanceTimersByTime(0);
};

describe('Tooltip hint delay law: hints show on hover after a delay', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });

  afterEach(() => {
    destroy();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('waits 180ms, and 330ms on a control that people often only pass (USER, 2026-12-24)', () => {
    expect([HINT_DELAY, PASSING_HINT_DELAY]).toEqual([180, 330]);
    expect(MIN_HINT_DELAY).toBe(HINT_DELAY);
  });

  it('waits 510ms on a view tab, whose name already shows', () => {
    expect(TAB_HINT_DELAY).toBe(510);
  });

  it('shows at once on a control that says so, but not under an open menu', () => {
    const target = createTarget();

    onHover(target, 'hint', { atOnce: true });
    hoverIn(target);
    vi.advanceTimersByTime(0);
    expect(isShown()).toBe(true);

    hoverOut(target);
    vi.advanceTimersByTime(60);
    const menu = document.createElement('div');

    menu.setAttribute('data-blok-popover-opened', 'true');
    document.body.append(menu);
    hoverIn(target);
    vi.advanceTimersByTime(HINT_DELAY);
    expect(isShown()).toBe(false);
  });

  it('leaves 60ms after the pointer', () => {
    const target = createTarget();

    onHover(target, 'hint');
    hoverIn(target);
    vi.advanceTimersByTime(HINT_DELAY);
    hoverOut(target);
    vi.advanceTimersByTime(59);
    expect(isShown()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(isShown()).toBe(false);
  });

  it('waits for the default hint delay when no delay is given', () => {
    const target = createTarget();

    show(target, 'hint');

    expect(isShown()).toBe(false);

    vi.advanceTimersByTime(HINT_DELAY - 1);
    expect(isShown()).toBe(false);

    vi.advanceTimersByTime(1);
    expect(isShown()).toBe(true);
  });

  it('raises a shorter delay, including 0, to the minimum hint delay', () => {
    const target = createTarget();

    show(target, 'hint', { delay: 0 });

    expect(isShown()).toBe(false);

    vi.advanceTimersByTime(MIN_HINT_DELAY - 1);
    expect(isShown()).toBe(false);

    vi.advanceTimersByTime(1);
    expect(isShown()).toBe(true);
  });

  it('honors a delay longer than the minimum', () => {
    const target = createTarget();

    onHover(target, 'hint', { delay: 800 });
    hoverIn(target);

    vi.advanceTimersByTime(799);
    expect(isShown()).toBe(false);

    vi.advanceTimersByTime(1);
    expect(isShown()).toBe(true);
  });

  it('does not open the next hint instantly right after the previous one closed', () => {
    const target = createTarget();

    show(target, 'first');
    vi.advanceTimersByTime(HINT_DELAY);
    expect(isShown()).toBe(true);

    hide();
    vi.advanceTimersByTime(50);

    show(target, 'second');

    expect(isShown()).toBe(false);

    vi.advanceTimersByTime(HINT_DELAY);
    expect(isShown()).toBe(true);
    expect(getWrapper()?.textContent).toBe('second');
  });

  it('does not swap the open bubble to a new trigger instantly while the grace hide is pending', () => {
    const triggerA = createTarget();
    const triggerB = createTarget();

    onHover(triggerA, 'hint A');
    onHover(triggerB, 'hint B');

    hoverIn(triggerA);
    vi.advanceTimersByTime(HINT_DELAY);
    expect(getWrapper()?.textContent).toBe('hint A');

    hoverOut(triggerA);
    hoverIn(triggerB);

    expect(isShown() && getWrapper()?.textContent === 'hint B').toBe(false);

    vi.advanceTimersByTime(HINT_DELAY);
    expect(isShown()).toBe(true);
    expect(getWrapper()?.textContent).toBe('hint B');
  });

  it('keeps the open bubble when the pointer briefly leaves and re-enters the same trigger', () => {
    const target = createTarget();

    onHover(target, 'hint');
    hoverIn(target);
    vi.advanceTimersByTime(HINT_DELAY);

    hoverOut(target);
    vi.advanceTimersByTime(50);
    hoverIn(target);

    expect(isShown()).toBe(true);

    vi.advanceTimersByTime(HINT_DELAY);
    expect(isShown()).toBe(true);
  });

  it('shows at once on a focus by key, never on a focus by a press', () => {
    const target = createTarget();

    onHover(target, 'hint');
    pressOn(target);
    vi.advanceTimersByTime(HINT_DELAY * 2);
    expect(isShown()).toBe(false);

    target.blur();
    tabTo(target);
    expect(isShown()).toBe(true);
    expect(getWrapper()?.textContent).toBe('hint');
  });

  it('hides on Escape and leaves the focus where it is; other keys leave the hint', () => {
    const target = createTarget();

    onHover(target, 'hint');
    tabTo(target);
    pressKey('ArrowDown');
    expect(isShown()).toBe(true);

    pressKey('Escape');
    vi.advanceTimersByTime(HINT_DELAY * 2);
    expect(isShown()).toBe(false);
    expect(target).toHaveFocus();
  });

  it('hides when the focus leaves, and when a key presses the control', () => {
    const target = createTarget();

    onHover(target, 'hint');
    tabTo(target);
    expect(isShown()).toBe(true);
    target.blur();
    expect(isShown()).toBe(false);

    tabTo(target);
    expect(isShown()).toBe(true);
    // The browser turns Enter and Space on a button into a click.
    target.click();
    expect(isShown()).toBe(false);
  });

  it('keeps the hint under the pointer when the focus leaves another control', () => {
    const focused = createTarget();
    const hovered = createTarget();

    onHover(focused, 'focused');
    onHover(hovered, 'hovered');
    tabTo(focused);
    expect(getWrapper()?.textContent).toBe('focused');
    hoverIn(hovered);
    vi.advanceTimersByTime(HINT_DELAY);
    focused.blur();
    expect(isShown()).toBe(true);
    expect(getWrapper()?.textContent).toBe('hovered');
  });

  it('shows nothing when the window gets the focus back, since nobody moved it', () => {
    const target = createTarget();

    onHover(target, 'hint');
    tabTo(target);
    expect(isShown()).toBe(true);

    // Leaving the window blurs the control, which stays the active element.
    target.dispatchEvent(new FocusEvent('blur'));
    expect(isShown()).toBe(false);
    target.dispatchEvent(new FocusEvent('focus'));
    vi.advanceTimersByTime(HINT_DELAY * 2);
    expect(isShown()).toBe(false);

    target.blur();
    tabTo(target);
    expect(isShown()).toBe(true);
  });

  it('shows on a control that is still see-through, since its focus is what reveals it', () => {
    const target = createTarget();

    target.style.opacity = '0';
    onHover(target, 'hint');
    tabTo(target);
    expect(isShown()).toBe(true);
  });

  it('shows on a control that starts to fade in as the pointer lands on it, and not on one that stays hidden', () => {
    const target = createTarget();

    target.style.opacity = '0';
    onHover(target, 'hint', { atOnce: true });
    target.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(0);
    expect(isShown()).toBe(false);

    // jsdom runs no transitions.
    target.getAnimations = (): Animation[] => [Object.assign(new EventTarget(), { transitionProperty: 'opacity' }) as unknown as Animation];
    target.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(0);
    expect(isShown()).toBe(true);
  });

  it('shows no hint over an open menu, but does when a closing menu gives the focus back', () => {
    const target = createTarget();
    const menu = document.createElement('div');

    menu.setAttribute('data-blok-popover-opened', 'true');
    document.body.append(menu);
    onHover(target, 'hint');
    tabTo(target);
    expect(isShown()).toBe(false);

    target.blur();
    pressKey('Escape');
    target.focus();
    menu.remove();
    vi.advanceTimersByTime(0);
    expect(isShown()).toBe(true);
  });

  it('leaves a hover card to the pointer: only a hint shows on focus', () => {
    const [card, target] = [createTarget(), createTarget()];

    onHover(card, 'card', { surface: true });
    onHover(target, 'hint');
    tabTo(card);
    vi.advanceTimersByTime(HINT_DELAY * 2);
    expect(isShown()).toBe(false);
    tabTo(target);
    expect(isShown()).toBe(true);
  });

  it('drops the focus with the hover when the hint is taken off', () => {
    const target = createTarget();

    onHover(target, 'hint');
    tabTo(target);
    expect(isShown()).toBe(true);
    target.blur();
    offHover(target);
    tabTo(target);
    expect(isShown()).toBe(false);
  });

  it('describes a control only when the hint says more than its name', () => {
    const target = createTarget();

    target.setAttribute('aria-label', 'Copy link');
    showReadout(target, 'Copy link');
    expect(target.hasAttribute('aria-describedby')).toBe(false);
    showReadout(target, 'Copy link to this block');
    expect(target.getAttribute('aria-describedby')).toBe('blok-tooltip');
    showReadout(target, 'Copy link');
    expect(target.hasAttribute('aria-describedby')).toBe(false);
  });

  it('shows a drag readout at once, since it is live feedback and not a hover hint', () => {
    const target = createTarget();

    showReadout(target, '3×4');

    expect(isShown()).toBe(true);
    expect(getWrapper()?.textContent).toBe('3×4');
  });

  it('updates a readout on every call without waiting', () => {
    const target = createTarget();

    showReadout(target, '3×4');
    showReadout(target, '3×5');

    expect(isShown()).toBe(true);
    expect(getWrapper()?.textContent).toBe('3×5');
  });
});
