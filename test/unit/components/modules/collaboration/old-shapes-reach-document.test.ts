/**
 * A stored page can hold blocks in an old shape that keeps the text of its
 * children in itself. Blocks made from it in memory only lose what is typed in
 * them, so on a shared page such a block is shown and cannot be edited.
 */
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import { decode, encode } from '../../../../../src/components/modules/collaboration/sync-wire';
import type { SyncWireFrame } from '../../../../../src/components/modules/collaboration/types';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import { Bookmark } from '../../../../../src/tools/link/bookmark';
import { CalloutTool } from '../../../../../src/tools/callout';
import { ListItem } from '../../../../../src/tools/list';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { Quote } from '../../../../../src/tools/quote';
import { ToggleItem } from '../../../../../src/tools/toggle';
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

  public constructor(private readonly room: DocumentStore, private readonly spoken: string) {}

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
    this.protocol = this.spoken;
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

const live: RoomSocket[] = [];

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
      callout: { class: CalloutTool as unknown as BlockToolConstructable },
      list: { class: ListItem as unknown as BlockToolConstructable },
      paragraph: { class: Paragraph },
      quote: { class: Quote as unknown as BlockToolConstructable },
      toggle: { class: ToggleItem as unknown as BlockToolConstructable },
      ...(plainTool ? { plain: { class: PlainTool as unknown as BlockToolConstructable } } : {}),
    },
    server: 'https://sync.test/api/',
    collaboration: {
      doc: 'doc-1',
      socketFactory: () => {
        const socket = new RoomSocket(room, 'blok-sync.v2');

        sockets.push(socket);

        return socket;
      },
    },
  });

  await core.isReady;
  booted.push(core);
  await vi.waitFor(() => expect(sockets).not.toHaveLength(0));

  const socket = sockets[0];

  live.push(socket);

  socket.open();
  socket.deliver({ type: 'control', tag: { format: 2, epoch: 0, lineage: LINEAGE } });
  socket.deliver({ type: 'syncStep2', update: room.encodeStateAsUpdate(core.moduleInstances.YjsManager.getStateVector()) });
  if (!readOnly) {
    await vi.waitFor(() => expect(core.moduleInstances.ReadOnly.isEnabled).toBe(false), 15000);
  }
  await settle();

  return core;
};

type StoredBlock = OutputBlockData & { id: string };

interface OldShape { name: string; block: StoredBlock; words: string[] }

const inBody = (...blocks: unknown[]): { blocks: unknown[] } => ({ blocks });
const text = (id: string, words: string): StoredBlock => ({ id, type: 'paragraph', data: { text: words } });
const nestedList = { style: 'unordered', items: [{ content: 'Outer', items: [{ content: 'In &amp; <b>out</b>', items: [] }] }, { content: 'Next', items: [] }] };

const shapes: OldShape[] = [
  { name: 'a nested list', block: { id: 'old-1', type: 'list', data: nestedList }, words: ['Outer', 'In & out', 'Next'] },
  { name: 'a list with one item', block: { id: 'old-1', type: 'list', data: { style: 'ordered', items: ['Only'] } }, words: ['Only'] },
  { name: 'a checklist', block: { id: 'old-1', type: 'checklist', data: { items: [{ text: 'Milk', checked: true }, { text: 'Bread', checked: false }] } }, words: ['Milk', 'Bread'] },
  { name: 'a callout with a body', block: { id: 'old-1', type: 'callout', data: { title: 'Heading', body: inBody(text('inner-1', 'Inside')), variant: 'general', emoji: '' } }, words: ['Heading', 'Inside'] },
  { name: 'a toggle with a body', block: { id: 'old-1', type: 'toggleList', data: { title: 'Heading', isExpanded: true, body: inBody(text('inner-1', 'Inside')) } }, words: ['Heading', 'Inside'] },
  { name: 'a list in a toggle in a callout', block: { id: 'old-1', type: 'callout', data: { title: 'Heading', body: inBody({ id: 'inner-1', type: 'toggleList', data: { title: 'Fold', body: inBody({ id: 'inner-2', type: 'list', data: nestedList }) } }) } }, words: ['Heading', 'Fold', 'Outer', 'In & out', 'Next'] },
  { name: 'a quote with a caption', block: { id: 'old-1', type: 'quote', data: { text: 'Said', caption: 'Somebody', alignment: 'left' } }, words: ['Said', 'Somebody'] },
  { name: 'a warning', block: { id: 'old-1', type: 'warning', data: { title: 'Careful', message: 'Wet floor' } }, words: ['Careful', 'Wet floor'] },
];

