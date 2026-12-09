import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PopoverDesktop } from '../../../../../src/components/utils/popover/popover-desktop';
import { gridArrows } from '../../../../../src/components/utils/popover/grid-arrows';
import type { PopoverItemParams } from '../../../../../types/utils/popover/popover-item';

const itemEl = (name: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-blok-item-name="${name}"]`);
const subItems = (): HTMLElement | null => itemEl('n0')?.closest<HTMLElement>('[data-blok-popover-items]') ?? null;

describe('Popover: children.columns', () => {
  const popovers: PopoverDesktop[] = [];
  const open = (children: Partial<NonNullable<Extract<PopoverItemParams, { children: unknown }>['children']>>): void => {
    const items = Array.from({ length: 9 }, (_, i) => ({ title: `${i}`, name: `n${i}`, onActivate: vi.fn() }));
    const popover = new PopoverDesktop({
      items: [{ title: 'Alignment', name: 'align', children: { clickOnly: true, items, ...children } }],
    });

    popovers.push(popover);
    document.body.appendChild(popover.getElement());
    popover.show();
    itemEl('align')?.click();
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    popovers.splice(0).forEach((popover) => popover.destroy());
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('lays the submenu rows out in that many columns', () => {
    open({ columns: 3 });

    expect(subItems()?.getAttribute('data-blok-popover-columns')).toBe('3');
    expect(subItems()?.style.getPropertyValue('--blok-popover-columns')).toBe('3');
  });

  it('leaves a submenu without it a plain list', () => {
    open({});

    expect(subItems()).not.toBeNull();
    expect(subItems()?.hasAttribute('data-blok-popover-columns')).toBe(false);
  });
});

describe('gridArrows', () => {
  const ltr = Array.from({ length: 9 }, () => document.createElement('div'));
  const pick = gridArrows(3);

  it('moves along a row and down a column', () => {
    expect(pick('right', 4, 9, ltr)).toBe(5);
    expect(pick('left', 4, 9, ltr)).toBe(3);
    expect(pick('down', 4, 9, ltr)).toBe(7);
    expect(pick('up', 4, 9, ltr)).toBe(1);
  });

  it('stops at the right, top and bottom edges', () => {
    expect(pick('right', 2, 9, ltr)).toBe(2);
    expect(pick('up', 1, 9, ltr)).toBe(1);
    expect(pick('down', 7, 9, ltr)).toBe(7);
  });

  it('hands Left on the first column back to the menu, so it returns to the parent', () => {
    expect(pick('left', 3, 9, ltr)).toBeUndefined();
  });

  it('keeps the list move while nothing is focused', () => {
    expect(pick('down', -1, 9, ltr)).toBeUndefined();
  });

  it('swaps left and right in a right-to-left menu', () => {
    const host = document.createElement('div');

    host.dir = 'rtl';
    const rtl = Array.from({ length: 9 }, () => host.appendChild(document.createElement('div')));

    document.body.appendChild(host);

    expect(pick('left', 4, 9, rtl)).toBe(5);
    expect(pick('right', 4, 9, rtl)).toBe(3);
    expect(pick('right', 3, 9, rtl)).toBeUndefined();
    expect(pick('left', 2, 9, rtl)).toBe(2);
  });
});
