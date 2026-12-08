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
  name: string;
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
    name,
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

type Cell = { blocks?: unknown; id?: string } | string | null;

const tableContent = (server: DocumentStore): Cell[][] =>
  ((server.toJSON().find((block) => block.id === 'table-1')?.data as { content?: Cell[][] } | undefined)?.content ?? []);

const cellRefs = (server: DocumentStore): string[][][] => tableContent(server).map((row) => row.map((cell) => {
  const blocks = (cell as { blocks?: unknown } | null)?.blocks;

  return Array.isArray(blocks) ? blocks.filter((id): id is string => typeof id === 'string') : [];
}));

const textOf = (server: DocumentStore, id: string): string =>
  (server.toJSON().find((block) => block.id === id)?.data as { text?: string } | undefined)?.text ?? '<missing>';

const visibleTexts = (server: DocumentStore): string[][] =>
  cellRefs(server).map((row) => row.map((ids) => ids.map((id) => textOf(server, id)).join('|')));

/** Blocks that are not the table and not referenced by any of its cells. */
const strayBlocks = (server: DocumentStore): string[] => {
  const refs = new Set(cellRefs(server).flat(2));

  return server.toJSON().flatMap((block) => block.id !== undefined && block.id !== 'table-1' && !refs.has(block.id) ? [block.id] : []);
};

const shownCells = (client: LiveClient): string[][] => {
  const holder = client.core.moduleInstances.BlockManager.getBlockById('table-1')?.holder;

  return Array.from(holder?.querySelectorAll('[data-blok-table-row]') ?? []).map((row) =>
    Array.from(row.querySelectorAll(':scope > [data-blok-table-cell]')).map((cell) =>
      Array.from(cell.querySelectorAll('[data-blok-nested-blocks] > [data-blok-id]')).map((block) => block.textContent ?? '').join('|')));
};

const pressButton = (client: LiveClient, attribute: string): void => {
  const button = client.core.moduleInstances.BlockManager.getBlockById('table-1')?.holder.querySelector<HTMLElement>(`[${attribute}]`);

  if (button === null || button === undefined) {
    throw new Error(`no ${attribute} button`);
  }
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
};

interface TableToolHandle {
  deleteRowWithCleanup: (index: number) => void;
  deleteColumnWithCleanup: (index: number) => void;
}

const tableTool = (client: LiveClient): TableToolHandle =>
  (client.core.moduleInstances.BlockManager.getBlockById('table-1') as unknown as { toolInstance: TableToolHandle }).toolInstance;

const cleanup = (): void => {
  booted.splice(0).forEach(destroyCore);
  holders.splice(0).forEach((holder) => holder.remove());
};

/** Cells with column and row ids, as Blok saves them. Texts: A B / C D. */
const savedTable = (rows = 2): OutputBlockData[] => {
  const texts = [['A', 'B'], ['C', 'D']].slice(0, rows);
  const id = (r: number, c: number): string => `c${r}${c}`;

  return [
    {
      id: 'table-1',
      type: 'table',
      content: texts.flatMap((row, r) => row.map((_text, c) => id(r, c))),
      data: {
        withHeadings: false,
        content: texts.map((row, r) => row.map((_text, c) => ({ blocks: [id(r, c)], id: `col${c}`, rowId: `row${r}` }))),
      },
    },
    ...texts.flatMap((row, r) => row.map((text, c) => ({ id: id(r, c), type: 'paragraph', data: { text }, parent: 'table-1' }))),
  ];
};

describe('table collab: a peer deletes a column while another adds a row', { timeout: 60000 }, () => {
  reflectContentEditable();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('keeps the deleted column deleted, as when the two edits happen one after the other', async () => {
    const server = roomWith(savedTable());
    const a = await bootLive(server, 'A');
    const b = await bootLive(server, 'B');

    await pump(server, [a, b]);
    tableTool(a).deleteColumnWithCleanup(0);
    pressButton(b, 'data-blok-table-add-row');
    await settle();
    await pump(server, [a, b]);

    expect({ server: visibleTexts(server), A: shownCells(a), B: shownCells(b) }).toEqual({
      server: [['B'], ['D'], ['']],
      A: [['B'], ['D'], ['']],
      B: [['B'], ['D'], ['']],
    });
    expect(strayBlocks(server)).toEqual([]);

    const c = await bootLive(server, 'C');

    await pump(server, [a, b, c]);

    expect({ server: visibleTexts(server), C: shownCells(c), strays: strayBlocks(server) })
      .toEqual({ server: [['B'], ['D'], ['']], C: [['B'], ['D'], ['']], strays: [] });
    server.destroy();
  });

  it('keeps the deleted column deleted in a one-row table', async () => {
    const server = roomWith(savedTable(1));
    const a = await bootLive(server, 'A');
    const b = await bootLive(server, 'B');

    await pump(server, [a, b]);
    tableTool(a).deleteColumnWithCleanup(0);
    pressButton(b, 'data-blok-table-add-row');
    await settle();
    await pump(server, [a, b]);

    expect({ server: visibleTexts(server), A: shownCells(a), B: shownCells(b), strays: strayBlocks(server) }).toEqual({
      server: [['B'], ['']],
      A: [['B'], ['']],
      B: [['B'], ['']],
      strays: [],
    });
    server.destroy();
  });

  it('still gives the new row a cell under a column a peer adds at the same time', async () => {
    const server = roomWith(savedTable());
    const a = await bootLive(server, 'A');
    const b = await bootLive(server, 'B');

    await pump(server, [a, b]);
    pressButton(a, 'data-blok-table-add-col');
    pressButton(b, 'data-blok-table-add-row');
    await settle();
    await pump(server, [a, b]);

    expect({ server: visibleTexts(server), A: shownCells(a), B: shownCells(b), strays: strayBlocks(server) }).toEqual({
      server: [['A', 'B', ''], ['C', 'D', ''], ['', '', '']],
      A: [['A', 'B', ''], ['C', 'D', ''], ['', '', '']],
      B: [['A', 'B', ''], ['C', 'D', ''], ['', '', '']],
      strays: [],
    });
    server.destroy();
  });

  it('still gives the new row a cell under a column a peer adds at the same time in a one-row table', async () => {
    const server = roomWith(savedTable(1));
    const a = await bootLive(server, 'A');
    const b = await bootLive(server, 'B');

    await pump(server, [a, b]);
    pressButton(a, 'data-blok-table-add-col');
    pressButton(b, 'data-blok-table-add-row');
    await settle();
    await pump(server, [a, b]);

    expect({ server: visibleTexts(server), A: shownCells(a), B: shownCells(b), strays: strayBlocks(server) }).toEqual({
      server: [['A', 'B', ''], ['', '', '']],
      A: [['A', 'B', ''], ['', '', '']],
      B: [['A', 'B', ''], ['', '', '']],
      strays: [],
    });
    server.destroy();
  });
});
