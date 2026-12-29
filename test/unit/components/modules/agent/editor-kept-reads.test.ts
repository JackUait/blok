import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import { createEditorAgentSession } from '../../../../../src/components/modules/agent/editor-session';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import { destroy as destroyTooltip } from '../../../../../src/components/utils/tooltip';
import { planBatch } from '../../../../../src/shared/agent/planner';
import { DatabaseTool } from '../../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../../src/tools/database-row';
import { Header } from '../../../../../src/tools/header';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { Table } from '../../../../../src/tools/table';

import type { BlokModules } from '../../../../../src/types-internal/blok-modules';
import type { AgentSession } from '../../../../../types/agent';

vi.mock('../../../../../src/shared/agent/planner', { spy: true });

let holder: HTMLDivElement;
let core: Core | undefined;
let session: AgentSession | undefined;

const settle = async (editor: BlokModules): Promise<void> => {
  await vi.waitFor(() => {
    expect(editor.BlockManager.isSyncingFromYjs).toBe(false);
  });
  editor.YjsManager.flushPendingBlockWrites();
  await new Promise<void>(resolve => setTimeout(resolve, 0));
};

const boot = async (rows: number, database = false): Promise<{ editor: BlokModules; agent: AgentSession }> => {
  const ids = Array.from({ length: rows }, (_, row) => [0, 1, 2].map(col => `r${row}c${col}`));

  core = new Core({
    holder,
    tabSync: false,
    i18n: { locale: 'en' },
    user: { id: 'human-1', name: 'Human' },
    tools: {
      paragraph: { class: Paragraph }, header: { class: Header }, table: { class: Table },
      database: { class: DatabaseTool }, 'database-row': { class: DatabaseRowTool },
    },
    data: { blocks: [
      { id: 'top', type: 'paragraph', data: { text: 'top' } },
      { id: 'tbl', type: 'table', content: ids.flat(), data: {
        withHeadings: false, withHeadingColumn: false, content: ids.map(row => row.map(id => ({ blocks: [id] }))),
      } },
      ...ids.flat().map(id => ({ id, type: 'paragraph', data: { text: [{ text: id }] }, parent: 'tbl' })),
      ...(database ? [{ id: 'db', type: 'database', data: {
        title: 'Tasks', schema: [{ id: 'title', name: 'Name', type: 'title' }],
        views: [{ id: 'v', name: 'Table', type: 'table', sorts: [], filters: [], visibleProperties: ['title'] }],
      } }] : []),
    ] },
  });
  await core.isReady;
  await settle(core.moduleInstances);
  session = createEditorAgentSession(core.moduleInstances, { id: 'agent-1', name: 'Agent', kind: 'agent' });

  return { editor: core.moduleInstances, agent: session };
};

const close = (): void => {
  session?.close();
  session = undefined;
  const modules = core === undefined ? [] : Object.values<BlokModules[keyof BlokModules]>({ ...core.moduleInstances });

  modules.forEach(module => module.markDestroyed());
  core?.moduleInstances.YjsManager.destroy();
  core = undefined;
  destroyTooltip();
  holder.replaceChildren();
};

const update = (id: string, text: string): { commands: Array<{ name: string; args: Record<string, unknown> }> } =>
  ({ commands: [{ name: 'block.update', args: { id, data: { text } } }] });

