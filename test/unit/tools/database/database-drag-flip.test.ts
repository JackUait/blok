import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseCardDrag } from '../../../../src/tools/database/database-card-drag';
import { DatabaseListRowDrag } from '../../../../src/tools/database/database-list-row-drag';

/**
 * Notion's slot flip (research/live-db-views-1.md, *-flip-grab-offset): walking
 * down a 72.5px board card the line moves below it at about 68% of the card,
 * walking back up it returns at about 65%. A 30px list row flips at 15.3 down
 * and 13.3 up. Where the item was grabbed does not matter.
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

  it('board: walking down, the line stays above a card until 68% of it', () => {
    // 161 + 0.67 * 72.5 = 209.6: still above c.
    expect(cardDrop('a', 10, [100, 180, 209.6])).toMatchObject({ beforeRowId: 'c' });
    // 161 + 0.69 * 72.5 = 211: below c.
    expect(cardDrop('a', 10, [100, 180, 211])).toMatchObject({ beforeRowId: null, afterRowId: 'c' });
  });

  it('board: walking back up, the line stays below until 65% of the card', () => {
    // Below at 211, then back to 66% (208.9): still below.
    expect(cardDrop('a', 10, [100, 180, 211, 208.9])).toMatchObject({ beforeRowId: null, afterRowId: 'c' });
    // Back to 64% (207.4): above again.
    expect(cardDrop('a', 10, [100, 180, 211, 207.4])).toMatchObject({ beforeRowId: 'c' });
  });

  it('board: the grab point does not move the flip', () => {
    expect(cardDrop('a', 70, [100, 180, 209.6])).toMatchObject({ beforeRowId: 'c' });
    expect(cardDrop('a', 70, [100, 180, 211])).toMatchObject({ beforeRowId: null });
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

  it('list: walking down, a row flips at 15.3 of 30', () => {
    expect(listDrop([40, 64 + 15])).toMatchObject({ beforeRowId: 'c' });
    expect(listDrop([40, 64 + 15.6])).toMatchObject({ beforeRowId: 'd' });
  });

  it('list: walking back up, it flips back at 13.3 of 30', () => {
    expect(listDrop([40, 64 + 16, 64 + 13.6])).toMatchObject({ beforeRowId: 'd' });
    expect(listDrop([40, 64 + 16, 64 + 13])).toMatchObject({ beforeRowId: 'c' });
  });
});
