import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseCardDrag } from '../../../../src/tools/database/database-card-drag';
import type { CardDragResult } from '../../../../src/tools/database/database-card-drag';

const at = (node: HTMLElement, left: number, top: number, width: number, height: number): HTMLElement => {
  Object.defineProperty(node, 'getBoundingClientRect', { value: () => new DOMRect(left, top, width, height) });

  return node;
};

const make = (attribute: string, values: Record<string, string>, children: HTMLElement[] = []): HTMLElement => {
  const node = document.createElement('div');

  node.setAttribute(attribute, '');
  Object.entries(values).forEach(([name, value]) => node.setAttribute(name, value));
  node.append(...children);

  return node;
};

const touch = (type: string, target: EventTarget, x: number, y: number): Event => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const point = { clientX: x, clientY: y, identifier: 0, target };

  Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : [point] });
  Object.defineProperty(event, 'changedTouches', { value: [point] });
  target.dispatchEvent(event);

  return event;
};

describe('DatabaseCardDrag by touch', () => {
  let card: HTMLElement;
  let drag: DatabaseCardDrag;
  const onDrop = vi.fn<(result: CardDragResult) => void>();
  const onTap = vi.fn<(point: { clientX: number; clientY: number }) => void>();
  const ghost = (): Element | null => document.querySelector('[data-blok-database-ghost]');

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    card = at(make('data-blok-database-card', { 'data-row-id': 'r1' }), 0, 0, 200, 60);
    const other = at(make('data-blok-database-card', { 'data-row-id': 'r2' }), 200, 0, 200, 60);
    const wrapper = make('data-blok-database-board', {}, [
      at(make('data-blok-database-column', { 'data-option-id': 'a' }, [card]), 0, 0, 200, 300),
      at(make('data-blok-database-column', { 'data-option-id': 'b' }, [other]), 200, 0, 200, 300),
    ]);

    document.body.append(wrapper);
    drag = new DatabaseCardDrag({ wrapper, onDrop });
    wrapper.addEventListener('touchstart', (event) => drag.beginTouch(event, 'r1', card, onTap));
  });

  afterEach(() => {
    drag.destroy();
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('lifts a held card and drops it where the finger lets go, with no click after', () => {
    touch('touchstart', card, 50, 30);
    expect(ghost()).toBeNull();
    vi.advanceTimersByTime(500);
    expect(ghost()).not.toBeNull();

    touch('touchmove', card, 300, 10);
    expect(drag.active).toBe(true);
    const end = touch('touchend', card, 300, 10);

    expect(onDrop).toHaveBeenCalledWith({ rowId: 'r1', toOptionId: 'b', beforeRowId: 'r2', afterRowId: null });
    expect(end.defaultPrevented).toBe(true);
    expect(ghost()).toBeNull();
    expect(onTap).not.toHaveBeenCalled();
  });

  it('moves nothing when the finger moves first', () => {
    touch('touchstart', card, 50, 30);
    touch('touchmove', card, 300, 10);
    vi.advanceTimersByTime(1000);
    touch('touchend', card, 300, 10);

    expect(onDrop).not.toHaveBeenCalled();
    expect(ghost()).toBeNull();
  });

  it('reports a card held and let go in place', () => {
    touch('touchstart', card, 50, 30);
    vi.advanceTimersByTime(500);
    touch('touchmove', card, 53, 31);
    touch('touchend', card, 53, 31);

    expect(onDrop).not.toHaveBeenCalled();
    expect(onTap).toHaveBeenCalledWith({ clientX: 53, clientY: 31 });
  });

  it('lets go of the finger when the board is torn down', () => {
    touch('touchstart', card, 50, 30);
    vi.advanceTimersByTime(500);
    drag.destroy();
    touch('touchmove', card, 300, 10);
    touch('touchend', card, 300, 10);

    expect(onDrop).not.toHaveBeenCalled();
    expect(ghost()).toBeNull();
  });
});
