/**
 * Two live editors on one shared document, with the test in charge of the wire:
 * the tests decide when a frame arrives, and when a connection drops.
 */
import { Core } from '../../../../../src/components/core';
import type { CollaborationConfig } from '../../../../../src/components/modules/collaboration';
import { decode, encode } from '../../../../../src/components/modules/collaboration/sync-wire';
import type { SyncWireFrame } from '../../../../../src/components/modules/collaboration/types';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { Table } from '../../../../../src/tools/table';
import type { OutputBlockData } from '../../../../../types';
import type { BlockToolConstructable, ToolSettings } from '../../../../../types/tools';

const LINEAGE = '0123456789abcdef0123456789abcdef';

class MockSocket {
  public binaryType = 'blob';
  public readyState = 0;
  public protocol = '';
  public onopen: ((event: unknown) => void) | null = null;
  public onmessage: ((event: { data: unknown }) => void) | null = null;
  public onclose: ((event: { code: number; reason: string }) => void) | null = null;
  public onerror: ((event: unknown) => void) | null = null;
  public readonly sent: Uint8Array[] = [];

  public constructor(public readonly url: string, public readonly protocols: string[]) {}

  public send(data: ArrayBufferLike | ArrayBufferView): void {
    // A closed WebSocket drops what it is given.
    if (this.readyState !== 1) {
      return;
    }
    this.sent.push(data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data as ArrayBuffer));
  }

  public close(): void {
    this.readyState = 3;
  }

  public open(): void {
    this.protocol = 'blok-sync.v1';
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
    const instance = moduleInstance as { markDestroyed?: () => void } | null | undefined;

    instance?.markDestroyed?.();
  });
  Object.values(core.moduleInstances).forEach((moduleInstance) => {
    const instance = moduleInstance as { destroy?: () => void; listeners?: { removeAll?: () => void } } | null | undefined;

    instance?.destroy?.();
    instance?.listeners?.removeAll?.();
  });
};

export const waitFor = async (predicate: () => boolean, label: string, timeoutMs = 15000): Promise<void> => {
  const deadline = Date.now() + timeoutMs;

  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${label}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

export const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  }
};

export interface LiveClient {
  name: string;
  core: Core;
  /** Changes sent since the last call. */
  takeSent: () => Uint8Array[];
  receive: (update: Uint8Array) => void;
  /** The connection drops, comes back, and the server sends what was missed. */
  reconnect: () => Promise<void>;
}

export const bootLive = async (
  server: DocumentStore,
  name: string,
  tools: Record<string, ToolSettings> = {},
): Promise<LiveClient> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  holders.push(holder);

  const sockets: MockSocket[] = [];
  const collaboration: CollaborationConfig = {
    doc: 'doc-1',
    socketFactory: (url, protocols) => {
      const socket = new MockSocket(url, protocols);

      sockets.push(socket);

      return socket;
    },
  };

  const core = new Core({
    holder,
    minHeight: 50,
    tools: {
      paragraph: { class: Paragraph },
      table: { class: Table as unknown as BlockToolConstructable },
      ...tools,
    },
    server: 'https://sync.test/api/',
    collaboration,
  });

  await core.isReady;
  booted.push(core);

  const last = (): MockSocket => {
    const socket = sockets.at(-1);

    if (socket === undefined) {
      throw new Error('no socket was opened');
    }

    return socket;
  };
  const greet = (): void => {
    last().open();
    last().deliver({ type: 'control', tag: { format: 2, epoch: 0, lineage: LINEAGE } });
    last().deliver({
      type: 'syncStep2',
      update: server.encodeStateAsUpdate(core.moduleInstances.YjsManager.getStateVector()),
    });
  };

  greet();
  await waitFor(() => !core.moduleInstances.ReadOnly.isEnabled, `${name}'s veto to lift`);
  await settle();

  const taken = new Map<MockSocket, number>();

  return {
    name,
    core,
    takeSent: () => sockets.flatMap((socket) => {
      const frames = socket.sent.slice(taken.get(socket) ?? 0).map(decode);

      taken.set(socket, socket.sent.length);

      return frames.flatMap((frame) => (frame.type === 'update' ? [frame.update] : []));
    }),
    receive: (update) => last().deliver({ type: 'update', update }),
    reconnect: async () => {
      const dropped = last();

      dropped.close();
      dropped.onclose?.({ code: 1006, reason: '' });
      await waitFor(() => last() !== dropped, `${name} to connect again`);
      greet();
      await settle();
    },
  };
};

export const closeRoom = (): void => {
  booted.splice(0).forEach(destroyCore);
  holders.splice(0).forEach((holder) => holder.remove());
};

