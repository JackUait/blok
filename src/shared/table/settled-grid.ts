import { isSafeCssColor } from '../css-color';
import { hasPassed, isHeld, notePassed } from '../held-values';

import type { CellContent } from './types';

// In the order TableModel.snapshot writes them. A cell with any other field, or another order, is copied on load.
const FIELDS = ['blocks', 'id', 'rowId', 'color', 'textColor', 'placement', 'colspan', 'rowspan', 'mergedInto'];

/** What the other rows of its table must agree with. */
interface SettledRow { rowId: string; columns: string; blocks: string[]; merged: boolean }

const SETTLED = Symbol('settled row');

interface KnownRow extends Array<unknown> { [SETTLED]?: SettledRow | null }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isId = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isIdList = (value: unknown): value is string[] => Array.isArray(value) && value.every(id => typeof id === 'string');

const isSpan = (value: unknown): boolean => typeof value === 'number' && Number.isInteger(value) && value > 1;

/** A covered cell keeps nothing but its ids and its origin: repair drops the rest. */
const isCovered = (cell: Readonly<Record<string, unknown>>): boolean =>
  Array.isArray(cell.mergedInto) && cell.mergedInto.length === 2 && cell.mergedInto.every(Number.isInteger) &&
  isIdList(cell.blocks) && cell.blocks.length === 0 && Object.keys(cell).length === 4;

const isWholeCell = (cell: unknown): cell is CellContent => {
  if (!isRecord(cell)) {
    return false;
  }
  const places = Object.keys(cell).map(key => FIELDS.indexOf(key));

  return places.every((place, index) => place >= 0 && (index === 0 || place > places[index - 1])) &&
    isIdList(cell.blocks) && isId(cell.id) && isId(cell.rowId) &&
    (!('color' in cell) || isSafeCssColor(cell.color)) &&
    (!('textColor' in cell) || isSafeCssColor(cell.textColor)) &&
    (!('placement' in cell) || cell.placement !== undefined) &&
    (!('colspan' in cell) || isSpan(cell.colspan)) && (!('rowspan' in cell) || isSpan(cell.rowspan)) &&
    (!('mergedInto' in cell) || isCovered(cell));
};

const isSettledCell = (cell: unknown): cell is CellContent => {
  if (!isRecord(cell)) {
    return false;
  }
  if (hasPassed(cell, isWholeCell)) {
    return true;
  }
  const whole = isWholeCell(cell);

  if (whole) {
    notePassed(cell, isWholeCell);
  }

  return whole;
};

const isMerged = (cell: CellContent): boolean =>
  cell.colspan !== undefined || cell.rowspan !== undefined || cell.mergedInto !== undefined;

// A loop, not callbacks: a command on a column reads every cell again.
const readRow = (row: readonly unknown[]): SettledRow | null => {
  const ids: string[] = [];
  const read: SettledRow = { rowId: '', columns: '', blocks: [], merged: false };

  for (const cell of row) {
    if (!isSettledCell(cell) || cell.id === undefined || cell.rowId === undefined || (ids.length > 0 && cell.rowId !== read.rowId)) {
      return null;
    }
    read.rowId = cell.rowId;
    read.merged ||= isMerged(cell);
    ids.push(cell.id);
    read.blocks.push(...cell.blocks);
  }

  return ids.length > 0 && new Set(ids).size === ids.length ? { ...read, columns: JSON.stringify(ids) } : null;
};

const settledRow = (row: KnownRow): SettledRow | null => {
  const known = row[SETTLED];

  if (known !== undefined) {
    return known;
  }
  const read = readRow(row);

  // Only a held row stays as it is now.
  if (isHeld(row)) {
    Object.defineProperty(row, SETTLED, { value: read });
  }

  return read;
};

/** Whether every span covers just the cells that name its origin, and no cell names another one. */
const areMergesWhole = (rows: ReadonlyArray<readonly CellContent[]>, merged: readonly number[]): boolean => {
  const covers = (r: number, c: number): Array<readonly [number, number]> => {
    const { rowspan = 1, colspan = 1 } = rows[r][c];

    // A span past the end of the grid names cells that are not there; it must not size a list.
    return r + rowspan > rows.length || c + colspan > rows[r].length
      ? [[-1, -1]]
      : Array.from({ length: rowspan * colspan }, (_, i): [number, number] => [r + Math.floor(i / colspan), c + (i % colspan)]).slice(1);
  };
  const count = { covered: 0, named: 0 };

  return merged.every(r => rows[r].every((cell, c) => {
    count.named += cell.mergedInto === undefined ? 0 : 1;
    if (cell.colspan === undefined && cell.rowspan === undefined) {
      return true;
    }

    return covers(r, c).every(([row, col]) => {
      const origin = rows[row]?.[col]?.mergedInto;

      count.covered += 1;

      return origin !== undefined && origin[0] === r && origin[1] === c;
    });
  })) && count.covered === count.named;
};

// Loops, not callbacks: this runs for every block of a table on each command.
const areFresh = (seen: Set<string>, ids: readonly string[]): boolean => {
  for (const id of ids) {
    if (seen.has(id)) {
      return false;
    }
    seen.add(id);
  }

  return true;
};

const agree = (rows: readonly unknown[]): rows is CellContent[][] => {
  const seen: { columns?: string; rows: Set<string>; blocks: Set<string>; merged: number[] } = { rows: new Set(), blocks: new Set(), merged: [] };

  return rows.every((row, index): row is CellContent[] => {
    const settled = Array.isArray(row) ? settledRow(row) : null;

    if (settled === null) {
      return false;
    }
    seen.columns ??= settled.columns;
    if (settled.merged) {
      seen.merged.push(index);
    }

    return settled.columns === seen.columns && areFresh(seen.rows, [settled.rowId]) && areFresh(seen.blocks, settled.blocks);
  }) && areMergesWhole(rows, seen.merged);
};

/** Whether the row is known to have no cell in a merge. */
export const isKnownUnmerged = (row: KnownRow): boolean => row[SETTLED]?.merged === false;

/**
 * Whether TableModel would load this content and save the same text again: every row is whole and
 * carries its ids, no block is in two cells, every merge is whole, and nothing is in the legacy form.
 */
export const isSettledGrid = (content: unknown): content is CellContent[][] => {
  if (!Array.isArray(content) || content.length === 0) {
    return false;
  }
  if (hasPassed(content, isSettledGrid)) {
    return true;
  }
  if (!agree(content)) {
    return false;
  }
  notePassed(content, isSettledGrid);

  return true;
};
