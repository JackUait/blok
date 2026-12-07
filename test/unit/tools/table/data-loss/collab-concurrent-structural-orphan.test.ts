/**
 * A structural edit (delete row, undo add-row) racing a peer that creates or
 * edits a block in the same row leaves a table child no cell lists. Every
 * editor hides such a child, and a reload or a save moves it out of the table.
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
import { boot, reflectContentEditable, viewTable } from './roundtrip-harness';
import type { TableView } from './roundtrip-harness';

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
  tableContent(server, tableId).map((row) => row.map((cell) => {
    const blocks = (cell as { blocks?: unknown } | null)?.blocks;

    return Array.isArray(blocks) ? blocks.filter((id): id is string => typeof id === 'string') : [];
  }));

// Keyed cells, as a table saved today has them. The child order is what a
// peer's `afterId` resolves against.
const blockFormatTable = (): OutputBlockData[] => [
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

const tableHolder = (client: LiveClient): HTMLElement => {
  const holder = client.core.moduleInstances.BlockManager.getBlockById('table-1')?.holder;

  if (holder === undefined) {
    throw new Error(`${client.name} has no table`);
  }

  return holder;
};

const pressAddRow = (client: LiveClient): void => {
  const button = tableHolder(client).querySelector<HTMLElement>('[data-blok-table-add-row]');

  if (button === null) {
    throw new Error(`${client.name} has no add-row button`);
  }
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
};

const pressAddColumn = (client: LiveClient): void => {
  const button = tableHolder(client).querySelector<HTMLElement>('[data-blok-table-add-col]');

  if (button === null) {
    throw new Error(`${client.name} has no add-column button`);
  }
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
};

/** Opens the row grip menu by keyboard and picks Delete, like a user. */
const deleteRowFromGrip = (client: LiveClient, row: number): void => {
  const grip = tableHolder(client).querySelector<HTMLElement>(`[data-blok-table-grip-row="${row}"]`);

  if (grip === null) {
    throw new Error(`${client.name} has no row grip ${row}`);
  }
  grip.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));

  const item = Array.from(document.querySelectorAll<HTMLElement>('[data-blok-popover-item]'))
    .find((candidate) => candidate.querySelector('[data-blok-popover-item-title]')?.textContent === 'Delete');

  if (item === undefined) {
    throw new Error(`${client.name} has no Delete item`);
  }
  item.click();
};

const typeInto = (client: LiveClient, blockId: string, text: string): void => {
  const block = client.core.moduleInstances.BlockManager.getBlockById(blockId);
  const editable = block?.pluginsContent;

  if (block === undefined || editable === undefined) {
    throw new Error(`${client.name} has no editable for ${blockId}`);
  }
  editable.textContent = text;
  editable.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
  block.dispatchChange();
};

const pressEnterAtEnd = (client: LiveClient, id: string): void => {
  const block = client.core.moduleInstances.BlockManager.getBlockById(id);
  const editable = block?.holder.querySelector('[contenteditable="true"]');

  if (block === undefined || !(editable instanceof HTMLElement) || editable.firstChild === null) {
    throw new Error(`${client.name} has no editable text in ${id}`);
  }
  // Like a click: without a current block the key does nothing.
  client.core.moduleInstances.Caret.setToBlock(block, 'end');
  editable.focus();

  const range = document.createRange();

  range.setStart(editable.firstChild, (editable.firstChild.textContent ?? '').length);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
};

const unreferencedChildren = (server: DocumentStore): string[] => {
  const refs = cellRefs(server, 'table-1').flat(2);

  return server.toJSON()
    .filter((block) => block.parent === 'table-1' && !refs.includes(block.id ?? ''))
    .map((block) => block.id ?? '');
};

const cellTexts = (server: DocumentStore): string[][] => {
  const texts = new Map(server.toJSON().map((block) => [block.id, (block.data as { text?: string }).text ?? '']));

  return cellRefs(server, 'table-1').map((row) => row.map((ids) => ids.map((id) => texts.get(id) ?? '<missing>').join('|')));
};

const rootTexts = (server: DocumentStore): string[] => server.toJSON()
  .filter((block) => block.id !== 'table-1' && (block.parent === undefined || block.parent === null))
  .map((block) => (block.data as { text?: string }).text ?? '');

const shownCells = (client: LiveClient): string[][] =>
  Array.from(tableHolder(client).querySelectorAll('[data-blok-table-row]')).map((row) =>
    Array.from(row.querySelectorAll(':scope > [data-blok-table-cell]')).map((cell) =>
      Array.from(cell.querySelectorAll('[data-blok-nested-blocks] > [data-blok-id]')).map((block) => block.textContent ?? '').join('|')));

/**
 * The table as saved: now, after a read-only round trip, and after a fresh
 * load of that save into an attached and a detached holder.
 */
const roundTripViews = async (client: LiveClient): Promise<Array<TableView | null>> => {
  const { ReadOnly, Saver } = client.core.moduleInstances;
  const first = await Saver.save();

  await ReadOnly.set(true);
  await settle();
  await ReadOnly.set(false);
  await settle();

  const second = await Saver.save();
  const views = [viewTable(first), viewTable(second)];

  for (const detached of [false, true]) {
    if (second !== undefined) {
      const fresh = await boot(second, { dataModel: 'hierarchical', detached });

      views.push(viewTable(await fresh.editor.save()));
      expect(fresh.onError).not.toHaveBeenCalled();
      fresh.editor.destroy();
      fresh.holder.remove();
    }
  }

  return views;
};

