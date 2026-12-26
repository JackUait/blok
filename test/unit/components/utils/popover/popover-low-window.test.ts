import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PopoverDesktop } from '../../../../../src/components/utils/popover/popover-desktop';

const FULL = 400;

/** A menu of 400 on a 24px line, with 4px between the line and the menu. */
describe('Popover: a menu taller than the room beside its line', () => {
  const opened: PopoverDesktop[] = [];
  const line = { top: 0 };

  const windowHeight = (height: number): void => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(height);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(height);
  };
  const open = (lineTop: number): PopoverDesktop => {
    const trigger = document.createElement('div');

    line.top = lineTop;
    document.body.appendChild(trigger);
    vi.spyOn(trigger, 'getBoundingClientRect').mockImplementation(() => DOMRect.fromRect({ x: 60, y: line.top, width: 200, height: 24 }));
    const popover = new PopoverDesktop({ items: [{ title: 'Text', name: 'text', onActivate: vi.fn() }], trigger, width: '300px', offset: 4 });

    opened.push(popover);
    popover.show();

    return popover;
  };
  const card = (popover: PopoverDesktop): HTMLElement => {
    const container = popover.getElement().querySelector<HTMLElement>('[data-blok-popover-container]');

    if (container === null) throw new Error('no card');

    return container;
  };
  const box = (popover: PopoverDesktop): { top: number; bottom: number; height: number } => {
    const top = parseFloat(popover.getElement().style.top);
    const height = card(popover).offsetHeight;

    return { top, bottom: top + height, height };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // A card is as tall as its content, or as its own limit.
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement): number {
      return this.hasAttribute('data-blok-popover-container') ? Math.min(FULL, parseFloat(this.style.maxHeight) || FULL) : 0;
    });
  });

  afterEach(() => {
    opened.splice(0).forEach((popover) => popover.destroy());
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('ends inside the window, under a line in its upper half', () => {
    windowHeight(390);
    const { top, bottom, height } = box(open(100));

    expect(top).toBe(128);
    expect(bottom).toBeLessThanOrEqual(390);
    expect(height).toBeGreaterThan(200);
  });

  it('opens above a line with more room over it', () => {
    windowHeight(390);
    const popover = open(259);
    const { top, bottom } = box(popover);

    expect(popover.getElement().getAttribute('data-side')).toBe('top');
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBe(255);
  });

  it('fits again when the window gets lower, and is whole again when it grows', () => {
    windowHeight(900);
    const popover = open(259);

    expect(box(popover)).toEqual({ top: 287, bottom: 687, height: FULL });
    windowHeight(390);
    window.dispatchEvent(new Event('resize'));
    expect(box(popover).top).toBeGreaterThanOrEqual(0);
    expect(box(popover).bottom).toBeLessThanOrEqual(390);
    windowHeight(900);
    window.dispatchEvent(new Event('resize'));
    expect(box(popover)).toEqual({ top: 287, bottom: 687, height: FULL });
  });

  it('keeps no limit after it closes', () => {
    windowHeight(390);
    const popover = open(100);

    popover.hide();
    expect(card(popover).style.maxHeight).toBe('');
  });
});
