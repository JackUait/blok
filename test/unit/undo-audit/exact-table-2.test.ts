import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * Area TABLE, part 2: cell menus (grip colour, selection pill colour, placement,
 * merge, split, clear) driven through Blok's own controls. Each must undo to
 * the exact document. Typing, paste, drag and range keys live in
 * test/playwright/tests/undo-audit/exact-table-2.spec.ts.
 */

type Ctx = 'top' | 'toggle' | 'column';
type Cell = Record<string, unknown>;

const OUT = P('out', 'outside');

/** Puts `inner` (whose root is `tbl`) inside `ctx`, with root paragraphs around it. */
const inCtx = (ctx: Ctx, inner: OutputBlockData[]): OutputBlockData[] => {
  const withParent = (parent: string): OutputBlockData[] => inner.map(block => (block.id === 'tbl' ? { ...block, parent } : block));

  switch (ctx) {
    case 'top':
      return [P('before', 'before'), ...inner, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['tbl'] }, ...withParent('box'), OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: ['tbl'] },
        ...withParent('box'),
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    default:
      throw new Error(`unknown context ${String(ctx)}`);
  }
};

/**
 * A table whose cell (r,c) holds paragraph `c{r}{c}` with text `T{r}{c}`.
 * `patch` overrides cell entries (merges, colours); a cell with `blocks: []` gets no paragraph.
 */
const table = (ctx: Ctx, rows: number, cols: number, patch: Record<string, Cell> = {}, extra: Record<string, unknown> = {}): OutputBlockData[] => {
  const kids: OutputBlockData[] = [];
  const content = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (__, c) => {
    const id = `c${r}${c}`;
    const cell: Cell = { blocks: [id], id: `k${c}`, rowId: `r${r}`, ...patch[`${r}${c}`] };

    if ((cell.blocks as string[]).includes(id)) {
      kids.push(P(id, `T${r}${c}`, 'tbl'));
    }

    return cell;
  }));

  return inCtx(ctx, [
    { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content, ...extra }, content: kids.map(k => k.id ?? '') },
    ...kids,
  ]);
};

/** A press: pointer down/up, then click. No mousedown: the rubber-band selection reads layout jsdom lacks. */
const press = (el: HTMLElement): void => {
  const init = { bubbles: true, cancelable: true, button: 0, composed: true, pointerType: 'mouse', isPrimary: true };

  el.dispatchEvent(new PointerEvent('pointerdown', init));
  el.dispatchEvent(new PointerEvent('pointerup', init));
  el.click();
};

/** Clicks the newest menu row of that name, so a submenu row wins over a same-named parent. */
const pick = async (name: string): Promise<void> => {
  const row = Array.from(document.querySelectorAll<HTMLElement>(`[data-blok-item-name="${name}"]`)).at(-1);

  if (row === undefined) {
    const shown = Array.from(document.querySelectorAll('[data-blok-item-name]')).map(el => el.getAttribute('data-blok-item-name'));

    throw new Error(`no menu row "${name}"; shown: ${shown.join(',')}`);
  }
  press(row);
  await settle();
};

const swatch = async (mode: 'backgroundColor' | 'textColor', name: string): Promise<void> => {
  const el = document.querySelector<HTMLElement>(`[data-blok-testid="cell-color-swatch-${mode}-${name}"]`);

  if (el === null) {
    throw new Error(`no ${mode} swatch ${name}`);
  }
  el.click();
  await settle();
  document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
};

const cellAt = (b: Booted, row: number, col: number): HTMLElement => {
  const cell = Array.from(holderOf(b.root, 'tbl').querySelectorAll<HTMLTableCellElement>('[data-blok-table-cell]')).find(td => {
    const r = Number(td.getAttribute('data-blok-table-cell-row'));
    const c = Number(td.getAttribute('data-blok-table-cell-col'));

    return row >= r && row < r + td.rowSpan && col >= c && col < c + td.colSpan;
  });

  if (cell === undefined) {
    throw new Error(`no cell at ${row},${col}`);
  }

  return cell;
};

/** Drag-selects a cell rectangle the way the pointer does; jsdom has no layout, so the hit test is stubbed. */
const selectCells = (b: Booted, from: [number, number], to: [number, number]): void => {
  const start = cellAt(b, ...from);
  const end = cellAt(b, ...to);

  start.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
  if (start !== end) {
    const prior = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');

    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => end });
    try {
      document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 1, clientY: 1 }));
    } finally {
      restoreElementFromPoint(prior);
    }
  }
  document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
};

const restoreElementFromPoint = (prior: PropertyDescriptor | undefined): void => {
  if (prior === undefined) {
    Reflect.deleteProperty(document, 'elementFromPoint');
  } else {
    Object.defineProperty(document, 'elementFromPoint', prior);
  }
};

const openPill = async (b: Booted): Promise<void> => {
  const pill = holderOf(b.root, 'tbl').querySelector<HTMLElement>('[data-blok-table-selection-pill]');

  if (pill === null) {
    throw new Error('no selection pill');
  }
  pill.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
  pill.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
  await settle();
};

const pillAction = (b: Booted, from: [number, number], to: [number, number], rows: string[]) => async (): Promise<void> => {
  selectCells(b, from, to);
  await openPill(b);
  for (const row of rows) {
    await pick(row);
  }
};

