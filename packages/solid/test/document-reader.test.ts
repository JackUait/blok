/** Following `data`: what is seen, and what it costs. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '@/types';
import { createBlok } from '../src/createBlok';
import { createDocumentReader, type Document, type DocumentRead } from '../src/document-reader';
import { solid } from '../src/solid-runtime';
import type { CreateBlokConfig } from '../src/types';
import { cleanup, renderView, settle } from './fixtures/harness';
import { doc, emitSave, start } from './fixtures/hosts';
import { makeStore } from './fixtures/make-store';
import { bloks, lastBlok } from './fixtures/mock-blok';

vi.mock('@bloklabs/core', async () => import('./fixtures/mock-blok'));

const LARGE = 4000;

const textsOf = (data: Document | undefined): unknown[] => (data?.blocks ?? []).map((block) => (block.data as { text?: unknown }).text);
const list = (texts: string[]): OutputData => ({
  blocks: texts.map((text, index) => ({ id: `b${index}`, type: 'paragraph', data: { text } })),
});
const large = (version: string): OutputData => list(Array.from({ length: LARGE }, (_, index) => `${version} ${index}`));

/** Follow a document from a store, and keep all that was seen. */
const follow = (given: OutputData) => {
  const { store, edit } = makeStore({ doc: given });
  const seen: DocumentRead[] = [];

  renderView(() => {
    const read = createDocumentReader(() => store.doc, () => false);

    solid.effect(read, (next) => void seen.push(next));

    return null;
  });

  return {
    edit: (change: (draft: { doc: OutputData }) => void): void => {
      edit(change);
      solid.settle();
    },
    last: (): Document | undefined => seen.at(-1)?.plain,
  };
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

describe('a document in a store', () => {
  // More than one group of blocks, and the last one not full.
  const texts = Array.from({ length: 130 }, (_, index) => `t${index}`);

  it('is seen as plain data after each kind of edit', () => {
    const { edit, last } = follow({ ...list(texts), title: 'Old' });
    const expected = [...texts];

    expect(textsOf(last())).toEqual(expected);

    edit(({ doc: draft }) => void Object.assign(draft.blocks[70].data, { text: 'typed' }));
    expected[70] = 'typed';
    expect(textsOf(last())).toEqual(expected);

    edit(({ doc: draft }) => void draft.blocks.push(...Array.from({ length: 70 }, (_, index) => doc(`new ${index}`, `n${index}`).blocks[0])));
    expected.push(...Array.from({ length: 70 }, (_, index) => `new ${index}`));
    expect(textsOf(last())).toEqual(expected);

    edit(({ doc: draft }) => void draft.blocks.splice(1, 1));
    expected.splice(1, 1);
    expect(textsOf(last())).toEqual(expected);

    edit(({ doc: draft }) => void draft.blocks.splice(10));
    expect(textsOf(last())).toEqual(expected.slice(0, 10));

    edit(({ doc: draft }) => void Object.assign(draft.blocks[0].data, { items: [{ checked: false }] }));
    edit(({ doc: draft }) => void Object.assign((draft.blocks[0].data as { items: Array<{ checked: boolean }> }).items[0], { checked: true }));
    expect(last()?.blocks?.[0].data).toEqual({ text: 't0', items: [{ checked: true }] });

    edit(({ doc: draft }) => void Reflect.deleteProperty(draft.blocks[0].data, 'items'));
    expect(last()?.blocks?.[0].data).toEqual({ text: 't0' });

    edit(({ doc: draft }) => void Object.assign(draft, { title: 'New' }));
    expect(last()?.title).toBe('New');

    edit(({ doc: draft }) => void Object.assign(draft, { blocks: doc('other').blocks }));
    expect(textsOf(last())).toEqual(['other']);
    expect(() => structuredClone(last())).not.toThrow();
  });

  it('follows a getter inside a block', () => {
    const name = solid.cell('Ann');
    const { last } = follow({
      blocks: [
        {
          id: 'a',
          type: 'paragraph',
          data: {
            get text() {
              return name.get();
            },
          },
        },
      ],
    });

    expect(textsOf(last())).toEqual(['Ann']);
    name.set('Bob');
    solid.settle();
    expect(textsOf(last())).toEqual(['Bob']);
  });

  it('reads each block once for a save, and few for an edit in place', async () => {
    const { store, edit } = makeStore<{ doc: OutputData }>({ doc: large('first') });
    const deep = vi.spyOn(solid, 'deep');
    const theme = solid.cell<CreateBlokConfig['theme']>('light');

    renderView(() => {
      createBlok(() => ({
        data: store.doc,
        theme: theme.get(),
        onSave: (saved) => edit((draft) => void Object.assign(draft, { doc: saved })),
      }));

      return null;
    });
    await settle();
    const blok = lastBlok();

    blok.resolveReady();
    await settle();

    deep.mockClear();
    emitSave(blok, large('typed'));
    await settle();
    expect(deep).toHaveBeenCalledTimes(LARGE);
    expect(blok.render).not.toHaveBeenCalled();

    // The config is another object now, with the same document in it.
    deep.mockClear();
    theme.set('dark');
    await settle();
    expect(blok.theme.set).toHaveBeenLastCalledWith('dark');
    expect(deep).not.toHaveBeenCalled();

    edit((draft) => void Object.assign(draft.doc.blocks[3000].data, { text: 'by the host' }));
    await settle();
    expect(deep.mock.calls.length).toBeLessThan(200);
    expect(textsOf(blok.render.mock.calls[0][0] as OutputData)[3000]).toBe('by the host');
  });

  it('renders an edit of the host that lands together with the save', async () => {
    const { store, edit } = makeStore<{ doc: OutputData }>({ doc: doc('A') });
    const { blok } = await start({
      config: {
        get data() {
          return store.doc;
        },
        onSave: (saved) =>
          edit((draft) => {
            Object.assign(draft, { doc: saved });
            Object.assign(draft.doc.blocks[0].data, { text: 'by the host' });
          }),
      },
    });

    emitSave(blok, doc('typed'));
    await settle();
    expect(blok.render.mock.calls.map(([data]) => textsOf(data as OutputData))).toEqual([['by the host']]);
  });
});
