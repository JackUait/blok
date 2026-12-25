/** Two documents, one place on the page: nothing of one may land in the other. */
import * as Solid from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '@/types';
import { BlokEditor } from '../src/BlokEditor';
import { solid } from '../src/solid-runtime';
import type { CreateBlokConfig, SaveInfo } from '../src/types';
import { cleanup, isSolid2, renderView, settle } from './fixtures/harness';
import { batched, doc, emitSave, start, wired } from './fixtures/hosts';
import { makeStore } from './fixtures/make-store';
import { bloks, lastBlok, type MockBlok } from './fixtures/mock-blok';

vi.mock('@bloklabs/core', async () => import('./fixtures/mock-blok'));

const textOf = (data: unknown): unknown => ((data as OutputData | undefined)?.blocks[0]?.data as { text?: unknown } | undefined)?.text;
const rendered = (blok: MockBlok): unknown[] => blok.render.mock.calls.map(([data]) => textOf(data));

const finishBoot = async (): Promise<MockBlok> => {
  await settle();
  const blok = lastBlok();

  blok.resolveReady();
  await settle();

  return blok;
};

/** One signal and one setter for every document. */
const oneSetter = async (first: OutputData) => {
  const data = solid.cell<CreateBlokConfig['data']>(first);
  const key = solid.cell('A');
  const saves: Array<[unknown, unknown]> = [];
  const onSave: CreateBlokConfig['onSave'] = (saved, _api, info) => {
    saves.push([info.recreateKey, textOf(saved)]);
    data.set(saved);
  };

  renderView(() =>
    solid.component(BlokEditor, {
      get data() {
        return data.get();
      },
      get recreateKey() {
        return key.get();
      },
      onSave,
    })
  );

  return { data, key, saves, blok: await finishBoot() };
};

beforeEach(() => {
  vi.clearAllMocks();
  bloks.instances = [];
  bloks.records = [];
});

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

type Host = Awaited<ReturnType<typeof oneSetter>>;

const ORDERS: Array<[string, (host: Host, key: string, next: OutputData) => void]> = [
  ['in one batch', ({ data, key }, id, next) => batched(() => {
    data.set(next);
    key.set(id);
  })],
  ['the document first', ({ data, key }, id, next) => {
    data.set(next);
    key.set(id);
  }],
  ['the key first', ({ data, key }, id, next) => {
    key.set(id);
    data.set(next);
  }],
];

describe.each(ORDERS)('one setter for every document, set %s', (_name, open) => {
  it.each(['in the teardown', 'after the new editor is ready'] as const)('keeps the next document when the last save comes %s', async (when) => {
    const host = await oneSetter(doc('A'));
    const lastSave = wired('onSave', host.blok);

    if (when === 'in the teardown') {
      host.blok.beforeDestroy = () => lastSave(doc('A typed'), {});
    }
    open(host, 'B', doc('B'));
    const next = await finishBoot();

    if (when !== 'in the teardown') {
      lastSave(doc('A typed'), {});
      await settle();
    }

    expect(host.saves).toEqual([['A', 'A typed']]);
    expect(textOf(next.config.data)).toBe('B');
    expect(rendered(next)).toEqual([]);
    expect(bloks.instances).toHaveLength(2);

    // From here on the host is on document B again.
    emitSave(next, doc('B typed'));
    await settle();
    expect(textOf(solid.untrack(() => host.data.get()))).toBe('B typed');
    expect(rendered(next)).toEqual([]);

    host.data.set(doc('A typed'));
    await settle();
    expect(rendered(next)).toEqual(['A typed']);
  });
});