const pillColor = (b: Booted, from: [number, number], to: [number, number], mode: 'backgroundColor' | 'textColor', name: string) => async (): Promise<void> => {
  selectCells(b, from, to);
  await openPill(b);
  await pick('cellColor');
  await swatch(mode, name);
};

/** Opens a row/column grip menu the keyboard way, then picks a colour. */
const gripColor = (b: Booted, kind: 'row' | 'col', index: number, mode: 'backgroundColor' | 'textColor', name: string) => async (): Promise<void> => {
  const grip = holderOf(b.root, 'tbl').querySelector<HTMLElement>(`[data-blok-table-grip-${kind}="${index}"]`);

  if (grip === null) {
    throw new Error(`no ${kind} grip ${index}`);
  }
  grip.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
  await settle();
  await pick('cellColor');
  await swatch(mode, name);
};

const MERGED_00_01: Record<string, Cell> = { '00': { colspan: 2 }, '01': { blocks: [], mergedInto: [0, 0] } };

describe('TABLE part 2: cell menus undo exactly', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks));

    return booted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    it(`TABLE-35 row grip Color background (${ctx})`, async () => {
      const b = await boot(table(ctx, 3, 3));

      await expectExactUndo(b, gripColor(b, 'row', 1, 'backgroundColor', 'green'));
    });
  }

  it('TABLE-35 row grip Color text (top)', async () => {
    const b = await boot(table('top', 3, 3));

    await expectExactUndo(b, gripColor(b, 'row', 1, 'textColor', 'blue'));
  });

  it('TABLE-35 row grip Color Default on a coloured row (top)', async () => {
    const red = { color: '#fdebec' };
    const b = await boot(table('top', 3, 3, { 10: red, 11: red, 12: red }));

    await expectExactUndo(b, gripColor(b, 'row', 1, 'backgroundColor', 'default'));
  });

  it('TABLE-35 column grip Color background (top)', async () => {
    const b = await boot(table('top', 3, 3));

    await expectExactUndo(b, gripColor(b, 'col', 1, 'backgroundColor', 'green'));
  });

  it('TABLE-41 pill Clear on a 2x2 range (top)', async () => {
    const b = await boot(table('top', 3, 3));

    await expectExactUndo(b, pillAction(b, [0, 0], [1, 1], ['table-clear-selection']));
  });

  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    it(`TABLE-43 pill background colour on two cells (${ctx})`, async () => {
      const b = await boot(table(ctx, 3, 3));

      await expectExactUndo(b, pillColor(b, [0, 0], [0, 1], 'backgroundColor', 'orange'));
    });
  }

  it('TABLE-44 pill text colour on two cells (top)', async () => {
    const b = await boot(table('top', 3, 3));

    await expectExactUndo(b, pillColor(b, [0, 0], [0, 1], 'textColor', 'blue'));
  });

  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    it(`TABLE-45 pill placement middle-center (${ctx})`, async () => {
      const b = await boot(table(ctx, 3, 3));

      await expectExactUndo(b, pillAction(b, [0, 0], [0, 1], ['cellPlacement', 'cellPlacement-middle-center']));
    });
  }

  it('TABLE-45 pill placement top-left clears a placed cell (top)', async () => {
    const placed = { placement: 'bottom-right' };
    const b = await boot(table('top', 3, 3, { '00': placed, '01': placed }));

    await expectExactUndo(b, pillAction(b, [0, 0], [0, 1], ['cellPlacement', 'cellPlacement-top-left']));
  });

  for (const ctx of ['top', 'toggle', 'column'] as Ctx[]) {
    it(`TABLE-46 pill Merge cells over coloured, placed cells (${ctx})`, async () => {
      const b = await boot(table(ctx, 3, 3, { '01': { color: '#fdebec', placement: 'middle-center' }, 11: { textColor: '#2383e2' } }));

      await expectExactUndo(b, pillAction(b, [0, 0], [1, 1], ['table-merge-cells']));
    });
  }

  it('TABLE-47 merge cells that hold no blocks (top)', async () => {
    const empty = { blocks: [] };
    const b = await boot(table('top', 3, 3, { '00': empty, '01': empty, 10: empty, 11: empty }));

    expect(b.editor.history.canUndo(), 'loading empty cells left an undo step').toBe(false);
    await expectExactUndo(b, pillAction(b, [0, 0], [1, 1], ['table-merge-cells']));
  });

  it('TABLE-47 merge over an existing merge (top)', async () => {
    const b = await boot(table('top', 3, 3, MERGED_00_01));

    await expectExactUndo(b, pillAction(b, [0, 0], [1, 1], ['table-merge-cells']));
  });

  it('TABLE-48 split a merged cell (top)', async () => {
    const b = await boot(table('top', 3, 3, MERGED_00_01));

    await expectExactUndo(b, pillAction(b, [0, 0], [0, 0], ['table-split-cell']));
  });

  it('TABLE-48 split a range holding two merges (top)', async () => {
    const b = await boot(table('top', 3, 3, {
      ...MERGED_00_01,
      20: { colspan: 2 },
      21: { blocks: [], mergedInto: [2, 0] },
    }));

    await expectExactUndo(b, pillAction(b, [0, 0], [2, 1], ['table-split-cell']));
  });
});
