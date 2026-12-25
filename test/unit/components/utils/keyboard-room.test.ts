import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InlinePositioner } from '../../../../src/components/modules/toolbar/inline/positioner';
import { PopoverDesktop } from '../../../../src/components/utils/popover';
import { createPositionTracker, positionAnchored } from '../../../../src/components/utils/popover/anchored-position';

/** A window of 844 with a keyboard over its last 336. */
describe('cards keep off the on-screen keyboard', () => {
  const view = Object.assign(new EventTarget(), { height: 508, offsetTop: 0, scale: 1 });

  beforeEach(() => {
    vi.stubGlobal('innerWidth', 390);
    vi.stubGlobal('innerHeight', 844);
    vi.stubGlobal('visualViewport', view);
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const card = (width: number, height: number): HTMLElement => {
    const el = document.createElement('div');

    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, width, height));
    document.body.append(el);

    return el;
  };

  it('a card under a line goes above it', () => {
    expect(positionAnchored(card(300, 200), new DOMRect(26, 400, 2, 24))).toMatchObject({ side: 'top', top: 192 });
  });

  it('a card beside a row ends above the keyboard', () => {
    const { top } = positionAnchored(card(100, 200), new DOMRect(26, 460, 150, 30), { side: 'right', align: 'start' });

    expect(top).toBe(508 - 200 - 8);
  });

  it('an open card is placed again when the keyboard comes', () => {
    const place = vi.fn();
    const tracker = createPositionTracker(card(10, 10), place);

    tracker.attach();
    view.dispatchEvent(new Event('resize'));
    expect(place).toHaveBeenCalledTimes(1);
    tracker.detach();
    view.dispatchEvent(new Event('resize'));
    expect(place).toHaveBeenCalledTimes(1);
  });

  it('the text tools go above the selection', () => {
    const wrapper = document.createElement('div');
    const side = new InlinePositioner(true).apply({
      wrapper,
      selectionRect: new DOMRect(26, 430, 100, 24),
      wrapperOffset: new DOMRect(0, 0, 390, 844),
      contentRect: new DOMRect(0, 0, 390, 844),
      popoverWidth: 300,
      popoverHeight: 94,
    });

    expect(side).toBe('above');
    expect(parseFloat(wrapper.style.top) + 94).toBeLessThanOrEqual(430);
  });

  it('a tethered menu hangs above the selection', () => {
    const wrapper = card(0, 0);
    const root = document.createElement('div');

    new InlinePositioner(true).tether({
      wrapper, root, selectionRect: new DOMRect(26, 430, 100, 24), wrapperRect: new DOMRect(0, 0, 0, 0), menuHeight: 120,
    });

    expect(root.getAttribute('data-blok-inline-tether')).toBe('above');
  });

  it('a menu opens above its button', () => {
    const trigger = card(100, 30);

    vi.mocked(trigger.getBoundingClientRect).mockReturnValue(new DOMRect(26, 450, 100, 30));
    const menu = new PopoverDesktop({ items: [{ title: 'One', name: 'one', onActivate: vi.fn() }], trigger });

    vi.spyOn(menu, 'size', 'get').mockReturnValue({ height: 200, width: 250 });
    menu.show();

    expect(menu.getElement().getAttribute('data-side')).toBe('top');
    menu.destroy();
  });
});
