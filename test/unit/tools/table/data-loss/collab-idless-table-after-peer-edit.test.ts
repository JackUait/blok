/**
 * Two live editors on a table stored without row/column ids (saved before
 * v1.16.0). A peer's edit makes the table rebuild its root more than once in
 * one observer batch. After that, this editor's own table edits must still
 * reach the shared doc. Real Core, real Yjs, MockSocket relay.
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

const booted: Core[] = [];
const holders: HTMLElement[] = [];

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) {
    await new Promise(resolve => setTimeout(resolve, 20));
    await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)));
  }
};

interface Client { core: Core; holder: HTMLElement; takeSent: () => Uint8Array[]; receive: (u: Uint8Array) => void }

const bootLive = async (server: DocumentStore): Promise<Client> => {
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
  const socket = sockets.at(-1) as MockSocket;

  socket.open();
  socket.deliver({ type: 'control', tag: { format: 2, epoch: 0, lineage: LINEAGE } });
  socket.deliver({ type: 'syncStep2', update: server.encodeStateAsUpdate(core.moduleInstances.YjsManager.getStateVector()) });
  for (let i = 0; i < 200 && core.moduleInstances.ReadOnly.isEnabled; i++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  await settle();
  let taken = 0;

  return {
    core,
    holder,
    takeSent: () => {
      const frames = socket.sent.slice(taken).map(decode).flatMap(f => (f.type === 'update' ? [f.update] : []));

      taken = socket.sent.length;

      return frames;
    },
    receive: update => socket.deliver({ type: 'update', update }),
  };
};

const pump = async (server: DocumentStore, clients: Client[]): Promise<void> => {
  for (let round = 0; round < 20; round++) {
    const batches = clients.map(client => ({ client, updates: client.takeSent() }));

    batches.forEach(({ client, updates }) => updates.forEach(update => {
      server.applyRemoteUpdate(update);
      clients.filter(other => other !== client).forEach(other => other.receive(update));
    }));
    await settle();
    if (!batches.some(({ updates }) => updates.length > 0)) {
      return;
    }
  }
};

/** A 2x2 table whose cells carry no `id` / `rowId`. */
const room = (): DocumentStore => {
  const store = new DocumentStore(new YBlockSerializer());

  store.fromJSON([
    { id: 'tbl', type: 'table', content: ['a', 'b', 'c', 'd'], data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }], [{ blocks: ['c'] }, { blocks: ['d'] }]] } },
    { id: 'a', type: 'paragraph', data: { text: 'A' }, parent: 'tbl' },
    { id: 'b', type: 'paragraph', data: { text: 'B' }, parent: 'tbl' },
    { id: 'c', type: 'paragraph', data: { text: 'C' }, parent: 'tbl' },
    { id: 'd', type: 'paragraph', data: { text: 'D' }, parent: 'tbl' },
  ]);

  return store;
};

const cellAt = (client: Client, row: number, col: number): HTMLElement => {
  const cell = client.holder.querySelector<HTMLElement>(`[data-blok-table-cell][data-blok-table-cell-row="${row}"][data-blok-table-cell-col="${col}"]`);

  if (cell === null) {
    throw new Error(`no cell ${row},${col}`);
  }

  return cell;
};

const clickItem = (title: string): void => {
  const item = Array.from(document.querySelectorAll<HTMLElement>('[data-blok-popover-item]'))
    .find(el => el.querySelector('[data-blok-popover-item-title]')?.textContent === title);

  if (item === undefined) {
    throw new Error(`no ${title}`);
  }
  item.click();
};

/** Select one cell, open the cell menu, Color > Red background. */
const paintRed = async (client: Client, row: number, col: number): Promise<void> => {
  cellAt(client, row, col).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
  document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  const pill = client.holder.querySelector<HTMLElement>('[data-blok-table-selection-pill]');

  pill?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
  pill?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
  clickItem('Color');
  await new Promise(resolve => setTimeout(resolve, 30));
  document.querySelector<HTMLElement>('[data-blok-testid="cell-color-swatch-backgroundColor-red"]')?.click();
  document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
  await settle();
};

/** Row grip menu > Insert above. */
const insertRowAbove = (client: Client, row: number): void => {
  client.holder.querySelector<HTMLElement>(`[data-blok-table-grip-row="${row}"]`)
    ?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
  clickItem('Insert above');
};

type Cell = { blocks?: string[]; color?: string };

/** "text:color" per cell, read from the server doc. */
const serverGrid = (server: DocumentStore): string[][] => {
  const blocks = server.toJSON();
  const text = new Map(blocks.map(b => [b.id, (b.data as { text?: string }).text ?? '']));
  const content = (blocks.find(b => b.id === 'tbl')?.data as { content: Cell[][] }).content;

  return content.map(row => row.map(cell => `${(cell.blocks ?? []).map(id => text.get(id)).join('|')}:${cell.color ?? ''}`));
};

const shownRows = (client: Client): number => client.holder.querySelectorAll('[data-blok-table-row]').length;

describe('id-less stored table: edits after a peer edit still sync', { timeout: 60000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted.splice(0).forEach(core => Object.values(core.moduleInstances).forEach(m => (m as { destroy?: () => void } | null)?.destroy?.()));
    holders.splice(0).forEach(holder => holder.remove());
    vi.restoreAllMocks();
  });

  it('a row B inserts after receiving A\'s cell color reaches A and the server', async () => {
    const server = room();
    const a = await bootLive(server);
    const b = await bootLive(server);

    await pump(server, [a, b]);
    await paintRed(a, 0, 0);
    await pump(server, [a, b]);

    insertRowAbove(b, 0);
    await settle();
    await pump(server, [a, b]);

    expect({ server: serverGrid(server).length, A: shownRows(a), B: shownRows(b) }).toEqual({ server: 3, A: 3, B: 3 });
    server.destroy();
  });

  it('a color B sets after receiving A\'s cell color reaches the server', async () => {
    const server = room();
    const a = await bootLive(server);
    const b = await bootLive(server);

    await pump(server, [a, b]);
    await paintRed(a, 0, 0);
    await pump(server, [a, b]);

    await paintRed(b, 1, 1);
    await pump(server, [a, b]);

    expect(serverGrid(server)[1][1]).toBe('D:#fdebec');
    server.destroy();
  });
});
