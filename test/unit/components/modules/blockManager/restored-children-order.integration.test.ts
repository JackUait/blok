/**
 * Undo of a delete puts many children back under one parent. A host may read
 * the order inside each "block-added" event, so it is right at every one, and
 * the work grows with the number of children, not with its square.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

import type { OutputBlockData } from '../../../../../types';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import { bootExact, P, settle, snapshot, type Booted } from '../../../undo-audit/helpers/exactness';

const idsOf = (count: number, prefix = 'k'): string[] => Array.from({ length: count }, (_, at) => `${prefix}${at}`);

const box = (id: string, type: string, content: string[], parent?: string): OutputBlockData => ({
  id,
  type,
  data: {
    toggle: { text: id, isOpen: true },
    header: { text: id, level: 2, isToggleable: true, isOpen: true },
    list: { text: id, style: 'unordered' },
    callout: { emoji: 'x', textColor: null, backgroundColor: null },
    tab: { title: id },
  }[type] ?? {},
  content,
  ...(parent === undefined ? {} : { parent }),
});

const kids = (ids: string[], parent: string): OutputBlockData[] => ids.map(id => P(id, id, parent));

/** Each kind of parent, holding `ids`. The parent's id is always "box". */
const PARENTS: Record<string, (ids: string[]) => OutputBlockData[]> = {
  toggle: ids => [box('box', 'toggle', ids), ...kids(ids, 'box')],
  'toggle heading': ids => [box('box', 'header', ids), ...kids(ids, 'box')],
  callout: ids => [box('box', 'callout', ids), ...kids(ids, 'box')],
  list: ids => [box('box', 'list', ids), ...kids(ids, 'box')],
  column: ids => [
    box('cols', 'column_list', ['box', 'side']), box('box', 'column', ids, 'cols'), ...kids(ids, 'box'),
    box('side', 'column', ['s'], 'cols'), P('s', 's', 'side'),
  ],
  tab: ids => [
    box('tabs', 'tabs', ['box', 'side']), box('box', 'tab', ids, 'tabs'), ...kids(ids, 'box'),
    box('side', 'tab', ['s'], 'tabs'), P('s', 's', 'side'),
  ],
};

const state: { booted: Booted | null; peer: DocumentStore | null } = { booted: null, peer: null };

const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
  await state.booted?.destroy();
  state.booted = await bootExact([...blocks, P('end', 'end')]);

  return state.booted;
};

interface Wire {
  applyRemoteUpdate: (update: Uint8Array) => void;
  encodeStateAsUpdate: (vector?: Uint8Array) => Uint8Array;
  getStateVector: () => Uint8Array;
  orderedIds: () => string[];
}

const wireOf = ({ editor }: Booted): Wire => editor.module.yjsManager as unknown as Wire;

/** What a peer that knows the present document writes, as an update to apply later. */
const peerWrites = (booted: Booted, write: (peer: DocumentStore) => void): Uint8Array => {
  const peer = new DocumentStore(new YBlockSerializer());

  state.peer?.destroy();
  state.peer = peer;
  peer.applyRemoteUpdate(wireOf(booted).encodeStateAsUpdate());
  const before = peer.getStateVector();

  write(peer);

  return peer.encodeStateAsUpdate(before);
};

const remove = async ({ editor }: Booted, ids: string[]): Promise<void> => {
  const manager = editor.module.blockManager;
  const api = editor.blocks as unknown as {
    transact: (run: () => void) => void;
    delete: (index: number, setCaret: boolean, options: { together: string[] }) => Promise<void>;
  };
  const deletes: Array<Promise<void>> = [];

  api.transact(() => ids.forEach(id =>
    deletes.push(api.delete(manager.blocks.findIndex(block => block.id === id), false, { together: ids }))));
  await Promise.all(deletes);
  await settle();
  editor.module.yjsManager.stopCapturing();
};

