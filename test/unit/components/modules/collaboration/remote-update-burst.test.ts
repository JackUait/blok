/**
 * The offline copy replays its rows in one task, so a block can change and
 * change back before the first `setData` resolves.
 */
import { afterEach, describe, expect, it } from 'vitest';

import type { BlokConfig } from '../../../../../types';
import { Core } from '../../../../../src/components/core';
import type { CollaborationConfig } from '../../../../../src/components/modules/collaboration';
import { encode } from '../../../../../src/components/modules/collaboration/sync-wire';
import type { SyncWireFrame } from '../../../../../src/components/modules/collaboration/types';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import { Header } from '../../../../../src/tools/header';
import { Bookmark } from '../../../../../src/tools/link/bookmark';
import { ListItem } from '../../../../../src/tools/list';
import { Paragraph } from '../../../../../src/tools/paragraph';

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
    this.sent.push(data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data as ArrayBuffer));
  }

  public close(): void {
    this.readyState = 3;
  }

  public open(protocol = 'blok-sync.v1'): void {
    this.protocol = protocol;
    this.readyState = 1;
    this.onopen?.({});
  }

  public deliver(frame: SyncWireFrame): void {
    this.onmessage?.({ data: encode(frame) });
  }
}

const controlFrame = (): SyncWireFrame => ({
  type: 'control',
  tag: { format: 2, epoch: 0, lineage: LINEAGE },
});

const waitFor = async (predicate: () => boolean, label = 'condition', timeoutMs = 2000): Promise<void> => {
  const deadline = Date.now() + timeoutMs;

  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${label}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

const holders: HTMLElement[] = [];
const booted: Core[] = [];

const destroyCore = (core: Core): void => {
  Object.values(core.moduleInstances).forEach((moduleInstance) => {
    const destroy = (moduleInstance as { destroy?: () => void }).destroy;

    if (typeof destroy === 'function') {
      try {
        destroy.call(moduleInstance);
      } catch {
        /* teardown is best effort */
      }
    }
  });
};

interface Booted {
  core: Core;
  socket: MockSocket;
  peer: DocumentStore;
  holder: HTMLElement;
}

/**
 * Boot an editor that is already synced with one peer holding `blocks`.
 * @param docName - the collaboration document id
 * @param tools - the tool classes to register
 * @param blocks - the document the peer starts from
 */
const boot = async (
  docName: string,
  tools: BlokConfig['tools'],
  blocks: { id: string; type: string; data: Record<string, unknown> }[]
): Promise<Booted> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  holders.push(holder);

  const sockets: MockSocket[] = [];
  const collaboration = {
    doc: docName,
    socketFactory: (url: string, protocols: string[]) => {
      const socket = new MockSocket(url, protocols);

      sockets.push(socket);

      return socket;
    },
  } as unknown as CollaborationConfig;

  const core = new Core({
    holder,
    minHeight: 50,
    tools,
    server: 'https://sync.test/api/',
    collaboration,
  });

  await core.isReady;
  booted.push(core);

  const socket = sockets.at(-1);

  if (socket === undefined) {
    throw new Error('no socket was opened');
  }

  const peer = new DocumentStore(new YBlockSerializer());

  peer.fromJSON(blocks);

  socket.open();
  socket.deliver(controlFrame());
  socket.deliver({ type: 'syncStep2', update: peer.encodeStateAsUpdate(core.moduleInstances.YjsManager.getStateVector()) });

  await waitFor(() => core.moduleInstances.BlockManager.blocks.length === blocks.length, 'the first sync');

  return { core, socket, peer, holder };
};


afterEach(() => {
  booted.splice(0).forEach(destroyCore);
  holders.splice(0).forEach((holder) => holder.remove());
});

/** A tool whose `setData` takes longer than the gap between two updates. */
class SlowTool {
  public static readonly isReadOnlySupported = true;

  private readonly element = document.createElement('div');

  public constructor({ data }: { data: { text?: string } }) {
    this.element.contentEditable = 'true';
    this.element.innerHTML = data.text ?? '';
  }

  public render(): HTMLElement {
    return this.element;
  }

  public save(): { text: string } {
    return { text: this.element.innerHTML };
  }

  /** Without it, unlocking the editor renders every block again. */
  public setReadOnly(): void {}

  public async setData(data: { text: string }): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 30));
    this.element.innerHTML = data.text;
  }
}

const FULL = 'start with herbs, be patient with figs.';
const CUT = 'start with he';
const TOOLS = { paragraph: Paragraph, header: Header, list: ListItem, bookmark: Bookmark, slow: SlowTool } as unknown as BlokConfig['tools'];

describe('two remote updates of one block in one task', () => {
  it.each([
    ['paragraph', {}],
    ['header', { level: 2 }],
    ['list', { style: 'unordered' }],
  ])('%s shows the last text when it is the text shown before', async (type, extra) => {
    const { core, socket, peer } = await boot(`burst-${type}`, TOOLS, [{ id: 'b1', type, data: { text: FULL, ...extra } }]);
    const updates: Uint8Array[] = [];

    peer.onAnyUpdate((update) => updates.push(update));
    peer.updateBlockData('b1', 'text', CUT);
    peer.updateBlockData('b1', 'text', FULL);
    expect(updates).toHaveLength(2);

    updates.forEach((update) => socket.deliver({ type: 'update', update }));
    await new Promise((resolve) => setTimeout(resolve, 100));

    const [ block ] = core.moduleInstances.YjsManager.toJSON();
    const shown = core.moduleInstances.BlockManager.getBlockById('b1')?.holder.textContent;

    expect(JSON.stringify(block.data)).toContain(FULL);
    expect(shown).toContain(FULL);
  });

  it('a slow tool shows the last text when the second update comes before its setData resolves', async () => {
    const { core, socket, peer } = await boot('burst-slow', TOOLS, [{ id: 'b1', type: 'slow', data: { text: FULL } }]);
    const updates: Uint8Array[] = [];

    peer.onAnyUpdate((update) => updates.push(update));
    peer.updateBlockData('b1', 'text', CUT);
    peer.updateBlockData('b1', 'text', FULL);

    for (const update of updates) {
      socket.deliver({ type: 'update', update });
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(core.moduleInstances.BlockManager.getBlockById('b1')?.holder.textContent).toContain(FULL);
  });
});
