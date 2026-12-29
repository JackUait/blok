import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PopoverDesktop } from '../../../../../src/components/utils/popover/popover-desktop';
import { IconMenu16 } from '../../../../../src/components/icons';
import type { PopoverItemParams } from '../../../../../types/utils/popover/popover-item';

const itemEl = (name: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-blok-item-name="${name}"]`);

  if (el === null) throw new Error(`no item ${name}`);

  return el;
};

/**
 * A row marked `sortable` drags among the rows of its group, as Notion's sortable list:
 * past 6px it follows the pointer and the rows it passes slide. Notion's templates list uses it.
 */
describe('Popover: sortable items', () => {
  const onMove = vi.fn();
  const onActivate = vi.fn();
  const popovers: PopoverDesktop[] = [];
  const open = (): void => {
    const items: PopoverItemParams[] = [
      { title: 'A', name: 'a', onActivate, sortable: { group: 't', onMove: (before) => { onMove('a', before); } } },
      { title: 'B', name: 'b', onActivate, sortable: { group: 't', onMove: (before) => { onMove('b', before); } } },
      { title: 'C', name: 'c', onActivate, sortable: { group: 't', onMove: (before) => { onMove('c', before); } } },
      { title: 'New', name: 'new', onActivate },
    ];
    const popover = new PopoverDesktop({ items });

    popovers.push(popover);
    document.body.appendChild(popover.getElement());
    popover.show();
    ['a', 'b', 'c'].forEach((name, i) => vi.spyOn(itemEl(name), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, i * 29, 200, 28)));
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    popovers.splice(0).forEach((popover) => popover.destroy());
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('drags a row past the others and reports the row it lands before', () => {
    open();
    itemEl('a').dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: 14, bubbles: true, cancelable: true }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientY: 50 }));

    expect(itemEl('a').style.transform).toBe('translateY(36px)');
    expect(itemEl('b').style.transform).toBe('translateY(-29px)');
    expect(itemEl('c').style.transform).toBe('');
    document.dispatchEvent(new PointerEvent('pointerup', { clientY: 50 }));
    itemEl('a').click();

    expect(onMove).toHaveBeenCalledExactlyOnceWith('a', 'c');
    expect(onActivate).not.toHaveBeenCalled();
    expect([...document.querySelectorAll('[data-blok-item-name]')].map((el) => el.getAttribute('data-blok-item-name'))).toEqual(['b', 'a', 'c', 'new']);
  });

  // shots/notion db-template-reorder.f3: the dropped row has no hover fill under the still pointer.
  it('rests a dropped row until the pointer moves', () => {
    open();
    itemEl('a').dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: 14, bubbles: true, cancelable: true }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientY: 50 }));
    expect(itemEl('a').hasAttribute('data-resting')).toBe(false);
    document.dispatchEvent(new PointerEvent('pointerup', { clientY: 50 }));
    expect(itemEl('a').hasAttribute('data-resting')).toBe(true);
    document.dispatchEvent(new PointerEvent('pointermove', { clientY: 51 }));
    expect(itemEl('a').hasAttribute('data-resting')).toBe(false);
  });

  it('keeps a plain click an activation', () => {
    open();
    itemEl('b').dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: 43, bubbles: true, cancelable: true }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientY: 43 }));
    itemEl('b').click();

    expect(onMove).not.toHaveBeenCalled();
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  // dnd lab db-template-reorder: Notion leads each movable template with a ⋮⋮ (a 20px box on 12, cursor grab).
  it('leads a sortable row with a drag handle, and others with none', () => {
    open();

    expect(itemEl('a').firstElementChild?.hasAttribute('data-blok-popover-item-handle')).toBe(true);
    expect(itemEl('a').firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    expect(itemEl('new').querySelector('[data-blok-popover-item-handle]')).toBeNull();
  });

  // dnd lab db-template-reorder: Notion indents the fixed "Empty" row so its icon lines up with the templates'.
  it('keeps a handle\'s room on a row that asks for it, so its icon lines up', () => {
    const popover = new PopoverDesktop({ items: [
      { title: 'A', name: 'a', icon: '<svg></svg>', onActivate, sortable: { group: 't', onMove: vi.fn() } },
      { title: 'Empty', name: 'empty', icon: '<svg></svg>', onActivate, handleSpace: true },
    ] });

    popovers.push(popover);
    document.body.appendChild(popover.getElement());
    popover.show();

    expect(itemEl('empty').firstElementChild?.hasAttribute('data-blok-popover-item-handle-space')).toBe(true);
    expect(itemEl('empty').querySelector('[data-blok-popover-item-handle]')).toBeNull();
  });

  // Size-true icons: Notion's handle ink is 16px, so the 16px drawing, never the 20 scaled down.
  it('draws the handle with the 16px grip', () => {
    open();
    const holder = document.createElement('span');

    holder.innerHTML = IconMenu16;
    expect(itemEl('a').querySelector('[data-blok-popover-item-handle]')?.innerHTML).toBe(holder.innerHTML);
  });

  // Notion's in-menu ⋮⋮ reads rgb(142,139,134), the soft icon ink (r8-audit-db db-template-reorder).
  it('inks the handle with the soft icon color', () => {
    open();
    const handle = itemEl('a').querySelector('[data-blok-popover-item-handle]');

    expect(handle?.classList.contains('text-icon-soft')).toBe(true);
    expect(handle?.classList.contains('text-icon-faint')).toBe(false);
  });

  it('leaves rows without `sortable` out of the drag', () => {
    open();

    expect(itemEl('new').hasAttribute('data-blok-popover-item-sortable')).toBe(false);
    expect(itemEl('a').getAttribute('data-blok-popover-item-sortable')).toBe('t');
  });
});