/** Deletes selected blocks as the Backspace key does. A parent left empty gets an empty paragraph. */
const removeByKey = async ({ editor }: Booted, ids: string[]): Promise<void> => {
  const manager = editor.module.blockManager as typeof editor.module.blockManager & { deleteSelectedBlocksAndInsertReplacement: () => void };

  ids.forEach(id => {
    const block = manager.getBlockById(id);

    if (block !== undefined) {
      block.selected = true;
    }
  });
  manager.deleteSelectedBlocksAndInsertReplacement();
  await settle();
  editor.module.yjsManager.stopCapturing();
};

const MOST_STEPS = 10;

/** An undo waits for block saves on their way, so each one gets time to run. */
const undoAll = async ({ editor }: Booted): Promise<void> => {
  for (const _ of Array.from({ length: MOST_STEPS })) {
    if (!editor.history.canUndo()) {
      return;
    }
    editor.history.undo();
    await settle();
  }
  throw new Error('still something to undo');
};

interface Seen {
  id: string;
  listed: string[];
  shown: string[];
}

/** The children of `parentId` as a host reads them inside each "block-added" event. */
const watch = ({ editor }: Booted, parentId = 'box', onAdded?: (id: string) => void): Seen[] => {
  const seen: Seen[] = [];
  const emitter = editor as unknown as { on: (name: string, listener: (data: unknown) => void) => void };
  const api = editor.blocks as unknown as { getChildren: (id: string) => Array<{ id: string }> };

  emitter.on('block changed', (data) => {
    const { type, detail } = (data as { event: CustomEvent<{ target: { id: string } }> }).event;

    if (type !== 'block-added') {
      return;
    }
    seen.push({
      id: detail.target.id,
      listed: [...editor.module.blockManager.getBlockById(parentId)?.contentIds ?? []],
      shown: api.getChildren(parentId).map(child => child.id),
    });
    onAdded?.(detail.target.id);
  });

  return seen;
};

const listOf = ({ editor }: Booted, id: string): string[] => editor.module.blockManager.getBlockById(id)?.contentIds ?? [];

