/**
 * A table saved before cells carried column and row ids, edited by two live
 * editors at once. Every editor is a real Core on a real Yjs doc; the
 * "server" is a DocumentStore that relays every update.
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
import type { RowColAction } from '../../../../../src/tools/table/table-row-col-controls';
import type { OutputBlockData } from '../../../../../types';
import type { BlockToolConstructable } from '../../../../../types/tools';
import { reflectContentEditable } from './roundtrip-harness';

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
const servers: DocumentStore[] = [];

const destroyCore = (core: Core): void => {
  Object.values(core.moduleInstances).forEach((moduleInstance) => {
    (moduleInstance as { markDestroyed?: () => void } | null)?.markDestroyed?.();
  });
  Object.values(core.moduleInstances).forEach((moduleInstance) => {
    const instance = moduleInstance as { destroy?: () => void; listeners?: { removeAll?: () => void } } | null;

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

/** Relays every client's frames to the server and the other clients until nobody sends anything new (at most 20 rounds). */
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
  servers.push(store);

  return store;
};

interface StoredCell { blocks?: unknown; id?: string; color?: string }

const tableContent = (server: DocumentStore): StoredCell[][] =>
  ((server.toJSON().find((block) => block.id === 'table-1')?.data as { content?: StoredCell[][] } | undefined)?.content ?? []);

const textOf = (server: DocumentStore, id: unknown): string =>
  (server.toJSON().find((block) => block.id === id)?.data as { text?: string } | undefined)?.text ?? '<missing>';

/** Each cell as "text:color". */
const textAndColor = (server: DocumentStore): string[][] => tableContent(server).map((row) => row.map((cell) => {
  const ids = Array.isArray(cell.blocks) ? cell.blocks : [];

  return `${ids.map((id) => textOf(server, id)).join('|')}:${cell.color ?? ''}`;
}));

const visibleTexts = (server: DocumentStore): string[][] => tableContent(server).map((row) => row.map((cell) =>
  (Array.isArray(cell.blocks) ? cell.blocks : []).map((id) => textOf(server, id)).join('|')));

const shownCells = (client: LiveClient): string[][] => {
  const holder = client.core.moduleInstances.BlockManager.getBlockById('table-1')?.holder;

  return Array.from(holder?.querySelectorAll('[data-blok-table-row]') ?? []).map((row) =>
    Array.from(row.querySelectorAll(':scope > [data-blok-table-cell]')).map((cell) =>
      Array.from(cell.querySelectorAll('[data-blok-nested-blocks] > [data-blok-id]')).map((block) => block.textContent ?? '').join('|')));
};

const pressAddRow = (client: LiveClient): void => {
  const button = client.core.moduleInstances.BlockManager.getBlockById('table-1')?.holder.querySelector<HTMLElement>('[data-blok-table-add-row]');

  if (button === null || button === undefined) {
    throw new Error('no add-row button');
  }
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
};

interface TableSubsystemsHandle {
  handleCellColorChange: (cells: HTMLElement[], color: string | null, mode: 'backgroundColor') => void;
  handleRowColAction: (gridEl: HTMLElement, action: RowColAction) => void;
}

interface TableToolHandle {
  deleteColumnWithCleanup: (index: number) => void;
  subsystems: TableSubsystemsHandle;
  gridElement: HTMLElement;
}

const tableTool = (client: LiveClient): TableToolHandle =>
  (client.core.moduleInstances.BlockManager.getBlockById('table-1') as unknown as { toolInstance: TableToolHandle }).toolInstance;

const cellAt = (client: LiveClient, row: number, col: number): HTMLElement => {
  const cell = tableTool(client).gridElement.querySelectorAll('[data-blok-table-row]')[row]
    ?.querySelectorAll<HTMLElement>(':scope > [data-blok-table-cell]')[col];

  if (cell === undefined) {
    throw new Error(`no cell at ${row},${col}`);
  }

  return cell;
};

