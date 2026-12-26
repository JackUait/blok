/**
 * What comes back after a row was dropped on the page: its properties, body and comments,
 * for the person who dropped it, for a second person, and what a reload leaves.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { Paragraph } from '../../../../src/tools/paragraph';
import { DatabaseTool } from '../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../src/tools/database-row';
import { DatabaseCommentTool } from '../../../../src/tools/database-comment';
import { PageTool } from '../../../../src/tools/page';
import type { PageCreateInit } from '../../../../src/tools/page/types';
import type { API, BlokConfig, OutputBlockData, OutputData } from '../../../../types';
import { decode, encode } from '../../../../src/components/modules/collaboration/sync-wire';
import type { SyncWireFrame } from '../../../../src/components/modules/collaboration/types';
import { DocumentStore } from '../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../src/components/modules/yjs/serializer';

interface Runtime {
  isReady: Promise<unknown>;
  destroy: () => void;
  save: () => Promise<OutputData>;
  history: { undo: () => void; redo: () => void };
  blocks: API['blocks'];
  readOnly: API['readOnly'];
}

const settle = (ms = 0): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

const quiet = async (): Promise<void> => {
  await settle();
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  }
  await settle(20);
};

const PROPERTIES = { t: 'Alpha', notes: 'short', done: true, stage: 'o-seed' };

const blocks = ({ locked = false, comments = true } = {}): OutputBlockData[] => [
  { id: 'p-above', type: 'paragraph', data: { text: 'Above.' } },
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [
        { id: 't', name: 'Name', type: 'title', position: 'a0', ...(locked ? { databaseLocked: true } : {}) },
        { id: 'notes', name: 'Notes', type: 'text', position: 'a1' },
        { id: 'done', name: 'Done', type: 'checkbox', position: 'a2' },
        { id: 'stage', name: 'Stage', type: 'select', position: 'a3', config: { options: [{ id: 'o-seed', label: 'Seed', position: 'a0' }] } },
      ],
      views: [{ id: 'v', name: 'Board', type: 'board', position: 'a0', groupBy: 'stage', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v',
    },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: PROPERTIES, position: 'a0' }, content: ['b1', ...(comments ? ['c1'] : [])] },
  { id: 'b1', type: 'paragraph', parent: 'r1', data: { text: 'row body' } },
  ...(comments ? [
    { id: 'c1', type: 'database-comment', parent: 'r1', data: { text: 'a comment', createdAt: 1 }, content: ['c2'] },
    { id: 'c2', type: 'database-comment', parent: 'c1', data: { text: 'a reply', createdAt: 2 } },
  ] : []),
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', stage: 'o-seed' }, position: 'a1' } },
];

describe('a row dropped on the page, afterwards', () => {
  let editor: Runtime | undefined;
  let holder: HTMLDivElement;
  const create = vi.fn(async (_init: PageCreateInit) => ({ pageId: 'made' }));

  const boot = async (data: OutputBlockData[], more: Partial<BlokConfig> = {}): Promise<Runtime> => {
    editor?.destroy();
    const instance = new Blok({
      holder,
      dataModel: 'hierarchical',
      tools: {
        paragraph: Paragraph,
        database: DatabaseTool,
        'database-row': DatabaseRowTool,
        'database-comment': DatabaseCommentTool,
        page: { class: PageTool, config: { databasePages: true, createFromMention: true, search: async () => [], keepsRowComments: true, create } },
      },
      data: { blocks: structuredClone(data) },
      ...more,
    } as never) as unknown as Runtime;

    editor = instance;
    await instance.isReady;
    await quiet();

    return instance;
  };
  const saved = async (): Promise<OutputBlockData[]> => (await editor?.save())?.blocks ?? [];
  const row = async (): Promise<OutputBlockData[]> => (await saved()).filter((block) => ['r1', 'b1', 'c1', 'c2'].includes(block.id ?? ''));
  /** Read only refuses save(), so this asks the editor. */
  const rowIsGone = (): boolean => (editor?.blocks.getById('r1') ?? null) === null;
  const moveOut = async (): Promise<void> => {
    await editor?.blocks.getById('db')?.call('moveRowToPage', { rowId: 'r1', pageId: 'other', title: 'Other' });
    await quiet();
  };
  const dropOut = async (): Promise<void> => {
    await editor?.blocks.getById('db')?.call('dropRowOnPage', { rowId: 'r1', afterId: 'p-above' });
    await quiet();
  };
  /** Deletes through the card's own menu, as a person does. */
  const deleteByMenu = async (): Promise<boolean> => {
    holder.querySelector<HTMLElement>('[data-row-id="r1"] [data-blok-database-card-menu]')?.click();
    await quiet();
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((one) => one.textContent?.includes('Move to Trash'));

    item?.click();
    await quiet();

    return item !== undefined;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.append(holder);
  });

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it.each([
    ['dropped on the page', false, 2],
    ['moved to a page, comments and all', true, 4],
  ])('one undo brings back a row %s, with every property and its body', async (_case, comments, parts) => {
    await boot(blocks({ comments }));
    const before = await row();

    expect(before).toHaveLength(parts);
    await (comments ? moveOut() : dropOut());
    expect(await row()).toEqual([]);
    editor?.history.undo();
    await quiet();

    expect(await row()).toEqual(before);
    expect((await saved()).some((block) => block.type === 'page')).toBe(false);
  });

  it.each([
    ['a locked database', true, false, true],
    ['a database that is only read', false, true, false],
  ])('in %s, dragging a row out goes together with deleting it', async (_case, locked, readOnly, allowed) => {
    await boot(blocks({ locked, comments: false }), { readOnly });
    await dropOut();
    const dragged = rowIsGone();

    await boot(blocks({ locked, comments: false }), { readOnly });
    await deleteByMenu();
    const deleted = rowIsGone();

    expect({ dragged, deleted }).toEqual({ dragged: allowed, deleted: allowed });
  });

  it.each([
    ['a locked database', true, false, true],
    ['a database that is only read', false, true, false],
  ])('in %s, moving a row to a page goes together with deleting it', async (_case, locked, readOnly, allowed) => {
    await boot(blocks({ locked, comments: false }), { readOnly });
    await moveOut();

    expect(rowIsGone()).toBe(allowed);
  });

  it('a reload keeps the page and the row gone: there is no step left to undo', async () => {
    await boot(blocks({ comments: false }));
    await dropOut();
    await boot(await saved());
    editor?.history.undo();
    await quiet();

    expect(await row()).toEqual([]);
    expect((await saved()).filter((block) => block.type === 'page')).toHaveLength(1);
  });

  it('with a second person in the page, undo brings the row back for both, with what that person changed elsewhere', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
    const peer = new DocumentStore(new YBlockSerializer());
    const sockets: PeerSocket[] = [];

    class PeerSocket {
      binaryType = 'blob';
      readyState = 0;
      protocol = '';
      onopen: ((event: unknown) => void) | null = null;
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onclose: ((event: { code: number; reason: string }) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;

      constructor() {
        sockets.push(this);
      }

      send(data: ArrayBufferLike | ArrayBufferView): void {
        const bytes = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
        const frame = decode(new Uint8Array(bytes));

        if (frame?.type === 'update' || frame?.type === 'syncStep2') peer.applyRemoteUpdate(frame.update);
      }

      close(): void {
        this.readyState = 3;
      }

      deliver(frame: SyncWireFrame): void {
        this.onmessage?.({ data: encode(frame) });
      }
    }
    const peerRow = (id: string): { data: Record<string, unknown> } | undefined => peer.toJSON().find((block) => block.id === id);

    Object.defineProperty(globalThis, 'WebSocket', { configurable: true, writable: true, value: PeerSocket });
    try {
      peer.fromJSON(blocks());
      await boot([], { server: 'https://sync.test/api/', collaboration: { doc: 'row-drag-out' } });
      const socket = sockets.at(-1);

      if (socket === undefined) throw new Error('collaboration opened no socket');
      socket.protocol = 'blok-sync.v1';
      socket.readyState = 1;
      socket.onopen?.({});
      socket.deliver({ type: 'control', tag: { format: 2, epoch: 0, lineage: '0123456789abcdef0123456789abcdef' } });
      socket.deliver({ type: 'syncStep2', update: peer.encodeStateAsUpdate() });
      await vi.waitFor(() => expect(editor?.readOnly.isEnabled).toBe(false));
      await quiet();

      // Its comments keep this row off the page around it, so it leaves through Move to.
      await moveOut();
      await vi.waitFor(() => expect(peerRow('r1')).toBeUndefined());
      peer.updateBlockData('r2', 'properties', { t: 'Beta', stage: 'o-seed', notes: 'by the second person' });
      socket.deliver({ type: 'update', update: peer.encodeStateAsUpdate() });
      await quiet();
      editor?.history.undo();
      await vi.waitFor(() => expect(peerRow('r1')).toBeDefined());
      await quiet();

      expect(peerRow('r1')?.data.properties).toEqual(PROPERTIES);
      expect([peerRow('b1')?.data.text, peerRow('c1')?.data.text, peerRow('c2')?.data.text]).toEqual(['row body', 'a comment', 'a reply']);
      expect(peerRow('r2')?.data.properties).toMatchObject({ notes: 'by the second person' });
      expect((await row()).map((block) => block.id)).toEqual(['r1', 'b1', 'c1', 'c2']);
    } finally {
      editor?.destroy();
      editor = undefined;
      peer.destroy();
      if (original === undefined) Reflect.deleteProperty(globalThis, 'WebSocket');
      else Object.defineProperty(globalThis, 'WebSocket', original);
    }
  });
});
