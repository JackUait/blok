import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseListRowDrag } from '../../../../src/tools/database/database-list-row-drag';
import type { ListRowDragResult } from '../../../../src/tools/database/database-list-row-drag';

/**
 * Creates a wrapper with list rows for testing.
 * Each row has data-blok-database-list-row and data-row-id.
 * Each row is 40px tall, stacked vertically.
 */
const createWrapper = (rowCount: number): HTMLDivElement => {
  const wrapper = document.createElement('div');

  wrapper.setAttribute('data-blok-database-list', '');

  for (let i = 0; i < rowCount; i++) {
    const row = document.createElement('div');

    row.setAttribute('data-blok-database-list-row', '');
    row.setAttribute('data-row-id', `row-${i}`);

    const top = i * 40;
    const bottom = top + 40;

    Object.defineProperty(row, 'getBoundingClientRect', {
      value: () => ({
        left: 0,
        right: 400,
        top,
        bottom,
        width: 400,
        height: 40,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }),
      configurable: true,
    });

    wrapper.appendChild(row);
  }

  document.body.appendChild(wrapper);

  return wrapper;
};

describe('DatabaseListRowDrag', () => {
  let wrapper: HTMLDivElement;
  let onDrop: ReturnType<typeof vi.fn<(result: ListRowDragResult) => void>>;
  let drag: DatabaseListRowDrag;

  beforeEach(() => {
    vi.clearAllMocks();
    onDrop = vi.fn<(result: ListRowDragResult) => void>();
    wrapper = createWrapper(4);
    drag = new DatabaseListRowDrag({ wrapper, onDrop });
  });

  afterEach(() => {
    drag.destroy();
    wrapper.remove();
    vi.restoreAllMocks();
  });

  it('does not call onDrop when movement is below the 6px threshold', () => {
    drag.beginTracking('row-0', 0, 0);

    // Move only 5px vertically — below threshold
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 5 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 5 }));

    expect(onDrop).not.toHaveBeenCalled();
  });

  it('creates ghost element after exceeding threshold', () => {
    drag.beginTracking('row-0', 0, 0);

    // Move 20px vertically — past threshold
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 20 }));

    expect(document.querySelector('[data-blok-database-ghost]')).not.toBeNull();
  });

  // findings-listgallery L21: Notion's row copy follows the pointer on both axes.
  it('moves the ghost with the pointer on both axes, keeping the grab point under it', () => {
    drag.beginTracking('row-1', 100, 50);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 130, clientY: 70 }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 160, clientY: 90 }));
    const ghost = document.querySelector<HTMLElement>('[data-blok-database-ghost]');

    expect(ghost?.style.left).toBe('60px');
    expect(ghost?.style.top).toBe('80px');
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 160, clientY: 90 }));
  });

  it('keeps the ghost under the pointer inside a transformed ancestor, where fixed is not the viewport', () => {
    const shift = { x: 30, y: 81 };
    const native = HTMLElement.prototype.getBoundingClientRect;

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (!this.hasAttribute('data-blok-database-ghost')) return native.call(this);
      const left = parseFloat(this.style.left) + shift.x;
      const top = parseFloat(this.style.top) + shift.y;

      return DOMRect.fromRect({ x: left, y: top, width: 400, height: 40 });
    });
    drag.beginTracking('row-1', 100, 50);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 160, clientY: 90 }));
    const ghost = document.querySelector<HTMLElement>('[data-blok-database-ghost]');

    expect(ghost?.getBoundingClientRect().left).toBe(60);
    expect(ghost?.getBoundingClientRect().top).toBe(80);
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 160, clientY: 90 }));
  });

  it('removes ghost element on pointerup', () => {
    drag.beginTracking('row-0', 0, 0);

    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 20 }));
    expect(document.querySelector('[data-blok-database-ghost]')).not.toBeNull();

    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 20 }));
    expect(document.querySelector('[data-blok-database-ghost]')).toBeNull();
  });

  it('marks the source row and leaves it at full opacity during drag', () => {
    drag.beginTracking('row-0', 0, 0);

    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 20 }));

    const sourceRow = wrapper.querySelector('[data-row-id="row-0"]') as HTMLElement;

    expect(sourceRow.hasAttribute('data-blok-database-drag-source')).toBe(true);
    expect(sourceRow.style.opacity).toBe('');
  });

  it('calls onDrop with correct result for downward move (row-0 dragged between row-1 and row-2)', () => {
    // Rows: row-0 (0–40), row-1 (40–80), row-2 (80–120), row-3 (120–160)
    // Drag row-0 downward so it lands between row-1 and row-2
    // With row-0 filtered out, remaining rows: row-1 (40–80), row-2 (80–120), row-3 (120–160)
    // Drop at clientY=85: > row-1 mid(60), < row-2 mid(100) → beforeEl = row-2
    // beforeIndex=1, afterRowId = rows[0] = row-1
    drag.beginTracking('row-0', 0, 0);

    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 85 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 85 }));

    expect(onDrop).toHaveBeenCalledWith({
      rowId: 'row-0',
      beforeRowId: 'row-2',
      afterRowId: 'row-1',
    });
  });

  it('calls onDrop with null beforeRowId when dropped at end', () => {
    // Drop row-0 past the last row (row-3 ends at 160, midpoint=140)
    // clientY=200 > all midpoints → beforeEl = null
    // afterRowId = last row = row-3
    drag.beginTracking('row-0', 0, 0);

    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 200 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 200 }));

    expect(onDrop).toHaveBeenCalledWith({
      rowId: 'row-0',
      beforeRowId: null,
      afterRowId: 'row-3',
    });
  });

  it('cancels drag on Escape key', () => {
    drag.beginTracking('row-0', 0, 0);

    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 20 }));
    expect(document.querySelector('[data-blok-database-ghost]')).not.toBeNull();

     
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(document.querySelector('[data-blok-database-ghost]')).toBeNull();
    expect(onDrop).not.toHaveBeenCalled();
  });

  // Notion keeps the held row at its 0.06 fill after Escape; without the mark the held button shows the 0.10 press.
  it('keeps the source mark after Escape until the pointer is released', () => {
    const row = wrapper.querySelector<HTMLElement>('[data-row-id="row-0"]');

    drag.beginTracking('row-0', 0, 0);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 80 }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(row?.hasAttribute('data-blok-database-drag-source')).toBe(true);
    expect(wrapper.hasAttribute('data-blok-database-list-row-dragging')).toBe(false);

    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 80 }));

    expect(row?.hasAttribute('data-blok-database-drag-source')).toBe(false);
  });

  // Notion's row takes keyboard focus after Escape: its ring and 0.06 fill (r11-audit-db db-list-row-escape).
  it('focuses the dragged row after Escape, without scrolling, and keeps it after the release', () => {
    const row = wrapper.querySelector<HTMLElement>('[data-row-id="row-0"]');

    row?.setAttribute('tabindex', '-1');
    const focus = vi.spyOn(row as HTMLElement, 'focus');

    drag.beginTracking('row-0', 0, 0);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 80 }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(row).toHaveFocus();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });

    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 80 }));

    expect(row).toHaveFocus();
  });

  it('moves no focus on an Escape before the drag starts', () => {
    const row = wrapper.querySelector<HTMLElement>('[data-row-id="row-0"]');

    row?.setAttribute('tabindex', '-1');
    drag.beginTracking('row-0', 0, 0);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(row).not.toHaveFocus();
  });

  it('drops the held source mark on destroy', () => {
    const row = wrapper.querySelector<HTMLElement>('[data-row-id="row-0"]');

    drag.beginTracking('row-0', 0, 0);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 80 }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    drag.destroy();

    expect(row?.hasAttribute('data-blok-database-drag-source')).toBe(false);
  });

  it('cancels on Escape while a block holds focus, as after a reload', () => {
    // Blok's editor hears keydown in capture on document; with a block focused it
    // stops an Escape there to enter navigation mode.
    const editorEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') event.stopPropagation();
    };
    const block = document.createElement('div');

    block.contentEditable = 'true';
    document.body.appendChild(block);
    document.addEventListener('keydown', editorEscape, true);

    drag.beginTracking('row-0', 0, 0);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 120 }));
    block.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 120 }));

    document.removeEventListener('keydown', editorEscape, true);
    block.remove();

    expect(onDrop).not.toHaveBeenCalled();
    expect(document.querySelector('[data-blok-database-ghost]')).toBeNull();
  });

  // notion-motion.md Round 53 §7: a drag cancelled with Escape opens nothing on release.
  it('does not open the row when a drag cancelled with Escape is released on it', async () => {
    const row = wrapper.querySelector<HTMLElement>('[data-row-id="row-0"]');
    const opened = vi.fn();

    row?.addEventListener('click', opened);
    drag.beginTracking('row-0', 0, 0);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 80 }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 5 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 5 }));
    row?.click();

    expect(opened).not.toHaveBeenCalled();

    await new Promise((resolve) => setTimeout(resolve, 0));
    row?.click();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('still opens the row on release after Escape pressed before the drag began', () => {
    const row = wrapper.querySelector<HTMLElement>('[data-row-id="row-0"]');
    const opened = vi.fn();

    row?.addEventListener('click', opened);
    drag.beginTracking('row-0', 0, 0);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 2 }));
    row?.click();

    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('shows a drop line on the row-1 | row-2 seam and never displaces a row', () => {
    // Drag row-1; clientY=85 lands before row-2, whose top edge is at 80.
    drag.beginTracking('row-1', 0, 40);

    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 85 }));

    const row2 = wrapper.querySelector('[data-row-id="row-2"]') as HTMLElement;
    const line = document.querySelector<HTMLElement>('[data-blok-database-drop-line]');

    expect(line?.style.top).toBe('78px');
    expect(row2.style.marginTop).toBe('');
  });

  // notion-motion.md Round 52 §1: the line's top is the target row's top − 2, even with a gap above the row.
  it('centres the drop line on the target row\'s top, not on the gap above it', () => {
    const row1 = wrapper.querySelector('[data-row-id="row-1"]') as HTMLElement;

    Object.defineProperty(row1, 'getBoundingClientRect', {
      value: () => ({ left: 0, right: 400, top: 40, bottom: 76, width: 400, height: 36, x: 0, y: 40, toJSON: () => ({}) }),
      configurable: true,
    });
    drag.beginTracking('row-0', 0, 0);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 85 }));

    expect(document.querySelector<HTMLElement>('[data-blok-database-drop-line]')?.style.top).toBe('78px');
  });

  // notion-motion.md Round 52 §1: Notion's copy is the row's 30px; the row's own margins stay out of it.
  it('drops the row\'s margins from the ghost copy', () => {
    drag.beginTracking('row-0', 0, 0);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 20 }));

    expect(document.querySelector<HTMLElement>('[data-blok-database-ghost] > [data-blok-database-list-row]')?.style.margin).toBe('0px');
  });

  // notion-motion.md Round 52 §1: the cursor is `default` while a row drags.
  it('marks the list while a row drags, and clears it after', () => {
    drag.beginTracking('row-0', 0, 0);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 20 }));

    expect(wrapper.hasAttribute('data-blok-database-list-row-dragging')).toBe(true);
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 20 }));
    expect(wrapper.hasAttribute('data-blok-database-list-row-dragging')).toBe(false);
  });

  it('fades the drop line out after pointerup', () => {
    drag.beginTracking('row-1', 0, 40);

    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 85 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 85 }));

    const lines = Array.from(document.querySelectorAll<HTMLElement>('[data-blok-database-drop-line]'));

    expect(lines.every((line) => line.style.opacity === '0')).toBe(true);
  });
  // notion-live/motion-r14-listdrag.json 2327/2334: when the line changes slot the old one fades 1→0 where it was
  // and a new one fades 0→1 at the new slot. Moving inside one slot keeps one line.
  it('crossfades the drop line when it changes slot, and keeps one line inside a slot', () => {
    document.querySelectorAll('[data-blok-database-drop-line]').forEach((line) => line.remove());
    drag.beginTracking('row-0', 0, 0);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 85 }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 88 }));

    expect(document.querySelectorAll('[data-blok-database-drop-line]')).toHaveLength(1);

    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 125 }));

    const lines = Array.from(document.querySelectorAll<HTMLElement>('[data-blok-database-drop-line]'));

    expect(lines.map((line) => [line.style.top, line.style.opacity])).toEqual([['78px', '0'], ['118px', '']]);
  });
});

