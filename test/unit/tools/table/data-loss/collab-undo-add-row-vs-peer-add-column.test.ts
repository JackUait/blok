/**
 * Undo of a table add-row or add-column that raced a peer's add on the other
 * axis. Every editor is a real Core on a real Yjs doc; the "server" is a
 * DocumentStore that every update is written into and relayed from.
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
import type { OutputBlockData } from '../../../../../types';
import type { BlockToolConstructable } from '../../../../../types/tools';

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
  Object.values(core.moduleInstances).forEach((moduleInstance) => {
    const instance = moduleInstance as { markDestroyed?: () => void } | null | undefined;

    instance?.markDestroyed?.();
  });
  Object.values(core.moduleInstances).forEach((moduleInstance) => {
    const instance = moduleInstance as { destroy?: () => void; listeners?: { removeAll?: () => void } } | null | undefined;

    instance?.destroy?.();
    instance?.listeners?.removeAll?.();
  });
};

const waitFor = async (predicate: () => boolean, label: string, timeoutMs = 15000): Promise<void> => {
  const deadline = Date.now() + timeoutMs;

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
  name: string;
  core: Core;
  /** Update frames sent since the last call. */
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
    tools: {
      bookmark: { class: Bookmark },
      paragraph: { class: Paragraph },
      table: { class: Table as unknown as BlockToolConstructable },
    },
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
  socket.deliver({
    type: 'syncStep2',
    update: server.encodeStateAsUpdate(core.moduleInstances.YjsManager.getStateVector()),
  });

  await waitFor(() => !core.moduleInstances.ReadOnly.isEnabled, `${name}'s veto to lift`);
  await settle();

  let taken = 0;

  return {
    name,
    core,
    takeSent: () => {
      const frames = socket.sent.slice(taken).map(decode)
        .flatMap((frame) => (frame.type === 'update' ? [frame.update] : []));

      taken = socket.sent.length;

      return frames;
    },
    receive: (update) => socket.deliver({ type: 'update', update }),
  };
};

/**
 * Relays every client's sent frames to the server and to every other client,
 * one frame at a time, until nobody sends anything new.
 */
