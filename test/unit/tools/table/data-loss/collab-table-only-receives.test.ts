/**
 * One person copies, removes and restores a whole table while another has the
 * document open and touches nothing. The other page must write nothing: a line
 * it adds to a cell stays in the shared document after the author's undo.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import type { OutputBlockData } from '../../../../../types';

import { actsOn, bootLive, calmDown, closeRoom, drawn, hidden, rawPeer, roomWith, settle, stored, WAYS } from './collab-room';
import type { LiveClient } from './collab-room';

const SIDE = 3;
const CELLS = SIDE * SIDE;
const GRID = Array.from({ length: SIDE }, (_, row) => Array.from({ length: SIDE }, (_cell, col) => `r${row}c${col}`));

const NEW_LINES = GRID.flat().map((id) => `new-${id}`);

/** A grid whose cells name `ids`, row by row; with none, every cell names nothing. */
const named = (ids: string[]): Array<Array<{ id: string; rowId: string; blocks: string[] }>> =>
  GRID.map((row, at) => row.map((_, col) => ({ id: `col-${col}`, rowId: `row-${at}`, blocks: ids.slice(at * SIDE + col, at * SIDE + col + 1) })));

const documentWithTable = (): OutputBlockData[] => [
  { id: 'before', type: 'paragraph', data: { text: 'Before' } },
  { id: 'table', type: 'table', data: { withHeadings: false, content: named(GRID.flat()) }, content: GRID.flat() },
  ...GRID.flat().map((id) => ({ id, type: 'paragraph', data: { text: `Cell ${id}` }, parent: 'table' })),
  { id: 'after', type: 'paragraph', data: { text: 'After' } },
];

interface Shape { blocks: number; tables: number; cells: number; lines: number; lost: string[]; unnamed: string[] }

const shapeOf = (blocks: readonly OutputBlockData[]): Shape => {
  const ids = new Set(blocks.map(({ id }) => id));
  const tables = blocks.filter(({ type }) => type === 'table');
  const cells = tables.flatMap(({ data }) => (data as { content: Array<Array<{ blocks: string[] }>> }).content.flat());
  const named = cells.flatMap((cell) => cell.blocks);

  return {
    blocks: blocks.length,
    tables: tables.length,
    cells: cells.length,
    lines: named.length,
    lost: named.filter((id) => !ids.has(id)),
    unnamed: blocks.filter(({ id, parent }) => parent !== undefined && !named.includes(id ?? '')).map(({ id }) => id ?? ''),
  };
};

/** The document with this many tables, each cell with its one line. */
const withTables = (tables: number): Shape =>
  ({ blocks: 2 + tables * (CELLS + 1), tables, cells: tables * CELLS, lines: tables * CELLS, lost: [], unnamed: [] });

const ACTS = actsOn('table', `<table>${GRID.map((row) => `<tr>${row.map((id) => `<td>Pasted ${id}</td>`).join('')}</tr>`).join('')}</table>`);

const STORIES: Array<[string, Array<[keyof typeof ACTS, number]>]> = [
  ['adds a table', [['insert', 2], ['undo', 1], ['redo', 2]]],
  ['copies a table', [['duplicate', 2], ['undo', 1], ['redo', 2], ['undo', 1]]],
  ['deletes a table', [['delete', 0], ['undo', 1], ['redo', 0], ['undo', 1]]],
  ['pastes a table', [['paste', 2], ['undo', 1], ['redo', 2]]],
];

