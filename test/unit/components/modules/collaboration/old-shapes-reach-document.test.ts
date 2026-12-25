/**
 * A stored page can hold blocks in an old shape that keeps the text of its
 * children in itself. The editor that opens it gives them blocks of their own.
 * Those blocks must be in the document too, or what is typed in them is lost.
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
import { Table } from '../../../../../src/tools/table';
import { ToggleItem } from '../../../../../src/tools/toggle';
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

interface Way { spoken: string; offline: boolean; plainTool: boolean }

const boot = async (room: DocumentStore, { spoken, offline, plainTool }: Way): Promise<Core> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  holders.push(holder);

  const sockets: RoomSocket[] = [];
  const core = new Core({
    holder,
    minHeight: 50,
    tools: {
      bookmark: { class: Bookmark },
      callout: { class: CalloutTool as unknown as BlockToolConstructable },
      list: { class: ListItem as unknown as BlockToolConstructable },
      paragraph: { class: Paragraph },
      table: { class: Table as unknown as BlockToolConstructable },
      toggle: { class: ToggleItem as unknown as BlockToolConstructable },
      ...(plainTool ? { plain: { class: PlainTool as unknown as BlockToolConstructable } } : {}),
    },
    server: 'https://sync.test/api/',
    collaboration: {
      doc: 'doc-1',
      ...(offline ? { offline: true, offlineScope: 'me' } : {}),
      socketFactory: () => {
        const socket = new RoomSocket(room, spoken);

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
  await vi.waitFor(() => expect(core.moduleInstances.ReadOnly.isEnabled).toBe(false), 15000);
  await settle();

  return core;
};

interface OldShape { name: string; block: { id: string; type: string; data: Record<string, unknown> }; words: string[]; typedIn: string }

const inBody = (text: string): { blocks: unknown[] } => ({ blocks: [{ id: 'inner-1', type: 'paragraph', data: { text } }] });

const shapes: OldShape[] = [
  { name: 'a table with plain cells', block: { id: 'old-1', type: 'table', data: { withHeadings: false, content: [['Name', 'Place'], ['Boat', 'Harbour']] } }, words: ['Name', 'Place', 'Boat', 'Harbour'], typedIn: 'Harbour' },
  { name: 'a nested list', block: { id: 'old-1', type: 'list', data: { style: 'unordered', items: [{ content: 'Outer', items: [{ content: 'Inner', items: [] }] }, { content: 'Next', items: [] }] } }, words: ['Outer', 'Inner', 'Next'], typedIn: 'Inner' },
  { name: 'a callout with a body', block: { id: 'old-1', type: 'callout', data: { title: 'Heading', body: inBody('Inside'), variant: 'general', emoji: '' } }, words: ['Heading', 'Inside'], typedIn: 'Inside' },
  { name: 'a toggle with a body', block: { id: 'old-1', type: 'toggleList', data: { title: 'Heading', isExpanded: true, body: inBody('Inside') } }, words: ['Heading', 'Inside'], typedIn: 'Inside' },
];

const roomWith = (block: OldShape['block']): DocumentStore => {
  const room = new DocumentStore(new YBlockSerializer());

  room.fromJSON([block]);

  return room;
};

const shownWords = (core: Core, words: string[]): string[] => {
  const text = core.moduleInstances.UI.nodes.redactor.textContent ?? '';

  return words.filter((word) => text.includes(word));
};

describe('collaboration: a stored page with old shapes is opened, typed in and opened again', { timeout: 60000 }, () => {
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
    it.each(shapes)('keeps every word of $name', async ({ block, words, typedIn }) => {
      const room = roomWith(block);
      const first = await boot(room, { spoken: 'blok-sync.v2', offline: false, plainTool });
      const shown = shownWords(first, words);
      const line = Array.from(holders[0].querySelectorAll<HTMLElement>('[contenteditable="true"]'))
        .find((one) => one.textContent === typedIn);

      if (line !== undefined) {
        line.focus();
        line.textContent = `${typedIn} typed`;
        line.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'd' }));
      }
      await settle();
      first.moduleInstances.YjsManager.flushPendingBlockWrites();
      await settle();

      const second = await boot(room, { spoken: 'blok-sync.v2', offline: false, plainTool });

      expect({ shown, found: line !== undefined, again: shownWords(second, [...words, `${typedIn} typed`]) })
        .toEqual({ shown: words, found: true, again: [...words, `${typedIn} typed`] });
      room.destroy();
    });
  });
});
