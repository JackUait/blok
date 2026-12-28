import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { popoverOrSheet } from '../../../../../src/components/utils/popover';
import type { PopoverDesktop } from '../../../../../src/components/utils/popover';

/** A control that opens its menu on the press or the release has the click of that tap still to come. */
describe('the tap that opens a sheet', () => {
  let sheet: PopoverDesktop;
  const onActivate = vi.fn();
  const part = (selector: string): Element => {
    const found = document.querySelector(selector);

    if (found === null) {
      throw new Error(`no ${selector}`);
    }

    return found;
  };
  const click = (target: Element): boolean => target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  const press = (target: Element): boolean => target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  const isOpen = (): boolean => document.querySelector('[data-blok-popover-sheet][data-blok-popover-opened="true"]') !== null;

  beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    vi.stubGlobal('innerWidth', 390);
    onActivate.mockClear();
    const trigger = document.createElement('button');

    document.body.append(trigger);
    sheet = popoverOrSheet({ trigger, items: [{ title: 'Insert below', name: 'below', onActivate }] }, { title: 'Rows', close: 'Close', back: 'Back' });
    sheet.show();
  });

  afterEach(() => {
    sheet.destroy();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('does not close it by its own click', () => {
    click(part('[data-blok-testid="popover-overlay"]'));

    expect(isOpen()).toBe(true);
  });

  it('does not pick the row that came under the finger', () => {
    click(part('[data-blok-item-name="below"]'));

    expect(onActivate).not.toHaveBeenCalled();
  });

  it('leaves the next tap beside the sheet to close it', () => {
    const overlay = part('[data-blok-testid="popover-overlay"]');

    click(overlay);
    press(overlay);
    click(overlay);

    expect(isOpen()).toBe(false);
  });

  it('leaves the next tap on a row to pick it', () => {
    const row = part('[data-blok-item-name="below"]');

    press(row);
    click(row);

    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('leaves a click with no press, from a key or a screen reader, to pick a row', () => {
    part('[data-blok-item-name="below"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(onActivate).toHaveBeenCalledTimes(1);
  });
});
