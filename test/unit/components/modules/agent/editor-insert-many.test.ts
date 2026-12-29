import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import { createEditorAgentSession } from '../../../../../src/components/modules/agent/editor-session';
import { Listeners } from '../../../../../src/components/utils/listeners';
import { destroy as destroyTooltip } from '../../../../../src/components/utils/tooltip';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { Table } from '../../../../../src/tools/table';

import type { BlokModules } from '../../../../../src/types-internal/blok-modules';
import type { AgentSession } from '../../../../../types/agent';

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

describe('an agent action on a cell of every row of a table', () => {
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

  it.each([
    ['table.insertColumns', { at: 1, count: 1 }, 4],
    ['table.duplicateColumns', { at: 1, count: 1 }, 4],
    ['table.deleteColumns', { at: 1, count: 1 }, 2],
  ] as const)('%s saves the table as often for many rows as for few', async (name, args, columns) => {
    const savesOf = async (rows: number): Promise<number> => {
      const editor = await boot(rows);

      session = createEditorAgentSession(editor, { id: 'agent-1', name: 'Agent', kind: 'agent' });
      const save = vi.spyOn(Table.prototype, 'save');
      const result = await session.execute({ commands: [{ name, args: { id: 'tbl', ...args } }] });

      await settle(editor);
      const saves = save.mock.calls.length;

      save.mockRestore();
      expect(result).toMatchObject({ ok: true });
      const after = stored(editor);

      expect(after.grid.map(row => row.length)).toEqual(Array.from({ length: rows }, () => columns));
      expect(after.grid.flat().every(id => id !== '')).toBe(true);
      expect(after.children).toEqual(after.grid.flat());
      expect(Array.from(document.querySelectorAll('[data-blok-table-cell]'), shown =>
        shown.querySelector('[data-blok-id]')?.getAttribute('data-blok-id'))).toEqual(after.grid.flat());

      editor.YjsManager.undo();
      await settle(editor);
      const ids = Array.from({ length: rows }, (_, row) => [0, 1, 2].map(col => `r${row}c${col}`));

      expect(stored(editor)).toEqual({ grid: ids, children: ids.flat() });
      session.close();
      if (core !== undefined) {
        await destroyCore(core);
      }
      core = undefined;
      holder?.replaceChildren();

      return saves;
    };
    const few = await savesOf(3);
    const many = await savesOf(12);

    expect(few).toBeGreaterThan(0);
    expect(many).toBe(few);
  }, 60_000);

  it('a table that goes with all its lines saves itself as often with many rows as with few', async () => {
    const savesOf = async (rows: number): Promise<number> => {
      const editor = await boot(rows);
      const { BlockManager } = editor;
      const table = BlockManager.getBlockById('tbl');

      if (table === undefined) {
        throw new Error('The table is missing.');
      }
      const save = vi.spyOn(Table.prototype, 'save');

      // Lines first, as a drop into a page removes them.
      await BlockManager.removeTogether([...BlockManager.blocks.filter(({ parentId }) => parentId === 'tbl').reverse(), table], { addLastBlock: true });
      await settle(editor);
      const saves = save.mock.calls.length;

      save.mockRestore();
      expect(BlockManager.getBlockById('tbl')).toBeUndefined();
      editor.YjsManager.undo();
      await settle(editor);
      const ids = Array.from({ length: rows }, (_, row) => [0, 1, 2].map(col => `r${row}c${col}`));

      expect(stored(editor)).toEqual({ grid: ids, children: ids.flat() });
      if (core !== undefined) {
        await destroyCore(core);
      }
      core = undefined;
      holder?.replaceChildren();

      return saves;
    };

    expect(await savesOf(12)).toBe(await savesOf(3));
  }, 60_000);

  it('the host hears of the table before the lines that go', async () => {
    const editor = await boot(4);

    // Events are told late: without this wait the table's own from the load would be first.
    await new Promise<void>(resolve => setTimeout(resolve, 700));
    const heard: string[] = [];
    const listen = ({ event }: { event: CustomEvent<{ target: { id: string }; index?: number }> }): void => {
      heard.push(`${event.type} ${event.detail.target.id} at ${event.detail.index}`);
    };

    editor.EventsAPI.methods.on('block changed', listen);
    await editor.BlockManager.removeTogether(
      editor.BlockManager.blocks.filter(({ id }) => id.endsWith('c1')).reverse(), { addLastBlock: false });
    await settle(editor);
    editor.EventsAPI.methods.off('block changed', listen);

    expect([...new Set(heard)].slice(0, 5)).toEqual([
      'block-changed tbl at 0', 'block-removed r3c1 at 11', 'block-removed r2c1 at 8', 'block-removed r1c1 at 5', 'block-removed r0c1 at 2',
    ]);
  }, 60_000);
});
