/**
 * A writer outside Blok (an older client, a script on the shared doc) may
 * write a table's cells as legacy strings while editors have it open. Each
 * open editor converts them with its own block ids; the losing set must go,
 * or a reload shows every cell text again as loose root paragraphs.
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
  Object.values(core.moduleInstances).forEach((moduleInstance) => {
    (moduleInstance as { markDestroyed?: () => void } | null | undefined)?.markDestroyed?.();
  });
  Object.values(core.moduleInstances).forEach((moduleInstance) => {
    const instance = moduleInstance as { destroy?: () => void; listeners?: { removeAll?: () => void } } | null | undefined;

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

/** Relays every client's frames to the server and the other clients until quiet. */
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

const cellRefs = (server: DocumentStore): string[] => {
  const table = server.toJSON().find((block) => block.id === 'table-1');
  const content = (table?.data as { content?: unknown[][] } | undefined)?.content ?? [];

  return content.flat().flatMap((cell) => {
    const blocks = typeof cell === 'object' && cell !== null && 'blocks' in cell ? cell.blocks : undefined;

    return Array.isArray(blocks) ? blocks.filter((id): id is string => typeof id === 'string') : [];
  });
};

const unreferencedChildren = (server: DocumentStore): string[] => {
  const refs = cellRefs(server);

  return server.toJSON()
    .filter((block) => block.parent === 'table-1' && !refs.includes(block.id ?? ''))
    .map((block) => block.id ?? '');
};

const rootTexts = (server: DocumentStore): string[] => server.toJSON()
  .filter((block) => block.id !== 'table-1' && (block.parent === undefined || block.parent === null))
  .map((block) => (block.data as { text?: string }).text ?? '');

const shownCells = (client: LiveClient): string[][] => {
  const holder = client.core.moduleInstances.BlockManager.getBlockById('table-1')?.holder;

  return Array.from(holder?.querySelectorAll('[data-blok-table-row]') ?? []).map((row) =>
    Array.from(row.querySelectorAll(':scope > [data-blok-table-cell]')).map((cell) =>
      Array.from(cell.querySelectorAll('[data-blok-nested-blocks] > [data-blok-id]')).map((block) => block.textContent ?? '').join('|')));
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

/** A raw Yjs writer swaps the cells for legacy strings and drops the old cell blocks. */
const writeLegacyCells = (server: DocumentStore): Uint8Array => {
  const peer = new DocumentStore(new YBlockSerializer());

  peer.applyRemoteUpdate(server.encodeStateAsUpdate());

  const before = peer.getStateVector();

  ['c00', 'c01', 'c10', 'c11'].forEach((id) => peer.removeBlock(id));
  peer.updateBlockData('table-1', 'content', [['X', 'Y'], ['Z', 'W']]);

  const update = peer.encodeStateAsUpdate(before);

  peer.destroy();

  return update;
};

describe('table collab: a peer writes the table as legacy string cells while two editors have it open', { timeout: 60000 }, () => {
  reflectContentEditable();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted.splice(0).forEach(destroyCore);
    holders.splice(0).forEach((holder) => holder.remove());
    vi.restoreAllMocks();
  });

  it('keeps one set of converted cell blocks, so a reload shows no second copy of the texts', async () => {
    const server = roomWith(savedTable());
    const a = await bootLive(server, 'A');
    const b = await bootLive(server, 'B');

    await pump(server, [a, b]);

    const update = writeLegacyCells(server);

    server.applyRemoteUpdate(update);
    a.receive(update);
    b.receive(update);
    await settle();
    await pump(server, [a, b]);

    expect(unreferencedChildren(server)).toEqual([]);
    expect({ A: shownCells(a), B: shownCells(b) }).toEqual({
      A: [['X', 'Y'], ['Z', 'W']],
      B: [['X', 'Y'], ['Z', 'W']],
    });

    for (const client of [a, b]) {
      const saved = await client.core.moduleInstances.Saver.save();

      expect(saved?.blocks.filter((block) => block.id !== 'table-1').map((block) => block.parent ?? null))
        .toEqual(['table-1', 'table-1', 'table-1', 'table-1']);
    }

    const c = await bootLive(server, 'C');

    await pump(server, [a, b, c]);

    expect({ root: rootTexts(server), C: shownCells(c) }).toEqual({ root: [], C: [['X', 'Y'], ['Z', 'W']] });
    server.destroy();
  });
});