describe('undo that puts many children back', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    state.peer?.destroy();
    state.peer = null;
    await state.booted?.destroy();
    state.booted = null;
  });

  for (const [kind, blocksOf] of Object.entries(PARENTS)) {
    for (const [which, picks] of Object.entries({
      'all but the first': (at: number) => at > 0,
      'every second one': (at: number) => at % 2 === 1,
      'the first half': (at: number) => at < 6,
    })) {
      it(`${kind}, ${which}: the order is right inside every event, and at the end`, async () => {
        const ids = idsOf(12);
        const booted = await boot(blocksOf(ids));
        const before = await snapshot(booted.editor, booted.root);
        const gone = ids.filter((_, at) => picks(at));

        await remove(booted, gone);
        const seen = watch(booted);

        await undoAll(booted);

        expect(seen.map(({ id }) => id)).toEqual(gone);
        for (const { id, listed, shown } of seen) {
          const back = new Set(gone.slice(0, gone.indexOf(id)));

          // The block of the event joins its parent right after the event.
          expect(listed.filter(other => other !== id)).toEqual(ids.filter(other => !gone.includes(other) || back.has(other)));
          expect(shown.filter(other => !gone.includes(other) || back.has(other))).toEqual(listed.filter(other => other !== id));
        }
        expect(listOf(booted, 'box')).toEqual(ids);
        expect(await snapshot(booted.editor, booted.root)).toEqual(before);
      });
    }
  }

  it('parents inside parents: each list is right inside every event', async () => {
    const inner = idsOf(6, 'i');
    const outer = ['k0', 'k1', 'in', 'k2', 'k3'];
    const booted = await boot([
      box('box', 'toggle', outer), P('k0', 'k0', 'box'), P('k1', 'k1', 'box'),
      box('in', 'callout', inner, 'box'), ...kids(inner, 'in'),
      P('k2', 'k2', 'box'), P('k3', 'k3', 'box'),
    ]);
    const before = await snapshot(booted.editor, booted.root);

    await remove(booted, [...inner, 'in', 'k1', 'k3']);
    const ofBox = watch(booted);
    const ofInner = watch(booted, 'in');

    await undoAll(booted);

    ofBox.forEach(({ listed }) => expect(listed).toEqual(outer.filter(id => listed.includes(id))));
    ofInner.forEach(({ listed }) => expect(listed).toEqual(inner.filter(id => listed.includes(id))));
    expect(ofBox.length).toBeGreaterThan(0);
    expect(listOf(booted, 'box')).toEqual(outer);
    expect(listOf(booted, 'in')).toEqual(inner);
    expect(await snapshot(booted.editor, booted.root)).toEqual(before);
  });

  const agreesWithDocument = (booted: Booted): void => {
    const inBox = new Set(listOf(booted, 'box'));

    expect(listOf(booted, 'box')).toEqual(wireOf(booted).orderedIds().filter(id => inBox.has(id)));
  };

  it('a peer moves, adds and removes children between the delete and its undo', async () => {
    const ids = idsOf(12);
    const booted = await boot(PARENTS.toggle(ids));

    await remove(booted, ids.slice(3, 9));
    wireOf(booted).applyRemoteUpdate(peerWrites(booted, peer => {
      peer.moveBlockTo('k11', { parentId: 'box', afterId: null });
      peer.addBlock({ id: 'new', type: 'paragraph', data: { text: 'new' }, parent: 'box' });
      peer.removeBlock('k1');
    }));
    await settle();
    const seen = watch(booted);

    await undoAll(booted);
    await settle();

    expect(seen).toHaveLength(6);
    expect(listOf(booted, 'box')).toHaveLength(12);
    agreesWithDocument(booted);
  });

  it("a peer's change that comes inside an event of the undo", async () => {
    const ids = idsOf(12);
    const booted = await boot(PARENTS.toggle(ids));

    await remove(booted, ids.slice(3, 9));
    const update = peerWrites(booted, peer => {
      peer.moveBlockTo('k11', { parentId: 'box', afterId: null });
      peer.addBlock({ id: 'new', type: 'paragraph', data: { text: 'new' }, parent: 'box' });
    });

    watch(booted, 'box', (id) => {
      if (id === 'k5') {
        wireOf(booted).applyRemoteUpdate(update);
      }
    });
    await undoAll(booted);
    await settle();

    expect(listOf(booted, 'box')).toHaveLength(13);
    agreesWithDocument(booted);
  });

  for (const kind of ['toggle', 'callout']) {
    it(`${kind}: a tool that marks itself closed between two children hides the ones that come after`, async () => {
      const ids = idsOf(12);
      const booted = await boot(PARENTS[kind](ids));
      const holderOf = (id: string): Element | undefined => booted.editor.module.blockManager.getBlockById(id)?.holder;

      await removeByKey(booted, ids);
      watch(booted, 'box', (id) => {
        if (id === 'k5') {
          // No Blok state changes: a host's own tool can write its own element.
          holderOf('box')?.querySelector('[data-blok-toggle-children], [data-blok-nested-blocks]')
            ?.parentElement?.setAttribute('data-blok-toggle-open', 'false');
        }
      });
      const shown: string[] = [];
      const emitter = booted.editor as unknown as { on: (name: string, listener: () => void) => void };

      // Read inside the events: the parent draws itself again at the end.
      emitter.on('block changed', () => {
        shown.splice(0, shown.length, ...ids.filter(id => holderOf(id)?.classList.contains('hidden') === false));
      });
      await undoAll(booted);

      expect(shown.filter(id => id !== 'k11')).toEqual(ids.slice(0, 5));
    });
  }

  /** How often the undo reads a whole child list out of the document. */
  const wholeReads = async (kind: string, count: number, takeOut = (booted: Booted, ids: string[]) => remove(booted, ids.slice(1))): Promise<number> => {
    const ids = idsOf(count);
    const booted = await boot(PARENTS[kind](ids));

    await takeOut(booted, ids);
    const read = vi.spyOn(Y.Array.prototype, 'toArray');

    await undoAll(booted);
    const long = read.mock.results.filter(({ value }) => Array.isArray(value) && value.length === count && value[0] === 'k0').length;

    read.mockRestore();
    expect(listOf(booted, 'box')).toEqual(ids);

    return long;
  };

  for (const kind of Object.keys(PARENTS)) {
    it(`${kind}: the child list is read a fixed number of times, however many come back`, async () => {
      const few = await wholeReads(kind, 20);
      const many = await wholeReads(kind, 60);

      expect(few).toBeGreaterThan(0);
      expect(many).toBe(few);
    });

    it(`${kind}: the same when all were deleted by key`, async () => {
      const few = await wholeReads(kind, 20, removeByKey);
      const many = await wholeReads(kind, 60, removeByKey);

      expect(few).toBeGreaterThan(0);
      expect(many).toBe(few);
    });
  }

  /** What `count` children cost to bring back, by what `measure` counts from now on. */
  const costOf = async (kind: string, count: number, measure: (ids: ReadonlySet<string>) => () => number): Promise<number> => {
    const ids = idsOf(count);
    const booted = await boot(PARENTS[kind](ids));

    await removeByKey(booted, ids);
    const total = measure(new Set(ids));

    await undoAll(booted);
    const cost = total();

    vi.restoreAllMocks();
    expect(listOf(booted, 'box')).toEqual(ids);

    return cost;
  };

  /** Page elements read by asking a parent of returned blocks for its children or their number. */
  const elementsRead = (ids: ReadonlySet<string>): (() => number) => {
    const cost = { total: 0 };
    const holdsKids = (element: Element): boolean =>
      ids.has(element.firstElementChild?.getAttribute('data-blok-id') ?? '') || ids.has(element.lastElementChild?.getAttribute('data-blok-id') ?? '');

    for (const name of ['childElementCount', 'children'] as const) {
      const real = Object.getOwnPropertyDescriptor(Element.prototype, name)?.get;

      vi.spyOn(Element.prototype, name, 'get').mockImplementation(function (this: Element) {
        cost.total += holdsKids(this) ? this.childNodes.length : 0;

        return real?.call(this) as never;
      });
    }

    return () => cost.total;
  };

  /** Ids compared while child lists are searched. */
  const idsCompared = (ids: ReadonlySet<string>): (() => number) => {
    const cost = { total: 0 };
    const find = Array.prototype.indexOf;
    const findLast = Array.prototype.lastIndexOf;

    for (const name of ['indexOf', 'lastIndexOf', 'includes'] as const) {
      const lists = Array.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
      const real = lists[name];

      vi.spyOn(lists, name).mockImplementation(function (this: unknown[], ...args: unknown[]) {
        if (typeof this[0] === 'string' && ids.has(this[0])) {
          const at = name === 'lastIndexOf' ? findLast.call(this, args[0]) : find.call(this, args[0]);
          const read = name === 'lastIndexOf' ? this.length - at : at + 1;

          cost.total += at === -1 ? this.length : read;
        }

        return real.apply(this, args);
      });
    }

    return () => cost.total;
  };

  /** Page elements read by a search in a parent for a marker it does not have. */
  const elementsSearched = (): (() => number) => {
    const cost = { total: 0 };
    const real = Element.prototype.querySelector;

    vi.spyOn(Element.prototype, 'querySelector').mockImplementation(function (this: Element, selector: string) {
      const found = real.call(this, selector);

      if (selector.includes('data-blok-toggle-open') && found === null) {
        cost.total += this.getElementsByTagName('*').length;
      }

      return found;
    });

    return () => cost.total;
  };

  // Ten times the children: ten times the work, not a hundred times.
  for (const kind of ['toggle', 'callout']) {
    it(`${kind}: whether the parent is closed is told without reading all its children`, async () => {
      const few = await costOf(kind, 100, elementsSearched);
      const many = await costOf(kind, 1000, elementsSearched);

      expect(many).toBeLessThan(Math.max(few, 1000) * 20);
    }, 60_000);

    it(`${kind}: finding the place of each child does not read all the others`, async () => {
      const few = await costOf(kind, 100, elementsRead);
      const many = await costOf(kind, 1000, elementsRead);

      expect(many).toBeLessThan(Math.max(few, 100) * 20);
    }, 60_000);

    it(`${kind}: listing each child does not search all the others`, async () => {
      const few = await costOf(kind, 100, idsCompared);
      const many = await costOf(kind, 1000, idsCompared);

      expect(many).toBeLessThan(Math.max(few, 100) * 20);
    }, 60_000);
  }
});
