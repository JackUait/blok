import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PopoverDesktop } from '../../../../../src/components/utils/popover/popover-desktop';

const rect = (left: number, top: number, width: number, height: number): DOMRect => DOMRect.fromRect({ x: left, y: top, width, height });

const scrollPageTo = (y: number): void => {
  Object.defineProperty(window, 'scrollY', { configurable: true, value: y });
  window.dispatchEvent(new Event('scroll'));
};

/**
 * A menu whose trigger is fixed to the viewport must be fixed too. Placed in
 * page coordinates it is only moved back after each scroll event, so it sits
 * in the wrong place for as long as the page scrolls.
 */
describe('Popover: trigger fixed to the viewport', () => {
  const popovers: PopoverDesktop[] = [];
  const open = (host: HTMLElement): HTMLElement => {
    const trigger = document.createElement('button');

    host.appendChild(trigger);
    document.body.appendChild(host);
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(rect(100, 20, 28, 28));

    const popover = new PopoverDesktop({ items: [{ title: 'One', name: 'one', onActivate: vi.fn() }], trigger });

    popovers.push(popover);
    popover.show();

    const element = document.querySelector<HTMLElement>('[data-blok-popover-opened]');

    if (element === null) throw new Error('no open popover');

    return element;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 500 });
  });

  afterEach(() => {
    popovers.splice(0).forEach((popover) => popover.destroy());
    document.body.innerHTML = '';
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    vi.restoreAllMocks();
  });

  it('places the menu in viewport coordinates, fixed', () => {
    const bar = document.createElement('div');

    bar.style.position = 'fixed';

    const element = open(bar);

    expect(element.style.position).toBe('fixed');
    expect(parseFloat(element.style.top)).toBeLessThan(500);
    expect(parseFloat(element.style.top)).toBeGreaterThanOrEqual(48);
  });

  it('keeps the menu where it is while the page scrolls', () => {
    const bar = document.createElement('div');

    bar.style.position = 'fixed';

    const element = open(bar);
    const top = element.style.top;

    scrollPageTo(900);

    expect(element.style.top).toBe(top);
  });

  it('still places a menu on an in-page trigger in page coordinates', () => {
    const element = open(document.createElement('div'));

    expect(element.style.position).toBe('absolute');
    expect(parseFloat(element.style.top)).toBeGreaterThanOrEqual(548);
  });
});
