import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseCardDrag } from '../../../../src/tools/database/database-card-drag';
import { DatabaseListRowDrag } from '../../../../src/tools/database/database-list-row-drag';

/**
 * Notion's slot flip (research/live-db-views-1.md, *-flip-grab-offset, walked
 * skipping lines that are fading out): walking down a 72.5px board card the line
 * moves below it at about 66% of the card, walking back up it returns at about
 * 64%. A 30px list row flips at 14.8 down and 13.3 up. Where the item was
 * grabbed does not matter.
 */

const box = (el: HTMLElement, top: number, height: number): HTMLElement => {
  Object.defineProperty(el, 'getBoundingClientRect', {
    value: () => ({ left: 0, top, right: 200, bottom: top + height, width: 200, height, x: 0, y: top, toJSON: () => ({}) }),
    configurable: true,
  });

  return el;
};

const pointer = (type: string, y: number): void => {
  document.dispatchEvent(new PointerEvent(type, { clientX: 20, clientY: y, button: 0, bubbles: true }));
};

/** One column, cards a, b, c, 72.5 tall, 8 apart: c spans 161 to 233.5. */
const board = (): HTMLElement => {
  const wrapper = document.createElement('div');
  const column = box(document.createElement('div'), 0, 300);

  column.setAttribute('data-blok-database-column', '');
  column.setAttribute('data-option-id', 'o');
  ['a', 'b', 'c'].forEach((id, i) => {
    const card = box(document.createElement('div'), i * 80.5, 72.5);

    card.setAttribute('data-blok-database-card', '');
    card.setAttribute('data-row-id', id);
    column.appendChild(card);
  });
  wrapper.appendChild(column);
  document.body.appendChild(wrapper);

  return wrapper;
};

/** Rows a, b, c, d, 30 tall, 32 apart: c spans 64 to 94. */
const list = (): HTMLElement => {
  const wrapper = document.createElement('div');

  ['a', 'b', 'c', 'd'].forEach((id, i) => {
    const row = box(document.createElement('div'), i * 32, 30);

    row.setAttribute('data-blok-database-list-row', '');
    row.setAttribute('data-row-id', id);
    wrapper.appendChild(row);
  });
  document.body.appendChild(wrapper);

  return wrapper;
};

describe('drop slot flip, Notion\'s points', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  /** Drags `rowId` from `fromY`, walks through `ys`, drops at the last one. */
  const cardDrop = (rowId: string, fromY: number, ys: number[]): unknown => {
    const onDrop = vi.fn();
    const drag = new DatabaseCardDrag({ wrapper: board(), onDrop });

    drag.beginTracking(rowId, 20, fromY);
    ys.forEach((y) => pointer('pointermove', y));
    pointer('pointerup', ys[ys.length - 1]);
    drag.destroy();
    document.body.replaceChildren();

    return onDrop.mock.calls[0]?.[0];
  };

  it('board: walking down, the line stays above a card until 66% of it', () => {
    // 161 + 0.66 * 72.5 = 208.85.
    expect(cardDrop('a', 10, [100, 180, 208.5])).toMatchObject({ beforeRowId: 'c' });
    expect(cardDrop('a', 10, [100, 180, 209.2])).toMatchObject({ beforeRowId: null, afterRowId: 'c' });
  });

  it('board: walking back up, the line stays below until 64% of the card', () => {
    // 161 + 0.64 * 72.5 = 207.4.
    expect(cardDrop('a', 10, [100, 180, 211, 207.8])).toMatchObject({ beforeRowId: null, afterRowId: 'c' });
    expect(cardDrop('a', 10, [100, 180, 211, 207])).toMatchObject({ beforeRowId: 'c' });
  });

  it('board: the grab point does not move the flip', () => {
    expect(cardDrop('a', 70, [100, 180, 208.5])).toMatchObject({ beforeRowId: 'c' });
    expect(cardDrop('a', 70, [100, 180, 209.2])).toMatchObject({ beforeRowId: null });
  });

  const listDrop = (ys: number[]): unknown => {
    const onDrop = vi.fn();
    const drag = new DatabaseListRowDrag({ wrapper: list(), onDrop });

    drag.beginTracking('a', 20, 10);
    ys.forEach((y) => pointer('pointermove', y));
    pointer('pointerup', ys[ys.length - 1]);
    drag.destroy();
    document.body.replaceChildren();

    return onDrop.mock.calls[0]?.[0];
  };

  it('list: walking down, a row flips at 14.7 of 30', () => {
    expect(listDrop([40, 64 + 14.5])).toMatchObject({ beforeRowId: 'c' });
    expect(listDrop([40, 64 + 15])).toMatchObject({ beforeRowId: 'd' });
  });

  it('list: walking back up, it flips back at 13.3 of 30', () => {
    expect(listDrop([40, 64 + 16, 64 + 13.6])).toMatchObject({ beforeRowId: 'd' });
    expect(listDrop([40, 64 + 16, 64 + 13])).toMatchObject({ beforeRowId: 'c' });
  });
});
