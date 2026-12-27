// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useHostNesting, useHostSortKeys } from '../../../src/shared/agent/revision';
import { invoke } from '../../../src/view/server-runtime';

const COLS = 10;

// Stands in for the servers' native helpers, without Array.isArray, which the test counts.
const sorted = (value: unknown): unknown => {
  if (value instanceof Array) {
    return value.map(sorted);
  }

  return typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, sorted(item)]))
    : value;
};

const tableOf = (rows: number): Record<string, unknown> => {
  const cells = Array.from({ length: rows }, (_row, row) => Array.from({ length: COLS }, (_col, col) => ({
    blocks: [`k${row}-${col}`], id: `c${col}`, rowId: `r${row}`,
  })));
  const ids = cells.flat().flatMap(cell => cell.blocks);

  return { blocks: [
    { id: 'T', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content: cells }, content: ids },
    ...ids.map(id => ({ id, type: 'paragraph', parent: 'T', data: { text: [{ text: id }] } })),
  ] };
};

/** Runs the commands one by one on a stored document the engine keeps. Gives the looks at a value of the last one. */
const looksOfLast = async (rows: number, commands: ReadonlyArray<{ name: string; args: Record<string, unknown> }>): Promise<number> => {
  const looks: number[] = [];

  for (const [step, command] of commands.entries()) {
    const looked = vi.spyOn(Array, 'isArray');
    const answer: unknown = JSON.parse(await invoke('agentExecute', JSON.stringify({
      mcp: { mode: 'stored', write: true }, actor: { id: 'agent:c', name: 'c', kind: 'agent' },
      documentKey: `cost-${rows}-${commands.length}${commands[commands.length - 1].name}-${step}`, nextDocumentKey: `cost-${rows}-${commands.length}${commands[commands.length - 1].name}-${step + 1}`,
      ...(step === 0 && { document: tableOf(rows), history: {} }),
      batch: { commands: [command] },
    })));

    looks.push(looked.mock.calls.length);
    looked.mockRestore();
    expect(answer).toMatchObject({ result: { ok: true } });
  }

  return looks[looks.length - 1];
};

beforeEach(() => {
  vi.clearAllMocks();
  // The server engines have none, and it hides copies from the count.
  vi.stubGlobal('structuredClone', undefined);
  useHostSortKeys(text => JSON.stringify(sorted(JSON.parse(text))));
  useHostNesting(() => 4);
});

afterEach(() => {
  useHostSortKeys(() => undefined);
  useHostNesting(() => undefined);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a table command after the first one', () => {
  const cases = [
    { name: 'table.moveRow', args: { id: 'T', from: 1, to: 8 } },
    { name: 'table.insertRows', args: { id: 'T', at: 3, count: 1 } },
    { name: 'table.deleteRows', args: { id: 'T', at: 3 } },
  ];

  it.each(cases)('$name does not look into the rows it leaves alone', async (command) => {
    const [small, large] = [await looksOfLast(20, [command, command, command]), await looksOfLast(120, [command, command, command])];

    // Per cell of the 100 more rows. One look takes in more than that.
    expect((large - small) / (100 * COLS)).toBeLessThan(1);
  });

  it('that merges cells does not copy the table', async () => {
    const merge = { name: 'table.mergeCells', args: { id: 'T', range: { fromRow: 2, fromCol: 1, toRow: 3, toCol: 2 } } };
    const move = { name: 'table.moveRow', args: { id: 'T', from: 8, to: 9 } };
    const [small, large] = [await looksOfLast(20, [move, move, merge]), await looksOfLast(120, [move, move, merge])];

    expect((large - small) / (100 * COLS)).toBeLessThan(1);
  });

  it('that inserts a column does not walk the table for each new cell', async () => {
    const command = { name: 'table.insertColumns', args: { id: 'T', at: 2 } };
    const [small, large] = [await looksOfLast(20, [command, command]), await looksOfLast(120, [command, command])];

    expect((large - small) / (100 * COLS)).toBeLessThan(10);
  });

  it('that moves a column does not look into the cells', async () => {
    const command = { name: 'table.moveColumn', args: { id: 'T', from: 1, to: 4 } };
    const [small, large] = [await looksOfLast(20, [command, command, command]), await looksOfLast(120, [command, command, command])];

    // It makes every row again, of the same cells.
    expect((large - small) / (100 * COLS)).toBeLessThan(3);
  });
});
