import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseCardDrag } from '../../../../src/tools/database/database-card-drag';

/**
 * dnd lab db-board-card-between-lanes: while a card drags over a sub-grouped
 * board, Notion shows the ⋯ and + of the lane and of the column head it would land in.
 */

const rect = (el: HTMLElement, left: number, top: number, width: number, height: number): HTMLElement => {
  Object.defineProperty(el, 'getBoundingClientRect', {
    value: () => ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) }),
    configurable: true,
  });

  return el;
};

const el = (attr: string, value = ''): HTMLElement => {
  const node = document.createElement('div');

  node.setAttribute(attr, value);

  return node;
};

/** Heads for o1 and o2, then lanes ann (card a in o1) and bo (empty), 200 tall each. */
const lanesBoard = (): HTMLElement => {
  const wrapper = document.createElement('div');
  const heads = el('data-blok-database-board-heads');

  ['o1', 'o2'].forEach((option) => {
    const head = el('data-blok-database-board-column-head');
    const header = el('data-blok-database-column-header');

    head.setAttribute('data-option-id', option);
    head.appendChild(header);
    heads.appendChild(head);
  });
  wrapper.appendChild(heads);
  ['ann', 'bo'].forEach((lane, row) => {
    const section = el('data-blok-database-board-lane');
    const header = el('data-blok-database-board-lane-header');

    section.setAttribute('data-sub-group', lane);
    section.appendChild(header);
    ['o1', 'o2'].forEach((option, col) => {
      const column = rect(el('data-blok-database-column'), col * 220, 100 + row * 200, 200, 200);

      column.setAttribute('data-option-id', option);
      column.setAttribute('data-sub-group', lane);
      if (lane === 'ann' && option === 'o1') {
        const card = rect(el('data-blok-database-card'), 0, 110, 200, 72);

        card.setAttribute('data-row-id', 'a');
        column.appendChild(card);
      }
      section.appendChild(column);
    });
    wrapper.appendChild(section);
  });
  document.body.appendChild(wrapper);

  return wrapper;
};

const pointer = (type: string, x: number, y: number): void => {
  document.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }));
};

const marked = (wrapper: HTMLElement): string[] => [...wrapper.querySelectorAll('[data-drop-target]')]
  .map((node) => node.hasAttribute('data-blok-database-board-lane-header')
    ? `lane:${node.parentElement?.getAttribute('data-sub-group') ?? ''}`
    : `head:${node.parentElement?.getAttribute('data-option-id') ?? ''}`);

describe('board card drag over lanes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('marks the lane header and the column head the card would land in, and clears them on drop', () => {
    const wrapper = lanesBoard();
    const drag = new DatabaseCardDrag({ wrapper, onDrop: vi.fn() });

    drag.beginTracking('a', 20, 130);
    pointer('pointermove', 30, 140);
    pointer('pointermove', 260, 350);
    expect(marked(wrapper).sort()).toEqual(['head:o2', 'lane:bo']);

    pointer('pointermove', 30, 320);
    expect(marked(wrapper).sort()).toEqual(['head:o1', 'lane:bo']);

    pointer('pointerup', 30, 320);
    expect(marked(wrapper)).toEqual([]);
    drag.destroy();
  });
});