const roomWith = (blocks: StoredBlock[]): DocumentStore => {
  const room = new DocumentStore(new YBlockSerializer());

  room.fromJSON(blocks);

  return room;
};

const pageOf = (core: Core): HTMLElement => core.moduleInstances.UI.nodes.redactor;

const missingIn = (core: Core, words: string[]): string[] => {
  const shown = pageOf(core).textContent ?? '';

  return words.filter((word) => !shown.includes(word));
};

const linesOf = (core: Core): Array<string | null> =>
  Array.from(pageOf(core).querySelectorAll<HTMLElement>('[contenteditable="true"]')).map((line) => line.textContent);

const typeIn = async (core: Core, word: string): Promise<void> => {
  const line = Array.from(pageOf(core).querySelectorAll<HTMLElement>('[contenteditable="true"]')).find((one) => one.textContent === word);

  if (line === undefined) {
    throw new Error(`no line says ${word}`);
  }
  line.focus();
  line.textContent = `${word} typed`;
  line.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'd' }));
  await settle();
  core.moduleInstances.YjsManager.flushPendingBlockWrites();
  await settle();
};

const stored = (room: DocumentStore, id: string): unknown => {
  const { type, data } = room.toJSON().find((block) => block.id === id) ?? {};

  return { type, data };
};

describe('collaboration: a shared page with blocks in an old shape', { timeout: 60000 }, () => {
  reflectContentEditable();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('indexedDB', new IDBFactory());
  });

  afterEach(() => {
    booted.splice(0).forEach(destroyCore);
    holders.splice(0).forEach((holder) => holder.remove());
    live.splice(0);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe.each([
    { redraw: 'each block changes in place', plainTool: false },
    { redraw: 'the page is drawn again', plainTool: true },
  ])('$redraw', ({ plainTool }) => {
    it.each(shapes)('$name shows every word, takes no typing and stays as it is stored', async ({ block, words }) => {
      const room = roomWith([text('above', 'Above'), block, text('below', 'Below')]);
      const before = stored(room, 'old-1');
      const first = await boot(room, { plainTool });

      expect(missingIn(first, words)).toEqual([]);
      expect(linesOf(first)).toEqual(['Above', 'Below']);
      await typeIn(first, 'Below');

      const second = await boot(room, { plainTool });

      expect(missingIn(second, [...words, 'Below typed'])).toEqual([]);
      expect(stored(room, 'old-1')).toEqual(before);
      expect(room.toJSON().map(({ id }) => id)).toEqual(['above', 'old-1', 'below']);
      room.destroy();
    });

    it('shows the words to a reader who may not edit, and writes nothing', async () => {
      const room = roomWith(shapes.map(({ block }, index) => ({ ...block, id: `old-${index}` })));
      const before = JSON.stringify(room.toJSON());
      const reader = await boot(room, { plainTool, readOnly: true });

      expect(missingIn(reader, shapes.flatMap(({ words }) => words))).toEqual([]);
      expect(JSON.stringify(room.toJSON())).toBe(before);
      room.destroy();
    });

    it('becomes a real callout when the document gets its new shape', async () => {
      const room = roomWith([shapes[3].block]);
      const core = await boot(room, { plainTool });
      const known = room.getStateVector();

      room.transactWithoutCapture(() => {
        room.replaceBlockContent('old-1', 'callout', { emoji: '', textColor: null, backgroundColor: null });
        room.addBlockAt({ id: 'child-1', type: 'paragraph', data: { text: 'Inside' } }, { parentId: 'old-1', afterId: null });
      });
      live[0].deliver({ type: 'update', update: room.encodeStateAsUpdate(known) });
      await settle();

      expect(linesOf(core)).toEqual(['Inside']);
      await typeIn(core, 'Inside');
      expect(stored(room, 'child-1')).toEqual({ type: 'paragraph', data: { text: 'Inside typed' } });
      room.destroy();
    });
  });
});
