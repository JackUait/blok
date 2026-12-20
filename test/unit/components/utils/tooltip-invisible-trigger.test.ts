import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DATA_ATTR, TOOLTIP_INTERFACE_VALUE } from '../../../../src/components/constants';
import { destroy, HINT_DELAY, onHover } from '../../../../src/components/utils/tooltip';

const isShown = (): boolean =>
  document.querySelector(`[${DATA_ATTR.interface}="${TOOLTIP_INTERFACE_VALUE}"]`)?.getAttribute('aria-hidden') === 'false';

const hover = (trigger: HTMLElement): void => {
  trigger.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse', bubbles: true }));
  trigger.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
};

const mountTrigger = (opacity: string): HTMLButtonElement => {
  const trigger = document.createElement('button');

  trigger.style.opacity = opacity;
  trigger.getBoundingClientRect = vi.fn(() => DOMRect.fromRect({ x: 10, y: 20, width: 24, height: 24 }));
  document.body.appendChild(trigger);
  onHover(trigger, 'Open in full screen');

  return trigger;
};

/** A pointer can rest on a control that has not been revealed yet, as on a table's full screen button after a drop. */
describe('a hint for a trigger the user cannot see', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    destroy();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('does not show while the trigger is fully transparent', () => {
    hover(mountTrigger('0'));
    vi.advanceTimersByTime(HINT_DELAY);

    expect(isShown()).toBe(false);
  });

  it('shows once the trigger was revealed during the delay', () => {
    const trigger = mountTrigger('0');

    hover(trigger);
    trigger.style.opacity = '1';
    vi.advanceTimersByTime(HINT_DELAY);

    expect(isShown()).toBe(true);
  });

  it('shows for a visible trigger', () => {
    hover(mountTrigger('1'));
    vi.advanceTimersByTime(HINT_DELAY);

    expect(isShown()).toBe(true);
  });
});
