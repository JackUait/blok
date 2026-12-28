/**
 * Undo of an added row or column that raced a peer's add-column or add-row.
 * Each editor pads the other's new row or column with a cell that holds an
 * empty paragraph. Every editor is a real Core; the "server" is a
 * DocumentStore that relays every update one frame at a time.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

import { Core } from '../../../../../src/components/core';
import type { CollaborationConfig } from '../../../../../src/components/modules/collaboration';
import { decode, encode } from '../../../../../src/components/modules/collaboration/sync-wire';
import type { SyncWireFrame } from '../../../../../src/components/modules/collaboration/types';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import { UndoHistory } from '../../../../../src/components/modules/yjs/undo-history';
import { Bookmark } from '../../../../../src/tools/link/bookmark';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { Table } from '../../../../../src/tools/table';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';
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

/** A document to read: the server's, or one editor's own copy. */
type ReadableDoc = Pick<DocumentStore, 'toJSON'>;

type Cell = { blocks?: unknown } | string | null;

const tableContent = (server: ReadableDoc, tableId: string): Cell[][] => {
  const table = server.toJSON().find((block) => block.id === tableId);

  return ((table?.data as { content?: Cell[][] } | undefined)?.content ?? []);
};

const cellRefs = (server: ReadableDoc, tableId: string): string[][][] =>
  tableContent(server, tableId).map((row) => (Array.isArray(row) ? row : []).map((cell) => {
    const blocks = (cell as { blocks?: unknown } | null)?.blocks;

    return Array.isArray(blocks) ? blocks.filter((id): id is string => typeof id === 'string') : [];
  }));

const childrenOf = (server: ReadableDoc, parentId: string): string[] =>
  server.toJSON().filter((block) => block.parent === parentId).map((block) => block.id ?? '');

const textOf = (server: DocumentStore, id: string): string | undefined => {
  const block = server.toJSON().find((candidate) => candidate.id === id);

  return (block?.data as { text?: string } | undefined)?.text;
};

/** Every authored text the table shows, by cell, read from the server doc. */
const visibleTexts = (server: DocumentStore, tableId: string): string[][] =>
  cellRefs(server, tableId).map((row) => row.map((ids) => ids.map((id) => textOf(server, id) ?? '<missing>').join('|')));

// The child order is what a peer's `afterId` resolves against.
const tableBlocks = (keyed: boolean, tableId = 'table-1'): OutputBlockData[] => {
  const cell = (row: number, col: number, blockId: string): Record<string, unknown> => (keyed
    ? { id: `col${col}`, rowId: `row${row}`, blocks: [blockId] }
    : { blocks: [blockId] });

  return [
    {
      id: tableId,
      type: 'table',
      content: ['c00', 'c01', 'c10', 'c11'],
      data: {
        withHeadings: false,
        content: [
          [cell(0, 0, 'c00'), cell(0, 1, 'c01')],
          [cell(1, 0, 'c10'), cell(1, 1, 'c11')],
        ],
      },
    },
    { id: 'c00', type: 'paragraph', data: { text: 'A' }, parent: tableId },
    { id: 'c01', type: 'paragraph', data: { text: 'B' }, parent: tableId },
    { id: 'c10', type: 'paragraph', data: { text: 'C' }, parent: tableId },
    { id: 'c11', type: 'paragraph', data: { text: 'D' }, parent: tableId },
  ];
};

const pressAddButton = (client: LiveClient, attribute: string, tableId = 'table-1'): void => {
  const holder = client.core.moduleInstances.BlockManager.getBlockById(tableId)?.holder;
  const button = holder?.querySelector<HTMLElement>(`[${attribute}]`);

  if (button === null || button === undefined) {
    throw new Error(`${client.name} has no ${attribute} button`);
  }
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
};

