/**
 * Hosts pass documents straight from reactive stores (Vue `reactive`, Solid
 * stores, Svelte `$state`). Those are Proxies, and structuredClone refuses them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Blok } from '../../../../src/blok';
import type { OutputData } from '../../../../types';
import type { Blocks, History, Saver } from '../../../../types/api';
import type { ToolConstructable } from '../../../../types/tools';

type Data = Record<string, unknown>;

const blocksApiOf = (editor: Blok): Blocks => (editor as unknown as { blocks: Blocks }).blocks;
const historyOf = (editor: Blok): History => (editor as unknown as { history: History }).history;
const saverOf = (editor: Blok): Saver => (editor as unknown as { saver: Saver }).saver;

/** A deep store: nested objects come back as proxies too, one per object. */
const createStore = <T extends WeakKey>(target: T): T => {
  const proxies = new WeakMap<WeakKey, WeakKey>();
  const wrap = <V>(value: V): V => {
    if (typeof value !== 'object' || value === null) {
      return value;
    }

    const known = proxies.get(value);

    if (known !== undefined) {
      return known as V;
    }

    const proxy = new Proxy(value, {
      get: (source, key, receiver): unknown => wrap<unknown>(Reflect.get(source, key, receiver)),
    });

    proxies.set(value, proxy);

    return proxy;
  };

  return wrap(target);
};

class PlainTool {
  private readonly data: Data;

  constructor({ data }: { data: Data }) {
    this.data = data;
  }

  public render(): HTMLElement {
    const root = document.createElement('div');

    root.textContent = 'plain';

    return root;
  }

  public save(): Data {
    return this.data;
  }
}

/** Writes into the data it got, like a tune that keeps its state there. */
class MarkTune {
  public static readonly isTune = true;

  private readonly data: { style?: { hue?: number } };

  constructor({ data }: { data?: { style?: { hue?: number } } }) {
    this.data = data ?? {};

    if (this.data.style !== undefined) {
      this.data.style.hue = 7;
    }
  }

  public render(): { title: string } {
    return { title: 'Mark' };
  }

  public save(): Data {
    return this.data;
  }
}

const createDocument = (): OutputData => ({
  blocks: [
    { id: 'a', type: 'plain', data: { nested: { list: [ 'one' ] } }, tunes: { mark: { style: { hue: 120 } } } },
    { id: 'gone', type: 'missing', data: { nested: { list: [ 'one' ] } } },
  ],
});

/** The host goes on writing into its own document. */
const writeLate = (source: OutputData): void => {
  for (const { data } of source.blocks) {
    (data as { nested: { list: string[] } }).nested.list.push('late');
  }
};

const TUNES = { mark: { style: { hue: 120 } } };

