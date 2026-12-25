/**
 * A board card dragged out of its database onto the page (USER DECISION
 * 2026-12-25, scenario db-card-drag-out-to-page): Notion shows a page-level
 * line between the page's blocks and drops the row there as a page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseCardDrag, pageSlotAt } from '../../../../src/tools/database/database-card-drag';
import type { CardDragResult, CardPageSlot, PageBlockBox } from '../../../../src/tools/database/database-card-drag';

const rect = (left: number, top: number, width: number, height: number): DOMRect => DOMRect.fromRect({ x: left, y: top, width, height });

const withRect = (el: HTMLElement, box: DOMRect): HTMLElement => {
  Object.defineProperty(el, 'getBoundingClientRect', { value: () => box, configurable: true });

  return el;
};

/** One column of two cards, 0..120 tall. */
const board = (): HTMLDivElement => {
  const wrapper = document.createElement('div');
  const column = withRect(document.createElement('div'), rect(0, 0, 200, 120));

  column.setAttribute('data-blok-database-column', '');
  column.setAttribute('data-option-id', 'opt-0');
  const cards = document.createElement('div');

  cards.setAttribute('data-blok-database-cards', '');
  [0, 1].forEach((k) => {
    const card = withRect(document.createElement('div'), rect(0, k * 60, 200, 60));

    card.setAttribute('data-blok-database-card', '');
    card.setAttribute('data-row-id', `row-${k}`);
    cards.appendChild(card);
  });
  column.appendChild(cards);
  wrapper.appendChild(column);
  document.body.appendChild(wrapper);

  return wrapper;
};

const visibleLines = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('[data-blok-database-drop-line]'))
  .filter((line) => line.style.opacity !== '0');

describe('pageSlotAt', () => {
  // p-above 0..30, the database 30..400, p-below 400..430: offsets from the page's top.
  const boxes: PageBlockBox[] = [
    { id: 'p-above', top: 0, bottom: 30, left: 375, width: 720 },
    { id: 'db', top: 30, bottom: 400, left: 319, width: 776 },
    { id: 'p-below', top: 400, bottom: 430, left: 375, width: 720 },
  ];

  it('puts a pointer in the lower half of a block after it, on the seam below it', () => {
    expect(pageSlotAt(boxes, 'db', 22)).toEqual({ afterId: 'p-above', left: 375, width: 720, centerY: 30 });
  });

  it('puts a pointer in the upper half of the first block before it, on its top edge', () => {
    expect(pageSlotAt(boxes, 'db', 5)).toEqual({ afterId: null, left: 375, width: 720, centerY: 0 });
  });

  it('puts a pointer in the upper half of a block after the one above it, with that block\'s line', () => {
    expect(pageSlotAt(boxes, 'db', 405)).toEqual({ afterId: 'db', left: 375, width: 720, centerY: 400 });
  });

  it('puts a pointer under the last block after it', () => {
    expect(pageSlotAt(boxes, 'db', 500)).toEqual({ afterId: 'p-below', left: 375, width: 720, centerY: 430 });
  });

  it('gives no slot over the database itself', () => {
    expect(pageSlotAt(boxes, 'db', 200)).toBeNull();
  });
});

describe('DatabaseCardDrag onto the page', () => {
  let wrapper: HTMLDivElement;
  let onDrop: ReturnType<typeof vi.fn<(result: CardDragResult) => void>>;
  let onPageDrop: ReturnType<typeof vi.fn<(rowId: string, slot: CardPageSlot) => void>>;
  let drag: DatabaseCardDrag;
  const slot: CardPageSlot = { afterId: 'p-above', left: 375, width: 720, centerY: -40 };

  beforeEach(() => {
    vi.clearAllMocks();
    document.querySelectorAll('[data-blok-database-drop-line]').forEach((line) => line.remove());
    wrapper = board();
    onDrop = vi.fn<(result: CardDragResult) => void>();
    onPageDrop = vi.fn<(rowId: string, slot: CardPageSlot) => void>();
    drag = new DatabaseCardDrag({
      wrapper,
      onDrop,
      pageDrop: {
        // Above the board the page takes the drop.
        measure: () => (_x: number, y: number) => (y < 0 ? slot : null),
        onDrop: onPageDrop,
      },
    });
  });

  afterEach(() => {
    drag.destroy();
    wrapper.remove();
    vi.restoreAllMocks();
  });

  it('shows the page line at the page slot above the board', () => {
    drag.beginTracking('row-0', 50, 30);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: -30 }));

    const lines = visibleLines();

    expect(lines).toHaveLength(1);
    expect([lines[0].style.left, lines[0].style.top, lines[0].style.width, lines[0].style.height]).toEqual(['375px', '-42px', '720px', '4px']);
  });

  it('hands the row to the page on release there, and moves nothing in the board', () => {
    drag.beginTracking('row-0', 50, 30);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: -30 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: -30 }));

    expect(onPageDrop).toHaveBeenCalledWith('row-0', slot);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('goes back to the board line once the pointer is over the board again', () => {
    drag.beginTracking('row-0', 50, 30);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: -30 }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 110 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: 110 }));

    expect(visibleLines()).toHaveLength(0);
    expect(onPageDrop).not.toHaveBeenCalled();
    expect(onDrop).toHaveBeenCalledTimes(1);
  });

  it('measures the page once per drag, not on each move', () => {
    const measure = vi.fn(() => (_x: number, y: number) => (y < 0 ? slot : null));

    drag.destroy();
    drag = new DatabaseCardDrag({ wrapper, onDrop, pageDrop: { measure, onDrop: onPageDrop } });
    drag.beginTracking('row-0', 50, 30);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: -30 }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: -20 }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: -10 }));

    expect(measure).toHaveBeenCalledTimes(1);
  });

  it('offers no page slot while it carries several selected cards', () => {
    wrapper.querySelectorAll('[data-blok-database-card]').forEach((card) => card.setAttribute('data-blok-database-row-selected', ''));
    drag.beginTracking('row-0', 50, 30, wrapper.querySelector<HTMLElement>('[data-row-id="row-0"]') ?? undefined);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: -30 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: -30 }));

    expect(onPageDrop).not.toHaveBeenCalled();
  });
});