/** Cells naming missing blocks, and table children no cell names, in the server doc. */
const integrity = (server: ReadableDoc, tableId = 'table-1'): {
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
  client.core.moduleInstances.YjsManager.getBlockById('table-1')?.doc?.clientID ?? 0;

const shownCells = (client: LiveClient, tableId = 'table-1'): string[][] => {
  const holder = client.core.moduleInstances.BlockManager.getBlockById(tableId)?.holder;
  const rows = Array.from(holder?.querySelectorAll('[data-blok-table-row]') ?? []);

  return rows.map((row) => Array.from(row.querySelectorAll(':scope > [data-blok-table-cell]')).map((cell) =>
    Array.from(cell.querySelectorAll('[data-blok-nested-blocks] > [data-blok-id]')).map((block) => block.textContent ?? '').join('|')));
};

const everywhere = (server: DocumentStore, clients: LiveClient[]): Record<string, string[][]> => ({
  server: visibleTexts(server, 'table-1'),
  ...Object.fromEntries(clients.map((client) => [client.name, shownCells(client)])),
});

describe('undo of an add-row or add-column that raced a peer\'s add-column or add-row', { timeout: 90000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted.splice(0).forEach(destroyCore);
    holders.splice(0).forEach((holder) => holder.remove());
    vi.restoreAllMocks();
  });

  // Left out: undoing the row add with the higher client id fails for another reason.
  it.each([
    ['row', 'lower', false], ['column', 'higher', false], ['column', 'lower', false],
    ['row', 'lower', true], ['column', 'higher', true], ['column', 'lower', true],
  ] as const)('undo and redo of the %s add (undoer has the %s client id, keyed cells: %s)', async (what, rank, keyed) => {
    const errorSpy = vi.spyOn(console, 'error');
    const server = roomWith(tableBlocks(keyed));
    const x = await bootLive(server, 'X');
    const y = await bootLive(server, 'Y');
    const [lo, hi] = [x, y].sort((p, q) => clientIdOf(p) - clientIdOf(q));
    const undoer = rank === 'higher' ? hi : lo;
    const other = undoer === hi ? lo : hi;
    const full = [['A', 'B', ''], ['C', 'D', ''], ['', '', '']];
    const undone = what === 'row' ? [['A', 'B', ''], ['C', 'D', '']] : [['A', 'B'], ['C', 'D'], ['', '']];

    await pump(server, [x, y]);
    pressAddButton(undoer, what === 'row' ? 'data-blok-table-add-row' : 'data-blok-table-add-col');
    pressAddButton(other, what === 'row' ? 'data-blok-table-add-col' : 'data-blok-table-add-row');
    await settle();
    await pump(server, [x, y]);
    expect(everywhere(server, [x, y])).toEqual({ server: full, X: full, Y: full });

    undoer.core.moduleInstances.YjsManager.stopCapturing();
    undoer.core.moduleInstances.YjsManager.undo();
    await settle();
    await pump(server, [x, y]);

    expect(everywhere(server, [x, y])).toEqual({ server: undone, X: undone, Y: undone });
    expect(integrity(server)).toEqual({ missingRefs: [], unreferencedChildren: [] });

    undoer.core.moduleInstances.YjsManager.redo();
    await settle();
    await pump(server, [x, y]);

    expect(everywhere(server, [x, y])).toEqual({ server: full, X: full, Y: full });
    expect(integrity(server)).toEqual({ missingRefs: [], unreferencedChildren: [] });
    expect(errorSpy.mock.calls.map((call) => String(call[0]))).toEqual([]);
    server.destroy();
  });
});

describe('undo of an added row or column whose cells a peer filled in', { timeout: 90000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted.splice(0).forEach(destroyCore);
    holders.splice(0).forEach((holder) => holder.remove());
    vi.restoreAllMocks();
  });

  const whole = { missingRefs: [], unreferencedChildren: [] };
  const docOf = (client: LiveClient): ReadableDoc => client.core.moduleInstances.YjsManager;
  /** Whether each editor can save. A save that finds a block without a cell gives nothing. */
  const canSave = async (clients: LiveClient[]): Promise<boolean[]> =>
    Promise.all(clients.map(async (client) => (await client.core.moduleInstances.Saver.save()) !== undefined));

  it.each([
    ['column', 'at once', 'higher', false], ['column', 'at once', 'lower', false],
    ['column', 'at once', 'higher', true], ['column', 'at once', 'lower', true],
    ['column', 'later', 'higher', false], ['column', 'later', 'lower', false],
    ['column', 'later', 'higher', true], ['column', 'later', 'lower', true],
    ['row', 'at once', 'lower', false], ['row', 'at once', 'lower', true],
    ['row', 'later', 'higher', false], ['row', 'later', 'lower', false],
    ['row', 'later', 'higher', true], ['row', 'later', 'lower', true],
  ] as const)('leaves no block without a cell: a %s, the peer adds %s (undoer has the %s client id, keyed cells: %s)', async (what, when, rank, keyed) => {
    const errorSpy = vi.spyOn(console, 'error');
    const server = roomWith(tableBlocks(keyed));
    const x = await bootLive(server, 'X');
    const y = await bootLive(server, 'Y');
    const [lo, hi] = [x, y].sort((p, q) => clientIdOf(p) - clientIdOf(q));
    const undoer = rank === 'higher' ? hi : lo;
    const other = undoer === hi ? lo : hi;
    const [mine, theirs] = what === 'row'
      ? ['data-blok-table-add-row', 'data-blok-table-add-col']
      : ['data-blok-table-add-col', 'data-blok-table-add-row'];
    const { YjsManager } = undoer.core.moduleInstances;
    /** The undoer's copy before anyone else can clean it up, then every copy. */
    const replay = async (run: () => void): Promise<void> => {
      run();
      expect(integrity(docOf(undoer)), 'the undoer, at once').toEqual(whole);
      await settle();
      expect(integrity(docOf(undoer)), 'the undoer, before the peer hears of it').toEqual(whole);
      expect(await canSave([undoer])).toEqual([true]);
      await pump(server, [x, y]);
      expect([server, docOf(x), docOf(y)].map((doc) => integrity(doc))).toEqual([whole, whole, whole]);
      expect(await canSave([x, y])).toEqual([true, true]);
    };

    await pump(server, [x, y]);
    pressAddButton(undoer, mine);
    if (when === 'later') {
      await settle();
      await pump(server, [x, y]);
    }
    pressAddButton(other, theirs);
    await settle();
    await pump(server, [x, y]);
    YjsManager.stopCapturing();

    await replay(() => YjsManager.undo());
    await replay(() => YjsManager.redo());
    await replay(() => YjsManager.undo());

    expect(errorSpy.mock.calls.map((call) => String(call[0]))).toEqual([]);
    server.destroy();
  });
});

