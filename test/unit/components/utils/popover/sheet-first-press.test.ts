import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { popoverOrSheet } from '../../../../../src/components/utils/popover';
import type { PopoverDesktop } from '../../../../../src/components/utils/popover';

/**
 * A control that opens its menu on the press or the release has the click of that tap still to come.
 * Screen readers, voice control and switches may click with no press before, so no other click may be lost.
 */
describe('the tap that opens a sheet', () => {
  const opened: PopoverDesktop[] = [];
  const onActivate = vi.fn();
  const part = (selector: string): Element => {
    const found = document.querySelector(selector);

    if (found === null) {
      throw new Error(`no ${selector}`);
    }

    return found;
  };
  const trigger = (): Element => part('button[data-opener]');
  const overlay = (): Element => part('[data-blok-testid="popover-overlay"]');
  const row = (): Element => part('[data-blok-item-name="below"]');
  const press = (target: Element): boolean => target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  const release = (target: Element): boolean => target.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  const click = (target: Element, { detail = 1, later = 0 } = {}): void => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail });

    Object.defineProperty(event, 'timeStamp', { value: event.timeStamp + later });
    target.dispatchEvent(event);
  };
  const open = (build: typeof popoverOrSheet = popoverOrSheet): void => {
    const button = trigger();

    if (!(button instanceof HTMLElement)) {
      throw new Error('the opener is no element of the page');
    }
    const sheet = build({ trigger: button, items: [{ title: 'Insert below', name: 'below', onActivate }] }, { title: 'Rows', close: 'Close', back: 'Back' });

    opened.push(sheet);
    sheet.show();
  };
  const isOpen = (): boolean => document.querySelector('[data-blok-popover-sheet][data-blok-popover-opened="true"]') !== null;

  beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    vi.stubGlobal('innerWidth', 390);
    onActivate.mockClear();
    const button = document.createElement('button');

    button.setAttribute('data-opener', '');
    document.body.append(button);
  });

  afterEach(() => {
    opened.splice(0).forEach((sheet) => sheet.destroy());
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('does not close it by its own click', () => {
    press(trigger());
    release(trigger());
    open();
    click(overlay());

    expect(isOpen()).toBe(true);
  });

  it('does not pick the row that came under the finger', () => {
    press(trigger());
    open();
    release(trigger());
    click(row());

    expect(onActivate).not.toHaveBeenCalled();
  });

  it('leaves the next click to pick a row, also with no press before it', () => {
    press(trigger());
    release(trigger());
    open();
    click(overlay());
    click(row());

    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('leaves the next tap beside the sheet to close it', () => {
    press(trigger());
    release(trigger());
    open();
    click(overlay());
    press(overlay());
    release(overlay());
    click(overlay());

    expect(isOpen()).toBe(false);
  });

  it('leaves the first click to pick a row when no press opened the sheet', async () => {
    vi.resetModules();
    const fresh = await import('../../../../../src/components/utils/popover');

    open(fresh.popoverOrSheet);
    click(row());

    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('leaves the first click to pick a row when the click of the opening tap came before the sheet', () => {
    press(trigger());
    release(trigger());
    click(trigger());
    open();
    click(row());

    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('leaves the first click to pick a row when a hold opened the sheet and ended with no click', () => {
    press(trigger());
    open();
    release(trigger());
    click(row(), { later: 2000 });

    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('leaves a click with no pointer to pick a row while the click of the tap is still to come', () => {
    press(trigger());
    release(trigger());
    open();
    click(row(), { detail: 0 });

    expect(onActivate).toHaveBeenCalledTimes(1);
  });
});
