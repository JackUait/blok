import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseCardDrag } from '../../../../src/tools/database/database-card-drag';
import type { CardDragResult } from '../../../../src/tools/database/database-card-drag';

/**
 * Creates a wrapper with columns and cards for testing.
 * Each column has data-blok-database-column and data-option-id.
 * Each card has data-blok-database-card and data-row-id.
 */
const createWrapper = (columnCount: number, cardsPerColumn: number): HTMLDivElement => {
  const wrapper = document.createElement('div');

  for (let c = 0; c < columnCount; c++) {
    const column = document.createElement('div');

    column.setAttribute('data-blok-database-column', '');
    column.setAttribute('data-option-id', `opt-${c}`);

    const left = c * 200;
    const right = left + 200;

    Object.defineProperty(column, 'getBoundingClientRect', {
      value: () => ({
        left,
        right,
        top: 0,
        bottom: cardsPerColumn * 60,
        width: 200,
        height: cardsPerColumn * 60,
        x: left,
        y: 0,
        toJSON: () => ({}),
      }),
      configurable: true,
    });

    const cardsContainer = document.createElement('div');

    cardsContainer.setAttribute('data-blok-database-cards', '');

    for (let k = 0; k < cardsPerColumn; k++) {
      const card = document.createElement('div');

      card.setAttribute('data-blok-database-card', '');
      card.setAttribute('data-row-id', `row-${c}-${k}`);

      const top = k * 60;
      const bottom = top + 60;

      Object.defineProperty(card, 'getBoundingClientRect', {
        value: () => ({
          left,
          right,
          top,
          bottom,
          width: 200,
          height: 60,
          x: left,
          y: top,
          toJSON: () => ({}),
        }),
        configurable: true,
      });

      cardsContainer.appendChild(card);
    }

    column.appendChild(cardsContainer);
    wrapper.appendChild(column);
  }

  document.body.appendChild(wrapper);

  return wrapper;
};