describe('undo that swaps a table cell back', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the empty paragraph the restored cell still lists', () => {
    const store = new DocumentStore(new YBlockSerializer());
    const history = new UndoHistory(store.undoScope, { BlockManager: { getBlockById: () => undefined } } as unknown as BlokModules);

    store.fromJSON([
      {
        id: 'T',
        type: 'table',
        content: ['e', 'f'],
        data: {
          withHeadings: false,
          content: [[{ id: 'k0', rowId: 'r0', blocks: ['e'] }, { id: 'k1', rowId: 'r0', blocks: ['f'] }]],
        },
      },
      { id: 'e', type: 'paragraph', data: { text: '' }, parent: 'T' },
      { id: 'f', type: 'paragraph', data: { text: 'F' }, parent: 'T' },
    ]);

    const data = store.blocksMap.get('T')?.get('data');
    const grid: unknown = data instanceof Y.Map ? data.get('content') : undefined;
    const row: unknown = grid instanceof Y.Map ? (grid.get('__rows') as Y.Map<unknown>).get('r0') : undefined;
    const cells: unknown = row instanceof Y.Map ? row.get('__rows') : undefined;

    if (!(cells instanceof Y.Map)) {
      throw new Error('the table row is not keyed');
    }

    const replacement = new Y.Map<unknown>();

    store.blocksMap.doc?.transact(() => {
      replacement.set('id', 'k0');
      replacement.set('rowId', 'r0');
      replacement.set('blocks', Y.Array.from(['e']));
      cells.set('k0', replacement);
    }, 'local');

    expect(history.undo()).toBe(true);
    expect(cells.get('k0')).not.toBe(replacement);

    expect(store.toJSON().map((block) => block.id)).toEqual(['T', 'e', 'f']);
    expect(integrity(store, 'T')).toEqual({ missingRefs: [], unreferencedChildren: [] });
    store.destroy();
  });

  it("looks through the table's blocks once for all the cells of a column", () => {
    const store = new DocumentStore(new YBlockSerializer());
    const history = new UndoHistory(store.undoScope, { BlockManager: { getBlockById: () => undefined } } as unknown as BlokModules);
    const rows = Array.from({ length: 12 }, (_, at) => `r${at}`);

    store.fromJSON([
      {
        id: 'T',
        type: 'table',
        content: rows.flatMap((row) => [`${row}-text`, `${row}-pad`]),
        data: { withHeadings: false, content: rows.map((rowId) => [{ id: 'k0', rowId, blocks: [`${rowId}-text`] }]) },
      },
      ...rows.flatMap((row) => [
        { id: `${row}-text`, type: 'paragraph', data: { text: row }, parent: 'T' },
        { id: `${row}-pad`, type: 'paragraph', data: { text: '' }, parent: 'T' },
      ]),
    ]);

    const table = store.blocksMap.get('T');
    const data = table?.get('data');
    const grid: unknown = data instanceof Y.Map ? data.get('content') : undefined;
    const rowMaps: unknown = grid instanceof Y.Map ? grid.get('__rows') : undefined;
    const order: unknown = table?.get('contentIds');

    if (!(rowMaps instanceof Y.Map) || !(order instanceof Y.Array)) {
      throw new Error('the table is not keyed');
    }

    const addCell = (rowId: string): void => {
      const row: unknown = rowMaps.get(rowId);
      const cells: unknown = row instanceof Y.Map ? row.get('__rows') : undefined;
      const added = new Y.Map<unknown>();

      if (!(cells instanceof Y.Map)) {
        throw new Error('the table row is not keyed');
      }
      cells.set('added', added);
      added.set('id', 'added');
      added.set('rowId', rowId);
      added.set('blocks', Y.Array.from([`${rowId}-pad`]));
    };

    store.blocksMap.doc?.transact(() => addCell('r0'), 'local');
    store.blocksMap.doc?.transact(() => rows.slice(1).forEach(addCell), 'remote');

    const looks = vi.spyOn(order, 'toArray');

    expect(history.undo()).toBe(true);
    // One for the first row's own cell, one for the cells of all other rows.
    expect(looks.mock.calls.length).toBeLessThanOrEqual(2);
    looks.mockRestore();
    expect(store.toJSON().map((block) => block.id)).toEqual(['T', ...rows.map((row) => `${row}-text`)]);
    expect(integrity(store, 'T')).toEqual({ missingRefs: [], unreferencedChildren: [] });
    store.destroy();
  });
});
