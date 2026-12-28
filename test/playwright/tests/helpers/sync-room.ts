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
  /** Changes the message limit. A connection learns it when it joins. */
  allow: (maxMessageBytes: number) => void;
  /** Tells everybody in the room whether they may write from now on. */
  mayWrite: (write: boolean) => void;
  /** Refuses the next operation for good, with this protocol code. */
  refuseNext: (code: string) => void;
  /** Whether a refusal still waits for its operation. */
  refusalWaits: () => boolean;
  /** Cuts every connection, as a restarted server does. */
  drop: () => void;
  close: () => Promise<void>;
}

/**
 * Opens a `blok-sync.v2` room for one document. It answers the first sync,
 * commits and acknowledges operations, and learns whose client id is whose by
 * the server's rule: only from an awareness frame with that single id.
 * @param options - `present` puts somebody in the room who answers a newcomer at once;
 * `maxMessageBytes` is announced, and a bigger message closes the connection
 */
export const openSyncRoom = async (options: { present?: string; maxMessageBytes?: number } = {}): Promise<SyncRoom> => {
  const doc = new Y.Doc();
  const awareness = new Awareness(new Y.Doc());
  const owners = new Map<number, string>();
  const committed = new Map<string, string>();
  const hold: { from: string | null; on: boolean } = { from: null,
    on: false };
  const joined = { count: 0 };
  const refusal: { code: string | null } = { code: null };
  const limit: { bytes: number | undefined } = { bytes: options.maxMessageBytes };

  awareness.setLocalState(options.present === undefined ? null : { user: { name: options.present } });

  const server = new WebSocketServer({
    host: '127.0.0.1',
    port: 0,
    handleProtocols: (protocols) => (protocols.has(PROTOCOL) ? PROTOCOL : false),
  });

  const text = (): string => JSON.stringify(doc.getMap('blocks').toJSON());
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
    if (refusal.code !== null) {
      socket.send(encode({ type: 'rejection',
        lineage: LINEAGE,
        operationId: frame.operationId,
        code: refusal.code }));
      refusal.code = null;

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
      const bytes = new Uint8Array(data);

      if (limit.bytes !== undefined && bytes.byteLength > limit.bytes) {
        socket.close(1009, 'message too big');

        return;
      }

      const frame = decode(bytes);

      if (frame.type === 'syncStep1') {
        socket.send(encode({ type: 'syncStep2',
          update: Y.encodeStateAsUpdate(doc, frame.stateVector) }));
        socket.send(encode({ type: 'syncStep1',
          stateVector: Y.encodeStateVector(doc) }));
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

    if (limit.bytes !== undefined) {
      socket.send(encode({ type: 'limits',
        maxMessageBytes: limit.bytes }));
    }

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
    allow: (maxMessageBytes) => {
      limit.bytes = maxMessageBytes;
    },
    mayWrite: (write) => {
      broadcast({ type: 'access',
        write });
    },
    refuseNext: (code) => {
      refusal.code = code;
    },
    refusalWaits: () => refusal.code !== null,
    drop: () => {
      server.clients.forEach((client) => client.terminate());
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
