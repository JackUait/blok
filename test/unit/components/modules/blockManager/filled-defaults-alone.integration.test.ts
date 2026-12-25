import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../types';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import { ALL_TOOLS, bootExact, P, settle, sleep, type Booted } from '../../../undo-audit/helpers/exactness';

/** Longer than the settling window and the write buffer together. */
const QUIET = 1200;
const OUT = P('out', 'outside');
const VIEW = {
  id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], calculations: [],
  hiddenGroups: [], collapsedGroups: [], filterTree: { id: 'v1-filters', conjunction: 'and', filterRules: [] },
  colorRules: [], groupSettings: {}, subGroupSettings: {}, properties: [{ id: 't', visible: true }],
};
/** Stored before databases had `automations`. */
const OLD_DATABASE: OutputBlockData[] = [
  {
    id: 'db', type: 'database', content: ['r1'],
    data: { schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }], views: [VIEW], activeViewId: 'v1', title: 'Tasks' },
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'First' }, position: 'a0' } },
  OUT,
];

interface Shared {
  module: {
    collaboration: { isEnabled: boolean };
    yjsManager: {
      applyRemoteUpdate: (update: Uint8Array, origin?: unknown) => void;
      encodeStateAsUpdate: (vector?: Uint8Array) => Uint8Array;
      getStateVector: () => Uint8Array;
      stopCapturing: () => void;
    };
  };
}
interface Callable {
  call: (method: string, args?: unknown) => unknown;
  dispatchChange: () => void;
}

const yjsOf = (b: Booted): Shared['module']['yjsManager'] => (b.editor as unknown as Shared).module.yjsManager;
const blockOf = (b: Booted, id: string): Callable => b.editor.blocks.getById(id) as unknown as Callable;
const storedOf = (b: Booted, id: string): OutputBlockData | undefined =>
  b.editor.module.yjsManager.toJSON().find(block => block.id === id) as OutputBlockData | undefined;
const stateOf = (b: Booted): number[] => [...yjsOf(b).encodeStateAsUpdate()];

/** A custom tool whose save() makes up an id the document lacks. */
class IdTool {
  private readonly uid: string;

  constructor({ data }: { data: { uid?: string } }) {
    this.uid = data.uid ?? 'made-here';
  }

  public render(): HTMLElement {
    return document.createElement('div');
  }

  public save(): { uid: string } {
    return { uid: this.uid };
  }
}

describe('defaults the editor fills in, on a page another client wrote', () => {
  let b: Booted;
  const peers: DocumentStore[] = [];

  // Started here, not in a test: a busy machine needs seconds for it.
  beforeEach(async () => {
    vi.clearAllMocks();
    // jsdom has no scrolling.
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
    b = await bootExact([], { tools: { ...ALL_TOOLS, uid: IdTool as never }, user: { id: 'reader', name: 'Reader' } });
    vi.spyOn((b.editor as unknown as Shared).module.collaboration, 'isEnabled', 'get').mockReturnValue(true);
  });

  afterEach(async () => {
    await b.destroy();
    peers.splice(0).forEach(peer => peer.destroy());
    vi.restoreAllMocks();
  });

  /** Opens a shared page. Answers the document before the editor had time to write. */
  const open = async (blocks: OutputBlockData[]): Promise<number[]> => {
    const peer = new DocumentStore(new YBlockSerializer());

    peers.push(peer);
    peer.applyRemoteUpdate(yjsOf(b).encodeStateAsUpdate(peer.getStateVector()));
    peer.fromJSON(structuredClone(blocks));
    yjsOf(b).applyRemoteUpdate(peer.encodeStateAsUpdate(yjsOf(b).getStateVector()), 'peer');
    const seeded = stateOf(b);

    await settle();
    await sleep(QUIET);
    yjsOf(b).stopCapturing();

    return seeded;
  };

  const expectUntouched = (id: string, seeded: number[]): void => {
    expect(stateOf(b), 'the shared document').toEqual(seeded);
    expect(b.editor.history.canUndo(), 'an undo step').toBe(false);
    expect(storedOf(b, id)?.lastEditedBy, 'the stamp').toBeUndefined();
  };

  it.each<[string, OutputBlockData]>([
    ['code', { id: 'x', type: 'code', data: { code: 'a', language: 'typescript' } }],
    ['database', OLD_DATABASE[0]],
  ])('opening the page writes nothing (%s)', async (_name, block) => {
    const seeded = await open(block.id === 'db' ? OLD_DATABASE : [block, OUT]);

    expectUntouched(block.id as string, seeded);
  });

  it('opening a row of an old database writes nothing', async () => {
    const seeded = await open(OLD_DATABASE);

    blockOf(b, 'db').call('openRow', { rowId: 'r1' });
    await sleep(QUIET);

    expect(document.querySelector('[data-blok-database-drawer]'), 'the row is open').not.toBeNull();
    expectUntouched('db', seeded);
  });

  it.each<[string, OutputBlockData]>([
    ['quote', { id: 'x', type: 'quote', data: { text: 'a' } }],
    ['header', { id: 'x', type: 'header', data: { text: 'a' } }],
  ])('a reported change that changes nothing writes nothing (%s)', async (_name, block) => {
    const seeded = await open([block, OUT]);

    blockOf(b, 'x').dispatchChange();
    await sleep(QUIET);

    expectUntouched('x', seeded);
  });

  it('a real edit is written with the defaults, as one undo step', async () => {
    await open([{ id: 'x', type: 'quote', data: { text: 'a' } }, OUT]);
    const text = b.root.querySelector<HTMLElement>('[data-blok-id="x"] [contenteditable="true"]');

    if (text === null) {
      throw new Error('the quote has no text field');
    }
    text.textContent = 'b';
    blockOf(b, 'x').dispatchChange();
    await sleep(QUIET);

    expect(storedOf(b, 'x')?.data).toEqual({ text: 'b', size: 'default' });
    expect(storedOf(b, 'x')?.lastEditedBy).toBe('reader');

    b.editor.history.undo();
    await settle();
    expect(storedOf(b, 'x')?.data).toEqual({ text: 'a' });
  });

  it('columns and views made up here are written, because rows point at their ids', async () => {
    await open([{ id: 'db', type: 'database', data: {} }, OUT]);

    blockOf(b, 'db').dispatchChange();
    await sleep(QUIET);

    expect(storedOf(b, 'db')?.data).toEqual(expect.objectContaining({
      schema: expect.arrayContaining([expect.objectContaining({ type: 'title' })]) as unknown,
      views: expect.any(Array) as unknown,
      automations: { version: 1, definitions: [] },
    }));
  });

  it('text a custom tool made up is written, because it can be an id', async () => {
    await open([{ id: 'x', type: 'uid', data: {} }, OUT]);

    blockOf(b, 'x').dispatchChange();
    await sleep(QUIET);

    expect(storedOf(b, 'x')?.data).toEqual({ uid: 'made-here' });
  });
});
