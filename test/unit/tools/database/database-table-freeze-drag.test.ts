import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { DatabaseTableFreezeDrag } from '../../../../src/tools/database/database-table-freeze-drag';
import * as tooltip from '../../../../src/components/utils/tooltip';

vi.mock('../../../../src/components/utils/tooltip', () => ({ hide: vi.fn(), onHover: vi.fn(), offHover: vi.fn(), showReadout: vi.fn() }));
import type { TableState } from '../../../../src/tools/database/database-table-grid';

const box = (el: Element, x: number, y: number, width: number, height: number): void => {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x, y, width, height }));
};

/** Name 500..780, Date 780..980, Stage 980..1180, Files 1180..1380; header 385..421, body to 709. */
const grid = (frozen: number): HTMLElement => {
  const el = document.createElement('div');
  const header = document.createElement('div');

  el.setAttribute('data-blok-database-table-grid', '');
  header.setAttribute('data-blok-database-table-header', '');
  el.appendChild(header);
  [['name', 500, 280], ['date', 780, 200], ['stage', 980, 200], ['files', 1180, 200]].forEach(([id, x, width], index) => {
    const cell = document.createElement('div');

    cell.setAttribute('data-blok-database-table-column-header', '');
    cell.setAttribute('data-property-id', String(id));
    if (index < frozen) cell.setAttribute('data-frozen', '');
    if (index === frozen - 1) cell.setAttribute('data-frozen-edge', '');
    header.appendChild(cell);
    box(cell, Number(x), 385, Number(width), 36);
  });
  box(header, 500, 385, 880, 36);
  box(el, 500, 385, 880, 324);
  document.body.appendChild(el);

  return el;
};

const at = (type: string, target: EventTarget, x: number, y: number): PointerEvent => {
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y });

  target.dispatchEvent(event);

  return event;
};

const handle = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-database-table-freeze-handle]');
const snap = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-database-table-freeze-snap]');

const drags: DatabaseTableFreezeDrag[] = [];

const setup = (frozen: number): { el: HTMLElement; onCommit: ReturnType<typeof vi.fn>; state: TableState } => {
  const el = grid(frozen);
  const onCommit = vi.fn();
  const state = { busy: false } as unknown as TableState;

  drags.push(new DatabaseTableFreezeDrag({ grid: el, state, frozen: () => frozen, onCommit, t: (key, vars) => (vars === undefined ? key : `${key} ${JSON.stringify(vars)}`) }));

  return { el, onCommit, state };
};