const expectStableRoundTrip = async (client: LiveClient): Promise<void> => {
  const views = await roundTripViews(client);

  // initialColWidth is a measured width, and jsdom measures 0.
  const contentOf = (view: TableView | null): unknown => ({ grid: view?.grid, rootTexts: view?.rootTexts });

  expect(views).toHaveLength(4);
  expect(views[0]?.rootTexts).toEqual([]);
  views.forEach((view) => expect(contentOf(view)).toEqual(contentOf(views[0])));
};

/** Boots a fresh tab on the converged doc and reads what it moved to the root. */
const rootTextsAfterReload = async (server: DocumentStore, live: LiveClient[]): Promise<string[]> => {
  const reloaded = await bootLive(server, 'C');

  await pump(server, [...live, reloaded]);

  return rootTexts(server);
};

describe('table collab: a cell line a concurrent structural edit leaves behind', { timeout: 60000 }, () => {
  reflectContentEditable();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted.splice(0).forEach(destroyCore);
    holders.splice(0).forEach((holder) => holder.remove());
    vi.restoreAllMocks();
  });

  it('undoing my add-row after a peer typed in it keeps the row with the peer\'s text', async () => {
    const server = roomWith(blockFormatTable());
    const a = await bootLive(server, 'A');
    const b = await bootLive(server, 'B');

    await pump(server, [a, b]);
    pressAddRow(a);
    await settle();
    // Past the capture window, so the add-row is its own undo step.
    await new Promise((resolve) => setTimeout(resolve, 800));
    await pump(server, [a, b]);

    const newCellBlock = cellRefs(server, 'table-1')[2][0][0];

    typeInto(b, newCellBlock, 'typed by B');
    await settle();
    await pump(server, [a, b]);
    a.core.moduleInstances.YjsManager.stopCapturing();
    a.core.moduleInstances.YjsManager.undo();
    await settle();
    await pump(server, [a, b]);

    // Undo takes back my action, never the peer's writing: the row stays.
    expect(cellTexts(server)[2]?.[0]).toBe('typed by B');
    expect(unreferencedChildren(server)).toEqual([]);
    expect(cellRefs(server, 'table-1').map((row) => row.map((ids) => ids.length))).toEqual([[1, 1], [1, 1], [1, 1]]);
    expect(shownCells(a)).toEqual(shownCells(b));
    await expect(b.core.moduleInstances.Saver.save()).resolves.toBeDefined();
    await expectStableRoundTrip(a);
    expect(await rootTextsAfterReload(server, [a, b])).toEqual([]);
    server.destroy();
  });

  it('a line I add and type in a row a peer deletes at the same time does not reappear below the table on reload', async () => {
    const server = roomWith(blockFormatTable());
    const a = await bootLive(server, 'A');
    const b = await bootLive(server, 'B');

    await pump(server, [a, b]);
    pressEnterAtEnd(a, 'c00');
    await settle();

    const newLine = a.core.moduleInstances.BlockManager.currentBlock?.id ?? '';

    typeInto(a, newLine, 'new line');
    deleteRowFromGrip(b, 0);
    await settle();
    await pump(server, [a, b]);

    expect(unreferencedChildren(server)).toEqual([]);
    expect(shownCells(a)).toEqual(shownCells(b));
    await expectStableRoundTrip(a);
    expect(await rootTextsAfterReload(server, [a, b])).toEqual([]);
    server.destroy();
  });

  it('undoing a row delete that a peer\'s new line raced brings the row back whole', async () => {
    const server = roomWith(blockFormatTable());
    const a = await bootLive(server, 'A');
    const b = await bootLive(server, 'B');

    await pump(server, [a, b]);
    pressEnterAtEnd(a, 'c00');
    await settle();
    typeInto(a, a.core.moduleInstances.BlockManager.currentBlock?.id ?? '', 'new line');
    deleteRowFromGrip(b, 0);
    await settle();
    await pump(server, [a, b]);
    b.core.moduleInstances.YjsManager.stopCapturing();
    b.core.moduleInstances.YjsManager.undo();
    await settle();
    await pump(server, [a, b]);

    expect(cellTexts(server)).toEqual([['A', 'B'], ['C', 'D']]);
    expect(unreferencedChildren(server)).toEqual([]);
    expect(shownCells(a)).toEqual(shownCells(b));
    server.destroy();
  });

  it('a row deleted while a peer adds a column leaves no hidden cell line, so save() works', async () => {
    const server = roomWith(blockFormatTable());
    const a = await bootLive(server, 'A');
    const b = await bootLive(server, 'B');

    await pump(server, [a, b]);
    deleteRowFromGrip(a, 0);
    pressAddColumn(b);
    await settle();
    await pump(server, [a, b]);

    expect(unreferencedChildren(server)).toEqual([]);
    await expect(b.core.moduleInstances.Saver.save()).resolves.toBeDefined();
    expect(shownCells(a)).toEqual(shownCells(b));
    await expectStableRoundTrip(a);
    server.destroy();
  });
});
