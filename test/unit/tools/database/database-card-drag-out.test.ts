/**
 * A board card dragged out of its database onto the page (USER DECISION
 * 2026-12-25, scenario db-card-drag-out-to-page): Notion shows a page-level
 * line between the page's blocks and drops the row there as a page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseCardDrag, pageSlotAt } from '../../../../src/tools/database/database-card-drag';
import { GUTTER_HOLD_EVENT, type GutterHoldDetail } from '../../../../src/components/utils/gutter-hold';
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

  it.each([7, 29, 401, 423])('gives no slot closer to the database than asked: %i', (y) => {
    expect(pageSlotAt(boxes, 'db', y, 24)).toBeNull();
  });

  it('starts with the slot beside the database once a pointer is that far out', () => {
    expect(pageSlotAt(boxes, 'db', 5, 24)?.afterId).toBe('p-above');
    expect(pageSlotAt(boxes, 'db', 425, 24)?.afterId).toBe('db');
    expect(pageSlotAt(boxes, 'db', 445, 24)?.afterId).toBe('p-below');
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

  describe('the cursor over the page', () => {
    let host: HTMLElement;
    let above: HTMLElement;

    /** The page of an editor: a block above the one that holds the board. */
    beforeEach(() => {
      host = document.createElement('div');
      host.setAttribute('data-blok-interface', 'blok');
      const redactor = document.createElement('div');

      redactor.setAttribute('data-blok-redactor', '');
      above = document.createElement('div');
      const block = document.createElement('div');

      block.appendChild(wrapper);
      redactor.append(above, block);
      host.appendChild(redactor);
      document.body.appendChild(host);
    });

    afterEach(() => {
      host.remove();
    });

    const move = (target: Element, y: number): void => {
      target.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: y, bubbles: true }));
    };
    const grabbing = (): number => document.querySelectorAll('[data-blok-drag-cursor]').length;

    // r19 db-card-drag-out-to-page: Notion shows `grabbing` over the page, and a card's own cursor inside the database.
    it('is grabbing at a page slot and gone back in the database', () => {
      drag.beginTracking('row-0', 50, 30);
      move(above, -30);
      expect(above.hasAttribute('data-blok-drag-cursor')).toBe(true);

      move(wrapper, 80);
      expect(grabbing()).toBe(0);
    });

    it('is gone after the drop and after Escape', () => {
      drag.beginTracking('row-0', 50, 30);
      move(above, -30);
      above.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: -30, bubbles: true }));
      expect(grabbing()).toBe(0);

      drag.beginTracking('row-0', 50, 30);
      move(above, -30);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(grabbing()).toBe(0);
    });
  });

  it('hands the row to the page on release there, and moves nothing in the board', () => {
    drag.beginTracking('row-0', 50, 30);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: -30 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: -30 }));

    expect(onPageDrop).toHaveBeenCalledWith('row-0', slot);
    expect(onDrop).not.toHaveBeenCalled();
  });

  // The drop can redraw the board, which destroys the drag before the release is done with it.
  it.each([
    { where: 'on the page', y: -30, redraws: false, rest: undefined },
    { where: 'on the page, with a redraw', y: -30, redraws: true, rest: undefined },
    { where: 'in the board', y: 110, redraws: false, rest: { x: 50, y: 110 } },
  ])('names the resting pointer to the gutter only for a drop in the board: $where', ({ y, redraws, rest }) => {
    const seen: GutterHoldDetail[] = [];
    const listen = (event: Event): void => { seen.push((event as CustomEvent<GutterHoldDetail>).detail); };

    onPageDrop.mockImplementation(() => { if (redraws) drag.destroy(); });
    document.addEventListener(GUTTER_HOLD_EVENT, listen);
    drag.beginTracking('row-0', 50, 30);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: y }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: y }));
    document.removeEventListener(GUTTER_HOLD_EVENT, listen);

    expect(seen).toEqual([{ on: true }, rest === undefined ? { on: false } : { on: false, rest }]);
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

