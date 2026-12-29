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
