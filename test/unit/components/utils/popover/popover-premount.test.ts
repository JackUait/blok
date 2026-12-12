import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PopoverDesktop } from '../../../../../src/components/utils/popover/popover-desktop';

/**
 * The toolbox mounts its closed menu at idle, so the first "/" does not style
 * every row at the keydown. Until that first open the menu must look and act
 * as if it were not there.
 */
describe('PopoverDesktop.premountClosed', () => {
  const popovers: PopoverDesktop[] = [];

  const make = (): PopoverDesktop => {
    const trigger = document.createElement('button');

    document.body.appendChild(trigger);

    const popover = new PopoverDesktop({ items: [{ title: 'One', name: 'one', onActivate: vi.fn() }], trigger });

    popovers.push(popover);

    return popover;
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    popovers.splice(0).forEach(popover => popover.destroy());
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('mounts the menu closed and hidden from assistive tech', () => {
    const popover = make();
    const element = popover.getElement();

    popover.prewarmSize();
    popover.premountClosed();

    expect(element.parentElement).toBe(document.body);
    expect(element.getAttribute('data-state')).toBe('closed');
    expect(element.getAttribute('aria-hidden')).toBe('true');
    expect(element.hasAttribute('data-blok-popover-opened')).toBe(false);
    expect(popover.isShown).toBe(false);
  });

  it('keeps Tab out of the closed menu until it opens', () => {
    const popover = make();
    const element = popover.getElement();
    const tabStops = (): Element[] => [...element.querySelectorAll('[tabindex]:not([tabindex="-1"])')];

    popover.prewarmSize();

    expect(tabStops().length).toBeGreaterThan(0);

    popover.premountClosed();

    expect(tabStops()).toEqual([]);

    popover.show();

    expect(tabStops().length).toBeGreaterThan(0);
  });

  it('shows it to assistive tech once it opens, and not hidden again after a close', () => {
    const popover = make();
    const element = popover.getElement();

    popover.prewarmSize();
    popover.premountClosed();
    popover.show();

    expect(element.hasAttribute('aria-hidden')).toBe(false);
    expect(element.getAttribute('data-state')).toBe('open');

    popover.hide();
    popover.premountClosed();

    expect(element.hasAttribute('aria-hidden')).toBe(false);
  });

  it('leaves an open menu alone', () => {
    const popover = make();
    const element = popover.getElement();

    popover.show();
    popover.premountClosed();

    expect(element.hasAttribute('aria-hidden')).toBe(false);
    expect(element.getAttribute('data-state')).toBe('open');
  });

  it('writes the placement values an open writes, so opening does not change them', () => {
    const popover = make();
    const element = popover.getElement();

    popover.prewarmSize();
    popover.premountClosed();

    const before = ['position', '--popover-top', '--popover-left', '--popover-height'].map(name => element.style.getPropertyValue(name));
    const side = [element.getAttribute('data-side'), element.getAttribute('data-align')];

    popover.show();

    expect(['position', '--popover-top', '--popover-left', '--popover-height'].map(name => element.style.getPropertyValue(name))).toEqual(before);
    expect([element.getAttribute('data-side'), element.getAttribute('data-align')]).toEqual(side);
  });
});
