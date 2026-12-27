// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { copyUnheld, copyValue, DocSnapshot } from '../../../src/shared/agent/snapshot';
import { hasPassed, hold, isHeld, notePassed, placesToCheck } from '../../../src/shared/held-values';
import { validateAgainstFixed } from '../../../src/shared/schema/validate';
import { isSettledGrid } from '../../../src/shared/table/settled-grid';
import { createHeadlessPorts } from '../../../src/view/agent-runtime';

import type { ToolSanitizerConfig } from '../../../types/configs/sanitizer-config';

const schema = {
  type: 'object',
  properties: { content: { type: 'array', items: { type: 'array', items: { type: 'object', properties: { color: { type: 'string' } } } } } },
};

const portsForBold = (): ReturnType<typeof createHeadlessPorts> => createHeadlessPorts({
  sanitizeFor: () => ({ content: { b: true } }),
  richTextFieldsFor: () => [],
});

const rowsOf = (data: Record<string, unknown>): unknown[][] => {
  const { content } = data;

  if (!Array.isArray(content)) {
    throw new TypeError('Expected rows');
  }

  return content as unknown[][];
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('held values', () => {
  it('remembers nothing for a row that is not held', () => {
    const row: unknown[] = [1];
    const check = {};

    notePassed(row, check);

    expect(isHeld(row)).toBe(false);
    expect(hasPassed(row, check)).toBe(false);
  });

  it('names the places of the items a check is not known for', () => {
    const check = {};
    const [checked, unchecked] = [{ id: 'a' }, { id: 'b' }];

    [checked, unchecked].forEach(cell => hold(cell));
    notePassed(checked, check);

    expect(placesToCheck([checked, unchecked, null, undefined, 'text', 1, { id: 'c' }, checked], check)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(placesToCheck([checked], {})).toEqual([0]);
  });

  it('forgets the oldest check once it knows many', () => {
    const row: unknown[] = [1];
    const checks = Array.from({ length: 40 }, () => ({}));

    hold(row);
    checks.forEach(check => notePassed(row, check));

    expect(hasPassed(row, checks[0])).toBe(false);
    expect(hasPassed(row, checks[39])).toBe(true);
  });

  it('is shared by a copy that asks for it, and every other copy is free to change', () => {
    const row = [{ id: 'a' }];

    hold(row);
    const shared = copyUnheld({ content: [row, [{ id: 'b' }]] });
    const own = copyValue({ content: [row] });

    expect(rowsOf(shared as Record<string, unknown>)[0]).toBe(row);
    expect(rowsOf(own as Record<string, unknown>)[0] === row).toBe(false);
    expect(isHeld(rowsOf(own as Record<string, unknown>)[0])).toBe(false);
  });

  it('checks a row from outside again after it changed', () => {
    const cell: { color: unknown } = { color: 'red' };
    const data = { content: [[cell]] };

    expect(validateAgainstFixed(schema, data)).toHaveLength(0);
    cell.color = 5;

    expect(validateAgainstFixed(schema, data)).toHaveLength(1);
  });

  it('reads a table row from outside again after it changed', () => {
    const cell = { blocks: ['a'], id: 'c', rowId: 'r' };
    const content = [[cell]];

    expect(isSettledGrid(content)).toBe(true);
    cell.id = '';

    expect(isSettledGrid(content)).toBe(false);
  });

  it('gives a clean row back as it is, and cleans a dirty one each time', () => {
    const ports = portsForBold();
    const first = ports.sanitizeBlockData('table', { content: [[{ text: 'plain' }], [{ text: '<i>x</i><b>y</b>' }]] }, true);
    const [clean, washed] = rowsOf(first);
    const second = rowsOf(ports.sanitizeBlockData('table', { content: [clean, washed] }, true));

    expect(first).toEqual({ content: [[{ text: 'plain' }], [{ text: 'x<b>y</b>' }]] });
    expect(second[0]).toBe(clean);
    expect(second).toEqual(rowsOf(first));
    // Dirty on the way in, clean on the way out: only a row that came out as it went in is known to stay so.
    expect(rowsOf(ports.sanitizeBlockData('table', { content: [second[1]] }, true))[0]).toBe(second[1]);
  });

  it('does not take a row that is clean for one field or tool as clean for another', () => {
    const rules: Record<string, ToolSanitizerConfig> = {
      table: { content: { b: true }, other: { i: true } },
      grid: { content: { i: true } },
    };
    const ports = createHeadlessPorts({
      sanitizeFor: type => rules[type],
      richTextFieldsFor: () => [],
    });
    const [row] = rowsOf(ports.sanitizeBlockData('table', { content: [['<b>y</b>']] }, true));

    expect(ports.sanitizeBlockData('grid', { content: [row] }, true)).toEqual({ content: [['y']] });
    expect(ports.sanitizeBlockData('table', { other: [row] }, true)).toEqual({ other: [['y']] });
  });

  it('gives the clean cells of a changed row back as they are', () => {
    const ports = portsForBold();
    const [row] = rowsOf(ports.sanitizeBlockData('table', { content: [[{ text: 'a' }, { text: 'b' }]] }, true));
    const [next] = rowsOf(ports.sanitizeBlockData('table', { content: [[row[1], { text: '<i>c</i>' }, row[0]]] }, true));

    expect(next).toEqual([{ text: 'b' }, { text: 'c' }, { text: 'a' }]);
    expect(next[0]).toBe(row[1]);
    expect(next[2]).toBe(row[0]);
  });

  it('finds the cell of a block in held rows as in any others', () => {
    const content = (): unknown[] => [
      [{ blocks: ['a', 'b'] }, 'old text', { blocks: ['a'] }], null, [{}, { blocks: ['c', 'a'] }, { blocks: 'x' }], [{ blocks: [] }, { blocks: ['d'] }],
    ];
    const held = content();
    const cellsOf = (rows: unknown[]): unknown[] => {
      const snapshot = DocSnapshot.fromOutput({ blocks: [
        { id: 't', type: 'table', data: {}, content: ['a', 'b', 'c', 'd', 'e'] },
        ...['a', 'b', 'c', 'd', 'e'].map(id => ({ id, type: 'paragraph', data: {}, parent: 't' })),
      ] });
      const table = snapshot.editFields('t');

      Object.assign(table?.data ?? {}, { content: rows });

      return ['a', 'b', 'c', 'd', 'e'].map(id => snapshot.cellOf(id));
    };

    held.filter(Array.isArray).forEach(row => hold(row));

    expect(cellsOf(held)).toEqual(cellsOf(content()));
    expect(cellsOf(content())[0]).toEqual({ tableId: 't', row: 0, col: 0 });
  });

  it('gives out rows of its own when the caller may write into them', () => {
    const ports = portsForBold();
    const [row] = rowsOf(ports.sanitizeBlockData('table', { content: [['plain']] }));
    const [again] = rowsOf(ports.sanitizeBlockData('table', { content: [row] }));

    expect(isHeld(row)).toBe(false);
    expect(again === row).toBe(false);
  });
});
