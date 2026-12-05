// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TABLE_ACTION_HANDLERS } from '../../../../src/shared/tool-actions/table';
import { coreCommandMap, planOn, TOOLS, tool } from './fixtures';

import type { PlannerCommand, PlannerTool } from '../../../../src/shared/agent/types';
import type { OutputData } from '../../../../types';

const setup = (): { tools: Map<string, PlannerTool>; commands: Map<string, PlannerCommand> } => {
  const tools = new Map(TOOLS);
  const commands = coreCommandMap();
  const table = TOOLS.get('table');

  tools.set('table', tool('table', { ...table?.entry, name: 'table' }, { ...table?.runtime, actions: TABLE_ACTION_HANDLERS }));
  commands.set('table.mergeCells', {
    name: 'table.mergeCells', args: { type: 'object' }, readOnly: false, available: true,
    source: { tool: 'table', target: 'block' },
  });

  return { tools, commands };
};

// A 3x2 grid: children sit in row order, so a column's cells are not next to each other.
const grid = (): OutputData => {
  const ids = [['a0', 'b0'], ['a1', 'b1'], ['a2', 'b2']];

  return { blocks: [
    {
      id: 'tbl', type: 'table',
      data: { content: ids.map((row, r) => row.map((blockId, c) => ({ blocks: [blockId], id: `c${c}`, rowId: `r${r}` }))) },
      content: ids.flat(),
    },
    ...ids.flat().map(id => ({ id, type: 'paragraph', data: { text: [{ text: id }] }, parent: 'tbl' })),
  ] };
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('table.mergeCells through the planner', () => {
  it('merges one column over several rows', () => {
    const { plan, draft } = planOn(grid(), [
      { name: 'table.mergeCells', args: { id: 'tbl', range: { fromRow: 0, fromCol: 0, toRow: 2, toCol: 0 } } },
    ], setup());

    expect(draft.get('tbl')?.content).toEqual(['a0', 'a1', 'a2', 'b0', 'b1', 'b2']);
    expect(draft.cellOf('a2')).toEqual({ tableId: 'tbl', row: 0, col: 0 });
    expect(plan.changed.updated).toContain('tbl');
  });

  it('merges a 2x2 range in a wider table', () => {
    const { draft } = planOn(grid(), [
      { name: 'table.mergeCells', args: { id: 'tbl', range: { fromRow: 1, fromCol: 0, toRow: 2, toCol: 1 } } },
    ], setup());

    expect(draft.get('tbl')?.content).toEqual(['a0', 'b0', 'a1', 'b1', 'a2', 'b2']);
    expect(draft.cellOf('b2')).toEqual({ tableId: 'tbl', row: 1, col: 0 });
  });
});
