import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import { createEditorAgentSession } from '../../../../../src/components/modules/agent/editor-session';
import { Listeners } from '../../../../../src/components/utils/listeners';
import { destroy as destroyTooltip } from '../../../../../src/components/utils/tooltip';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { Table } from '../../../../../src/tools/table';

import type { BlokModules } from '../../../../../src/types-internal/blok-modules';
import type { AgentCommand, AgentSession } from '../../../../../types/agent';

let holder: HTMLDivElement | undefined;
let core: Core | undefined;
let session: AgentSession | undefined;

const hasDestroy = (value: unknown): value is { destroy(): void | Promise<void> } =>
  typeof value === 'object' && value !== null &&
  'destroy' in value && typeof value.destroy === 'function';

const settle = async (editor: BlokModules): Promise<void> => {
  await vi.waitFor(() => {
    expect(editor.BlockManager.isSyncingFromYjs).toBe(false);
  });
  editor.YjsManager.flushPendingBlockWrites();
  await new Promise<void>(resolve => setTimeout(resolve, 0));
};

// Typed as unknown: `listeners` is protected on Module, so tsc rejects reading it off a module type.
const removeModuleListeners = (owner: unknown): void => {
  if (typeof owner === 'object' && owner !== null &&
      'listeners' in owner && owner.listeners instanceof Listeners) {
    owner.listeners.removeAll();
  }
};

const destroyCore = async (instance: Core): Promise<void> => {
  const modules = Object.values<BlokModules[keyof BlokModules]>({ ...instance.moduleInstances });

  modules.forEach(module => module.markDestroyed());
  for (const module of modules) {
    if (hasDestroy(module)) {
      await module.destroy();
    }
    removeModuleListeners(module);
  }
  destroyTooltip();
};

/** A table of three columns; every cell names its own line. */
const boot = async (rows: number): Promise<BlokModules> => {
  if (holder === undefined) {
    throw new Error('The test holder is missing.');
  }
  const ids = Array.from({ length: rows }, (_, row) => [0, 1, 2].map(col => `r${row}c${col}`));

  core = new Core({
    holder,
    tabSync: false,
    i18n: { locale: 'en' },
    user: { id: 'human-1', name: 'Human' },
    tools: { paragraph: { class: Paragraph }, table: { class: Table } },
    data: { blocks: [
      { id: 'tbl', type: 'table', content: ids.flat(), data: {
        withHeadings: false, withHeadingColumn: false, content: ids.map(row => row.map(id => ({ blocks: [id] }))),
      } },
      ...ids.flat().map(id => ({ id, type: 'paragraph', data: { text: [{ text: id }] }, parent: 'tbl' })),
    ] },
  });
  await core.isReady;
  await settle(core.moduleInstances);

  return core.moduleInstances;
};

/** The line ids of each cell, row by row, and the table's children, as the document has them. */
const stored = (editor: BlokModules): { grid: string[][]; children: string[] } => {
  const table = editor.YjsManager.toJSON().find(({ id }) => id === 'tbl');
  const rows: unknown = table?.data.content;

  return {
    grid: (Array.isArray(rows) ? rows : []).map((row: Array<{ blocks: string[] }>) => row.map(({ blocks }) => blocks.join('+'))),
    children: table?.content ?? [],
  };
};

describe('an agent action on many cells of a table', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(async () => {
    session?.close();
    session = undefined;
    if (core !== undefined) {
      await destroyCore(core);
    }
    core = undefined;
    holder?.remove();
    holder = undefined;
    vi.restoreAllMocks();
  });

  const cells = (rows: number): string[] => Array.from({ length: rows }, (_, row) => [`r${row}c0`, `r${row}c1`]).flat();
  const onRange = (name: AgentCommand['name'], args: Record<string, unknown> = {}) => (rows: number): AgentCommand[] =>
    [{ name, args: { id: 'tbl', range: { fromRow: 0, fromCol: 0, toRow: rows - 1, toCol: 1 }, ...args } }];

  it.each([
    ['table.clearCells', onRange('table.clearCells')],
    ['table.fillCells', onRange('table.fillCells', { direction: 'down' })],
    ['table.mergeCells', onRange('table.mergeCells')],
    ['many block.delete', (rows: number): AgentCommand[] => cells(rows).map(id => ({ name: 'block.delete', args: { id } }))],
  ] as const)('%s saves the table as often for many cells as for few', async (_name, commands) => {
    const savesOf = async (rows: number): Promise<number> => {
      const editor = await boot(rows);
      const before = stored(editor);

      session = createEditorAgentSession(editor, { id: 'agent-1', name: 'Agent', kind: 'agent' });
      const save = vi.spyOn(Table.prototype, 'save');
      const result = await session.execute({ commands: commands(rows) });

      await settle(editor);
      const saves = save.mock.calls.length;

      save.mockRestore();
      expect(result).toMatchObject({ ok: true });
      const after = stored(editor);

      // Every line sits in one cell, and the table lists the lines in cell order.
      expect(after).not.toEqual(before);
      expect(after.children).toEqual(after.grid.flat().flatMap(ids => ids.split('+')).filter(id => id !== ''));
      editor.YjsManager.undo();
      await settle(editor);
      expect(stored(editor)).toEqual(before);
      expect(editor.YjsManager.canUndo()).toBe(false);
      session.close();
      session = undefined;
      if (core !== undefined) {
        await destroyCore(core);
      }
      core = undefined;
      holder?.replaceChildren();

      return saves;
    };

    expect(await savesOf(8)).toBe(await savesOf(3));
  }, 60_000);
});