describe('one setter for every document', () => {
  it('gives the last edit to the new editor when the document stays', async () => {
    const { blok, key } = await oneSetter(doc('A'));

    blok.beforeDestroy = () => emitSave(blok, doc('last'));
    key.set('A again');
    const next = await finishBoot();

    expect(textOf(next.config.data)).toBe('last');
    expect(rendered(next)).toEqual([]);
  });

  it('renders a late last edit into the new editor when the document stays', async () => {
    const { blok, key } = await oneSetter(doc('A'));
    const lastSave = wired('onSave', blok);

    key.set('A again');
    const next = await finishBoot();

    lastSave(doc('last'), {});
    await settle();
    expect(rendered(next)).toEqual(['last']);
  });

  it('throws the edits away when the host asks for the first version', async () => {
    const host = await oneSetter(doc('A'));
    const { blok } = host;

    emitSave(blok, doc('A typed'));
    await settle();
    blok.beforeDestroy = () => emitSave(blok, doc('A typed more'));
    batched(() => {
      host.data.set(doc('A'));
      host.key.set('discard');
    });
    const next = await finishBoot();

    expect(textOf(next.config.data)).toBe('A');
    expect(rendered(next)).toEqual([]);
  });

  it('builds an empty editor while the next document loads, then shows it', async () => {
    const host = await oneSetter(doc('A'));
    const { blok } = host;

    blok.beforeDestroy = () => emitSave(blok, doc('A typed'));
    batched(() => {
      host.data.set(undefined);
      host.key.set('B');
    });
    const next = await finishBoot();

    expect(next.config).not.toHaveProperty('data');
    expect(rendered(next)).toEqual([]);
    host.data.set(doc('B'));
    await settle();
    expect(rendered(next)).toEqual(['B']);
  });

  it('keeps the last edit of one document out of another on a quick way back', async () => {
    const host = await oneSetter(doc('A'));
    const kept = doc('A typed');

    emitSave(host.blok, kept);
    batched(() => {
      host.data.set(doc('B'));
      host.key.set('B');
    });
    const second = await finishBoot();

    second.beforeDestroy = () => emitSave(second, doc('B last'));
    batched(() => {
      host.data.set(kept);
      host.key.set('A');
    });
    const third = await finishBoot();

    expect(textOf(third.config.data)).toBe('A typed');
    expect(rendered(third)).toEqual([]);
  });
});

describe('a place for each document', () => {
  /** What the README shows: the id comes from the save, not from the signal. */
  const openMap = async () => {
    const docs = solid.cell<Record<string, OutputData>>({ A: doc('A'), B: doc('B') });
    const id = solid.cell('A');
    const put = (key: string, saved: OutputData): void => docs.set({ ...solid.untrack(() => docs.get()), [key]: saved });

    renderView(() =>
      solid.component(BlokEditor, {
        get data() {
          return docs.get()[id.get()];
        },
        get recreateKey() {
          return id.get();
        },
        onSave: (saved: OutputData, _api: unknown, info: SaveInfo) => put(String(info.recreateKey), saved),
      })
    );
    const blok = await finishBoot();

    return { id, blok, texts: () => Object.values(solid.untrack(() => docs.get())).map(textOf) };
  };

  it.each(['sync', 'late'] as const)('puts the last save in the place it is from (%s)', async (when) => {
    const { id, blok, texts } = await openMap();
    const lastSave = wired('onSave', blok);

    blok.beforeDestroy = when === 'sync' ? () => lastSave(doc('A typed'), {}) : null;
    id.set('B');
    const next = await finishBoot();

    if (when === 'late') {
      lastSave(doc('A typed'), {});
      await settle();
    }
    expect(texts()).toEqual(['A typed', 'B']);
    expect([textOf(next.config.data), ...rendered(next)]).toEqual(['B']);
  });

  it('renders the late save of a document that is open again', async () => {
    const { id, blok } = await openMap();
    const lastSave = wired('onSave', blok);

    id.set('B');
    await finishBoot();
    id.set('A');
    const third = await finishBoot();

    lastSave(doc('A typed'), {});
    await settle();
    expect(rendered(third)).toEqual(['A typed']);
  });

  it('shows the saved text at once when the key goes there and back before anything is built', async () => {
    const { id, blok } = await openMap();

    blok.beforeDestroy = () => emitSave(blok, doc('A typed'));
    id.set('B');
    solid.settle();
    id.set('A');
    const next = await finishBoot();

    expect(textOf(next.config.data)).toBe('A typed');
    expect(bloks.instances).toHaveLength(2);
  });

  it('is safe with a keyed Show and no recreateKey', async () => {
    const docs = solid.cell<Record<string, OutputData>>({ A: doc('A'), B: doc('B') });
    const id = solid.cell('A');
    const texts = (): unknown[] => Object.values(solid.untrack(() => docs.get())).map(textOf);

    renderView(() =>
      solid.component(Solid.Show, {
        keyed: true,
        get when() {
          return id.get();
        },
        children: (given: unknown) => {
          const key = String(typeof given === 'function' ? solid.untrack(given as () => unknown) : given);

          return solid.component(BlokEditor, {
            get data() {
              return docs.get()[key];
            },
            onSave: (saved: OutputData) => docs.set({ ...solid.untrack(() => docs.get()), [key]: saved }),
          });
        },
      })
    );
    const blok = await finishBoot();

    blok.beforeDestroy = () => emitSave(blok, doc('A typed'));
    id.set('B');
    const next = await finishBoot();

    expect(next).not.toBe(blok);
    expect(texts()).toEqual(['A typed', 'B']);
    expect(textOf(next.config.data)).toBe('B');
  });
});

