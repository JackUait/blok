import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import { createStoreAgentSession } from '../../../../../src/components/modules/agent/store-session';
import type { CollaborationConfig } from '../../../../../src/components/modules/collaboration';
import { decode, encode } from '../../../../../src/components/modules/collaboration/sync-wire';
import type { SyncWireFrame } from '../../../../../src/components/modules/collaboration/types';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import { Bookmark } from '../../../../../src/tools/link/bookmark';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { Table } from '../../../../../src/tools/table';
import { createHeadlessAgentSetup } from '../../../../../src/view/agent-runtime';
import { boot } from './roundtrip-harness';
import type { OutputBlockData } from '../../../../../types';
import type { BlockToolConstructable } from '../../../../../types/tools';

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
    this.sent.push(ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
      : new Uint8Array(data));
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

const cores: Core[] = [];
const holders: HTMLElement[] = [];

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  }
};

const bootLive = async (server: DocumentStore): Promise<{ core: Core; socket: MockSocket }> => {
  const holder = document.createElement('div');
  const sockets: MockSocket[] = [];

  document.body.appendChild(holder);
  holders.push(holder);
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
    // A server config turns on bookmark previews, so the tool must be there.
    tools: { bookmark: { class: Bookmark }, paragraph: { class: Paragraph }, table: { class: Table as unknown as BlockToolConstructable } },
    server: 'https://sync.test/api/',
    collaboration,
  });

  await core.isReady;
  cores.push(core);
  const socket = sockets[sockets.length - 1];

  socket.open();
  socket.deliver({ type: 'control', tag: { format: 2, epoch: 0, lineage: '0123456789abcdef0123456789abcdef' } });
  socket.deliver({ type: 'syncStep2', update: server.encodeStateAsUpdate(core.moduleInstances.YjsManager.getStateVector()) });
  for (let i = 0; i < 500 && core.moduleInstances.ReadOnly.isEnabled; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await settle();

  return { core, socket };
};

/** Relays the editor's own writes to the server. */
const flush = async (server: DocumentStore, socket: MockSocket): Promise<void> => {
  await settle();
  socket.sent.splice(0).map(decode).forEach((frame) => {
    if (frame.type === 'update') {
      server.applyRemoteUpdate(frame.update);
    }
  });
};

const ids = [0, 1, 2].map(r => [0, 1, 2].map(c => `c${r}${c}`));

const room = (): DocumentStore => {
  const store = new DocumentStore(new YBlockSerializer());
  const blocks: OutputBlockData[] = [
    {
      id: 'table-1',
      type: 'table',
      content: ids.flat(),
      data: { withHeadings: false, withHeadingColumn: false, content: ids.map(row => row.map(id => ({ blocks: [id] }))) },
    },
    ...ids.flat().map(id => ({ id, type: 'paragraph', data: { text: id }, parent: 'table-1' })),
  ];

  store.fromJSON(blocks.map(b => ({
    id: b.id ?? '',
    type: b.type,
    data: b.data,
    ...(b.parent !== undefined ? { parent: b.parent } : {}),
    ...(b.content !== undefined ? { content: b.content } : {}),
  })));

  return store;
};

/** How many block holders each cell shows. */
const cellCounts = (root: Element | undefined): number[][] =>
  Array.from(root?.querySelectorAll('[data-blok-table-row]') ?? [])
    .map(row => Array.from(row.querySelectorAll(':scope > [data-blok-table-cell]'))
      .map(cell => cell.querySelectorAll('[data-blok-nested-blocks] > [data-blok-id]').length));

const holderCounts = (core: Core): number[][] =>
  cellCounts(core.moduleInstances.BlockManager.getBlockById('table-1')?.holder);

type Cell = { blocks: string[] };

const isCell = (value: unknown): value is Cell =>
  typeof value === 'object' && value !== null && 'blocks' in value && Array.isArray(value.blocks);

