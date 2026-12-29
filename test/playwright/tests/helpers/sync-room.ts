import { WebSocketServer, type ServerSocket } from 'ws';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, modifyAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';

import { decode, encode } from '../../../../src/components/modules/collaboration/sync-wire';
import type { SyncWireFrame } from '../../../../src/components/modules/collaboration/types';

const PROTOCOL = 'blok-sync.v2';
const LINEAGE = 'a'.repeat(32);

/** One document behind a real WebSocket, so a page that closes meets a real network stack. */
export interface SyncRoom {
  /** The `server` option of an editor that joins. */
  url: string;
  /** The blocks the room holds, as JSON text. */
  text: () => string;
  /** People whose client id the room knows, in the order they were learned. */
  named: () => string[];
  /** Stops acknowledging from the first operation that leaves `text` in the document. */
  holdAcknowledgementsFrom: (text: string) => void;
  /** Refuses every operation that adds `text`, the way the server refuses one change. */
  refuse: (text: string) => void;
  /** Refuses the next operation, whatever is in it. */
  refuseNext: () => void;
  /** Keeps answers to a question for the whole document back until `releaseCopies`. */
  holdCopies: () => void;
  releaseCopies: () => void;
  /** How often somebody asked for the whole document. */
  wholeCopies: () => number;
  /** Connections since the room opened. */
  connections: () => number;
  /** Writes as somebody else who is in the room. */
  write: (edit: (doc: Y.Doc) => void) => void;
  close: () => Promise<void>;
}

/**
 * Opens a `blok-sync.v2` room for one document. It answers the first sync,
 * commits and acknowledges operations, and learns whose client id is whose by
 * the server's rule: only from an awareness frame with that single id.
 * @param options - `present` puts somebody in the room who answers a newcomer at once, `seed` fills the document first
 */
export const openSyncRoom = async (options: { present?: string; seed?: (doc: Y.Doc) => void } = {}): Promise<SyncRoom> => {
  const doc = new Y.Doc();
  const awareness = new Awareness(new Y.Doc());
  const owners = new Map<number, string>();
  const committed = new Map<string, string>();
  const hold: { from: string | null; on: boolean } = { from: null,
    on: false };
  const joined = { count: 0 };
  const refusal: { texts: string[]; next: boolean; held: (() => void)[] | null; asked: number } = { texts: [],
    next: false,
    held: null,
    asked: 0 };

  if (options.seed !== undefined) {
    doc.transact(() => options.seed?.(doc));
  }

  awareness.setLocalState(options.present === undefined ? null : { user: { name: options.present } });

  const server = new WebSocketServer({
    host: '127.0.0.1',
    port: 0,
    handleProtocols: (protocols) => (protocols.has(PROTOCOL) ? PROTOCOL : false),
  });

  // Browsers write some spaces as U+00A0.
  const text = (): string => JSON.stringify(doc.getMap('blocks').toJSON()).replaceAll('\u00a0', ' ');
  const broadcast = (frame: SyncWireFrame, except?: ServerSocket): void => {
    for (const client of server.clients) {
      if (client !== except) {
        client.send(encode(frame));
      }
    }
  };

  const learnOwner = (person: string, update: Uint8Array): void => {
    const seen = { entries: 0 };

    modifyAwarenessUpdate(update, (entry: unknown) => {
      seen.entries += 1;

      return entry;
    });

    const heard = new Awareness(new Y.Doc());

    heard.setLocalState(null);
    applyAwarenessUpdate(heard, update, null);

    const [ clientId ] = heard.getStates().keys();

    heard.destroy();

    if (seen.entries !== 1 || clientId === undefined || owners.has(clientId)) {
      return;
    }

    owners.set(clientId, person);
    broadcast({ type: 'identities',
      identities: [ ...owners ].map(([ id, actorId ]) => ({ clientId: id,
        actorId })) });
  };

  const commit = (socket: ServerSocket, frame: Extract<SyncWireFrame, { type: 'operation' }>): void => {
    const refused = refusal.next || Y.decodeUpdate(frame.update).structs.some((struct) => struct instanceof Y.Item
      && struct.content instanceof Y.ContentString
      && refusal.texts.some((one) => struct.content instanceof Y.ContentString && struct.content.str.includes(one)));

    if (refused) {
      refusal.next = false;
      socket.send(encode({ type: 'rejection',
        lineage: LINEAGE,
        operationId: frame.operationId,
        code: 'change-not-allowed' }));

      return;
    }

    const known = committed.get(frame.operationId);
    const serverSequence = known ?? String(committed.size + 1);

    if (known === undefined) {
      committed.set(frame.operationId, serverSequence);
      Y.applyUpdate(doc, frame.update);
      broadcast({ type: 'update',
        update: frame.update });
    }

    hold.on = hold.on || (hold.from !== null && text().includes(hold.from));

    if (!hold.on) {
      socket.send(encode({ type: 'acknowledgement',
        lineage: LINEAGE,
        operationId: frame.operationId,
        serverSequence }));
    }
  };

  server.on('connection', (socket) => {
    joined.count += 1;

    const person = `person-${joined.count}`;

    socket.on('message', (data) => {
      const frame = decode(new Uint8Array(data));

      if (frame.type === 'syncStep1') {
        // One byte is the state of an empty document.
        const isWhole = frame.stateVector.byteLength <= 1;
        const answer = (): void => {
          socket.send(encode({ type: 'syncStep2',
            update: Y.encodeStateAsUpdate(doc, frame.stateVector) }));
          socket.send(encode({ type: 'syncStep1',
            stateVector: Y.encodeStateVector(doc) }));
        };

        refusal.asked += isWhole ? 1 : 0;

        if (isWhole && refusal.held !== null) {
          refusal.held.push(answer);
        } else {
          answer();
        }
      }

      if (frame.type === 'operation') {
        commit(socket, frame);
      }

      if (frame.type === 'awareness') {
        broadcast(frame, socket);
        learnOwner(person, frame.update);
      }
    });

    socket.send(encode({ type: 'control',
      tag: { format: 2,
        epoch: 0,
        lineage: LINEAGE } }));
    socket.send(encode({ type: 'identities',
      identities: [] }));

    if (options.present !== undefined) {
      socket.send(encode({ type: 'awareness',
        update: encodeAwarenessUpdate(awareness, [ awareness.clientID ]) }));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const address = server.address();

  if (address === null || typeof address === 'string') {
    throw new Error('the sync room has no port');
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    text,
    named: () => [ ...owners.values() ],
    holdAcknowledgementsFrom: (from) => {
      hold.from = from;
    },
    refuse: (refused) => {
      refusal.texts.push(refused);
    },
    refuseNext: () => {
      refusal.next = true;
    },
    holdCopies: () => {
      refusal.held ??= [];
    },
    releaseCopies: () => {
      const held = refusal.held ?? [];

      refusal.held = null;
      held.forEach((answer) => answer());
    },
    wholeCopies: () => refusal.asked,
    connections: () => joined.count,
    write: (edit) => {
      const before = Y.encodeStateVector(doc);

      doc.transact(() => edit(doc));
      broadcast({ type: 'update',
        update: Y.encodeStateAsUpdate(doc, before) });
    },
    close: async () => {
      awareness.destroy();
      server.clients.forEach((client) => client.terminate());
      await new Promise<void>((resolve) => {
        server.close(resolve);
      });
    },
  };
};
