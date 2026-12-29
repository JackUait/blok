/**
 * One person copies, removes and restores a container while another has the
 * document open and touches nothing. The other page must write nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Callout, Column, ColumnList, Database, DatabaseRow, TabTool, TabsTool, Toggle } from '../../../src/tools';
import type { OutputBlockData } from '../../../types';
import type { ToolConstructable } from '../../../types/tools';

import { actsOn, bootLive, calmDown, closeRoom, drawn, roomWith, settle, stored, WAYS } from './table/data-loss/collab-room';

const TOOLS = Object.fromEntries(Object.entries({
  callout: Callout, column: Column, column_list: ColumnList, database: Database, 'database-row': DatabaseRow, tab: TabTool, tabs: TabsTool, toggle: Toggle,
}).map(([name, tool]) => [name, { class: tool as unknown as ToolConstructable }]));

const line = (id: string, parent: string): OutputBlockData => ({ id, type: 'paragraph', data: { text: `Line ${id}` }, parent });

const CONTAINERS: Array<[string, OutputBlockData[]]> = [
  ['columns', [
    { id: 'box', type: 'column_list', data: {}, content: ['left', 'right'] },
    { id: 'left', type: 'column', data: {}, content: ['l1', 'l2'], parent: 'box' }, line('l1', 'left'), line('l2', 'left'),
    { id: 'right', type: 'column', data: {}, content: ['r1'], parent: 'box' }, line('r1', 'right'),
  ]],
  ['tabs', [
    { id: 'box', type: 'tabs', data: {}, content: ['one', 'two'] },
    { id: 'one', type: 'tab', data: { title: 'One' }, content: ['o1'], parent: 'box' }, line('o1', 'one'),
    { id: 'two', type: 'tab', data: { title: 'Two' }, content: ['t1'], parent: 'box' }, line('t1', 'two'),
  ]],
  ['a toggle', [{ id: 'box', type: 'toggle', data: { text: 'Toggle' }, content: ['a', 'b'] }, line('a', 'box'), line('b', 'box')]],
  ['a callout', [{ id: 'box', type: 'callout', data: {}, content: ['a', 'b'] }, line('a', 'box'), line('b', 'box')]],
  ['a database', [
    {
      id: 'box', type: 'database', content: ['row1', 'row2'],
      data: {
        title: 'Tasks', schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }], activeViewId: 'v',
        views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'] }],
      },
    },
    { id: 'row1', type: 'database-row', data: { properties: { t: 'One' }, position: 'a0' }, parent: 'box' },
    { id: 'row2', type: 'database-row', data: { properties: { t: 'Two' }, position: 'a1' }, parent: 'box' },
  ]],
];

const ACTS = actsOn('box');

describe('a page that only receives', { timeout: 120000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    closeRoom();
    vi.restoreAllMocks();
  });

  describe.each(WAYS)('changes come %s', (_, send) => {
    it.each(CONTAINERS)('writes nothing while another person copies, deletes and restores %s', async (_name, blocks) => {
      const server = roomWith([{ id: 'before', type: 'paragraph', data: { text: 'Before' } }, ...blocks, { id: 'after', type: 'paragraph', data: { text: 'After' } }]);
      const author = await bootLive(server, 'author', TOOLS);
      const reader = await bootLive(server, 'reader', TOOLS);

      await calmDown(server, [author, reader]);

      const seen: unknown[] = [];
      const steps: Array<[keyof typeof ACTS, number]> = [['duplicate', 2], ['undo', 1], ['redo', 2], ['undo', 1], ['delete', 0], ['undo', 1]];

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
          blocks: server.toJSON().length,
          sameForAuthor: drawn(author).join() === stored(server).join(),
          sameForReader: drawn(reader).join() === stored(server).join(),
        });
      }

      expect(seen).toEqual(steps.map(([act, boxes]) =>
        ({ act, wrote: 0, blocks: 2 + boxes * blocks.length, sameForAuthor: true, sameForReader: true })));
      server.destroy();
    });
  });
});
