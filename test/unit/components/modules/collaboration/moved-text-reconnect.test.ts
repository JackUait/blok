// @vitest-environment node
/**
 * A person types into a block that another person, who has not seen it yet,
 * merges away. A lost connection makes the merge arrive as a whole state that
 * already lists the new text as deleted. The text must stay.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openHeadlessRoom, type HeadlessRoom } from '../../../../../src/components/modules/collaboration/headless-session';
import { decode, encode } from '../../../../../src/components/modules/collaboration/sync-wire';
import type { SyncWireFrame, WebSocketLike } from '../../../../../src/components/modules/collaboration/types';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import { htmlToSegmentsNode } from '../../../../../src/view/rich-text-node';

const TAG = { format: 2, epoch: 0, lineage: '0123456789abcdef0123456789abcdef' };
const serializer = (): YBlockSerializer => new YBlockSerializer({ htmlToSegments: htmlToSegmentsNode });

/** A room as all three servers run it for blok-sync.v1: a whole state from one member goes to the others as an update. */
class RoomServer {
  public readonly doc = new DocumentStore(serializer());
  private readonly members = new Set<RoomSocket>();

  public join(socket: RoomSocket): void {
    this.members.add(socket);
    socket.deliver({ type: 'control', tag: TAG });
  }

  public leave(socket: RoomSocket): void {
    this.members.delete(socket);
  }

  public take(socket: RoomSocket, frame: ReturnType<typeof decode>): void {
    if (frame.type === 'syncStep1') {
      socket.deliver({ type: 'syncStep2', update: this.doc.encodeStateAsUpdate(frame.stateVector) });
      socket.deliver({ type: 'syncStep1', stateVector: this.doc.getStateVector() });
    }
    if (frame.type === 'syncStep2' || frame.type === 'update') {
      this.doc.applyRemoteUpdate(frame.update);
      [...this.members].filter((member) => member !== socket).forEach((member) => member.deliver({ type: 'update', update: frame.update }));
    }
  }
}

class RoomSocket implements WebSocketLike {
  public binaryType = 'blob';
  public readyState = 0;
  public protocol = '';
  public onopen: ((event: unknown) => void) | null = null;
  public onmessage: ((event: { data: unknown }) => void) | null = null;
  public onclose: ((event: { code: number; reason: string }) => void) | null = null;
  public onerror: ((event: unknown) => void) | null = null;

  constructor(private readonly server: RoomServer) {}

  public open(): void {
    this.readyState = 1;
    this.protocol = 'blok-sync.v1';
    this.onopen?.({});
    this.server.join(this);
  }

  public send(data: ArrayBufferLike | ArrayBufferView): void {
    if (this.readyState === 1) {
      this.server.take(this, decode(ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data)));
    }
  }

  public deliver(frame: SyncWireFrame): void {
    this.onmessage?.({ data: encode(frame).slice().buffer });
  }

  public close(): void {
    this.readyState = 3;
    this.server.leave(this);
  }

  /** The connection is lost: nothing sent from now on arrives, and nothing is received. */
  public cut(): void {
    this.close();
  }

  public notice(): void {
    this.onclose?.({ code: 1006, reason: '' });
  }
}

interface Person {
  room: HeadlessRoom;
  sockets: RoomSocket[];
}

const lines = (store: DocumentStore): unknown[] => store.toJSON().map(({ data }) => data.text);

const mergeSecondIntoFirst = (store: DocumentStore): void => store.transact(() => {
  store.updateBlockData('p1', 'text', 'FirstSecond');
  store.removeBlock('p2');
}, 'local');

describe('text typed into a block that another person merges away', () => {
  const rooms: HeadlessRoom[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await Promise.all(rooms.splice(0).map((room) => room.close()));
    vi.restoreAllMocks();
  });

  const enter = async (server: RoomServer): Promise<Person> => {
    const sockets: RoomSocket[] = [];
    const room = await openHeadlessRoom({
      url: 'wss://sync.test/sync/doc-1',
      docId: 'doc-1',
      serializer: serializer(),
      socketFactory: () => {
        const socket = new RoomSocket(server);

        sockets.push(socket);
        queueMicrotask(() => socket.open());

        return socket;
      },
      writeDenied: false,
    });

    rooms.push(room);

    return { room, sockets };
  };

  const meet = async (): Promise<{ server: RoomServer; writer: Person; merger: Person }> => {
    const server = new RoomServer();

    server.doc.fromJSON([
      { id: 'p1', type: 'paragraph', data: { text: 'First' } },
      { id: 'p2', type: 'paragraph', data: { text: 'Second' } },
    ]);

    return { server, writer: await enter(server), merger: await enter(server) };
  };

  const reconnect = async ({ sockets }: Person): Promise<void> => {
    const before = sockets.length;

    sockets[before - 1].notice();
    await vi.waitFor(() => expect(sockets.length).toBeGreaterThan(before), { timeout: 5000 });
    await vi.waitFor(() => expect(sockets[before].readyState).toBe(1));
  };

  it('stays when the person who merged was offline and comes back', async () => {
    const { server, writer, merger } = await meet();

    merger.sockets[0].cut();
    mergeSecondIntoFirst(merger.room.store);
    writer.room.store.updateBlockData('p2', 'text', 'Sec-ond');
    await reconnect(merger);

    expect(lines(writer.room.store)).toEqual(['FirstSec-ond']);
    expect(lines(merger.room.store)).toEqual(['FirstSec-ond']);
    expect(lines(server.doc)).toEqual(['FirstSec-ond']);
  }, 15000);

  it('stays when the person who typed loses the connection before the merge arrives', async () => {
    const { server, writer, merger } = await meet();
    const [socket] = writer.sockets;

    vi.spyOn(socket, 'deliver').mockImplementation(() => undefined);
    mergeSecondIntoFirst(merger.room.store);
    writer.room.store.updateBlockData('p2', 'text', 'Sec-ond');
    socket.cut();
    await reconnect(writer);

    expect(lines(writer.room.store)).toEqual(['FirstSec-ond']);
    expect(lines(merger.room.store)).toEqual(['FirstSec-ond']);
    expect(lines(server.doc)).toEqual(['FirstSec-ond']);
  }, 15000);
});
