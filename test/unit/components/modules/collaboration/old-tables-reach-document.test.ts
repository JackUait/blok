/**
 * A stored page can hold a table with plain words as cells. The editor that
 * opens it gives each cell a block. Those blocks must be in the document too,
 * or what is typed in them is lost.
 */
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import { decode, encode } from '../../../../../src/components/modules/collaboration/sync-wire';
import type { SyncWireFrame } from '../../../../../src/components/modules/collaboration/types';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import { Bookmark } from '../../../../../src/tools/link/bookmark';
import { ListItem } from '../../../../../src/tools/list';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { Table } from '../../../../../src/tools/table';
import type { OutputBlockData } from '../../../../../types';
import type { BlockToolConstructable } from '../../../../../types/tools';
import { reflectContentEditable } from '../../../tools/table/data-loss/roundtrip-harness';

const LINEAGE = '0123456789abcdef0123456789abcdef';

/** Has no `setReadOnly`, so the end of read-only draws every block again. */
class PlainTool {
  public static get isReadOnlySupported(): boolean {
    return true;
  }

  public render(): HTMLElement {
    return document.createElement('div');
  }

  public save(): Record<string, never> {
    return {};
  }
}

class RoomSocket {
  public binaryType = 'blob';
  public readyState = 0;
  public protocol = '';
  public onopen: ((event: unknown) => void) | null = null;
  public onmessage: ((event: { data: unknown }) => void) | null = null;
  public onclose: ((event: { code: number; reason: string }) => void) | null = null;
  public onerror: ((event: unknown) => void) | null = null;
  private sequence = 0;

  public constructor(private readonly room: DocumentStore) {}

  public send(data: ArrayBufferLike | ArrayBufferView): void {
    const frame = decode(data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data as ArrayBuffer));

    if (frame.type === 'update') {
      this.room.applyRemoteUpdate(frame.update);
    }
    if (frame.type === 'operation') {
      this.room.applyRemoteUpdate(frame.update);
      this.sequence += 1;
      const answer: SyncWireFrame = { type: 'acknowledgement', lineage: frame.lineage, operationId: frame.operationId, serverSequence: String(this.sequence) };

      queueMicrotask(() => this.deliver(answer));
    }
  }

  public close(): void {
    this.readyState = 3;
  }

  public open(): void {
    this.protocol = 'blok-sync.v2';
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

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  }
};

interface Way { plainTool: boolean; readOnly?: boolean }

const boot = async (room: DocumentStore, { plainTool, readOnly = false }: Way): Promise<Core> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  holders.push(holder);

  const sockets: RoomSocket[] = [];
  const core = new Core({
    holder,
    minHeight: 50,
    readOnly,
    tools: {
      bookmark: { class: Bookmark },
      list: { class: ListItem as unknown as BlockToolConstructable },
      paragraph: { class: Paragraph },
      table: { class: Table as unknown as BlockToolConstructable },
      ...(plainTool ? { plain: { class: PlainTool as unknown as BlockToolConstructable } } : {}),
    },
    server: 'https://sync.test/api/',
    collaboration: {
      doc: 'doc-1',
      socketFactory: () => {
        const socket = new RoomSocket(room);

        sockets.push(socket);

        return socket;
      },
    },
  });

  await core.isReady;
  booted.push(core);
  await vi.waitFor(() => expect(sockets).not.toHaveLength(0));

  const socket = sockets[0];

  socket.open();
  socket.deliver({ type: 'control', tag: { format: 2, epoch: 0, lineage: LINEAGE } });
  socket.deliver({ type: 'syncStep2', update: room.encodeStateAsUpdate(core.moduleInstances.YjsManager.getStateVector()) });
  if (!readOnly) {
    await vi.waitFor(() => expect(core.moduleInstances.ReadOnly.isEnabled).toBe(false), 15000);
  }
  await settle();

  return core;
};

const WORDS = ['Name', 'Place', 'Boat', 'Harbour'];

const table: OutputBlockData & { id: string } = {
  id: 'table-1',
  type: 'table',
  data: { withHeadings: false, content: [['Name', 'Place'], ['Boat', 'Harbour']] },
};

const line = (id: string, type: string, text: string): OutputBlockData & { id: string } => ({ id, type, data: { text } });

const pages = [
  { name: 'alone', blocks: [table], words: WORDS },
  {
    name: 'between other blocks',
    blocks: [line('above', 'paragraph', 'Above'), table, line('item', 'list', 'Listed'), line('below', 'paragraph', 'Below')],
    words: ['Above', ...WORDS, 'Listed', 'Below'],
  },
];

const roomWith = (blocks: Array<OutputBlockData & { id: string }>): DocumentStore => {
  const room = new DocumentStore(new YBlockSerializer());

  room.fromJSON(blocks);

  return room;
};

const cellsIn = (room: DocumentStore): OutputBlockData[] => room.toJSON().filter(({ parent }) => parent === table.id);

const rootsIn = (room: DocumentStore): Array<string | undefined> =>
  room.toJSON().filter(({ parent }) => (parent ?? null) === null).map(({ id }) => id);

const shownText = (core: Core): string => core.moduleInstances.UI.nodes.redactor.textContent ?? '';

const typeIn = async (core: Core, word: string): Promise<void> => {
  const cell = Array.from(core.moduleInstances.UI.nodes.redactor.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find((one) => one.textContent === word);

  if (cell === undefined) {
    throw new Error(`no line says ${word}`);
  }
  cell.focus();
  cell.textContent = `${word} typed`;
  cell.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'd' }));
  await settle();
  core.moduleInstances.YjsManager.flushPendingBlockWrites();
  await settle();
};

describe('collaboration: a stored table with plain cells', { timeout: 60000 }, () => {
  reflectContentEditable();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('indexedDB', new IDBFactory());
  });

  afterEach(() => {
    booted.splice(0).forEach(destroyCore);
    holders.splice(0).forEach((holder) => holder.remove());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe.each([
    { redraw: 'each block changes in place', plainTool: false },
    { redraw: 'the page is drawn again', plainTool: true },
  ])('$redraw', ({ plainTool }) => {
    it.each(pages)('$name keeps every word, also a typed one, at the next open', async ({ blocks, words }) => {
      const room = roomWith(blocks);
      const first = await boot(room, { plainTool });

      expect(words.filter((word) => !shownText(first).includes(word))).toEqual([]);
      await typeIn(first, 'Harbour');
      const second = await boot(room, { plainTool });

      expect([...words, 'Harbour typed'].filter((word) => !shownText(second).includes(word))).toEqual([]);
      expect(cellsIn(room)).toHaveLength(WORDS.length);
      expect(rootsIn(room)).toEqual(blocks.map(({ id }) => id));
      room.destroy();
    });

    it('shows its words to a reader who may not edit, and writes nothing', async () => {
      const room = roomWith([table]);
      const before = JSON.stringify(room.toJSON());
      const reader = await boot(room, { plainTool, readOnly: true });

      expect(WORDS.filter((word) => !shownText(reader).includes(word))).toEqual([]);
      expect(JSON.stringify(room.toJSON())).toBe(before);
      room.destroy();
    });
  });
});
