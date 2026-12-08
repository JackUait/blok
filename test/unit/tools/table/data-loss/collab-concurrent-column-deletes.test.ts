/**
 * Two peers each delete a different column of a 2-column table. Each menu
 * allows it, since each peer still sees two columns, so the merge holds rows
 * with no cells.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import type { CollaborationConfig } from '../../../../../src/components/modules/collaboration';
import { decode, encode } from '../../../../../src/components/modules/collaboration/sync-wire';
import type { SyncWireFrame } from '../../../../../src/components/modules/collaboration/types';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import { Bookmark } from '../../../../../src/tools/link/bookmark';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { Table } from '../../../../../src/tools/table';
import type { OutputBlockData, OutputData } from '../../../../../types';
import type { BlockToolConstructable } from '../../../../../types/tools';
import { boot, reflectContentEditable, viewTable } from './roundtrip-harness';

const LINEAGE = '0123456789abcdef0123456789abcdef';

class MockSocket {
  public binaryType = 'blob';
  public readyState = 0;
  public protocol = '';
  public onopen: ((event: unknown) => void) | null = null;
  public onmessage: ((event: { data: unknown }) => void) | null = null;
  public onclose: ((event: { code: number; reason: string }) => void) | null = null;
  public onerror: ((event: unknown) => void) | null = null;
  public readonly sent: Uint8Array[] = [];

  public constructor(public readonly url: string, public readonly protocols: string[]) {}

  public send(data: ArrayBufferLike | ArrayBufferView): void {
    // A closed WebSocket drops what it is given.
    if (this.readyState !== 1) {
      return;
    }
    this.sent.push(data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data as ArrayBuffer));
  }

  public close(): void {
    this.readyState = 3;
  }

  public open(): void {
    this.protocol = 'blok-sync.v1';
    this.readyState = 1;
    this.onopen?.({});
  }

  public deliver(frame: SyncWireFrame): void {
    this.onmessage?.({ data: encode(frame) });
  }
}

const holders: HTMLElement[] = [];
const booted: Core[] = [];

const destroyCore = (core: Core): void => {
  Object.values(core.moduleInstances).forEach((m) => (m as { markDestroyed?: () => void } | null)?.markDestroyed?.());
  Object.values(core.moduleInstances).forEach((m) => {
    const instance = m as { destroy?: () => void; listeners?: { removeAll?: () => void } } | null;

    instance?.destroy?.();
    instance?.listeners?.removeAll?.();
  });
};

const waitFor = async (predicate: () => boolean, label: string): Promise<void> => {
  const deadline = Date.now() + 15000;

  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${label}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  }
};

interface LiveClient {
  core: Core;
  takeSent: () => Uint8Array[];
  receive: (update: Uint8Array) => void;
}

const bootLive = async (server: DocumentStore, name: string): Promise<LiveClient> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  holders.push(holder);

  const sockets: MockSocket[] = [];
  const collaboration: CollaborationConfig = {
    doc: 'doc-1',
    socketFactory: (url, protocols) => {
      const socket = new MockSocket(url, protocols);

      sockets.push(socket);

      return socket;
    },
  };
  const core = new Core({
    holder,
    minHeight: 50,
    tools: { bookmark: { class: Bookmark }, paragraph: { class: Paragraph }, table: { class: Table as unknown as BlockToolConstructable } },
    server: 'https://sync.test/api/',
    collaboration,
  });

  await core.isReady;
  booted.push(core);

  const socket = sockets.at(-1);

  if (socket === undefined) {
    throw new Error('no socket was opened');
  }
  socket.open();
  socket.deliver({ type: 'control', tag: { format: 2, epoch: 0, lineage: LINEAGE } });
  socket.deliver({ type: 'syncStep2', update: server.encodeStateAsUpdate(core.moduleInstances.YjsManager.getStateVector()) });
  await waitFor(() => !core.moduleInstances.ReadOnly.isEnabled, `${name}'s veto to lift`);
  await settle();

  let taken = 0;

  return {
    core,
    takeSent: () => {
      const frames = socket.sent.slice(taken).map(decode).flatMap((frame) => (frame.type === 'update' ? [frame.update] : []));

      taken = socket.sent.length;

      return frames;
    },
    receive: (update) => socket.deliver({ type: 'update', update }),
  };
};

const pump = async (server: DocumentStore, clients: LiveClient[]): Promise<void> => {
  for (let round = 0; round < 20; round++) {
    const batches = clients.map((client) => ({ client, updates: client.takeSent() }));

    batches.forEach(({ client, updates }) => updates.forEach((update) => {
      server.applyRemoteUpdate(update);
      clients.filter((other) => other !== client).forEach((other) => other.receive(update));
    }));
    await settle();

    if (!batches.some(({ updates }) => updates.length > 0)) {
      return;
    }
  }
};

const roomWith = (blocks: OutputBlockData[]): DocumentStore => {
  const store = new DocumentStore(new YBlockSerializer());

  store.fromJSON(blocks.map((block) => ({
    id: block.id ?? '',
    type: block.type,
    data: block.data,
    ...(block.parent !== undefined ? { parent: block.parent } : {}),
    ...(block.content !== undefined ? { content: block.content } : {}),
  })));

  return store;
};

interface TableToolHandle {
  deleteColumnWithCleanup: (index: number) => void;
}

const isTableTool = (value: unknown): value is TableToolHandle =>
  typeof value === 'object' && value !== null && 'deleteColumnWithCleanup' in value;

const tableTool = (client: LiveClient): TableToolHandle => {
  const tool = (client.core.moduleInstances.BlockManager.getBlockById('table-1') as unknown as { toolInstance?: unknown } | undefined)?.toolInstance;

  if (!isTableTool(tool)) {
    throw new Error('no table tool');
  }

  return tool;
};

/** Each cell's block ids, from a saved document's table. */
const cellBlocks = (output: OutputData | undefined): string[][][] => {
  const table = output?.blocks.find((block) => block.type === 'table');
  const content = (table?.data as { content?: Array<Array<{ blocks?: string[] }>> } | undefined)?.content ?? [];

  return content.map((row) => row.map((cell) => cell.blocks ?? []));
};