describe('a page that only receives', { timeout: 120000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    closeRoom();
    vi.restoreAllMocks();
  });

  describe.each(WAYS)('changes come %s', (_, send) => {
    it.each(STORIES)('writes nothing while another person %s', async (_story, steps) => {
      const server = roomWith(documentWithTable());
      const author = await bootLive(server, 'author');
      const reader = await bootLive(server, 'reader');

      await calmDown(server, [author, reader]);

      const seen: unknown[] = [];

      for (const [act] of steps) {
        await ACTS[act](author);
        await settle();
        await send(author.takeSent(), reader, server);
        await settle();

        const wrote = reader.takeSent();

        wrote.forEach((update) => {
          server.applyRemoteUpdate(update);
          author.receive(update);
        });
        await settle();
        seen.push({
          act,
          wrote: wrote.length,
          document: shapeOf(server.toJSON()),
          sameForAuthor: drawn(author).join() === stored(server).join(),
          sameForReader: drawn(reader).join() === stored(server).join(),
          hidden: hidden(reader),
        });
      }

      expect(seen).toEqual(steps.map(([act, tables]) =>
        ({ act, wrote: 0, document: withTables(tables), sameForAuthor: true, sameForReader: true, hidden: [] })));
      server.destroy();
    });
  });

  // Older editors send one action as several writes, and the next one can be long in coming.
  it.each<[string, (peer: ReturnType<typeof rawPeer>['store']) => Array<() => void>]>([
    ['lines come before their table, and the table before the grid that names them', (peer) => [
      () => NEW_LINES.forEach((id) => peer.addBlock({ id, type: 'paragraph', data: { text: id }, parent: 'copy' })),
      () => peer.addBlockAt({ id: 'copy', type: 'table', data: { withHeadings: false, content: named([]) } }, { parentId: null, afterId: 'table' }),
      () => peer.updateBlockData('copy', 'content', named(NEW_LINES)),
    ]],
    ['a copy comes and is undone line by line, each line apart from its parent', (peer) => [
      ...NEW_LINES.flatMap((id) => [
        () => peer.addBlock({ id, type: 'paragraph', data: { text: id } }),
        () => peer.moveBlockTo(id, { parentId: 'copy', afterId: null }),
      ]),
      () => peer.addBlockAt({ id: 'copy', type: 'table', data: { withHeadings: false, content: named([]) } }, { parentId: null, afterId: 'table' }),
      () => peer.updateBlockData('copy', 'content', named(NEW_LINES)),
      () => peer.updateBlockData('copy', 'content', named([])),
      ...NEW_LINES.map((id) => () => peer.removeBlock(id)),
      () => peer.removeBlock('copy'),
    ]],
    ['a new table comes before its rows, and the rows before the grid that names their lines', (peer) => [
      () => peer.addBlockAt({ id: 'copy', type: 'table', data: { withHeadings: false, content: [] } }, { parentId: null, afterId: 'table' }),
      () => NEW_LINES.forEach((id) => peer.addBlock({ id, type: 'paragraph', data: { text: id }, parent: 'copy' })),
      () => peer.updateBlockData('copy', 'content', named(NEW_LINES)),
    ]],
    ['a copy names the lines of its source before its own, and again while it is undone', (peer) => [
      () => NEW_LINES.forEach((id) => peer.addBlock({ id, type: 'paragraph', data: { text: id }, parent: 'copy' })),
      () => peer.addBlockAt({ id: 'copy', type: 'table', data: { withHeadings: false, content: named(GRID.flat()) } }, { parentId: null, afterId: 'table' }),
      () => peer.updateBlockData('copy', 'content', named(NEW_LINES)),
      () => peer.updateBlockData('copy', 'content', named(GRID.flat())),
      () => NEW_LINES.forEach((id) => peer.removeBlock(id)),
      () => peer.removeBlock('copy'),
    ]],
    ['the grid names lines that come later', (peer) => [
      () => peer.addBlockAt({ id: 'copy', type: 'table', data: { withHeadings: false, content: named(NEW_LINES) } }, { parentId: null, afterId: 'table' }),
      () => NEW_LINES.forEach((id) => peer.addBlock({ id, type: 'paragraph', data: { text: id }, parent: 'copy' })),
    ]],
    ['the grid names lines that come later, each apart from its parent', (peer) => [
      () => peer.addBlockAt({ id: 'copy', type: 'table', data: { withHeadings: false, content: named(NEW_LINES) } }, { parentId: null, afterId: 'table' }),
      ...NEW_LINES.flatMap((id) => [
        () => peer.addBlock({ id, type: 'paragraph', data: { text: id } }),
        () => peer.moveBlockTo(id, { parentId: 'copy', afterId: null }),
      ]),
    ]],
    ['the old lines go before the new ones come', (peer) => [
      () => GRID.flat().forEach((id) => peer.removeBlock(id)),
      () => NEW_LINES.forEach((id) => peer.addBlock({ id, type: 'paragraph', data: { text: id }, parent: 'table' })),
      () => peer.updateBlockData('table', 'content', named(NEW_LINES)),
    ]],
    ['the lines go before their table', (peer) => [
      () => GRID.flat().forEach((id) => peer.removeBlock(id)),
      () => peer.removeBlock('table'),
    ]],
    ['the grid names nothing before the lines and the table go', (peer) => [
      () => peer.updateBlockData('table', 'content', named([])),
      () => GRID.flat().forEach((id) => peer.removeBlock(id)),
      () => peer.removeBlock('table'),
    ]],
    ['the table goes before its lines', (peer) => [
      () => peer.removeBlock('table'),
      () => GRID.flat().forEach((id) => peer.removeBlock(id)),
    ]],
  ])('writes nothing at a half-built state: %s', async (_, writesOf) => {
    const server = roomWith(documentWithTable());
    const reader = await bootLive(server, 'reader');

    await calmDown(server, [reader]);

    const peer = rawPeer(server);
    const wrote: number[] = [];
    const writes = writesOf(peer.store);

    for (const write of writes) {
      const update = peer.write(write);

      server.applyRemoteUpdate(update);
      reader.receive(update);
      await settle();
      wrote.push(reader.takeSent().length);
    }

    expect(wrote).toEqual(writes.map(() => 0));
    expect(drawn(reader)).toEqual(stored(server));
    expect(hidden(reader)).toEqual([]);
    server.destroy();
  });

  // A known limit. Loading a table that names another table's lines copies them, which is
  // how a damaged document is repaired, and a copy halfway in looks the same. Editors that
  // send a copy as one write never leave this state; older ones do.
  it.fails('writes nothing when somebody opens the page while an older editor\'s copy is halfway in', async () => {
    const server = roomWith(documentWithTable());
    const { store } = rawPeer(server);

    NEW_LINES.forEach((id) => store.addBlock({ id, type: 'paragraph', data: { text: id }, parent: 'copy' }));
    store.addBlockAt({ id: 'copy', type: 'table', data: { withHeadings: false, content: named(GRID.flat()) } }, { parentId: null, afterId: 'table' });
    server.applyRemoteUpdate(store.encodeStateAsUpdate());

    const newcomer = await bootLive(server, 'newcomer');

    await calmDown(server, [newcomer]);

    expect(stored(server)).toHaveLength(withTables(2).blocks);
  });

  describe('after a line the grid named first has come', () => {
    const relay = (server: DocumentStore, update: Uint8Array, clients: LiveClient[]): void => {
      server.applyRemoteUpdate(update);
      clients.forEach((client) => client.receive(update));
    };
    /** Names in a saved table of blocks that are gone or belong to another parent. */
    const strangersIn = async (client: LiveClient): Promise<string[]> => {
      const blocks = (await client.core.moduleInstances.Saver.save())?.blocks ?? [];
      const parents = new Map(blocks.map(({ id, parent }) => [id, parent]));

      return blocks.filter(({ type }) => type === 'table').flatMap(({ id, data }) =>
        (data as { content: Array<Array<{ blocks: string[] }>> }).content.flat().flatMap((cell) => cell.blocks).filter((line) => parents.get(line) !== id));
    };

    describe.each<[string, (peer: DocumentStore) => Array<() => void>]>([
      ['with its parent', (peer) => [() => NEW_LINES.forEach((id) => peer.addBlock({ id, type: 'paragraph', data: { text: id }, parent: 'copy' }))]],
      ['before its parent', (peer) => [
        () => NEW_LINES.forEach((id) => peer.addBlock({ id, type: 'paragraph', data: { text: id } })),
        () => NEW_LINES.forEach((id) => peer.moveBlockTo(id, { parentId: 'copy', afterId: null })),
      ]],
    ])('%s', (_way, arrive) => {
    it.each<[string, (peer: DocumentStore, reader: LiveClient) => void]>([
      ['the other person deletes it', (peer) => peer.removeBlock('new-r0c0')],
      ['the other person moves it to the page', (peer) => peer.moveBlockTo('new-r0c0', { parentId: null, afterId: 'before' })],
      ['the other person moves it to another table', (peer) => peer.moveBlockTo('new-r0c0', { parentId: 'table', afterId: 'r0c0' })],
      ['this user deletes it', (_, { core }) => {
        void core.moduleInstances.API.methods.blocks.delete(core.moduleInstances.BlockManager.blocks.findIndex(({ id }) => id === 'new-r0c0'));
      }],
      ['this user moves it to the page', (_, { core }) => core.moduleInstances.API.methods.blocks.setBlockParent('new-r0c0', null)],
      ['this user moves it to another table', (_, { core }) => core.moduleInstances.API.methods.blocks.setBlockParent('new-r0c0', 'table')],
    ])('save() names no line that left the table when %s', async (_, leave) => {
      const server = roomWith(documentWithTable());
      const pages = [await bootLive(server, 'reader'), await bootLive(server, 'other')];

      await calmDown(server, pages);

      const peer = rawPeer(server);

      for (const change of [
        () => peer.store.addBlockAt({ id: 'copy', type: 'table', data: { withHeadings: false, content: named(NEW_LINES) } }, { parentId: null, afterId: 'table' }),
        ...arrive(peer.store),
        () => leave(peer.store, pages[0]),
      ]) {
        relay(server, peer.write(change), pages);
        await settle();
      }
      await calmDown(server, pages);

      expect(await Promise.all(pages.map(strangersIn))).toEqual([[], []]);
      server.destroy();
    });
    });
  });

  it.each<[string, string[]]>([
    ['its grid names lines that never came', NEW_LINES],
    ['its grid still names the lines of the table it was copied from', GRID.flat()],
  ])('gives a host data that loads again when the other person left halfway: %s', async (_, names) => {
    const save = async ({ core }: LiveClient): Promise<OutputBlockData[]> => (await core.moduleInstances.API.methods.saver.save())?.blocks ?? [];
    const texts = (blocks: OutputBlockData[]): string[] => blocks.filter(({ type }) => type === 'paragraph')
      .map(({ data }) => JSON.stringify((data as { text: unknown }).text)).filter((text) => /[a-z]/.test(text)).sort();
    const server = roomWith(documentWithTable());
    const reader = await bootLive(server, 'reader');

    await calmDown(server, [reader]);

    const before = texts(await save(reader));
    const peer = rawPeer(server);
    const arrived = names === NEW_LINES ? NEW_LINES.slice(0, 4) : [];

    reader.receive(peer.write(() => {
      peer.store.addBlockAt({ id: 'copy', type: 'table', data: { withHeadings: false, content: named(names) } }, { parentId: null, afterId: 'table' });
      arrived.forEach((id) => peer.store.addBlock({ id, type: 'paragraph', data: { text: `Text ${id}` }, parent: 'copy' }));
    }));
    await settle();

    const saved = await save(reader);
    const parents = new Map(saved.map(({ id, parent }) => [id, parent]));
    const cells = (saved.find(({ id }) => id === 'copy')?.data as { content: Array<Array<{ blocks: string[] }>> }).content.flat();

    expect(before).toHaveLength(11);
    expect(texts(saved)).toHaveLength(11 + arrived.length);
    expect(cells.flatMap(({ blocks }) => blocks).filter((id) => parents.get(id) !== 'copy')).toEqual([]);

    const next = roomWith(saved);
    const host = await bootLive(next, 'host');

    await calmDown(next, [host]);

    const loaded = await save(host);

    expect(texts(loaded)).toEqual(texts(saved));
    expect(shapeOf(loaded)).toEqual(withTables(2));
    server.destroy();
    next.destroy();
  });

  describe('a cell whose line never comes', () => {
    const MISSING = GRID.flat().map((id) => (id === 'r0c0' ? 'never' : id));
    const cellOf = (client: LiveClient): HTMLElement => {
      const cell = client.core.moduleInstances.BlockManager.getBlockById('table')?.holder.querySelector<HTMLElement>('[data-blok-table-cell]');

      if (cell === null || cell === undefined) {
        throw new Error('there is no cell');
      }

      return cell;
    };
    const linesIn = (cell: HTMLElement): number => cell.querySelectorAll('[data-blok-id]').length;
    const receives = async (server: DocumentStore, reader: LiveClient, change: (peer: DocumentStore) => void): Promise<void> => {
      const peer = rawPeer(server);
      const update = peer.write(() => change(peer.store));

      server.applyRemoteUpdate(update);
      reader.receive(update);
      await settle();
    };

    it('gets one when the user presses it', async () => {
      const server = roomWith(documentWithTable());
      const reader = await bootLive(server, 'reader');

      await calmDown(server, [reader]);
      await receives(server, reader, (peer) => {
        peer.removeBlock('r0c0');
        peer.updateBlockData('table', 'content', named(MISSING));
      });
      expect({ lines: linesIn(cellOf(reader)), sent: reader.takeSent().length }).toEqual({ lines: 0, sent: 0 });

      cellOf(reader).dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle();

      expect(linesIn(cellOf(reader))).toBe(1);
      expect(reader.takeSent().length).toBeGreaterThan(0);
      server.destroy();
    });

    it('gets one when this editor deleted the line another person\'s grid still names', async () => {
      const server = roomWith(documentWithTable());
      const reader = await bootLive(server, 'reader');

      await calmDown(server, [reader]);
      await actsOn('r0c0').delete(reader);
      await settle();
      await receives(server, reader, (peer) => peer.updateBlockData('table', 'content', named(GRID.flat())));
      await calmDown(server, [reader]);

      expect(linesIn(cellOf(reader))).toBe(1);
      expect(shapeOf(server.toJSON())).toEqual(withTables(1));
      server.destroy();
    });

    it('gets one when the table is loaded', async () => {
      const server = roomWith(documentWithTable().filter(({ id }) => id !== 'r0c0'));
      const reader = await bootLive(server, 'reader');

      await calmDown(server, [reader]);

      expect(linesIn(cellOf(reader))).toBe(1);
      expect(shapeOf(server.toJSON()).blocks).toBe(withTables(1).blocks);
      server.destroy();
    });
  });
});