describe('another document in the same editor', () => {
  it('keeps it when core saves the old one first and the host has one setter', async () => {
    const { blok, data, saves } = await oneSetter(doc('A'));

    blok.render.mockImplementationOnce(async () => {
      emitSave(blok, doc('A typed'));
      await settle();
    });
    data.set(doc('B'));
    await settle();
    await settle();

    expect(saves).toEqual([['A', 'A typed']]);
    expect(rendered(blok)).toEqual(['B']);
  });

  it('goes back to the old one with its last edit when the host kept it', async () => {
    const kept: OutputData[] = [];
    const onSave = (saved: OutputData): void => void kept.push(saved);
    const { view, blok } = await start({ config: { data: doc('A'), onSave } });

    blok.render.mockImplementationOnce(async () => {
      emitSave(blok, doc('A typed'));
      await Promise.resolve();
    });
    view.set({ config: { data: doc('B'), onSave } });
    await settle();
    await settle();
    view.set({ config: { data: structuredClone(kept[0]), onSave } });
    await settle();

    expect(rendered(blok)).toEqual(['B', 'A typed']);
  });

  it('draws nothing of B when the host goes back to A at once', async () => {
    const { data, blok } = await oneSetter(doc('A'));

    batched(() => {
      data.set(doc('B'));
      data.set(doc('A'));
    });
    await settle();

    expect(rendered(blok)).toEqual([]);
  });

  it('shows the last edit when the host is back on the old document before the save lands', async () => {
    const docs = solid.cell<Record<string, OutputData>>({ A: doc('A'), B: doc('B') });
    const id = solid.cell('A');

    renderView(() =>
      solid.component(BlokEditor, {
        get data() {
          return docs.get()[id.get()];
        },
        onSave: (saved: OutputData) => docs.set({ ...solid.untrack(() => docs.get()), A: saved }),
      })
    );
    const editor = await finishBoot();
    const landed: { save: () => void } = { save: () => undefined };

    // Core waits for the old document to save before it draws the next one.
    editor.render.mockImplementationOnce(() => new Promise((resolve) => {
      landed.save = resolve;
    }));
    id.set('B');
    await settle();
    id.set('A');
    await settle();
    emitSave(editor, doc('A typed'));
    landed.save();
    await settle();
    await settle();

    expect(textOf(solid.untrack(() => docs.get()).A)).toBe('A typed');
    expect(rendered(editor)).toEqual(['B', 'A', 'A typed']);
  });
});