describe('what an agent command reads of the document', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    close();
    holder.remove();
    vi.restoreAllMocks();
  });

  it('a command on one block reads as many blocks in a long document as in a short one', async () => {
    const readsOf = async (rows: number): Promise<number> => {
      const { editor, agent } = await boot(rows);

      await agent.execute(update('top', 'warm'));
      await settle(editor);
      const read = vi.spyOn(YBlockSerializer.prototype, 'yBlockToOutputData');
      const result = await agent.execute(update('top', 'new'));
      const reads = read.mock.calls.length;

      read.mockRestore();
      expect(result).toMatchObject({ ok: true });
      close();

      return reads;
    };
    const few = await readsOf(3);

    expect(few).toBeGreaterThan(0);
    expect(await readsOf(12)).toBe(few);
  }, 60_000);

  it('coloring two cells reads each other cell once, for the write', async () => {
    const readsOf = async (rows: number): Promise<number> => {
      const { editor, agent } = await boot(rows);
      const color = (name: string): Promise<unknown> => agent.execute({ commands: [
        { name: 'table.styleCells', args: { id: 'tbl', range: { fromRow: 0, fromCol: 0, toRow: 0, toCol: 1 }, color: name } },
      ] });

      await color('red');
      await settle(editor);
      const read = vi.spyOn(YBlockSerializer.prototype, 'yMapToObject');

      expect(await color('orange')).toMatchObject({ ok: true });
      await settle(editor);
      const reads = read.mock.calls.length;

      read.mockRestore();
      close();

      return reads;
    };
    const few = await readsOf(3);
    const cellsInNineRows = 27;

    expect(await readsOf(12) - few).toBe(cellsInNineRows);
  }, 60_000);

  it('plans a command once when nobody changed the document meanwhile', async () => {
    const { agent } = await boot(3);

    vi.mocked(planBatch).mockClear();
    expect(await agent.execute(update('top', 'new'))).toMatchObject({ ok: true });
    expect(planBatch).toHaveBeenCalledTimes(1);
  }, 60_000);

  it('reads the same as a full read after every kind of change', async () => {
    const { editor, agent } = await boot(4);
    const { YjsManager, BlockManager } = editor;
    const same = async (): Promise<void> => {
      await settle(editor);
      expect(YjsManager.keptBlocks()).toEqual(YjsManager.toJSON());
    };
    const run = async (name: string, args: Record<string, unknown>): Promise<void> => {
      expect(await agent.execute({ commands: [{ name, args }] })).toMatchObject({ ok: true });
      await same();
    };

    await same();
    await run('block.update', { id: 'r1c1', data: { text: 'cell' } });
    await run('table.moveRow', { id: 'tbl', from: 3, to: 1 });
    await run('table.styleCells', { id: 'tbl', range: { fromRow: 0, fromCol: 0, toRow: 1, toCol: 1 }, color: 'orange' });
    await run('table.insertColumns', { id: 'tbl', at: 1, count: 1 });
    await run('table.deleteRows', { id: 'tbl', at: 0, count: 1 });
    await run('block.convert', { id: 'top', type: 'header' });
    await run('block.insert', { type: 'paragraph', data: { text: 'end' } });
    await run('block.move', { id: 'top', position: 'end' });
    await run('history.undo', {});
    await run('history.redo', {});
    YjsManager.undo();
    await same();
    await BlockManager.update(BlockManager.blocks[0], { text: 'by a person' });
    await same();
  }, 60_000);

  it('a host that changes a result does not change what the next command sees', async () => {
    const { agent } = await boot(3);
    const result = await agent.execute(update('top', 'new'));
    const rows = 'blocks' in result ? result.blocks ?? [] : [];

    rows.forEach(({ data }) => Object.assign(data ?? {}, { text: 'changed by the host' }));
    expect(rows).toHaveLength(1);
    const seen = await agent.read({ ids: ['top'], detail: 'full' });

    expect(seen.blocks[0].data?.text).toEqual([{ text: 'new' }]);
    Object.assign(seen.blocks[0].data ?? {}, { text: 'changed by the host' });
    expect((await agent.read({ ids: ['top'], detail: 'full' })).blocks[0].data?.text).toEqual([{ text: 'new' }]);
  }, 60_000);

  it('sees columns a backend sent, which the document does not hold', async () => {
    const { editor, agent } = await boot(1, true);
    const columns = async (): Promise<unknown> => (await agent.read({ ids: ['db'], detail: 'full' })).blocks[0].data?.schema;
    const read = vi.fn((param: { receive(data: Record<string, unknown>): void }) => param.receive({ schema: [{ id: 'title', name: 'Sent', type: 'title' }] }));

    expect(JSON.stringify(await columns())).toContain('Name');
    vi.spyOn(DatabaseTool.prototype, 'readUnsavedData').mockImplementation(read);
    expect(JSON.stringify(await columns())).toContain('Sent');
    expect(editor.YjsManager.toJSON().find(({ id }) => id === 'db')?.data.schema).toEqual([{ id: 'title', name: 'Name', type: 'title' }]);
  }, 60_000);
});