describe('DatabaseCardDrag', () => {
  let wrapper: HTMLDivElement;
  let onDrop: ReturnType<typeof vi.fn<(result: CardDragResult) => void>>;
  let drag: DatabaseCardDrag;

  beforeEach(() => {
    vi.clearAllMocks();
    onDrop = vi.fn<(result: CardDragResult) => void>();
    wrapper = createWrapper(2, 2);
    drag = new DatabaseCardDrag({ wrapper, onDrop });
  });

  afterEach(() => {
    drag.destroy();
    wrapper.remove();
    vi.restoreAllMocks();
  });

  it('does not call onDrop when movement is below the 6px threshold', () => {
    drag.beginTracking('row-0-0', 50, 30);

    // Move only 5px — below threshold
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 55, clientY: 30 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 55, clientY: 30 }));

    expect(onDrop).not.toHaveBeenCalled();
  });

  it('marks the source card, which stays in place at full opacity, after exceeding threshold', () => {
    drag.beginTracking('row-0-0', 50, 30);

    // Move 20px — past threshold
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 70, clientY: 30 }));

    const sourceCard = wrapper.querySelector('[data-row-id="row-0-0"]') as HTMLElement;

    expect(sourceCard.hasAttribute('data-blok-database-drag-source')).toBe(true);
    expect(sourceCard.style.opacity).toBe('');
  });

  it('removes ghost element from DOM after pointerup', () => {
    drag.beginTracking('row-0-0', 50, 30);

    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 70, clientY: 30 }));

    expect(document.querySelector('[data-blok-database-ghost]')).not.toBeNull();

    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 70, clientY: 30 }));

    expect(document.querySelector('[data-blok-database-ghost]')).toBeNull();
  });

  it('filters dragged card from drop position calculation, so a drop on its own place is no move', () => {
    wrapper.remove();
    wrapper = createWrapper(1, 3);
    drag.destroy();
    drag = new DatabaseCardDrag({ wrapper, onDrop });

    // Cards: row-0-0 (top 0–60), row-0-1 (top 60–120), row-0-2 (top 120–180)
    // Begin tracking row-0-0 (we are dragging it)
    drag.beginTracking('row-0-0', 50, 30);

    // Move past threshold to start drag
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 100 }));

    // Drop at clientY=80 which is clearly above row-0-1's midpoint (90)
    // With fix: cards = [row-0-1, row-0-2], clientY=80 < row-0-1 mid(90) → beforeEl = row-0-1, beforeIndex=0, afterRowId = null
    // Counted as its own neighbour, row-0-0 would not match its start and the drop would move it.
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: 80 }));

    expect(onDrop).not.toHaveBeenCalled();
  });

  // A drop back on the start would rewrite the row's position and add an undo step for nothing.
  it('moves nothing when a card is dropped back where it started', () => {
    drag.beginTracking('row-0-1', 50, 90);

    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 140 }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 95 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: 95 }));

    expect(onDrop).not.toHaveBeenCalled();
    expect(wrapper.querySelector('[data-blok-database-drag-source]')).toBeNull();
  });

  // The card stays in the DOM on a drop back, so the release would click it and open its page.
  it('does not let the release after a drag click the card', () => {
    const card = wrapper.querySelector<HTMLElement>('[data-row-id="row-0-1"]');
    const opened = vi.fn();

    card?.addEventListener('click', opened);
    drag.beginTracking('row-0-1', 50, 90);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 140 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: 95 }));
    card?.click();

    expect(opened).not.toHaveBeenCalled();
  });

  // r19 db-board-card-escape: Notion's card keeps its tint after Escape, the release and a pointer that comes and goes.
  it('keeps the card tinted after Escape until the next press', () => {
    const card = wrapper.querySelector<HTMLElement>('[data-row-id="row-0-1"]');

    drag.beginTracking('row-0-1', 50, 90);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 140 }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: 140 }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 300 }));

    expect(card?.hasAttribute('data-tint-held')).toBe(true);
    document.dispatchEvent(new PointerEvent('pointerdown'));
    expect(card?.hasAttribute('data-tint-held')).toBe(false);
  });

  // notion-motion.md Round 53 §9C: a drag cancelled with Escape opens nothing on release.
  it('does not open the card when a drag cancelled with Escape is released on it', async () => {
    const card = wrapper.querySelector<HTMLElement>('[data-row-id="row-0-1"]');
    const opened = vi.fn();

    card?.addEventListener('click', opened);
    drag.beginTracking('row-0-1', 50, 90);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 140 }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: 95 }));
    card?.click();

    expect(opened).not.toHaveBeenCalled();

    await new Promise((resolve) => setTimeout(resolve, 0));
    card?.click();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('cleans up previous tracking session when beginTracking is called again', () => {
    // Start tracking row-0-0
    drag.beginTracking('row-0-0', 50, 30);

    // Move past threshold to activate drag (creates ghost, adds listeners)
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 70, clientY: 30 }));

    expect(document.querySelector('[data-blok-database-ghost]')).not.toBeNull();

    const firstSourceCard = wrapper.querySelector('[data-row-id="row-0-0"]') as HTMLElement;

    expect(firstSourceCard.hasAttribute('data-blok-database-drag-source')).toBe(true);

    // Start tracking row-0-1 without pointerup — simulates concurrent call
    drag.beginTracking('row-0-1', 50, 90);

    // Previous ghost should be removed and the first card unmarked
    expect(document.querySelector('[data-blok-database-ghost]')).toBeNull();
    expect(firstSourceCard.hasAttribute('data-blok-database-drag-source')).toBe(false);

    // Now simulate pointerup — only the second tracking session should be active
    // Since we haven't moved past threshold for row-0-1, onDrop should NOT be called
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: 90 }));

    expect(onDrop).not.toHaveBeenCalled();
  });

  it('calls onDrop with correct data for cross-column card move', () => {
    // Drag row-0-0 from opt-0 to opt-1
    // opt-0 cards: row-0-0 (0–60), row-0-1 (60–120)
    // opt-1 cards: row-1-0 (0–60), row-1-1 (60–120)
    drag.beginTracking('row-0-0', 50, 30);

    // Move past threshold into opt-1 (opt-1 starts at x=200)
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 250, clientY: 30 }));

    // Drop at clientY=70 which is above row-1-1's midpoint (90)
    // cards in opt-1: [row-1-0, row-1-1]
    // clientY=70: > row-1-0 mid(30), < row-1-1 mid(90) → beforeEl = row-1-1
    // beforeIndex = 1, afterRowId = cards[0] = row-1-0
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 250, clientY: 70 }));

    expect(onDrop).toHaveBeenCalledWith({
      rowId: 'row-0-0',
      toOptionId: 'opt-1',
      beforeRowId: 'row-1-1',
      afterRowId: 'row-1-0',
    });
  });

  it('calls onDrop with correct data for within-column reorder', () => {
    wrapper.remove();
    wrapper = createWrapper(1, 3);
    drag.destroy();
    drag = new DatabaseCardDrag({ wrapper, onDrop });

    // Cards: row-0-0 (0–60), row-0-1 (60–120), row-0-2 (120–180)
    // Drag row-0-0 to after row-0-1 (between row-0-1 and row-0-2)
    drag.beginTracking('row-0-0', 50, 30);

    // Move past threshold
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 130 }));

    // Drop at clientY=130, which is above row-0-2's midpoint (120 + 60/2 = 150)
    // With fix, dragged row-0-0 is filtered out. Remaining: [row-0-1, row-0-2]
    // clientY=130: > row-0-1 mid(90), < row-0-2 mid(150) → beforeEl = row-0-2
    // beforeIndex = 1, afterRowId = cards[0] = row-0-1
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: 130 }));

    expect(onDrop).toHaveBeenCalledWith({
      rowId: 'row-0-0',
      toOptionId: 'opt-0',
      beforeRowId: 'row-0-2',
      afterRowId: 'row-0-1',
    });
  });

  it('shows a drop line and never displaces the cards below the insertion point', () => {
    drag.beginTracking('row-0-0', 50, 30);

    // Move past threshold — cursor at clientY=80 is above row-0-1 midpoint (90)
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 80 }));

    const card = wrapper.querySelector('[data-row-id="row-0-1"]') as HTMLElement;

    expect(document.querySelector('[data-blok-database-drop-line]')).not.toBeNull();
    expect(card.style.marginTop).toBe('');
  });

  it('fades the drop line out after pointer up', () => {
    drag.beginTracking('row-0-0', 50, 30);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 80 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: 80 }));

    const lines = Array.from(document.querySelectorAll<HTMLElement>('[data-blok-database-drop-line]'));

    expect(lines.every((line) => line.style.opacity === '0')).toBe(true);
  });

  // notion-motion.md Round 40 §2: the line fades 1→0 where it was, though the drop rebuilds the board.
  it('lets the drop line finish its fade when the drop tears the drag down', () => {
    // Earlier tests leave their own lines fading on real timers.
    document.querySelectorAll('[data-blok-database-drop-line]').forEach((line) => line.remove());
    vi.useFakeTimers();
    onDrop.mockImplementation(() => drag.destroy());
    drag.beginTracking('row-0-0', 50, 30);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 250, clientY: 80 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 250, clientY: 80 }));

    const lines = Array.from(document.querySelectorAll<HTMLElement>('[data-blok-database-drop-line]'));

    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(lines.map((line) => line.style.opacity)).toEqual(['0']);

    vi.advanceTimersByTime(200);

    expect(document.querySelector('[data-blok-database-drop-line]')).toBeNull();
    vi.useRealTimers();
  });

  // notion-live/motion-carddrag.json 4456/4464: when the line changes slot the old one fades 1→0 where it was
  // and a new one fades 0→1 at the new slot. Moving inside one slot keeps one line.
  it('crossfades the drop line when it changes slot, and keeps one line inside a slot', () => {
    document.querySelectorAll('[data-blok-database-drop-line]').forEach((line) => line.remove());
    drag.beginTracking('row-0-0', 50, 30);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 250, clientY: 20 }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 250, clientY: 25 }));

    expect(document.querySelectorAll('[data-blok-database-drop-line]')).toHaveLength(1);

    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 250, clientY: 80 }));

    const lines = Array.from(document.querySelectorAll<HTMLElement>('[data-blok-database-drop-line]'));

    expect(lines).toHaveLength(2);
    expect(lines.map((line) => line.style.opacity)).toEqual(['0', '']);
  });

  it('sets dragging attribute on wrapper during active drag', () => {
    drag.beginTracking('row-0-0', 50, 30);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 70, clientY: 30 }));

    expect(wrapper.hasAttribute('data-blok-database-dragging')).toBe(true);

    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 70, clientY: 30 }));

    expect(wrapper.hasAttribute('data-blok-database-dragging')).toBe(false);
  });

  it('draws the ghost flat: no shadow, no tilt, 0.4 opacity', () => {
    drag.beginTracking('row-0-0', 50, 30);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 70, clientY: 30 }));

    const ghost = document.querySelector('[data-blok-database-ghost]') as HTMLElement;

    expect(ghost.style.boxShadow).toBe('');
    expect(ghost.style.transform).toBe('');
    expect(ghost.style.opacity).toBe('0.4');
  });

  it('removes ghost element and does not call onDrop on Escape key', () => {
    drag.beginTracking('row-0-0', 50, 30);

    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 70, clientY: 30 }));

    expect(document.querySelector('[data-blok-database-ghost]')).not.toBeNull();

     
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(document.querySelector('[data-blok-database-ghost]')).toBeNull();
    expect(onDrop).not.toHaveBeenCalled();
  });
});