const pump = async (server: DocumentStore, clients: LiveClient[]): Promise<void> => {
  for (let round = 0; round < 20; round++) {
    const batches = clients.map((client) => ({ client, updates: client.takeSent() }));
    const moved = batches.some(({ updates }) => updates.length > 0);

    batches.forEach(({ client, updates }) => updates.forEach((update) => {
      server.applyRemoteUpdate(update);
      clients.filter((other) => other !== client).forEach((other) => other.receive(update));
    }));
    await settle();

    if (!moved) {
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

type Cell = { blocks?: unknown } | string | null;

const tableContent = (server: DocumentStore, tableId: string): Cell[][] => {
  const table = server.toJSON().find((block) => block.id === tableId);

  return ((table?.data as { content?: Cell[][] } | undefined)?.content ?? []);
};

const cellRefs = (server: DocumentStore, tableId: string): string[][][] =>
  tableContent(server, tableId).map((row) => (Array.isArray(row) ? row : []).map((cell) => {
    const blocks = (cell as { blocks?: unknown } | null)?.blocks;

    return Array.isArray(blocks) ? blocks.filter((id): id is string => typeof id === 'string') : [];
  }));

const childrenOf = (server: DocumentStore, parentId: string): string[] =>
  server.toJSON().filter((block) => block.parent === parentId).map((block) => block.id ?? '');

const textOf = (server: DocumentStore, id: string): string | undefined => {
  const block = server.toJSON().find((candidate) => candidate.id === id);

  return (block?.data as { text?: string } | undefined)?.text;
};

/** Every authored text the table shows, by cell, read from the server doc. */
const visibleTexts = (server: DocumentStore, tableId: string): string[][] =>
  cellRefs(server, tableId).map((row) => row.map((ids) => ids.map((id) => textOf(server, id) ?? '<missing>').join('|')));

// The child order is what a peer's `afterId` resolves against.
const blockFormatTable = (tableId = 'table-1'): OutputBlockData[] => [
  {
    id: tableId,
    type: 'table',
    content: ['c00', 'c01', 'c10', 'c11'],
    data: {
      withHeadings: false,
      content: [
        [{ blocks: ['c00'] }, { blocks: ['c01'] }],
        [{ blocks: ['c10'] }, { blocks: ['c11'] }],
      ],
    },
  },
  { id: 'c00', type: 'paragraph', data: { text: 'A' }, parent: tableId },
  { id: 'c01', type: 'paragraph', data: { text: 'B' }, parent: tableId },
  { id: 'c10', type: 'paragraph', data: { text: 'C' }, parent: tableId },
  { id: 'c11', type: 'paragraph', data: { text: 'D' }, parent: tableId },
];

const pressAddRow = (client: LiveClient, tableId = 'table-1'): void => {
  const holder = client.core.moduleInstances.BlockManager.getBlockById(tableId)?.holder;
  const button = holder?.querySelector<HTMLElement>('[data-blok-table-add-row]');

  if (button === null || button === undefined) {
    throw new Error(`${client.name} has no add-row button`);
  }
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
};

const pressAddColumn = (client: LiveClient, tableId = 'table-1'): void => {
  const holder = client.core.moduleInstances.BlockManager.getBlockById(tableId)?.holder;
  const button = holder?.querySelector<HTMLElement>('[data-blok-table-add-col]');

  if (button === null || button === undefined) {
    throw new Error(`${client.name} has no add-column button`);
  }
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
};

/** The table's data and its children, as the server doc holds them. */
const integrity = (server: DocumentStore, tableId = 'table-1'): {
  missingRefs: string[];
  unreferencedChildren: string[];
} => {
  const children = childrenOf(server, tableId);
  const refs = cellRefs(server, tableId).flat(2);
  const ids = new Set(server.toJSON().map((block) => block.id));

  return {
    missingRefs: refs.filter((id) => !ids.has(id)),
    unreferencedChildren: children.filter((id) => !refs.includes(id)),
  };
};

const clientIdOf = (client: LiveClient): number =>
  (client.core.moduleInstances.YjsManager as unknown as { documentStore: DocumentStore }).documentStore.blocksMap.doc?.clientID ?? 0;

const shownCells = (client: LiveClient, tableId = 'table-1'): string[][] => {
  const holder = client.core.moduleInstances.BlockManager.getBlockById(tableId)?.holder;
  const rows = Array.from(holder?.querySelectorAll('[data-blok-table-row]') ?? []);

  return rows.map((row) => Array.from(row.querySelectorAll(':scope > [data-blok-table-cell]')).map((cell) =>
    Array.from(cell.querySelectorAll('[data-blok-nested-blocks] > [data-blok-id]')).map((block) => block.textContent ?? '').join('|')));
};

/** Top-level block ids, on the server and in each client's editor. */
const roots = (server: DocumentStore, clients: LiveClient[]): string[][] => [
  server.toJSON().filter((block) => block.parent === undefined).map((block) => block.id ?? ''),
  ...clients.map((client) => client.core.moduleInstances.BlockManager.blocks
    .filter((block) => block.parentId === null)
    .map((block) => block.id)),
];

describe('undo of an add-row that raced a peer add-column', { timeout: 90000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted.splice(0).forEach(destroyCore);
    holders.splice(0).forEach((holder) => holder.remove());
    vi.restoreAllMocks();
  });

  // Higher client id: the undoer wins the map conflicts on its row's padding
  // cell, so the peer only owns a key in the row's order array.
  it('removes the whole row when the undoer has the higher client id, and redo brings it back', async () => {
    const errorSpy = vi.spyOn(console, 'error');
    const server = roomWith(blockFormatTable());
    const x = await bootLive(server, 'X');
    const y = await bootLive(server, 'Y');
    const [lo, hi] = [x, y].sort((p, q) => clientIdOf(p) - clientIdOf(q));

    await pump(server, [x, y]);
    pressAddRow(hi);
    pressAddColumn(lo);
    await settle();
    await pump(server, [x, y]);
    expect(visibleTexts(server, 'table-1')).toEqual([['A', 'B', ''], ['C', 'D', ''], ['', '', '']]);

    hi.core.moduleInstances.YjsManager.stopCapturing();
    hi.core.moduleInstances.YjsManager.undo();
    await settle();
    await pump(server, [x, y]);

    expect(tableContent(server, 'table-1').every((row) => Array.isArray(row))).toBe(true);

    const want = [['A', 'B', ''], ['C', 'D', '']];

    expect({ server: visibleTexts(server, 'table-1'), undoer: shownCells(hi), other: shownCells(lo) })
      .toEqual({ server: want, undoer: want, other: want });
    expect(integrity(server)).toEqual({ missingRefs: [], unreferencedChildren: [] });
    expect(roots(server, [hi, lo])).toEqual([['table-1'], ['table-1'], ['table-1']]);

    hi.core.moduleInstances.YjsManager.redo();
    await settle();
    await pump(server, [x, y]);

    const back = [['A', 'B', ''], ['C', 'D', ''], ['', '', '']];

    expect({ server: visibleTexts(server, 'table-1'), undoer: shownCells(hi), other: shownCells(lo) })
      .toEqual({ server: back, undoer: back, other: back });
    expect(integrity(server)).toEqual({ missingRefs: [], unreferencedChildren: [] });
    expect(roots(server, [hi, lo])).toEqual([['table-1'], ['table-1'], ['table-1']]);
    expect(errorSpy.mock.calls.map((call) => String(call[0]))).toEqual([]);
    server.destroy();
  });
});