// r14 db-list-row-between-groups: Notion moves a row dropped in another group into that group.
describe('DatabaseListRowDrag across groups', () => {
  const rowIn = (group: HTMLElement, id: string, top: number): HTMLElement => {
    const row = document.createElement('div');

    row.setAttribute('data-blok-database-list-row', '');
    row.setAttribute('data-row-id', id);
    Object.defineProperty(row, 'getBoundingClientRect', {
      value: () => DOMRect.fromRect({ x: 0, y: top, width: 400, height: 40 }),
      configurable: true,
    });
    group.querySelector('[data-blok-database-list-rows]')?.appendChild(row);

    return row;
  };
  const groupOf = (wrapper: HTMLElement, optionId: string, top: number, collapsed = false): HTMLElement => {
    const group = document.createElement('div');
    const rows = document.createElement('div');

    Object.defineProperty(group, 'getBoundingClientRect', {
      value: () => DOMRect.fromRect({ x: 0, y: top, width: 400, height: 100 }),
      configurable: true,
    });

    group.setAttribute('data-blok-database-list-group', '');
    group.setAttribute('data-option-id', optionId);
    group.toggleAttribute('data-collapsed', collapsed);
    rows.setAttribute('data-blok-database-list-rows', '');
    group.appendChild(rows);
    wrapper.appendChild(group);

    return group;
  };
  let wrapper: HTMLDivElement;
  let onDrop: ReturnType<typeof vi.fn<(result: ListRowDragResult) => void>>;
  let drag: DatabaseListRowDrag;

  beforeEach(() => {
    vi.clearAllMocks();
    wrapper = document.createElement('div');
    document.body.appendChild(wrapper);
    // Group a from 0: a1 (0-40), a2 (40-80). Group b from 100: b1 (120-160), b2 (160-200).
    const a = groupOf(wrapper, 'a', 0);
    const b = groupOf(wrapper, 'b', 100);

    rowIn(a, 'a1', 0);
    rowIn(a, 'a2', 40);
    rowIn(b, 'b1', 120);
    rowIn(b, 'b2', 160);
    onDrop = vi.fn<(result: ListRowDragResult) => void>();
    drag = new DatabaseListRowDrag({ wrapper, onDrop });
  });

  afterEach(() => {
    drag.destroy();
    wrapper.remove();
    vi.restoreAllMocks();
  });

  it('names the group of the row below the line and the group the row came from', () => {
    drag.beginTracking('a1', 0, 10);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 165 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 165 }));

    expect(onDrop).toHaveBeenCalledWith({ rowId: 'a1', beforeRowId: 'b2', afterRowId: 'b1', groupKey: 'b', fromGroupKey: 'a' });
  });

  it('drops a neighbour from another group at the top of a group', () => {
    drag.beginTracking('a1', 0, 10);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 125 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 125 }));

    expect(onDrop).toHaveBeenCalledWith({ rowId: 'a1', beforeRowId: 'b1', afterRowId: null, groupKey: 'b', fromGroupKey: 'a' });
  });

  // Notion's table walk keeps the line under a group's last row until the pointer reaches the next group.
  it('drops at the end of a group while the pointer is above the next group', () => {
    drag.beginTracking('b2', 0, 170);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 90 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 90 }));

    expect(onDrop).toHaveBeenCalledWith({ rowId: 'b2', beforeRowId: null, afterRowId: 'a2', groupKey: 'a', fromGroupKey: 'b' });
  });

  it('draws the line under the group\'s last row there', () => {
    drag.beginTracking('b2', 0, 170);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 90 }));
    const line = document.querySelector<HTMLElement>('[data-blok-database-drop-line]');

    expect(line?.style.top).toBe('78px');
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 90 }));
  });

  it('skips the rows of a folded group', () => {
    const folded = groupOf(wrapper, 'c', 0, true);

    rowIn(folded, 'c1', 0);
    drag.beginTracking('a1', 0, 10);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 400 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 400 }));

    expect(onDrop).toHaveBeenCalledWith({ rowId: 'a1', beforeRowId: null, afterRowId: 'b2', groupKey: 'b', fromGroupKey: 'a' });
  });
});
