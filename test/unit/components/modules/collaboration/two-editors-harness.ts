/**
 * Two real editors in one room. Each person's updates wait in an outbox until
 * the test relays them, so a test decides what each side has seen.
 */
import { Core } from '../../../../../src/components/core';
import type { CollaborationConfig } from '../../../../../src/components/modules/collaboration';
import { decode, encode } from '../../../../../src/components/modules/collaboration/sync-wire';
import type { SyncWireFrame } from '../../../../../src/components/modules/collaboration/types';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import { Header } from '../../../../../src/tools/header';
import { Bookmark } from '../../../../../src/tools/link/bookmark';
import { ListItem } from '../../../../../src/tools/list';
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
    if (this.readyState === 1) {
      this.sent.push(data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data as ArrayBuffer));
    }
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

/**
 * jsdom knows neither the `contentEditable` property nor that such an element
 * takes focus. Without both, no block has a field and no field has the caret.
 */
export const installEditable = (): (() => void) => {
  Object.defineProperty(HTMLElement.prototype, 'contentEditable', {
    configurable: true,
    get(this: HTMLElement) {
      return this.getAttribute('contenteditable') ?? 'inherit';
    },
    set(this: HTMLElement, value: string) {
      this.setAttribute('contenteditable', value);
      this.setAttribute('tabindex', '-1');
    },
  });

  return () => {
    Reflect.deleteProperty(HTMLElement.prototype, 'contentEditable');
  };
};

const holders: HTMLElement[] = [];
const booted: Core[] = [];

export const settle = async (rounds = 5): Promise<void> => {
  for (let i = 0; i < rounds; i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  }
};

export interface Person {
  core: Core;
  takeSent: () => Uint8Array[];
  /** What this person last told the room about themselves: caret, name, open cell. */
  takePresence: () => Uint8Array[];
  receivePresence: (update: Uint8Array) => void;
  receive: (update: Uint8Array) => void;
  /** The server tells this person whether they may write. */
  mayWrite: (write: boolean) => void;
  connections: () => number;
}

export interface Room {
  server: DocumentStore;
  a: Person;
  b: Person;
  /** Whoever joined later. */
  others: Person[];
}

type Tools = Record<string, BlockToolConstructable | ToolSettings>;

const boot = async (server: DocumentStore, clientId: number, reader = false, tools: Tools = {}): Promise<Person> => {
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
      bookmark: { class: Bookmark },
      paragraph: { class: Paragraph },
      header: { class: Header as unknown as BlockToolConstructable },
      list: { class: ListItem as unknown as BlockToolConstructable },
      table: { class: Table as unknown as BlockToolConstructable },
      ...tools,
    },
    server: 'https://sync.test/api/',
    collaboration,
  });

  await core.isReady;
  booted.push(core);

  const doc = storeOf({ core }).blocksMap.doc;
  const socket = sockets.at(-1);

  if (doc === null || socket === undefined) {
    throw new Error('the editor did not start');
  }
  doc.clientID = clientId;
  socket.open();
  socket.deliver({ type: 'control', tag: { format: 2, epoch: 0, lineage: LINEAGE } });
  if (reader) {
    socket.deliver({ type: 'access', write: false });
  }
  socket.deliver({ type: 'syncStep2', update: server.encodeStateAsUpdate(core.moduleInstances.YjsManager.getStateVector()) });

  const deadline = Date.now() + 15000;

  while (core.moduleInstances.ReadOnly.isEnabled && !reader) {
    if (Date.now() > deadline) {
      throw new Error('the editor stayed read-only');
    }
    await settle(1);
  }
  await settle();

  const taken = { count: 0, presence: 0 };

  return {
    core,
    takeSent: () => {
      const frames = socket.sent.slice(taken.count).map(decode)
        .flatMap((frame) => (frame.type === 'update' ? [frame.update] : []));

      taken.count = socket.sent.length;

      return frames;
    },
    takePresence: () => {
      const frames = socket.sent.slice(taken.presence).map(decode)
        .flatMap((frame) => (frame.type === 'awareness' ? [frame.update] : []));

      taken.presence = socket.sent.length;

      return frames;
    },
    receivePresence: (update) => socket.deliver({ type: 'awareness', update }),
    receive: (update) => socket.deliver({ type: 'update', update }),
    mayWrite: (write) => socket.deliver({ type: 'access', write }),
    connections: () => sockets.length,
  };
};

export const storeOf = (person: Pick<Person, 'core'>): DocumentStore =>
  (person.core.moduleInstances.YjsManager as unknown as { documentStore: DocumentStore }).documentStore;

export const openRoom = async (blocks: OutputBlockData[], tools?: Tools): Promise<Room> => {
  const server = new DocumentStore(new YBlockSerializer());

  server.fromJSON(blocks.map((block) => ({ ...block, id: block.id ?? '' })));

  return { server, a: await boot(server, 1, false, tools), b: await boot(server, 2, false, tools), others: [] };
};