export const roomWith = (blocks: OutputBlockData[]): DocumentStore => {
  const store = new DocumentStore(new YBlockSerializer());

  store.fromJSON(blocks.map((block) => ({
    id: block.id ?? '',
    type: block.type,
    data: block.data,
    ...(block.parent !== undefined ? { parent: block.parent } : {}),
    ...(block.content !== undefined ? { content: block.content } : {}),
  })));

  return store;
};

/** Passes on what each page sends until nobody sends anything: a page can write on opening, and later changes build on that. */
export const calmDown = async (server: DocumentStore, clients: LiveClient[]): Promise<void> => {
  for (let round = 0; round < 10; round++) {
    const sent = clients.map((client) => ({ client, updates: client.takeSent() }));

    sent.forEach(({ client, updates }) => updates.forEach((update) => {
      server.applyRemoteUpdate(update);
      clients.filter((other) => other !== client).forEach((other) => other.receive(update));
    }));
    await settle();

    if (sent.every(({ updates }) => updates.length === 0)) {
      return;
    }
  }
  throw new Error('the pages never stopped writing');
};

/** Another person's page, driven write by write: each write is a message of its own. */
export const rawPeer = (server: DocumentStore): { store: DocumentStore; write: (change: () => void) => Uint8Array } => {
  const store = new DocumentStore(new YBlockSerializer());

  store.applyRemoteUpdate(server.encodeStateAsUpdate());

  return {
    store,
    write: (change) => {
      const before = store.getStateVector();

      change();

      return store.encodeStateAsUpdate(before);
    },
  };
};

export type Send = (updates: Uint8Array[], to: LiveClient, server: DocumentStore) => Promise<void>;

/** Longer than a table waits for lines that are still on their way. */
const aWhile = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  }
};

export const WAYS: Array<[string, Send]> = [
  ['one by one, with time between them', async (updates, to, server) => {
    for (const update of updates) {
      server.applyRemoteUpdate(update);
      to.receive(update);
      await aWhile();
    }
  }],
  ['all at once', async (updates, to, server) => {
    updates.forEach((update) => {
      server.applyRemoteUpdate(update);
      to.receive(update);
    });
    await aWhile();
  }],
  ['after the connection dropped halfway', async (updates, to, server) => {
    const half = Math.floor(updates.length / 2);

    updates.forEach((update, at) => {
      server.applyRemoteUpdate(update);
      if (at < half) {
        to.receive(update);
      }
    });
    await to.reconnect();
  }],
];

export const drawn = (client: LiveClient): string[] => client.core.moduleInstances.BlockManager.blocks.map(({ id }) => id).sort();
/** Blocks the editor holds but does not show on the page. */
export const hidden = (client: LiveClient): string[] =>
  client.core.moduleInstances.BlockManager.blocks.filter(({ holder }) => !holder.isConnected).map(({ id }) => id);
export const stored = (server: DocumentStore): string[] => server.toJSON().map(({ id }) => id ?? '').sort();

const history = (client: LiveClient): { undo: () => void; redo: () => void } => client.core.moduleInstances.API.methods.history;

/** What the author does; `block` is the container under test, `paste` the pasted markup. */
export const actsOn = (block: string, paste = ''): Record<'insert' | 'duplicate' | 'delete' | 'paste' | 'undo' | 'redo', (author: LiveClient) => Promise<void>> => ({
  insert: ({ core }: LiveClient): Promise<void> => {
    core.moduleInstances.API.methods.blocks.insert(block, {}, {}, core.moduleInstances.BlockManager.blocks.length);

    return Promise.resolve();
  },
  duplicate: async ({ core }: LiveClient): Promise<void> => {
    const source = core.moduleInstances.BlockManager.getBlockById(block);

    if (source === undefined) {
      throw new Error('there is no such block');
    }
    await core.moduleInstances.DragManager.duplicateBlocksInPlace(source);
  },
  delete: async ({ core }: LiveClient): Promise<void> => {
    await core.moduleInstances.API.methods.blocks.delete(core.moduleInstances.BlockManager.blocks.findIndex(({ id }) => id === block));
  },
  paste: async ({ core }: LiveClient): Promise<void> => {
    core.moduleInstances.Caret.setToBlock(core.moduleInstances.BlockManager.blocks.at(-1) ?? core.moduleInstances.BlockManager.blocks[0], 'end');
    await core.moduleInstances.Paste.processText(paste, true);
  },
  undo: async (client: LiveClient): Promise<void> => history(client).undo(),
  redo: async (client: LiveClient): Promise<void> => history(client).redo(),
});