describe('DatabaseCardDrag onto the page by a finger', () => {
  const slot: CardPageSlot = { afterId: 'db', left: 10, width: 300, centerY: 130 };
  const onDrop = vi.fn<(result: CardDragResult) => void>();
  const onPageDrop = vi.fn<(rowId: string, slot: CardPageSlot) => void>();
  const find = vi.fn((_x: number, y: number, clear = 0) => (y >= 120 + clear ? slot : null));
  let wrapper: HTMLDivElement;
  let drag: DatabaseCardDrag;
  const pageLine = (): HTMLElement | undefined => visibleLines().find((line) => line.style.width === '300px');

  const touch = (type: string, x: number, y: number): void => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    const point = { clientX: x, clientY: y, identifier: 0, target: wrapper };

    Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : [point] });
    Object.defineProperty(event, 'changedTouches', { value: [point] });
    wrapper.dispatchEvent(event);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    document.querySelectorAll('[data-blok-database-drop-line]').forEach((line) => line.remove());
    wrapper = board();
    const card = wrapper.querySelector<HTMLElement>('[data-row-id="row-0"]') as HTMLElement;

    drag = new DatabaseCardDrag({ wrapper, onDrop, pageDrop: { measure: () => find, onDrop: onPageDrop } });
    wrapper.addEventListener('touchstart', (event) => drag.beginTouch(event, 'row-0', card, vi.fn()));
    touch('touchstart', 50, 30);
    vi.advanceTimersByTime(500);
  });

  afterEach(() => {
    drag.destroy();
    wrapper.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps a card let go just outside the board in the nearest column', () => {
    touch('touchmove', 50, 140);
    vi.advanceTimersByTime(2000);
    expect(pageLine()).toBeUndefined();
    touch('touchend', 50, 140);

    expect(onPageDrop).not.toHaveBeenCalled();
    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'row-0', toOptionId: 'opt-0', afterRowId: 'row-1' }));
  });

  it('gives the card to the page only after the line on the page is shown', () => {
    touch('touchmove', 50, 160);
    expect(pageLine()).toBeUndefined();
    vi.advanceTimersByTime(300);
    expect(pageLine()).toBeDefined();
    touch('touchend', 50, 160);

    expect(onPageDrop).toHaveBeenCalledWith('row-0', slot);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('keeps a card in the board when the finger lets go before that line', () => {
    touch('touchmove', 50, 160);
    vi.advanceTimersByTime(200);
    touch('touchend', 50, 160);
    vi.advanceTimersByTime(1000);

    expect(onPageDrop).not.toHaveBeenCalled();
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(pageLine()).toBeUndefined();
  });

  it('starts the wait again after the finger was back over the board', () => {
    touch('touchmove', 50, 160);
    vi.advanceTimersByTime(200);
    touch('touchmove', 50, 100);
    touch('touchmove', 50, 160);
    vi.advanceTimersByTime(200);
    touch('touchend', 50, 160);

    expect(onPageDrop).not.toHaveBeenCalled();
  });
});

describe('DatabaseCardDrag with a card the page may not have', () => {
  const slot: CardPageSlot = { afterId: null, left: 375, width: 720, centerY: -40 };
  const onDrop = vi.fn<(result: CardDragResult) => void>();
  const onPageDrop = vi.fn<(rowId: string, slot: CardPageSlot) => void>();
  const onRefused = vi.fn<(rowId: string) => void>();
  let wrapper: HTMLDivElement;
  let drag: DatabaseCardDrag;
  const move = (y: number): boolean => document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: y }));

  beforeEach(() => {
    vi.clearAllMocks();
    document.querySelectorAll('[data-blok-database-drop-line]').forEach((line) => line.remove());
    wrapper = board();
    drag = new DatabaseCardDrag({
      wrapper,
      onDrop,
      pageDrop: { measure: () => (_x, y) => (y < 0 ? slot : null), refuses: (rowId) => rowId === 'row-1', onDrop: onPageDrop, onRefused },
    });
    drag.beginTracking('row-1', 50, 90);
  });

  afterEach(() => {
    drag.destroy();
    wrapper.remove();
  });

  it('shows no line on the page, only the one in the nearest column', () => {
    move(-30);

    expect(visibleLines().map((line) => line.style.width)).toEqual(['200px']);
  });

  it('puts it in the nearest column and says once that the page did not get it', () => {
    move(-30);
    move(-40);
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: -40 }));

    expect(onPageDrop).not.toHaveBeenCalled();
    expect(onRefused).toHaveBeenCalledTimes(1);
    expect(onRefused).toHaveBeenCalledWith('row-1');
    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'row-1', toOptionId: 'opt-0', beforeRowId: 'row-0' }));
  });

  it('says nothing about a card that only passed over the page', () => {
    move(-30);
    move(20);
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: 20 }));

    expect(onRefused).not.toHaveBeenCalled();
  });
});