/** Each cell's block ids, nothing else, so two saves compare on placement only. */
const cellsOf = (content: unknown): Cell[][] => Array.isArray(content)
  ? content.map((row: unknown) => Array.isArray(row) ? row.filter(isCell).map(cell => ({ blocks: [...cell.blocks] })) : [])
  : [];

const missingRefs = (store: DocumentStore): string[] => {
  const blocks = store.toJSON();

  return cellsOf(blocks.find(b => b.id === 'table-1')?.data.content)
    .flat().flatMap(cell => cell.blocks).filter(id => !blocks.some(b => b.id === id));
};

describe('MCP live agent deletes the only block of a table cell', { timeout: 60000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cores.splice(0).forEach((core) => {
      Object.values(core.moduleInstances).forEach((m) => (m as { markDestroyed?: () => void } | null)?.markDestroyed?.());
      Object.values(core.moduleInstances).forEach((m) => (m as { destroy?: () => void } | null)?.destroy?.());
    });
    holders.splice(0).forEach(holder => holder.remove());
    vi.restoreAllMocks();
  });

  it('the open editor keeps a block in that cell, and the shared doc names no missing block', async () => {
    const server = room();
    const { core, socket } = await bootLive(server);

    await flush(server, socket);
    const peer = new DocumentStore(new YBlockSerializer());

    peer.applyRemoteUpdate(server.encodeStateAsUpdate());
    const setup = createHeadlessAgentSetup({ runtime: 'node-live' });
    const session = createStoreAgentSession({
      store: peer,
      tools: setup.tools,
      contract: setup.contract,
      actor: { id: 'bot', name: 'Bot', kind: 'agent', onBehalfOf: 'human-1' },
      ports: setup.ports,
      richTextFieldsFor: setup.richTextFieldsFor,
    });
    const before = peer.getStateVector();
    const result = await session.execute({ commands: [{ name: 'block.delete', args: { id: 'c11' } }] });

    expect(result.ok).toBe(true);
    const update = peer.encodeStateAsUpdate(before);

    server.applyRemoteUpdate(update);
    socket.deliver({ type: 'update', update });
    await flush(server, socket);
    await flush(server, socket);

    expect(holderCounts(core)).toEqual([[1, 1, 1], [1, 1, 1], [1, 1, 1]]);
    expect(missingRefs(server)).toEqual([]);

    const shared = server.toJSON();
    const sharedTable = shared.find(b => b.id === 'table-1');
    const sharedCells = cellsOf(sharedTable?.data.content);
    const seed = shared.find(b => b.id === sharedCells[1]?.[1]?.blocks[0]);

    expect(sharedCells[1]?.[1]?.blocks).toHaveLength(1);
    expect([seed?.type, seed?.parent]).toEqual(['paragraph', 'table-1']);
    // No block under the table outside every cell.
    expect([...(sharedTable?.content ?? [])].sort()).toEqual(sharedCells.flat().flatMap(cell => cell.blocks).sort());

    const api = core.moduleInstances.API.methods;
    const saved = await api.saver.save();

    expect(cellsOf(saved.blocks.find(b => b.id === 'table-1')?.data.content)).toEqual(sharedCells);

    await api.readOnly.toggle(true);
    await api.readOnly.toggle(false);
    const again = await api.saver.save();

    expect(cellsOf(again.blocks.find(b => b.id === 'table-1')?.data.content)).toEqual(sharedCells);
    expect(holderCounts(core)).toEqual([[1, 1, 1], [1, 1, 1], [1, 1, 1]]);

    // render() is refused while collaboration is on, so reload the save in a plain editor.
    const { editor, holder } = await boot(again, { dataModel: 'hierarchical' });
    const last = await editor.save();

    expect(cellsOf(last?.blocks.find(b => b.id === 'table-1')?.data.content)).toEqual(sharedCells);
    expect(cellCounts(holder)).toEqual([[1, 1, 1], [1, 1, 1], [1, 1, 1]]);
    editor.destroy();
    holder.remove();
  });
});
