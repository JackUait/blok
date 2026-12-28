import { afterEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../src/components/core';
import { Database, DatabaseRow, Paragraph } from '../../../../src/tools';
import { DatabaseTableView } from '../../../../src/tools/database/database-table-view';
import type { BlokModules } from '../../../../src/types-internal/blok-modules';
import type { OutputData } from '../../../../types';

const booted: Array<{ core: Core; holder: HTMLDivElement }> = [];

const seed = (count: number): OutputData => ({
  blocks: [
    {
      id: 'db',
      type: 'database',
      data: {
        schema: [
          { id: 't', name: 'Title', type: 'title', position: 'a0' },
          { id: 'd', name: 'Done', type: 'checkbox', position: 'a1' },
        ],
        views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
        activeViewId: 'v',
      },
      content: Array.from({ length: count }, (_value, i) => `r${i}`),
    },
    ...Array.from({ length: count }, (_value, i) => ({
      id: `r${i}`, type: 'database-row', parent: 'db', data: { position: `a${i}`, title: `Row ${i}`, properties: { t: `Row ${i}`, d: false } },
    })),
  ],
});

const boot = async (data: OutputData): Promise<{ Blok: BlokModules; holder: HTMLElement }> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const core = new Core({
    holder,
    dataModel: 'hierarchical',
    tools: { paragraph: { class: Paragraph }, database: { class: Database }, 'database-row': { class: DatabaseRow } },
    data,
  });

  booted.push({ core, holder });
  await core.isReady;

  return { Blok: core.moduleInstances, holder };
};

const rows = (holder: HTMLElement): HTMLElement[] => [...holder.querySelectorAll<HTMLElement>('[data-blok-database-table-row]')];

const checkbox = (rowEl: HTMLElement): HTMLElement => {
  const cell = rowEl.querySelector<HTMLElement>('[role="gridcell"][data-property-id="d"]');

  if (cell === null) throw new Error('no checkbox cell');

  return cell;
};

const settled = (): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, 50);
});

const destroyQuietly = (module: unknown): void => {
  const destroy = typeof module === 'object' && module !== null && 'destroy' in module ? module.destroy : undefined;

  try {
    if (typeof destroy === 'function') destroy.call(module);
  } catch {
    // A module torn down before its neighbour may throw.
  }
};

describe('a change in one row of a table', () => {
  afterEach(() => {
    for (const { core, holder } of booted.splice(0)) {
      Object.values(core.moduleInstances).forEach(destroyQuietly);
      holder.remove();
    }
    vi.restoreAllMocks();
  });

  it('draws only that row again: a checkbox, its undo and its redo', async () => {
    const { Blok, holder } = await boot(seed(8));

    await settled();
    const before = rows(holder);
    const others = (): boolean[] => rows(holder).map((el, i) => i === 3 || el === before[i]);

    expect(before).toHaveLength(8);
    checkbox(before[3]).click();
    await settled();
    expect(checkbox(rows(holder)[3]).querySelector('[data-state="checked"]')).not.toBeNull();
    expect(others()).not.toContain(false);

    Blok.YjsManager.undo();
    await settled();
    expect(checkbox(rows(holder)[3]).querySelector('[data-state="checked"]')).toBeNull();
    expect(others()).not.toContain(false);

    Blok.YjsManager.redo();
    await settled();
    expect(checkbox(rows(holder)[3]).querySelector('[data-state="checked"]')).not.toBeNull();
    expect(others()).not.toContain(false);
  }, 30_000);

  it('keeps every other row when one is deleted and comes back', async () => {
    const { Blok, holder } = await boot(seed(6));

    await settled();
    const before = rows(holder);

    const gone = Blok.BlockManager.getBlockById('r2');

    if (gone === undefined) throw new Error('no row block');
    await Blok.BlockManager.removeBlock(gone);
    await settled();
    expect(rows(holder)).toEqual(before.filter((_el, i) => i !== 2));

    Blok.YjsManager.undo();
    await settled();
    expect(rows(holder).map((el) => el.getAttribute('data-row-id'))).toEqual(['r0', 'r1', 'r2', 'r3', 'r4', 'r5']);
    expect(rows(holder).filter((_el, i) => i !== 2)).toEqual(before.filter((_el, i) => i !== 2));
  }, 30_000);
});