describe('host-owned data stays apart from the editor', () => {
  const holder = document.createElement('div');
  let editor: Blok | null = null;

  const boot = (data: OutputData): Blok => {
    editor = new Blok({
      holder,
      tools: { plain: { class: PlainTool, tunes: [ 'mark' ] }, mark: MarkTune as unknown as ToolConstructable },
      data,
    });

    return editor;
  };

  const savedData = async (blok: Blok): Promise<unknown[]> => (await saverOf(blok).save())?.blocks.map((block) => block.data) ?? [];

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.appendChild(holder);
  });

  afterEach(async () => {
    await editor?.isReady;
    editor?.destroy();
    editor = null;
    holder.remove();
    vi.restoreAllMocks();
  });

  it('constructor data ignores host writes made while the editor boots', async () => {
    const source = createStore(createDocument());
    const blok = boot(source);

    // The constructor reads its config one microtask later.
    await Promise.resolve();
    writeLate(source);
    await blok.isReady;

    expect(await savedData(blok)).toEqual([
      { nested: { list: [ 'one' ] } },
      { nested: { list: [ 'one' ] } },
    ]);
  });

  it('constructor data: later host writes stay out and tunes do not write into the store', async () => {
    const source = createStore(createDocument());
    const blok = boot(source);

    await blok.isReady;
    writeLate(source);

    expect(await savedData(blok)).toEqual([
      { nested: { list: [ 'one' ] } },
      { nested: { list: [ 'one' ] } },
    ]);
    expect(source.blocks[0].tunes).toEqual({ mark: { style: { hue: 120 } } });
  });

  it('blocks.render(): later host writes stay out and tunes do not write into the store', async () => {
    const blok = boot({ blocks: [ { id: 'first', type: 'plain', data: { nested: 1 } } ] });

    await blok.isReady;
    const source = createStore(createDocument());

    await blocksApiOf(blok).render(source);
    writeLate(source);

    expect(await savedData(blok)).toEqual([
      { nested: { list: [ 'one' ] } },
      { nested: { list: [ 'one' ] } },
    ]);
    expect(source.blocks[0].tunes).toEqual({ mark: { style: { hue: 120 } } });
  });

  it.each([
    ['insert', (api: Blocks, data: Data, tunes: typeof TUNES): unknown => api.insert('plain', data, {}, 0, false, false, 'new', tunes)],
    ['insertAt', (api: Blocks, data: Data, tunes: typeof TUNES): unknown => api.insertAt('plain', data, { id: 'new', tunes })],
    ['insertAt a parent', (api: Blocks, data: Data, tunes: typeof TUNES): unknown => api.insertAt('plain', data, { id: 'new', tunes, parentId: 'first' })],
    ['insertInsideParent', (api: Blocks, data: Data, tunes: typeof TUNES): unknown => api.insertInsideParent('first', 1, data, 'plain', { id: 'new', tunes })],
    ['insertMany', (api: Blocks, data: Data, tunes: typeof TUNES): unknown => api.insertMany([ { id: 'new', type: 'plain', data, tunes } ])],
    ['update', (api: Blocks, data: Data, tunes: typeof TUNES): unknown => api.update('first', data, tunes)],
  ])('blocks.%s() shares neither data nor tunes with the host', async (name, call) => {
    const blok = boot({ blocks: [ { id: 'first', type: 'plain', data: { nested: 1 } } ] });

    await blok.isReady;
    const data = createStore({ nested: { list: [ 'one' ] } });
    const tunes = createStore(structuredClone(TUNES));

    await call(blocksApiOf(blok), data, tunes);
    data.nested.list.push('late');

    const id = name === 'update' ? 'first' : 'new';
    const saved = (await saverOf(blok).save())?.blocks.find((block) => block.id === id);

    expect(saved?.data).toEqual({ nested: { list: [ 'one' ] } });
    expect(tunes).toEqual({ mark: { style: { hue: 120 } } });
  });

  it('blocks.splitBlock() does not share nested data with the host', async () => {
    const blok = boot({ blocks: [ { id: 'first', type: 'plain', data: { nested: 1 } } ] });

    await blok.isReady;
    const head = createStore({ nested: { list: [ 'one' ] } });
    const tail = createStore({ nested: { list: [ 'two' ] } });

    const made = blocksApiOf(blok).splitBlock('first', head, 'plain', tail, 1);

    head.nested.list.push('late');
    tail.nested.list.push('late');

    const saved = async (): Promise<unknown> => (await saverOf(blok).save())?.blocks.map(({ id, data }) => ({ id, data }));

    expect(await saved()).toContainEqual({ id: made.id, data: { nested: { list: [ 'two' ] } } });

    // The first half goes into the stored document alone; undo and redo load it into the block.
    historyOf(blok).undo();
    await vi.waitFor(async () => expect(await saved()).toEqual([ { id: 'first', data: { nested: 1 } } ]), { timeout: 5000 });
    historyOf(blok).redo();
    await vi.waitFor(async () => expect(await saved()).toEqual([
      { id: 'first', data: { nested: { list: [ 'one' ] } } },
      { id: made.id, data: { nested: { list: [ 'two' ] } } },
    ]), { timeout: 5000 });
  }, 30000);
});