// Saved before cells carried ids, and seeded into the room as-is. With
// `emptyFirstCell`, cell A has no block, so each editor fills it on load.
const idlessTable = (emptyFirstCell = false): OutputBlockData[] => [
  {
    id: 'table-1',
    type: 'table',
    content: emptyFirstCell ? ['c01', 'c10', 'c11'] : ['c00', 'c01', 'c10', 'c11'],
    data: {
      withHeadings: false,
      content: [
        [{ blocks: emptyFirstCell ? [] : ['c00'] }, { blocks: ['c01'] }],
        [{ blocks: ['c10'] }, { blocks: ['c11'] }],
      ],
    },
  },
  ...(emptyFirstCell ? [] : [{ id: 'c00', type: 'paragraph', data: { text: 'A' }, parent: 'table-1' }]),
  { id: 'c01', type: 'paragraph', data: { text: 'B' }, parent: 'table-1' },
  { id: 'c10', type: 'paragraph', data: { text: 'C' }, parent: 'table-1' },
  { id: 'c11', type: 'paragraph', data: { text: 'D' }, parent: 'table-1' },
];

describe('table without stored ids: two editors at once', { timeout: 60000 }, () => {
  reflectContentEditable();
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    booted.splice(0).forEach(destroyCore);
    holders.splice(0).forEach((holder) => holder.remove());
    servers.splice(0).forEach((server) => server.destroy());
    vi.restoreAllMocks();
  });

  it.each([
    { seed: 'every cell has a block', emptyFirstCell: false },
    { seed: 'one cell is empty', emptyFirstCell: true },
  ])('a column deleted while a peer adds a row settles on a rectangular grid ($seed)', async ({ emptyFirstCell }) => {
    const server = roomWith(idlessTable(emptyFirstCell));
    const a = await bootLive(server, 'A');
    const b = await bootLive(server, 'B');

    await pump(server, [a, b]);
    tableTool(a).deleteColumnWithCleanup(0);
    pressAddRow(b);
    await settle();
    await pump(server, [a, b]);

    const settled = JSON.stringify(tableContent(server));

    await settle();
    await pump(server, [a, b]);

    const rows = tableContent(server);
    const duplicateColumnIds = rows.map((row) => row.map((cell) => cell.id))
      .filter((ids) => new Set(ids).size !== ids.length).length;
    const texts = visibleTexts(server);
    const columnOf = (text: string): number[] => texts.flatMap((row) => row.flatMap((cell, col) => (cell === text ? [col] : [])));

    // Not the sequential 1 column: a peer's new row brings back the deleted
    // column, a separate bug, and the rows that miss it are padded.
    expect({
      stillChanging: JSON.stringify(rows) !== settled,
      unsent: [...a.takeSent(), ...b.takeSent()].length,
      rectangular: new Set(rows.map((row) => row.length)).size === 1,
      duplicateColumnIds,
      sameColumn: columnOf('B').length === 1 && columnOf('B')[0] === columnOf('D')[0],
    }).toEqual({ stillChanging: false, unsent: 0, rectangular: true, duplicateColumnIds: 0, sameColumn: true });
    expect({ A: shownCells(a), B: shownCells(b) }).toEqual({ A: texts, B: texts });
  });

  it('a color set on D stays on D while a peer inserts a row above', async () => {
    const server = roomWith(idlessTable());
    const a = await bootLive(server, 'A');
    const b = await bootLive(server, 'B');

    await pump(server, [a, b]);
    tableTool(a).subsystems.handleCellColorChange([cellAt(a, 1, 1)], 'red', 'backgroundColor');
    tableTool(b).subsystems.handleRowColAction(tableTool(b).gridElement, { type: 'insert-row-above', index: 0 });
    await settle();
    await pump(server, [a, b]);

    expect(textAndColor(server)).toEqual([[':', ':'], ['A:', 'B:'], ['C:', 'D:red']]);
    expect({ A: shownCells(a), B: shownCells(b) }).toEqual({ A: visibleTexts(server), B: visibleTexts(server) });
  });
});