// r6-notion-b item 16: the freeze divider is an 8px handle in the table body, 11px inside the last frozen column's edge.
describe('table freeze divider drag', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    // A shown handle and a drag listen on the document, so they would run on into the next test.
    drags.splice(0).forEach((drag) => drag.destroy());
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('shows an 8px handle in the body at the last frozen column\'s edge', () => {
    const { el } = setup(2);

    at('pointermove', el, 975, 560);

    expect(handle()?.style.left).toBe('969px');
    expect(handle()?.style.width).toBe('8px');
    expect(handle()?.style.top).toBe('421px');
    expect(handle()?.style.height).toBe('288px');
  });

  it('shows no handle over the header row (the resize handle is there), nor away from the edge', () => {
    const { el } = setup(2);

    at('pointermove', el, 975, 400);
    expect(handle()).toBeNull();
    at('pointermove', el, 900, 560);
    expect(handle()).toBeNull();
  });

  it('shows no handle when nothing is frozen', () => {
    const { el } = setup(0);

    at('pointermove', el, 975, 560);
    expect(handle()).toBeNull();
  });

  it('a drag snaps to the nearest column boundary and applies on release', () => {
    const { el, onCommit, state } = setup(2);

    at('pointermove', el, 975, 560);
    const grip = handle();

    if (grip === null) throw new Error('no handle');
    at('pointerdown', grip, 975, 560);
    expect(state.busy).toBe(true);

    // Past Stage's middle (1080): 3 columns. Stage's border is its box's last pixel (1179); the snap
    // line sits 8px left of it, as Notion's (r9-audit-db).
    at('pointermove', document, 1090, 560);
    expect(snap()?.style.left).toBe('1171px');
    expect(snap()?.style.top).toBe('385px');
    expect(snap()?.style.height).toBe('324px');

    // Left of Name's middle (640): no columns, no snap line.
    at('pointermove', document, 630, 560);
    expect(snap()).toBeNull();

    at('pointermove', document, 1190, 560);
    at('pointerup', document, 1190, 560);
    expect(onCommit).toHaveBeenCalledWith(3);
    expect(state.busy).toBe(false);
    expect(snap()).toBeNull();
  });

  it('names the result by the pointer while dragged, and drops the hover hint so it cannot come back over it', () => {
    const { el } = setup(2);

    at('pointermove', el, 975, 560);
    const grip = handle();

    if (grip === null) throw new Error('no handle');
    expect(tooltip.onHover).toHaveBeenCalledWith(grip, 'tools.database.tableFreezeDragHint', expect.objectContaining({ placement: 'right' }));
    at('pointerdown', grip, 975, 560);
    expect(tooltip.offHover).toHaveBeenCalledWith(grip);
    at('pointermove', document, 1090, 560);

    expect(tooltip.showReadout).toHaveBeenLastCalledWith(expect.any(HTMLElement), 'tools.database.tableFreezeColumns {"count":3}', expect.objectContaining({ placement: 'right' }));
    // Still the current count: the hover text stays.
    at('pointermove', document, 1000, 560);
    expect(tooltip.showReadout).toHaveBeenLastCalledWith(expect.any(HTMLElement), 'tools.database.tableFreezeDragHint', expect.anything());
  });

  // r19 db-table-frozen-column-reposition: the handle covers the row, and Notion's row keeps its Open pill.
  it('marks the row under the handle, and looks again only when the pointer leaves that row', () => {
    const { el } = setup(2);
    const rows = [560, 597].map((top) => {
      const row = document.createElement('div');

      row.setAttribute('data-blok-database-table-row', '');
      el.appendChild(row);
      box(row, 500, top, 880, 37);

      return row;
    });
    const look = vi.fn((_x: number, y: number) => rows.filter((row) => {
      const r = row.getBoundingClientRect();

      return y >= r.top && y < r.bottom;
    }));

    Object.defineProperty(document, 'elementsFromPoint', { value: look, configurable: true });
    const marked = (): boolean[] => rows.map((row) => row.hasAttribute('data-under-freeze'));

    at('pointermove', el, 975, 565);
    expect(marked()).toEqual([true, false]);
    const grip = handle();

    if (grip === null) throw new Error('no handle');
    at('pointermove', grip, 975, 575);
    expect(look).toHaveBeenCalledTimes(1);
    at('pointerdown', grip, 975, 575);
    at('pointermove', document, 1190, 600);
    expect(marked()).toEqual([false, true]);
    at('pointerup', document, 1190, 600);
    expect(marked()).toEqual([false, false]);
    Reflect.deleteProperty(document, 'elementsFromPoint');
  });

  it('moves the mark to the row that a scroll brings under a still pointer, and stops when the handle goes', () => {
    const { el } = setup(2);
    const rows = [560, 597].map((top) => {
      const row = document.createElement('div');

      row.setAttribute('data-blok-database-table-row', '');
      el.appendChild(row);
      box(row, 500, top, 880, 37);

      return row;
    });
    const look = vi.fn(() => [rows[0]]);

    Object.defineProperty(document, 'elementsFromPoint', { value: look, configurable: true });
    const marked = (): boolean[] => rows.map((row) => row.hasAttribute('data-under-freeze'));

    at('pointermove', el, 975, 565);
    expect(marked()).toEqual([true, false]);
    const grip = handle();

    if (grip === null) throw new Error('no handle');
    // The page scrolls by one row: the second row is now where the first was.
    box(rows[0], 500, 523, 880, 37);
    box(rows[1], 500, 560, 880, 37);
    look.mockReturnValue([rows[1]]);
    // A scroll event does not bubble, and any ancestor can be the scroller.
    el.dispatchEvent(new Event('scroll'));
    expect(marked()).toEqual([false, true]);
    expect(look).toHaveBeenLastCalledWith(975, 565);
    at('pointermove', grip, 975, 568);
    expect(marked()).toEqual([false, true]);
    expect(look).toHaveBeenCalledTimes(2);

    at('pointerleave', grip, 900, 568);
    el.dispatchEvent(new Event('scroll'));
    expect(marked()).toEqual([false, false]);
    expect(look).toHaveBeenCalledTimes(2);
    Reflect.deleteProperty(document, 'elementsFromPoint');
  });

  it('marks the new row when a render replaces the one under a still pointer', () => {
    const { el } = setup(2);
    const add = (): HTMLElement => {
      const row = document.createElement('div');

      row.setAttribute('data-blok-database-table-row', '');
      el.appendChild(row);
      box(row, 500, 560, 880, 37);

      return row;
    };
    const old = add();

    Object.defineProperty(document, 'elementsFromPoint', { value: () => [...el.querySelectorAll('[data-blok-database-table-row]')], configurable: true });
    at('pointermove', el, 975, 565);
    expect(old.hasAttribute('data-under-freeze')).toBe(true);
    old.remove();
    const fresh = add();

    at('pointermove', el, 975, 566);
    expect(fresh.hasAttribute('data-under-freeze')).toBe(true);
    Reflect.deleteProperty(document, 'elementsFromPoint');
  });

  it('a release on the current count writes nothing', () => {
    const { el, onCommit } = setup(2);

    at('pointermove', el, 975, 560);
    const grip = handle();

    if (grip === null) throw new Error('no handle');
    at('pointerdown', grip, 975, 560);
    at('pointermove', document, 1000, 560);
    at('pointerup', document, 1000, 560);

    expect(onCommit).not.toHaveBeenCalled();
  });

  it('Escape cancels the drag', () => {
    const { el, onCommit } = setup(2);

    at('pointermove', el, 975, 560);
    const grip = handle();

    if (grip === null) throw new Error('no handle');
    at('pointerdown', grip, 975, 560);
    at('pointermove', document, 1190, 560);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    at('pointerup', document, 1190, 560);

    expect(onCommit).not.toHaveBeenCalled();
  });
});