describe('a late save when `data` cannot be read', () => {
  it('reaches the host after the panel closed, and `data` is not read again', async () => {
    const note = solid.cell<{ id: string; doc: OutputData } | null>({ id: 'A', doc: doc('A') });
    const isOpen = solid.cell(true);
    const reads = { count: 0 };
    const saves: Array<[unknown, unknown]> = [];
    const current = (): { id: string; doc: OutputData } => note.get() as { id: string; doc: OutputData };

    renderView(() =>
      solid.component(Solid.Show, {
        get when() {
          return isOpen.get();
        },
        get children() {
          return solid.component(BlokEditor, {
            get data() {
              reads.count += 1;

              return current().doc;
            },
            get recreateKey() {
              return current().id;
            },
            onSave: (saved: OutputData, _api: unknown, info: SaveInfo) => saves.push([info.recreateKey, textOf(saved)]),
          });
        },
      })
    );
    const lastSave = wired('onSave', await finishBoot());

    note.set({ id: 'B', doc: doc('B') });
    await finishBoot();
    batched(() => isOpen.set(false));
    await settle();
    note.set(null);
    await settle();
    reads.count = 0;
    lastSave(doc('A typed'), {});
    await settle();

    expect(saves).toEqual([['A', 'A typed']]);
    expect(reads.count).toBe(0);
  });

  // Solid 1 has no memo without a value.
  it.runIf(isSolid2)('reaches the host while `data` still loads', async () => {
    const isLoading = solid.cell(false);
    const id = solid.cell('A');
    const saves: Array<[unknown, unknown]> = [];

    renderView(() => {
      const loading = Solid.createMemo(() => new Promise<OutputData>(() => undefined));

      return solid.component(Solid.Loading, {
        get children() {
          return solid.component(BlokEditor, {
            get data() {
              return isLoading.get() ? loading() : doc(id.get());
            },
            get recreateKey() {
              return id.get();
            },
            onSave: (saved: OutputData, _api: unknown, info: SaveInfo) => saves.push([info.recreateKey, textOf(saved)]),
          });
        },
      });
    });
    const lastSave = wired('onSave', await finishBoot());

    id.set('B');
    await finishBoot();
    isLoading.set(true);
    await settle();
    lastSave(doc('A typed'), {});
    await settle();

    expect(saves).toEqual([['A', 'A typed']]);
  });
});

describe('a document in a store', () => {
  it('renders an edit in place, also of a save the store took over', async () => {
    const { store, edit } = makeStore<{ doc: OutputData }>({ doc: doc('A') });
    const config: CreateBlokConfig = {
      get data() {
        return store.doc;
      },
      onSave: (saved) => edit((draft) => void Object.assign(draft, { doc: saved })),
    };
    const { blok } = await start({ config });

    emitSave(blok, doc('typed'));
    await settle();
    expect(rendered(blok)).toEqual([]);

    edit((draft) => void Object.assign(draft.doc.blocks[0], { data: { text: 'by the host' } }));
    await settle();
    edit((draft) => {
      draft.doc.blocks.push(...doc('more', 'b').blocks);
    });
    await settle();

    expect(blok.render.mock.calls.map(([data]) => (data as OutputData).blocks.length)).toEqual([1, 2]);
    expect(rendered(blok)).toEqual(['by the host', 'by the host']);
  });

  it('keeps the next document when the store takes it in place', async () => {
    const { store, edit } = makeStore(doc('A'));
    const put = (next: OutputData): void => edit((draft) => void Object.assign(draft, { blocks: next.blocks }));
    const config: CreateBlokConfig = {
      get data() {
        return store;
      },
      onSave: put,
    };
    const key = solid.cell('A');

    renderView(() =>
      solid.component(BlokEditor, {
        get data() {
          return config.data;
        },
        get recreateKey() {
          return key.get();
        },
        onSave: config.onSave,
      })
    );
    const blok = await finishBoot();

    blok.beforeDestroy = () => emitSave(blok, doc('A typed'));
    batched(() => {
      put(doc('B'));
      key.set('B');
    });
    const next = await finishBoot();

    expect(textOf(next.config.data)).toBe('B');
    expect(rendered(next)).toEqual([]);
  });
});