/** A third person, or a second tab: to the room both are one more editor. */
export const joinRoom = async (room: Room, clientId: number, tools?: Tools): Promise<Person> => {
  const person = await boot(room.server, clientId, false, tools);

  room.others.push(person);

  return person;
};

/** One person who may only read when the page opens. */
export const openAsReader = async (blocks: OutputBlockData[]): Promise<Person> => {
  const server = new DocumentStore(new YBlockSerializer());

  server.fromJSON(blocks.map((block) => ({ ...block, id: block.id ?? '' })));

  return boot(server, 1, true);
};

/** Hands each side what the other said about themselves. Throttled on the way out, so call it after `settle`. */
export const exchangePresence = ({ a, b }: Room): void => {
  a.takePresence().forEach((update) => b.receivePresence(update));
  b.takePresence().forEach((update) => a.receivePresence(update));
};

/** Hands everyone what the others sent, until nobody sends anything new. */
export const exchange = async ({ server, a, b, others }: Room, first: 'a' | 'b' = 'a'): Promise<void> => {
  const people = [...(first === 'a' ? [a, b] : [b, a]), ...others];

  for (let round = 0; round < 12; round++) {
    const sent = people.map((person) => ({ person, updates: person.takeSent() }));

    if (sent.every(({ updates }) => updates.length === 0)) {
      return;
    }

    sent.forEach(({ person, updates }) => updates.forEach((update) => {
      server.applyRemoteUpdate(update);
      people.filter((other) => other !== person).forEach((other) => other.receive(update));
    }));
    await settle();
  }
  throw new Error('the editors never stopped sending');
};

export const closeRooms = (): void => {
  booted.splice(0).forEach((core) => {
    const modules = Object.values(core.moduleInstances) as Array<{
      markDestroyed?: () => void;
      destroy?: () => void;
      listeners?: { removeAll?: () => void };
    } | null | undefined>;

    modules.forEach((instance) => instance?.markDestroyed?.());
    modules.forEach((instance) => {
      instance?.destroy?.();
      instance?.listeners?.removeAll?.();
    });
  });
  holders.splice(0).forEach((holder) => holder.remove());
};

export const editableOf = (person: Person, id: string): HTMLElement => {
  const input = person.core.moduleInstances.BlockManager.getBlockById(id)?.inputs[0];

  if (input === undefined) {
    throw new Error(`no field in ${id}`);
  }

  return input;
};

/** Focuses the block and puts the caret at a character offset, counted from the end when negative. */
export const caretTo = (person: Person, id: string, offset: number): void => {
  const input = editableOf(person, id);
  const length = input.textContent?.length ?? 0;
  const { BlockManager, Caret } = person.core.moduleInstances;
  const block = BlockManager.getBlockById(id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }
  input.focus();
  BlockManager.currentBlock = block;
  Caret.setToInput(input, Caret.positions.DEFAULT, offset < 0 ? length + 1 + offset : offset);
};

/** Types where the caret is, the way a browser does. Returns false when nothing editable has the caret. */
export const type = (person: Person, text: string): boolean => {
  const selection = document.getSelection();
  const anchor = selection?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;
  const editable = element?.closest<HTMLElement>('[contenteditable="true"]') ?? null;

  if (selection === null || editable === null || !editable.isConnected || document.activeElement !== editable
    || !person.core.moduleInstances.UI.nodes.wrapper.contains(editable)) {
    return false;
  }

  const range = selection.getRangeAt(0);

  range.deleteContents();
  if (range.startContainer instanceof Text) {
    range.startContainer.insertData(range.startOffset, text);
    selection.collapse(range.startContainer, range.startOffset + text.length);
  } else {
    const node = document.createTextNode(text);

    range.insertNode(node);
    selection.collapse(node, text.length);
  }
  editable.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));

  return true;
};

/** Every block as `type:text`, in page order. */
export const linesOf = (store: DocumentStore): string[] => {
  const blocks = new Map(store.toJSON().map((block) => [block.id, block]));

  return store.orderedIds().map((id) => {
    const block = blocks.get(id);

    return `${block?.type ?? '?'}:${storeText(block?.data)}`;
  });
};

const storeText = (data: unknown): string => {
  const text = (data as { text?: unknown } | undefined)?.text;

  return typeof text === 'string' ? text : (text as Array<{ text?: string }> | undefined ?? []).map((part) => part.text ?? '').join('');
};

/** What the person sees, one entry per block. */
export const screenOf = (person: Person): string[] =>
  person.core.moduleInstances.BlockManager.blocks.map((block) => block.inputs[0]?.textContent ?? '');