/** What a user sees: the number of cells per row, and the block ids in each cell. */
const domGrid = (client: LiveClient): string[][][] => {
  const holder = client.core.moduleInstances.BlockManager.getBlockById('table-1')?.holder;

  return Array.from(holder?.querySelectorAll('[data-blok-table-row]') ?? [], (row) =>
    Array.from(row.querySelectorAll('[data-blok-table-cell]'), (cell) =>
      Array.from(cell.querySelectorAll('[data-blok-id]'), (block) => block.getAttribute('data-blok-id') ?? '')));
};

const savedTable = (): OutputBlockData[] => [
  {
    id: 'table-1',
    type: 'table',
    content: ['c00', 'c01', 'c10', 'c11'],
    data: {
      withHeadings: false,
      content: [
        [{ blocks: ['c00'], id: 'colA', rowId: 'row1' }, { blocks: ['c01'], id: 'colB', rowId: 'row1' }],
        [{ blocks: ['c10'], id: 'colA', rowId: 'row2' }, { blocks: ['c11'], id: 'colB', rowId: 'row2' }],
      ],
    },
  },
  { id: 'c00', type: 'paragraph', data: { text: 'A' }, parent: 'table-1' },
  { id: 'c01', type: 'paragraph', data: { text: 'B' }, parent: 'table-1' },
  { id: 'c10', type: 'paragraph', data: { text: 'C' }, parent: 'table-1' },
  { id: 'c11', type: 'paragraph', data: { text: 'D' }, parent: 'table-1' },
];

describe('table collab: two peers each delete a different column of a 2-column table', { timeout: 60000 }, () => {
  reflectContentEditable();
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    booted.splice(0).forEach(destroyCore);
    holders.splice(0).forEach((holder) => holder.remove());
    vi.restoreAllMocks();
  });

  it('keeps the table with one column, one editable line per cell, the same on every peer', async () => {
    const server = roomWith(savedTable());
    const a = await bootLive(server, 'A');
    const b = await bootLive(server, 'B');

    await pump(server, [a, b]);
    tableTool(a).deleteColumnWithCleanup(1);
    tableTool(b).deleteColumnWithCleanup(0);
    await settle();
    await pump(server, [a, b]);

    const savedA = await a.core.moduleInstances.Saver.save();
    const savedB = await b.core.moduleInstances.Saver.save();
    const gridA = cellBlocks(savedA);

    expect(savedA?.blocks.map((block) => block.type)).toContain('table');
    expect(gridA.map((row) => row.length)).toEqual([1, 1]);
    expect(gridA.flat().map((ids) => ids.length)).toEqual([1, 1]);
    expect(cellBlocks(savedB)).toEqual(gridA);
    expect(domGrid(a)).toEqual(gridA);
    expect(domGrid(b)).toEqual(gridA);
    // Every block the table holds is in a cell, and nothing else is left over.
    expect(savedA?.blocks.filter((block) => block.parent === 'table-1').map((block) => block.id).sort())
      .toEqual(gridA.flat(2).sort());

    const c = await bootLive(server, 'C');

    expect(domGrid(c)).toEqual(gridA);
    expect(cellBlocks(await c.core.moduleInstances.Saver.save())).toEqual(gridA);

    await a.core.moduleInstances.ReadOnly.toggle(true);
    await settle();
    await a.core.moduleInstances.ReadOnly.toggle(false);
    await settle();
    expect(cellBlocks(await a.core.moduleInstances.Saver.save())).toEqual(gridA);

    const expected = viewTable(savedA)?.grid;

    for (const detached of [false, true]) {
      const reloaded = await boot(savedA ?? { blocks: [] }, { dataModel: 'hierarchical', detached });

      expect(viewTable(await reloaded.editor.save())?.grid).toEqual(expected);
      expect(reloaded.onError).not.toHaveBeenCalled();
      reloaded.editor.destroy();
      reloaded.holder.remove();
    }
    server.destroy();
  });

  it('a room already holding rows with no cells boots into a table that saves', async () => {
    const server = roomWith([{ id: 'table-1', type: 'table', data: { withHeadings: false, content: [[], []] } }]);
    const a = await bootLive(server, 'A');

    await pump(server, [a]);

    const grid = cellBlocks(await a.core.moduleInstances.Saver.save());

    expect(grid.map((row) => row.length)).toEqual([1, 1]);
    expect(grid.flat().map((ids) => ids.length)).toEqual([1, 1]);
    expect(domGrid(a)).toEqual(grid);
    server.destroy();
  });
});