describe('one action on many rows of a table', () => {
  afterEach(() => {
    for (const { core, holder } of booted.splice(0)) {
      Object.values(core.moduleInstances).forEach(destroyQuietly);
      holder.remove();
    }
    vi.restoreAllMocks();
  });

  const grid = (holder: HTMLElement): HTMLElement => {
    const el = holder.querySelector<HTMLElement>('[data-blok-database-table-grid]');

    if (el === null) throw new Error('no grid');

    return el;
  };

  const pick = (holder: HTMLElement, count: number): void => rows(holder).slice(0, count)
    .forEach((el) => el.querySelector<HTMLElement>('[data-blok-database-table-row-checkbox]')?.click());

  const press = (holder: HTMLElement, init: KeyboardEventInit): boolean => grid(holder).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));

  /** Rows read from their blocks while `act` runs, on a table of `count` rows. */
  const readsOf = async (count: number, act: (holder: HTMLElement) => void): Promise<{ reads: number; holder: HTMLElement }> => {
    const { holder } = await boot(seed(count));

    await settled();
    const read = vi.spyOn(DatabaseRow.prototype, 'readData');

    act(holder);
    await settled();
    const reads = read.mock.calls.length;

    read.mockRestore();

    return { reads, holder };
  };

  it('deletes many rows with the reads of one', async () => {
    const remove = (picked: number) => (holder: HTMLElement): void => {
      pick(holder, picked);
      press(holder, { key: 'Backspace' });
    };
    const one = await readsOf(10, remove(1));
    const six = await readsOf(10, remove(6));

    expect(rows(one.holder)).toHaveLength(9);
    expect(rows(six.holder).map((el) => el.getAttribute('data-row-id'))).toEqual(['r6', 'r7', 'r8', 'r9']);
    expect(six.reads).toBeLessThanOrEqual(one.reads);
  }, 30_000);

  it('duplicates many rows with one read and one redraw, each copy under its row', async () => {
    const copy = (picked: number) => (holder: HTMLElement): void => {
      pick(holder, picked);
      press(holder, { key: 'd', ctrlKey: true });
    };
    const one = await readsOf(10, copy(1));
    const five = await readsOf(10, copy(5));
    const titles = rows(five.holder).map((el) => el.querySelector('[data-property-id="t"] [data-blok-database-cell-value]')?.textContent ?? el.querySelector('[data-property-id="t"]')?.textContent);

    expect(rows(one.holder)).toHaveLength(11);
    expect(titles.map((title) => /Row \d/.exec(title ?? '')?.[0])).toEqual(
      ['Row 0', 'Row 0', 'Row 1', 'Row 1', 'Row 2', 'Row 2', 'Row 3', 'Row 3', 'Row 4', 'Row 4', 'Row 5', 'Row 6', 'Row 7', 'Row 8', 'Row 9']);
    // Each read covers every row, so more copies make a read longer, not more reads.
    expect(five.reads / 15).toBeLessThanOrEqual(one.reads / 11);
  }, 30_000);

  it('pastes many rows with the reads of one, in the order they were pasted', async () => {
    const paste = (lines: number) => (holder: HTMLElement): void => {
      const text = ['Title', ...Array.from({ length: lines }, (_value, i) => `New ${i}`)].join('\n');
      const event = new Event('paste', { bubbles: true, cancelable: true });

      Object.assign(event, { clipboardData: { getData: (type: string) => (type === 'text/plain' ? text : ''), types: ['text/plain'], files: [], items: [] } });
      grid(holder).dispatchEvent(event);
    };
    const one = await readsOf(4, paste(1));
    const six = await readsOf(4, paste(6));

    expect(rows(one.holder)).toHaveLength(5);
    expect(rows(six.holder).slice(4).map((el) => /New \d/.exec(el.textContent ?? '')?.[0])).toEqual(['New 0', 'New 1', 'New 2', 'New 3', 'New 4', 'New 5']);
    expect(six.reads / 10).toBeLessThanOrEqual(one.reads / 5);
  }, 30_000);

  it('leaves Cmd/Ctrl+D to the table: the editor does not copy the database too', async () => {
    const { Blok, holder } = await boot(seed(4));
    const databases = (): number => Blok.BlockManager.blocks.filter((block) => block.name === 'database').length;
    const duplicate = { key: 'd', code: 'KeyD', ctrlKey: true };

    await settled();
    rows(holder)[0].querySelector<HTMLElement>('[role="gridcell"][data-property-id="t"]')?.click();
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settled();
    Blok.BlockManager.setCurrentBlockByChildNode(grid(holder));
    press(holder, { key: 'ArrowDown', shiftKey: true });
    press(holder, duplicate);
    await settled();
    expect(rows(holder)[1].textContent).toContain('Row 0');
    expect(databases()).toBe(1);

    pick(holder, 2);
    press(holder, duplicate);
    await settled();
    expect(rows(holder)).toHaveLength(6);
    expect(databases()).toBe(1);
  }, 30_000);

  it('turns sub-items on with one write in each row, not one for each side of the pair', async () => {
    const { Blok } = await boot(seed(5));

    await settled();
    const write = vi.spyOn(DatabaseRow.prototype, 'updateProperties');

    const block = Blok.BlockManager.getBlockById('db');

    if (block === undefined) throw new Error('no database block');
    Reflect.apply(block.call, block, ['setSubItemsEnabled', true]);
    await settled();
    const saved = await Blok.Saver.save();
    const row = saved?.blocks.find((block) => block.id === 'r2')?.data as { properties: Record<string, unknown> } | undefined;

    expect(Object.values(row?.properties ?? {}).filter((value) => Array.isArray(value) && value.length === 0)).toHaveLength(2);
    expect(write).toHaveBeenCalledTimes(5);
  }, 30_000);

  it('draws the table once when sub-items are undone, and once when they are redone', async () => {
    const { Blok, holder } = await boot(seed(5));

    await settled();
    const block = Blok.BlockManager.getBlockById('db');

    if (block === undefined) throw new Error('no database block');
    Reflect.apply(block.call, block, ['setSubItemsEnabled', true]);
    await settled();
    const whole = vi.spyOn(DatabaseTableView.prototype, 'createView');
    const inPlace = vi.spyOn(DatabaseTableView.prototype, 'update');
    const draws = (): number => whole.mock.calls.length + inPlace.mock.calls.length;
    const savedRow = async (): Promise<unknown> => (await Blok.Saver.save())?.blocks.find(({ id }) => id === 'r2')?.data;

    Blok.YjsManager.undo();
    await settled();
    expect(draws()).toBe(1);
    expect(rows(holder)).toHaveLength(5);
    expect(await savedRow()).toMatchObject({ properties: { t: 'Row 2', d: false } });
    expect(Object.keys((await savedRow() as { properties: Record<string, unknown> }).properties)).toHaveLength(2);

    whole.mockClear();
    inPlace.mockClear();
    Blok.YjsManager.redo();
    await settled();
    expect(draws()).toBe(1);
    expect(Object.keys((await savedRow() as { properties: Record<string, unknown> }).properties)).toHaveLength(4);
  }, 30_000);
});
