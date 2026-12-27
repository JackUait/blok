import { isSafeCssColor } from '../css-color';
import { hasPassed, isHeldRow, notePassed } from '../held-rows';

import type { CellContent } from './types';

// In the order TableModel.snapshot writes them. A cell with any other field, or another order, is copied on load.
const FIELDS = ['blocks', 'id', 'rowId', 'color', 'textColor', 'placement'];

/** What the other rows of its table must agree with. */
interface SettledRow { rowId: string; columns: string; blocks: string[] }

const SETTLED = Symbol('settled row');

interface KnownRow extends Array<unknown> { [SETTLED]?: SettledRow | null }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isId = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isIdList = (value: unknown): value is string[] => Array.isArray(value) && value.every(id => typeof id === 'string');

const isSettledCell = (cell: unknown, rowId: string): cell is CellContent => {
  if (!isRecord(cell)) {
    return false;
  }
  const places = Object.keys(cell).map(key => FIELDS.indexOf(key));

  return places.every((place, index) => place >= 0 && (index === 0 || place > places[index - 1])) &&
    isIdList(cell.blocks) && isId(cell.id) && cell.rowId === rowId &&
    (!('color' in cell) || isSafeCssColor(cell.color)) &&
    (!('textColor' in cell) || isSafeCssColor(cell.textColor)) &&
    (!('placement' in cell) || cell.placement !== undefined);
};

const readRow = (row: readonly unknown[]): SettledRow | null => {
  const [first] = row;
  const rowId = isRecord(first) ? first.rowId : undefined;

  if (!isId(rowId)) {
    return null;
  }
  const cells = row.filter((cell): cell is CellContent => isSettledCell(cell, rowId));
  const ids = cells.map(cell => cell.id);

  return cells.length === row.length && new Set(ids).size === ids.length
    ? { rowId, columns: JSON.stringify(ids), blocks: cells.flatMap(cell => cell.blocks) }
    : null;
};

const settledRow = (row: KnownRow): SettledRow | null => {
  const known = row[SETTLED];

  if (known !== undefined) {
    return known;
  }
  const read = readRow(row);

  // Only a held row stays as it is now.
  if (isHeldRow(row)) {
    Object.defineProperty(row, SETTLED, { value: read });
  }

  return read;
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

const agree = (rows: readonly unknown[]): boolean => {
  const seen: { columns?: string; rows: Set<string>; blocks: Set<string> } = { rows: new Set(), blocks: new Set() };

  return rows.every((row) => {
    const settled = Array.isArray(row) ? settledRow(row) : null;

    if (settled === null) {
      return false;
    }
    seen.columns ??= settled.columns;

    return settled.columns === seen.columns && areFresh(seen.rows, [settled.rowId]) && areFresh(seen.blocks, settled.blocks);
  });
};

/**
 * Whether TableModel would load this content and save the same text again: every row is whole and
 * carries its ids, no block is in two cells, and nothing is merged or in the legacy form.
 */
export const isSettledGrid = (content: unknown): content is CellContent[][] => {
  if (!Array.isArray(content) || content.length === 0) {
    return false;
  }
  if (hasPassed(content, isSettledGrid)) {
    return true;
  }
  const settled = agree(content);

  if (settled) {
    notePassed(content, isSettledGrid);
  }

  return settled;
};
