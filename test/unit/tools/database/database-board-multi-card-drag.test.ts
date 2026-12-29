import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseCardDrag } from '../../../../src/tools/database/database-card-drag';

/**
 * Notion moves every box-selected card with the one dragged
 * (research/live-db-views-1.md, db-board-multi-card-drag): one 0.4 copy per
 * card, spaced as they sat, and they all land in the slot in board order.
 */

const box = (el: HTMLElement, left: number, top: number): HTMLElement => {
  Object.defineProperty(el, 'getBoundingClientRect', {
    value: () => ({ left, top, right: left + 200, bottom: top + 72, width: 200, height: 72, x: left, y: top, toJSON: () => ({}) }),
    configurable: true,
  });

  return el;
};

/** Column o1: a, b, c (80 apart); column o2: d. */
const board = (selected: string[]): HTMLElement => {
  const wrapper = document.createElement('div');

  [['o1', ['a', 'b', 'c']], ['o2', ['d']]].forEach(([option, ids], col) => {
    const column = document.createElement('div');

    column.setAttribute('data-blok-database-column', '');
    column.setAttribute('data-option-id', String(option));
    Object.defineProperty(column, 'getBoundingClientRect', {
      value: () => ({ left: col * 220, top: 0, right: col * 220 + 200, bottom: 400, width: 200, height: 400, x: col * 220, y: 0, toJSON: () => ({}) }),
      configurable: true,
    });
    (ids as string[]).forEach((id, i) => {
      const card = box(document.createElement('div'), col * 220, i * 80);

      card.setAttribute('data-blok-database-card', '');
      card.setAttribute('data-row-id', id);
      if (selected.includes(id)) card.setAttribute('data-blok-database-row-selected', '');
      column.appendChild(card);
    });
    wrapper.appendChild(column);
  });
  document.body.appendChild(wrapper);

  return wrapper;
};

const pointer = (type: string, x: number, y: number): void => {
  document.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }));
};

describe('board card drag with several cards selected', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('carries every selected card, in board order, into the slot', () => {
    const onDrop = vi.fn();
    const drag = new DatabaseCardDrag({ wrapper: board(['a', 'b']), onDrop });

    drag.beginTracking('b', 20, 100);
    pointer('pointermove', 240, 100);
    pointer('pointermove', 240, 70);
    pointer('pointerup', 240, 70);

    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'b', rowIds: ['a', 'b'], toOptionId: 'o2', afterRowId: 'd' }));
    drag.destroy();
  });

  it('draws one copy per selected card, spaced as the cards sat', () => {
    const drag = new DatabaseCardDrag({ wrapper: board(['a', 'c']), onDrop: vi.fn() });

    drag.beginTracking('a', 20, 10);
    pointer('pointermove', 20, 30);
    const copies = [...document.querySelectorAll<HTMLElement>('[data-blok-database-ghost]')];

    expect(copies).toHaveLength(2);
    expect(copies.map((c) => parseFloat(c.style.top))).toEqual([20, 180]);
    drag.destroy();
  });

  // Notion shows the ✎⋯ pill only on the copy under the pointer.
  it('marks the copies other than the dragged one as carried', () => {
    const drag = new DatabaseCardDrag({ wrapper: board(['a', 'c']), onDrop: vi.fn() });

    drag.beginTracking('a', 20, 10);
    pointer('pointermove', 20, 30);
    const copies = [...document.querySelectorAll<HTMLElement>('[data-blok-database-ghost]')];

    expect(copies.map((c) => c.hasAttribute('data-carried'))).toEqual([false, true]);
    drag.destroy();
  });

  // r19 db-board-multi-card-drag: the plate hides on the sources only, so a copy that keeps the mark shows a second plate.
  it('leaves the selection mark off every copy', () => {
    const wrapper = board(['a', 'c']);
    const drag = new DatabaseCardDrag({ wrapper, onDrop: vi.fn() });

    drag.beginTracking('a', 20, 10);
    pointer('pointermove', 20, 30);

    expect(document.querySelectorAll('[data-blok-database-ghost] [data-blok-database-card]')).toHaveLength(2);
    expect(document.querySelector('[data-blok-database-ghost] [data-blok-database-row-selected]')).toBeNull();
    expect(wrapper.querySelectorAll('[data-blok-database-row-selected]')).toHaveLength(2);
    drag.destroy();
  });

  it('gives each copy the card fill of its own column', () => {
    const wrapper = board(['a', 'd']);
    const columns = wrapper.querySelectorAll<HTMLElement>('[data-blok-database-column]');

    columns[0].style.setProperty('--_blok-group-card', 'red');
    columns[1].style.setProperty('--_blok-group-card', 'blue');
    const drag = new DatabaseCardDrag({ wrapper, onDrop: vi.fn() });

    drag.beginTracking('a', 20, 10);
    pointer('pointermove', 20, 30);
    const copies = [...document.querySelectorAll<HTMLElement>('[data-blok-database-ghost]')];

    expect(copies.map((copy) => copy.style.getPropertyValue('--_blok-group-card'))).toEqual(['red', 'blue']);
    drag.destroy();
  });

  it('carries only the dragged card when it is not selected', () => {
    const onDrop = vi.fn();
    const drag = new DatabaseCardDrag({ wrapper: board(['a', 'b']), onDrop });

    drag.beginTracking('c', 20, 180);
    pointer('pointermove', 240, 180);
    pointer('pointermove', 240, 70);
    pointer('pointerup', 240, 70);

    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'c' }));
    expect(onDrop.mock.calls[0][0].rowIds).toBeUndefined();
    drag.destroy();
  });
});
